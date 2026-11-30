# AegisPass API

FastAPI gateway, identity layer and treasury for autonomous agents.

**Stack:** Python 3.13 · FastAPI · Pydantic v2 (strict) · SQLAlchemy 2.0 (async)
· asyncpg · Alembic · PostgreSQL 16 · Redis 7

## Layout

```
api/
├── app/
│   ├── main.py              # app factory, lifespan, middleware wiring
│   ├── api/                 # health probes + versioned routers
│   ├── core/                # settings, logging, request context
│   ├── db/                  # engine, session factory, declarative base
│   ├── models/              # Users, Agents, Policies, AuditLogs
│   └── schemas/             # strict Pydantic v2 contracts
├── alembic/                 # async migrations
└── tests/
```

## Run

```bash
# from api/
uv sync
cp .env.example .env
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8000
```

- OpenAPI: http://localhost:8000/docs
- Liveness: `GET /healthz` · Readiness (Postgres + Redis): `GET /readyz`

## Migrations

```bash
uv run alembic revision --autogenerate -m "describe change"
uv run alembic upgrade head
uv run alembic downgrade -1
```

`audit_logs` is append-only: a Postgres trigger raises on `UPDATE`/`DELETE`.
To reset during development use `TRUNCATE audit_logs CASCADE`, not `DELETE`.

## Model notes

| Table | Purpose |
|---|---|
| `users` | Human principals (WebAuthn passkeys, opaque user handle) |
| `agents` | Agent Passports: ed25519 public key + JWK, AES-256-GCM wrapped private key, scopes, spend ceilings |
| `policies` | Versioned authorization rules; one active version per `(agent, name)` |
| `audit_logs` | Append-only intercept log with treasury fields and a SHA-256 hash chain |

Money is always stored as integer **minor units** (`*_minor`, e.g. cents) with an
ISO-4217 currency. No floats, no rounding drift.
