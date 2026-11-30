"""WebAuthnCredential: a passkey bound to a human principal.

Only public material is stored. ``credential_id`` is globally unique, so the
same authenticator entry can never be enrolled against two accounts. The
signature counter is persisted to detect cloned authenticators (a counter that
moves backwards is treated as a cloning signal).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    LargeBinary,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.user import User

_ZERO_AAGUID = "00000000-0000-0000-0000-000000000000"


class WebAuthnCredential(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "webauthn_credentials"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # Raw credential id and COSE public key returned by the authenticator.
    credential_id: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    public_key: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)

    sign_count: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    transports: Mapped[list[str]] = mapped_column(
        nullable=False, default=list, server_default=text("'{}'::varchar[]")
    )

    aaguid: Mapped[str] = mapped_column(
        String(36), nullable=False, default=_ZERO_AAGUID, server_default=_ZERO_AAGUID
    )
    attestation_format: Mapped[str] = mapped_column(String(32), nullable=False)
    device_type: Mapped[str] = mapped_column(String(32), nullable=False)
    backed_up: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )

    name: Mapped[str] = mapped_column(
        String(120), nullable=False, default="Passkey", server_default="Passkey"
    )
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped[User] = relationship(back_populates="credentials")

    __table_args__ = (
        UniqueConstraint("credential_id", name="credential_id"),
        CheckConstraint(
            "octet_length(credential_id) BETWEEN 16 AND 1024",
            name="credential_id_length",
        ),
        CheckConstraint(
            "octet_length(public_key) BETWEEN 1 AND 4096",
            name="public_key_length",
        ),
        CheckConstraint("sign_count >= 0", name="sign_count_non_negative"),
        CheckConstraint("char_length(name) BETWEEN 1 AND 120", name="name_length"),
        Index("ix_webauthn_credentials_user_created", "user_id", "created_at"),
    )
