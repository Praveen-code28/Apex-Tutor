"""User: a human principal authenticated with a WebAuthn passkey."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Index,
    LargeBinary,
    String,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.enums import UserStatus, pg_enum

if TYPE_CHECKING:
    from app.models.agent import Agent
    from app.models.audit_log import AuditLog
    from app.models.webauthn_credential import WebAuthnCredential


class User(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "users"

    # Stored lower-cased by the schema layer; uniqueness is case-insensitive in
    # practice because we normalise on write.
    email: Mapped[str] = mapped_column(String(320), nullable=False, unique=True)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    status: Mapped[UserStatus] = mapped_column(
        pg_enum(UserStatus, "user_status"),
        nullable=False,
        default=UserStatus.PENDING,
        server_default=UserStatus.PENDING.value,
    )

    # Opaque, random WebAuthn user handle (never the email or a sequential id).
    webauthn_user_handle: Mapped[bytes] = mapped_column(
        LargeBinary(64), nullable=False, unique=True
    )
    email_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    failed_login_count: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    is_superadmin: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )

    # Free-form profile / onboarding data. ``metadata`` is reserved by SQLAlchemy.
    attributes: Mapped[dict[str, Any]] = mapped_column(
        default=dict, server_default="{}", nullable=False
    )

    agents: Mapped[list[Agent]] = relationship(
        back_populates="owner",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    audit_logs: Mapped[list[AuditLog]] = relationship(
        back_populates="actor_user",
        passive_deletes=True,
    )
    credentials: Mapped[list[WebAuthnCredential]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="WebAuthnCredential.created_at",
    )

    __table_args__ = (
        CheckConstraint("position('@' in email) > 1", name="email_shape"),
        CheckConstraint("failed_login_count >= 0", name="failed_login_non_negative"),
        Index("ix_users_status_created_at", "status", "created_at"),
    )
