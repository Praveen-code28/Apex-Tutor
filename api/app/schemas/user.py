"""User request/response contracts."""

from __future__ import annotations

from uuid import UUID

from pydantic import EmailStr, Field

from app.models.enums import UserStatus
from app.schemas.common import APIModel, ORMReadModel, Timestamp


class UserCreate(APIModel):
    email: EmailStr
    display_name: str = Field(min_length=1, max_length=120)
    # Base64url-encoded, 32-byte opaque WebAuthn user handle supplied by the
    # registration ceremony. Validated for length, never derived from the email.
    webauthn_user_handle: str = Field(min_length=43, max_length=43, pattern=r"^[A-Za-z0-9_-]+$")


class UserRead(ORMReadModel):
    id: UUID
    email: EmailStr
    display_name: str
    status: UserStatus
    is_superadmin: bool
    email_verified_at: Timestamp | None
    last_login_at: Timestamp | None
    created_at: Timestamp
    updated_at: Timestamp
