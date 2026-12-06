from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

Intent = Literal["auto", "tutor", "hint", "assess", "reflect", "diagnostic"]
AssessmentKind = Literal["transfer", "teach_back"]

# Apex Tutor is English-only. The value is applied server-side so no client
# can switch the session or the generated content into another language.
DEFAULT_LANGUAGE = "en-US"


class LearnerOut(BaseModel):
    id: UUID
    display_name: str
    language: str
    brier_score: float = 0
    brier_n: int = 0


class ConceptOut(BaseModel):
    id: UUID
    slug: str
    title: str
    subject: str
    grade: int
    chapter: str | None = None
    description: str
    difficulty: float


class MasteryOut(BaseModel):
    p_known: float = 0.3
    composite: float = 0
    stability: float = 0
    difficulty: float = 0
    retrievability: float = 0
    due_at: datetime | None = None
    last_review: datetime | None = None
    reps: int = 0
    lapses: int = 0
    transfer: float | None = None
    teachback: float | None = None
    brier: float | None = None
    confidence: float | None = None
    state: int = 1


class SessionCreate(BaseModel):
    concept_slug: str = Field(min_length=1, max_length=80)
    learner_id: UUID | None = None
    learner_name: str | None = Field(default=None, min_length=1, max_length=120)
    mode: Literal["guided", "diagnostic", "exam"] = "guided"


class SessionOut(BaseModel):
    id: UUID
    status: str
    mode: str
    language: str
    created_at: datetime
    learner: LearnerOut
    concept: ConceptOut
    mastery: MasteryOut


class TurnOut(BaseModel):
    id: UUID
    seq: int
    role: str
    agent: str | None = None
    content: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class SessionDetailOut(SessionOut):
    turns: list[TurnOut] = Field(default_factory=list)


class GraphNodeOut(BaseModel):
    id: UUID
    slug: str
    title: str
    subject: str
    chapter: str | None = None
    description: str
    difficulty: float
    mastery: float
    p_known: float
    status: Literal["mastered", "learning", "available", "locked", "current"]
    is_current: bool
    prereq_met: bool


class GraphEdgeOut(BaseModel):
    id: str
    source: UUID
    target: UUID
    weight: float


class GraphOut(BaseModel):
    nodes: list[GraphNodeOut]
    edges: list[GraphEdgeOut]


class MessageIn(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    confidence: float | None = Field(default=None, ge=0, le=1)
    intent: Intent = "auto"


class AssessmentCreate(BaseModel):
    kind: AssessmentKind = "transfer"


class AssessmentOut(BaseModel):
    id: UUID
    session_id: UUID
    concept_id: UUID
    kind: AssessmentKind
    prompt: str
    response: str | None = None
    score: float | None = None
    rubric: dict[str, Any] | None = None
    feedback: str | None = None
    confidence: float | None = None
    brier: float | None = None
    created_at: datetime
    graded_at: datetime | None = None


class AssessmentSubmit(BaseModel):
    response: str = Field(min_length=1, max_length=8000)
    confidence: float = Field(ge=0, le=1)


class ReceiptSummary(BaseModel):
    id: UUID
    seq: int
    sha256: str
    prev_hash: str | None = None
    created_at: datetime


class GradingOut(BaseModel):
    assessment_id: UUID
    score: float
    rubric: dict[str, Any]
    feedback: str
    strengths: list[str] = Field(default_factory=list)
    gaps: list[str] = Field(default_factory=list)
    mastery_before: float
    mastery_after: float
    hake_gain: float
    brier: float
    next_review: datetime | None = None
    receipt: ReceiptSummary | None = None


class ReceiptOut(BaseModel):
    id: UUID
    session_id: UUID
    learner: LearnerOut
    concept: ConceptOut
    seq: int
    sha256: str
    prev_hash: str | None = None
    payload: dict[str, Any]
    canonical: str
    created_at: datetime
    verify_url: str


class ReceiptVerifyOut(BaseModel):
    receipt_id: UUID
    valid: bool
    chain_valid: bool
    checked: int
    rows: list[dict[str, Any]]


class TTSIn(BaseModel):
    text: str = Field(min_length=1, max_length=2500)
    speaker: str | None = None


class STTOut(BaseModel):
    transcript: str
    language_code: str | None = None
    provider: str = "sarvam"


class HealthOut(BaseModel):
    status: str
    database: str
    llm_provider: str
    embeddings: str
    critic: str
    version: str
