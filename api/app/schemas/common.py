"""Shared Pydantic v2 base models and constrained scalar types.

Strict mode is intentional: the gateway moves money and mints identity. Silent
coercion ("100" -> 100, 1 -> True) is an attack surface, not a convenience.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
)


class APIModel(BaseModel):
    """Base for every request/response body.

    * ``extra="forbid"`` - unknown fields are rejected, never silently dropped.
    * ``strict=True`` - no lossy type coercion.
    * ``from_attributes=True`` - ORM objects serialise directly.
    """

    model_config = ConfigDict(
        extra="forbid",
        strict=True,
        from_attributes=True,
        validate_assignment=True,
        str_strip_whitespace=True,
    )


class ORMReadModel(APIModel):
    """Response-side base: allow lazy-free ORM attribute reads."""

    model_config = ConfigDict(from_attributes=True)


# --- Constrained scalars ---------------------------------------------------
NonNegativeInt = Annotated[int, Field(ge=0, strict=True)]
PositiveInt = Annotated[int, Field(gt=0, strict=True)]
CurrencyCode = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
KeyId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9._-]{8,64}$")]
ScopeName = Annotated[
    str, StringConstraints(pattern=r"^[a-z][a-z0-9_]*(:[a-z0-9_*]+)+$", max_length=64)
]
ToolName = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_.:-]{1,128}$")]
DomainName = Annotated[
    str,
    StringConstraints(
        pattern=r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$",
        max_length=253,
    ),
]
ResourceId = UUID


def _parse_iso8601(value: object) -> object:
    """Strict mode does not coerce ``str`` -> ``datetime``; JSON needs that.

    This is the *only* coercion allowed on timestamps, and the result must still
    carry a UTC offset (``AwareDatetime``), so naive/ambiguous times are rejected.
    """
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError("expected an ISO-8601 timestamp, e.g. 2026-01-01T00:00:00Z") from exc
    return value


Timestamp = Annotated[AwareDatetime, BeforeValidator(_parse_iso8601)]


class PageMeta(APIModel):
    limit: PositiveInt
    offset: NonNegativeInt
    total: NonNegativeInt


class HealthStatus(APIModel):
    status: str
    environment: str
    version: str
    database: str
    redis: str
    checked_at: Timestamp


class Liveness(APIModel):
    status: str
    version: str


class ServiceMeta(APIModel):
    name: str
    version: str
    environment: str
    api_prefix: str


class Message(APIModel):
    detail: str
