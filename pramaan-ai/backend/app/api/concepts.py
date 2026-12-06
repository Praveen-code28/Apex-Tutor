from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.deps import get_repo
from app.schemas import ConceptOut
from app.services.repo import Repository

router = APIRouter(prefix="/concepts", tags=["concepts"])


@router.get("", response_model=list[ConceptOut])
async def list_concepts(repo: Repository = Depends(get_repo)) -> list[ConceptOut]:
    rows = await repo.list_concepts()
    return [
        ConceptOut(
            id=row["id"],
            slug=row["slug"],
            title=row["title"],
            subject=row["subject"],
            grade=row["grade"],
            chapter=row["chapter"],
            description=row["description"],
            difficulty=float(row["difficulty"]),
        )
        for row in rows
    ]
