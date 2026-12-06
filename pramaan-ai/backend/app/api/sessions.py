from __future__ import annotations

import json
import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse

from app.agents.prompts import assessment_question_prompt
from app.api.deps import get_llm, get_repo, get_runtime
from app.schemas import (
    AssessmentCreate,
    AssessmentOut,
    AssessmentSubmit,
    GradingOut,
    GraphOut,
    MessageIn,
    ReceiptSummary,
    SessionCreate,
    SessionDetailOut,
    SessionOut,
)
from app.services.llm import LLMClient
from app.services.receipts import mint_receipt
from app.services.repo import Repository
from app.services.runtime import Runtime

logger = logging.getLogger("apex.api.sessions")
router = APIRouter(prefix="/sessions", tags=["sessions"])


# ── helpers ───────────────────────────────────────────────────
def _sse(event: str, data: dict[str, Any]) -> str:
    payload = json.dumps(data, ensure_ascii=False, default=str)
    return f"event: {event}\ndata: {payload}\n\n"


def _state_seed(session: SessionOut, turns: list[Any]) -> dict[str, Any]:
    return {
        "session_id": str(session.id),
        "learner_id": str(session.learner.id),
        "learner_name": session.learner.display_name,
        "language": session.language,
        "concept_id": str(session.concept.id),
        "concept_slug": session.concept.slug,
        "concept_title": session.concept.title,
        "concept_description": session.concept.description,
        "mastery": session.mastery.model_dump(mode="json"),
        "history": [
            {"role": turn.role, "content": turn.content}
            for turn in turns[-10:]
            if turn.role in {"learner", "assistant"}
        ],
        "degraded": [],
        "retries": 0,
        "hint_level": 0,
    }


def _assessment_out(row: dict[str, Any]) -> AssessmentOut:
    return AssessmentOut(
        id=row["id"],
        session_id=row["session_id"],
        concept_id=row["concept_id"],
        kind=row["kind"],
        prompt=row["prompt"],
        response=row.get("response"),
        score=row.get("score"),
        rubric=row.get("rubric"),
        feedback=row.get("feedback"),
        confidence=row.get("confidence"),
        brier=row.get("brier"),
        created_at=row["created_at"],
        graded_at=row.get("graded_at"),
    )


async def _require_session(repo: Repository, session_id: UUID) -> SessionOut:
    session = await repo.get_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="session not found")
    return session


# ── routes ────────────────────────────────────────────────────
@router.post("", response_model=SessionDetailOut, status_code=status.HTTP_201_CREATED)
async def create_session(
    payload: SessionCreate,
    repo: Repository = Depends(get_repo),
) -> SessionDetailOut:
    concept = await repo.get_concept_by_slug(payload.concept_slug)
    if concept is None:
        raise HTTPException(status_code=404, detail="concept not found")

    if payload.learner_id is not None:
        learner = await repo.get_learner(payload.learner_id)
        if learner is None:
            raise HTTPException(status_code=404, detail="learner not found")
    else:
        if not payload.learner_name:
            raise HTTPException(
                status_code=422,
                detail="provide learner_id or learner_name to start a session",
            )
        learner = await repo.get_or_create_learner(payload.learner_name)

    session = await repo.create_session(
        learner_id=learner["id"],
        concept_id=concept["id"],
        mode=payload.mode,
    )
    detail = await repo.get_session_detail(session.id)
    if detail is None:  # pragma: no cover - just inserted
        raise HTTPException(status_code=500, detail="could not load session")
    return detail


@router.get("/{session_id}", response_model=SessionDetailOut)
async def get_session(
    session_id: UUID,
    repo: Repository = Depends(get_repo),
) -> SessionDetailOut:
    detail = await repo.get_session_detail(session_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="session not found")
    return detail


@router.get("/{session_id}/graph", response_model=GraphOut)
async def get_graph(
    session_id: UUID,
    repo: Repository = Depends(get_repo),
) -> GraphOut:
    session = await _require_session(repo, session_id)
    return await repo.graph_for_learner(session.learner.id, session.concept.id)


@router.post("/{session_id}/messages")
async def send_message(
    session_id: UUID,
    payload: MessageIn,
    request: Request,
    repo: Repository = Depends(get_repo),
) -> StreamingResponse:
    session = await _require_session(repo, session_id)
    turns = await repo.list_turns(session_id)
    await repo.append_turn(
        session_id,
        "learner",
        None,
        payload.message,
        {
            "intent": payload.intent,
            "confidence": payload.confidence,
        },
    )
    initial = _state_seed(session, turns)
    initial.update(
        {
            "message": payload.message,
            "intent": payload.intent,
            "confidence": payload.confidence,
        }
    )
    config = {"configurable": {"thread_id": str(session_id)}}
    graph = request.app.state.graph

    async def event_stream():
        yield _sse("open", {"session_id": str(session_id)})
        try:
            async for mode, chunk in graph.astream(
                initial,
                config=config,
                stream_mode=["custom", "updates"],
            ):
                if mode == "custom" and isinstance(chunk, dict):
                    yield _sse(str(chunk.get("type", "custom")), chunk)
        except Exception as exc:  # noqa: BLE001 - stream must terminate cleanly
            logger.exception("graph stream failed for session %s", session_id)
            detail = "The tutor hit an internal error. Your message is saved; try again."
            if request.app.state.settings.app_env != "production":
                detail = f"{detail} ({type(exc).__name__}: {exc})"
            yield _sse("error", {"message": detail})
            return

        try:
            snapshot = await graph.aget_state(config)
            values = dict(snapshot.values)
        except Exception:  # pragma: no cover - checkpointer failure
            logger.exception("could not read final graph state")
            values = {}

        text = (values.get("final_response") or "").strip()
        if not text:
            text = "I could not produce a safe response this turn. Ask me to try a smaller step."
        metadata = {
            "intent": values.get("intent"),
            "citations": values.get("citations") or [],
            "critique": values.get("critique") or {},
            "analytics": values.get("analytics") or {},
            "diagnostic": values.get("diagnostic") or {},
            "degraded": values.get("degraded") or [],
            "math": values.get("math"),
        }
        assistant_turn = await repo.append_turn(
            session_id,
            "assistant",
            values.get("intent", "tutor"),
            text,
            metadata,
        )
        refreshed = await repo.get_session(session_id)
        yield _sse(
            "done",
            {
                "session_id": str(session_id),
                "message_id": str(assistant_turn.id),
                "seq": assistant_turn.seq,
                "final": {
                    "intent": values.get("intent"),
                    "citations": values.get("citations") or [],
                    "analytics": values.get("analytics") or {},
                    "degraded": values.get("degraded") or [],
                    "mastery": refreshed.mastery.model_dump(mode="json") if refreshed else None,
                },
            },
        )

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post(
    "/{session_id}/assessments",
    response_model=AssessmentOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_assessment(
    session_id: UUID,
    payload: AssessmentCreate,
    repo: Repository = Depends(get_repo),
    llm: LLMClient = Depends(get_llm),
) -> AssessmentOut:
    session = await _require_session(repo, session_id)
    system = assessment_question_prompt(
        concept_title=session.concept.title,
        concept_description=session.concept.description,
        kind=payload.kind,
    )
    if payload.kind == "teach_back":
        fallback = (
            f"Explain {session.concept.title} to a Novice AI peer in your own words. "
            "Include one worked example and one common mistake to avoid."
        )
    else:
        fallback = (
            f"Create a real-life situation that needs {session.concept.title}. "
            "Set up the problem, solve it, and explain why your method works."
        )

    result = await llm.generate(
        system=system,
        messages=[{"role": "user", "content": "Write the assessment prompt."}],
        fallback=fallback,
        temperature=0.7,
        max_tokens=220,
    )
    prompt = result.text.strip()
    if len(prompt) < 12:
        prompt = fallback

    row = await repo.create_assessment(
        session_id,
        session.learner.id,
        session.concept.id,
        payload,
        prompt,
    )
    return _assessment_out(row)


@router.post("/{session_id}/assessments/{assessment_id}/submit", response_model=GradingOut)
async def submit_assessment(
    session_id: UUID,
    assessment_id: UUID,
    payload: AssessmentSubmit,
    request: Request,
    repo: Repository = Depends(get_repo),
    runtime: Runtime = Depends(get_runtime),
) -> GradingOut:
    session = await _require_session(repo, session_id)
    assessment = await repo.get_assessment(assessment_id)
    if assessment is None or assessment["session_id"] != session_id:
        raise HTTPException(status_code=404, detail="assessment not found")
    if assessment.get("graded_at") is not None:
        raise HTTPException(status_code=409, detail="assessment has already been graded")

    turns = await repo.list_turns(session_id)
    await repo.append_turn(
        session_id,
        "learner",
        None,
        payload.response,
        {
            "assessment_id": str(assessment_id),
            "kind": assessment["kind"],
            "confidence": payload.confidence,
        },
    )
    initial = _state_seed(session, turns)
    initial.update(
        {
            "message": payload.response,
            "intent": "assess",
            "confidence": payload.confidence,
            "assessment_id": str(assessment_id),
            "assessment_kind": assessment["kind"],
            "assessment_prompt": assessment["prompt"],
        }
    )
    config = {"configurable": {"thread_id": f"{session_id}:assessment:{assessment_id}"}}
    graph = request.app.state.graph
    try:
        result = await graph.ainvoke(initial, config=config)
    except Exception as exc:  # noqa: BLE001
        logger.exception("assessment graph failed for %s", assessment_id)
        raise HTTPException(status_code=502, detail="grading failed; try again") from exc

    analytics = result.get("analytics") or {}
    graded = await repo.get_assessment(assessment_id)
    if graded is None or graded.get("score") is None:
        raise HTTPException(status_code=502, detail="grading did not produce a score")

    state_after = await repo.get_state(session.learner.id, session.concept.id)
    all_turns = await repo.list_turns(session_id)
    receipt_row = await mint_receipt(
        repo,
        session=session,
        state=state_after,
        assessment=graded,
        analytics=analytics,
        turns=all_turns,
        curriculum=result.get("citations") or [],
    )

    feedback = graded.get("feedback") or result.get("final_response") or ""
    await repo.append_turn(
        session_id,
        "assistant",
        "assessment",
        feedback,
        {"assessment_id": str(assessment_id), "analytics": analytics},
    )
    await repo.set_graph_state(session_id, analytics)

    rubric = graded.get("rubric") or {}
    return GradingOut(
        assessment_id=assessment_id,
        score=float(graded["score"]),
        rubric=rubric,
        feedback=feedback,
        strengths=rubric.get("strengths") or result.get("assessment", {}).get("strengths") or [],
        gaps=rubric.get("gaps") or result.get("assessment", {}).get("gaps") or [],
        mastery_before=float(analytics.get("mastery_before", 0)),
        mastery_after=float(analytics.get("mastery_after", 0)),
        hake_gain=float(analytics.get("hake_gain", 0)),
        brier=float(analytics.get("brier", 0)),
        next_review=analytics.get("next_review"),
        receipt=ReceiptSummary(
            id=receipt_row["id"],
            seq=receipt_row["seq"],
            sha256=receipt_row["sha256"],
            prev_hash=receipt_row.get("prev_hash"),
            created_at=receipt_row["created_at"],
        ),
    )
