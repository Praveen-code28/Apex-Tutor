"""Authentication request/response contracts (WebAuthn ceremonies)."""

from __future__ import annotations

import json
from typing import Annotated, Any, Literal

from pydantic import EmailStr, Field, StringConstraints, field_validator, model_validator

from app.schemas.common import APIModel, NonNegativeInt, Timestamp
from app.schemas.user import UserRead

Ticket = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{20,128}$")]
Base64Url = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,4096}$")]

MAX_CREDENTIAL_BYTES = 65_536


class CredentialPayload(APIModel):
    """The JSON shape returned by ``@simplewebauthn/browser``.

    ``response`` stays a free-form object because registration and
    authentication responses differ; the WebAuthn library performs the deep
    validation. Everything else is pinned so the endpoint cannot be used as an
    arbitrary JSON sink.
    """

    id: Base64Url
    rawId: Base64Url
    type: Literal["public-key"]
    response: dict[str, Any]
    clientExtensionResults: dict[str, Any] = Field(default_factory=dict)
    authenticatorAttachment: str | None = Field(default=None, max_length=32)

    @model_validator(mode="after")
    def _bounded(self) -> CredentialPayload:
        encoded = json.dumps(self.model_dump(), separators=(",", ":"), default=str)
        if len(encoded.encode("utf-8")) > MAX_CREDENTIAL_BYTES:
            raise ValueError("credential payload is too large")
        return self


class RegisterOptionsRequest(APIModel):
    email: EmailStr
    display_name: str = Field(min_length=1, max_length=120)

    @field_validator("email", mode="after")
    @classmethod
    def _normalise_email(cls, value: str) -> str:
        return value.strip().lower()


class RegisterOptionsResponse(APIModel):
    token: Ticket
    options: dict[str, Any]


class RegisterVerifyRequest(APIModel):
    token: Ticket
    credential: CredentialPayload
    name: str = Field(default="Passkey", min_length=1, max_length=120)


class LoginOptionsRequest(APIModel):
    email: EmailStr

    @field_validator("email", mode="after")
    @classmethod
    def _normalise_email(cls, value: str) -> str:
        return value.strip().lower()


class LoginOptionsResponse(APIModel):
    token: Ticket
    options: dict[str, Any]


class LoginVerifyRequest(APIModel):
    token: Ticket
    credential: CredentialPayload


class SessionResponse(APIModel):
    user: UserRead
    expires_at: Timestamp


class MeResponse(APIModel):
    user: UserRead
    credential_count: NonNegativeInt
