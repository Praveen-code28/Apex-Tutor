from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request

from app.api.deps import get_repo, get_settings
from app.config import Settings
from app.schemas import ConceptOut, LearnerOut, ReceiptOut, ReceiptVerifyOut
from app.services.repo import Repository

router = APIRouter(prefix="/receipts", tags=["receipts"])


@router.get("/{receipt_id}", response_model=ReceiptOut)
async def get_receipt(
    receipt_id: UUID,
    request: Request,
    repo: Repository = Depends(get_repo),
    settings: Settings = Depends(get_settings),
) -> ReceiptOut:
    row = await repo.get_receipt(receipt_id)
    if row is None:
        raise HTTPException(status_code=404, detail="receipt not found")

    base = str(request.base_url).rstrip("/")
    return ReceiptOut(
        id=row["id"],
        session_id=row["session_id"],
        learner=LearnerOut(
            id=row["learner_id"],
            display_name=row["display_name"],
            language=row["language"],
            brier_score=float(row["brier_score"]),
            brier_n=row["brier_n"],
        ),
        concept=ConceptOut(
            id=row["concept_id"],
            slug=row["slug"],
            title=row["title"],
            subject=row["subject"],
            grade=row["grade"],
            chapter=row["chapter"],
            description=row["description"],
            difficulty=float(row["concept_difficulty"]),
        ),
        seq=row["seq"],
        sha256=row["sha256"],
        prev_hash=row.get("prev_hash"),
        payload=row["payload"],
        canonical=row["canonical"],
        created_at=row["created_at"],
        verify_url=f"{base}{settings.api_prefix}/receipts/{row['id']}/verify",
    )


@router.get("/{receipt_id}/verify", response_model=ReceiptVerifyOut)
async def verify_receipt(
    receipt_id: UUID,
    repo: Repository = Depends(get_repo),
) -> ReceiptVerifyOut:
    row = await repo.get_receipt(receipt_id)
    if row is None:
        raise HTTPException(status_code=404, detail="receipt not found")

    chain = await repo.verify_receipt_chain(row["learner_id"])
    target = next((item for item in chain if item["receipt_id"] == receipt_id), None)
    chain_valid = bool(chain) and all(bool(item["valid"]) for item in chain)
    valid = bool(target and target["valid"]) and chain_valid
    return ReceiptVerifyOut(
        receipt_id=receipt_id,
        valid=valid,
        chain_valid=chain_valid,
        checked=len(chain),
        rows=chain,
    )
