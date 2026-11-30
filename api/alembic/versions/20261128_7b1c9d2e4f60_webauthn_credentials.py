"""webauthn credentials

Revision ID: 7b1c9d2e4f60
Revises: fac5355fc62e
Create Date: 2026-11-28 10:00:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "7b1c9d2e4f60"
down_revision: str | None = "fac5355fc62e"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "webauthn_credentials",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("credential_id", sa.LargeBinary(), nullable=False),
        sa.Column("public_key", sa.LargeBinary(), nullable=False),
        sa.Column("sign_count", sa.BigInteger(), server_default="0", nullable=False),
        sa.Column(
            "transports",
            postgresql.ARRAY(sa.String()),
            server_default=sa.text("'{}'::varchar[]"),
            nullable=False,
        ),
        sa.Column(
            "aaguid",
            sa.String(length=36),
            server_default="00000000-0000-0000-0000-000000000000",
            nullable=False,
        ),
        sa.Column("attestation_format", sa.String(length=32), nullable=False),
        sa.Column("device_type", sa.String(length=32), nullable=False),
        sa.Column("backed_up", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("name", sa.String(length=120), server_default="Passkey", nullable=False),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "char_length(name) BETWEEN 1 AND 120",
            name=op.f("ck_webauthn_credentials_name_length"),
        ),
        sa.CheckConstraint(
            "octet_length(credential_id) BETWEEN 16 AND 1024",
            name=op.f("ck_webauthn_credentials_credential_id_length"),
        ),
        sa.CheckConstraint(
            "octet_length(public_key) BETWEEN 1 AND 4096",
            name=op.f("ck_webauthn_credentials_public_key_length"),
        ),
        sa.CheckConstraint(
            "sign_count >= 0", name=op.f("ck_webauthn_credentials_sign_count_non_negative")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_webauthn_credentials_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_webauthn_credentials")),
        sa.UniqueConstraint(
            "credential_id", name=op.f("uq_webauthn_credentials_credential_id")
        ),
    )
    op.create_index(
        op.f("ix_webauthn_credentials_user_id"),
        "webauthn_credentials",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_webauthn_credentials_user_created",
        "webauthn_credentials",
        ["user_id", "created_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_webauthn_credentials_user_created", table_name="webauthn_credentials")
    op.drop_index(
        op.f("ix_webauthn_credentials_user_id"), table_name="webauthn_credentials"
    )
    op.drop_table("webauthn_credentials")
