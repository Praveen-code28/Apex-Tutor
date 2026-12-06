# Apex Tutor — The Verifiable AI Tutor

**Teach less. Prove more.**

Apex Tutor is a stateful, English-only NCERT tutor that keeps a live model of
what a learner actually knows. Every hint, diagnostic, and teach-back updates
RT-BKT mastery and FSRS-6 memory, and each graded checkpoint mints a
tamper-evident SHA-256 receipt that anyone can verify.

The whole loop runs on local hardware. No API keys, no cloud bill, no learner
data leaving the machine.

## Stack

| Layer | Tech | Responsibility |
| --- | --- | --- |
| Web | **Next.js 15** (App Router), React 19, Tailwind 4, React Flow, KaTeX | Studio, SSE chat, prerequisite graph, mastery panel, receipt viewer |
| Agent | **LangGraph** | Deterministic intent routing, pre-stream adversarial critic, teach-back loop |
| Inference | **Ollama** (`qwen3.5:9b`, `nomic-embed-text`) | Chat, leakage judging, and 768-dim embeddings — fully local |
| Data | **Supabase** (Postgres 16 + pgvector) | Curriculum, BKT/FSRS state, turns, SHA-256 receipt chain |
| Voice | Sarvam STT/TTS (optional) | `en-US` speech in and out |

## What makes it verifiable

- **Pre-stream guardrail** — the adversarial critic runs *before* any token reaches
  the browser. A leaked answer is rewritten, not retracted after the fact.
- **Measured learning** — an RT-BKT posterior and FSRS-6 scheduling, not a
  correct/incorrect badge.
- **Proof-of-learning receipts** — every graded checkpoint appends a SHA-256
  hash-chained record, and the verify endpoint recomputes the entire chain.
- **Zero-cost, zero-cloud** — chat, judging, and embeddings all run on one local GPU.

## Where things live

| Path | What it is |
| --- | --- |
| [`pramaan-ai/`](./pramaan-ai/) | The Apex Tutor application (backend, frontend, migrations, tests) |
| [`pramaan-ai/docs/architecture.md`](./pramaan-ai/docs/architecture.md) | Why it is a graph, not a chain; the state model; the atomic writers |
| [`pramaan-ai/backend/tests/`](./pramaan-ai/backend/tests/) | 38 white-box tests, including LLM-output hardening regressions |
| [`pramaan-ai/backend/scripts/multi_user_stress_test.py`](./pramaan-ai/backend/scripts/multi_user_stress_test.py) | Concurrent black-box stress test against the live stack |

👉 **[Click here for the full Apex Tutor documentation and setup guide](./pramaan-ai/README.md)**

---

## Legacy Project: AegisPass

### AegisPass

**Money and identity for autonomous agents.**

AegisPass is a control plane for AI agents that are allowed to spend money and
run code. Humans authenticate with passkeys, agents authenticate with
cryptographic passports, every debit is authorised against an atomic treasury
ledger, and every action is written to an append-only, hash-chained audit
trail.

```
Aegis_pass/
├── api/                  FastAPI (Python 3.13) · SQLAlchemy 2.0 async · LangGraph
├── web/                  Next.js 15 (App Router) · Tailwind CSS v4
├── docker-compose.yml    PostgreSQL 16 + Redis 7
└── .env.example          Compose credentials
```

---

#### Contents

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [The identity flow (ed25519)](#the-identity-flow-ed25519)
- [The atomic ledger](#the-atomic-ledger)
- [Human-in-the-loop](#human-in-the-loop)
- [Quickstart](#quickstart)
- [Running the end-to-end demo](#running-the-end-to-end-demo)
- [Tests and quality gates](#tests-and-quality-gates)
- [API surface](#api-surface)
- [Data model](#data-model)
- [Configuration](#configuration)
- [Design rules](#design-rules)
- [Phases](#phases)

---

#### What it does

| Capability | How it works |
|---|---|
| **Human identity** | WebAuthn passkeys. Only public keys are stored; the session is a Redis-backed `aegis_session` cookie. |
| **Agent identity** | Ed25519 keypairs minted server-side. The private seed is wrapped with AES-256-GCM and never leaves the encrypted envelope. |
| **Request proof** | RFC 9421 HTTP signatures over method, path, query, authority and body digest, replay-protected by a Redis nonce. |
| **Passports** | Short-lived `agent-passport+jwt` carrying `kid`, `typ`, scopes and spend ceilings. |
| **Orchestration** | A LangGraph state machine with durable Postgres checkpoints and a strict human-in-the-loop pause. |
| **Sandboxed tools** | Code runs in an E2B Firecracker microVM with a hard timeout. |
| **Treasury** | A single-transaction ledger: the balance is authorised and debited atomically, never in two steps. |
| **Audit** | Append-only rows, a SHA-256 hash chain and a Postgres trigger that rejects `UPDATE` and `DELETE`. |
| **Observability** | An approval desk with the pending debit, the treasury wallet and the audit ledger, updated from a server-sent event feed. |

---

#### Architecture

```
                       ┌──────────────────────────────┐
   Browser  ──────────►│  Next.js 15 (BFF)            │
   (passkey, cookie)   │  • route handlers proxy      │
                       │  • HttpOnly cookie stays     │
                       │    on the web origin         │
                       │  • SSE passthrough for the   │
                       │    workflow stream            │
                       └──────────────┬───────────────┘
                                      │  cookie + Origin + traceparent
                                      ▼
                       ┌──────────────────────────────┐
                       │  FastAPI                     │
                       │  ┌────────────────────────┐  │
                       │  │ WebAuthn sessions       │  │
                       │  │ ed25519 passports       │  │
                       │  │ RFC 9421 gateway        │  │
                       │  │ LangGraph orchestration  │  │
                       │  │ Treasury service        │  │
                       │  └────────────────────────┘  │
                       └───┬──────────────────────┬───┘
                           │                      │
              ┌────────────▼────────┐  ┌──────────▼──────────┐
              │ PostgreSQL 16       │  │ Redis 7             │
              │ • users, agents     │  │ • sessions          │
              │ • policies          │  │ • replay nonces     │
              │ • audit_logs        │  │ • idempotency keys  │
              │ • workflow_sessions │  │ • rate limits       │
              │ • checkpoints       │  └─────────────────────┘
              └─────────────────────┘
                          │
              ┌───────────▼───────────┐
              │ E2B Firecracker       │
              │ microVM sandbox       │
              │ (per-execution cost)  │
              └───────────────────────┘
```

**The browser never talks to FastAPI directly.** Every API call goes through a
Next.js route handler that forwards the session cookie, the `Origin` header
(for CSRF) and the trace headers. The cookie therefore never leaves the web
origin, and the FastAPI port can stay bound to loopback.

##### Request path for a tool call

1. The owner starts a workflow → `POST /api/v1/workflows/start`.
2. The graph runs the agent node, which emits a tool call.
3. If the agent requires human approval, the graph **interrupts** at
   `hitl_node`. The tool has not run and the wallet has not been touched.
4. The dashboard shows the pending approval with its risk level.
5. The owner approves → `POST /api/v1/workflows/{thread_id}/resume`, or
   rejects it.
6. The graph continues. The E2B tool **debits the wallet first**, then runs the
   sandbox, then returns the output to the agent.
7. Every step is appended to the audit ledger.

---

#### The identity flow (ed25519)

##### 1. Minting

`POST /api/v1/agents` generates an ed25519 keypair on the server.

```
seed (32 random bytes)
  └─► Ed25519 keypair
        ├─► public_key (32 bytes)  ──► stored in the clear, plus its JWK
        └─► private_key
              └─► AES-256-GCM(KEK, nonce, aad = agent_id || key_id)
                    └─► ciphertext + nonce ──► stored (private_key_ciphertext)
```

* The KEK comes from `AEGIS_AGENT_KEY_WRAP_KEY` (base64, 32 bytes).
* The AAD binds the ciphertext to one agent and one key id, so a wrapped seed
  cannot be replayed onto a different row.
* The nonce is 12 bytes and is never reused for the same key.
* `GET /api/v1/agents` never returns the ciphertext or the nonce.

##### 2. Issuing a passport

`POST /api/v1/agents/{id}/passport` unwraps the seed (KEK → plaintext seed →
Ed25519 key), signs an `agent-passport+jwt` and re-wraps nothing: the plaintext
seed lives in memory only for the duration of the call.

| Claim | Meaning |
|---|---|
| `typ` | Always `agent-passport+jwt`. |
| `kid` | The key id, so a verifier can pick the right public key. |
| `sub` | The agent id. |
| `scopes` | The granted scopes, e.g. `treasury:debit`, `tools:e2b:execute`. |
| `spend_limits` | The per-transaction, daily and monthly ceilings in minor units. |
| `exp` | 300 seconds. |

##### 3. Signing a request

The gateway (`app/core/security/http_signature.py`) verifies an RFC 9421
signature:

* the covered components are `@method`, `@path`, `@query`, `@authority` and the
  body digest (`sha-256=:base64:`);
* the signature key id must match the passport `kid`;
* the nonce is recorded in Redis and replayed requests are rejected;
* the agent must be `active`, its passport unexpired, and it must hold the
  scope the route requires.

A request without a valid passport **and** a valid signature never reaches a
tool.

---

#### The atomic ledger

The treasury lives in `app/services/treasury.py` and the schema lives in the
`agents` and `audit_logs` tables. The guarantee is simple:

> **The balance moves and the ledger row is written in the same transaction, or
> neither happens.**

##### `authorize_and_deduct`

```python
async with session.begin():
    # 1. lock the wallet row (SELECT ... FOR UPDATE)
    # 2. check the per-transaction ceiling
    # 3. check the daily ceiling against the running total
    # 4. check the monthly ceiling against the running total
    # 5. check the balance
    # 6. UPDATE agents SET budget_balance_minor = ..., budget_spent_* = ...
    # 7. INSERT INTO audit_logs (...)   -- prev_hash, entry_hash
```

* Two concurrent debits against the same wallet **cannot** both succeed: the
  second one waits for the row lock, then sees the new balance. This is
  covered by `test_concurrent_debits_cannot_overdraw`.
* A refused debit writes **no** ledger row and leaves the balance untouched.
* A ceiling of `0` means *unlimited*, in the service and in the database
  constraint alike.
* `audit_logs` carries a `balance_before_minor` / `balance_after_minor` pair so
  the balance can be recomputed from the ledger alone.

##### The hash chain

Every row stores `prev_hash` (the previous row's `entry_hash`) and its own
`entry_hash`, a SHA-256 over the canonical payload plus `prev_hash`. The
database additionally rejects `UPDATE` and `DELETE` on `audit_logs` with a
trigger, so the chain cannot be rewritten after the fact. The only way to add
a row is through the service that made the decision.

---

#### Human-in-the-loop

When an agent is created with `requires_hitl=true`, the graph refuses to run
the tool until a human answers. The mechanism is a LangGraph `interrupt()`:

```
agent_node ──► hitl_node ──► (interrupt) ──► await Command(resume={...})
```

* While the interrupt is pending, the workflow status is `paused` and the
  stream emits an `interrupt` event carrying the action, the parameters, the
  risk level and the suggested action.
* `POST /api/v1/workflows/{thread_id}/resume` hands the decision back to the
  graph as `Command(resume={"approved": ..., ...})`. The node that asked the
  question is the one that reads the answer.
* Rejecting the approval is a first-class answer, not an error: the agent is
  told it was refused and the wallet is never charged.

##### Sandbox execution

The E2B tool binds the session and the **paying agent** in a `ContextVar`
before the sandbox is created. The model cannot redirect a debit: the tool's
argument schema has no `agent_id` field, so there is nothing to tamper with.

```
authorize_and_deduct(agent_id=<bound by orchestration>, amount=500)
create sandbox ──► run_code ──► kill
```

The treasury commits the debit **before** execution, and a failed sandbox does
not refund it. A debit that cannot commit charges nothing.

---

#### Quickstart

##### Prerequisites

| Tool | Version |
|---|---|
| Python | 3.13+ (3.15 also works) |
| Node.js | 20+ |
| Docker | any recent version |
| `uv` | recommended, but `pip` works too |

##### 1. Infrastructure

```bash
docker compose up -d
docker compose ps
```

This starts **PostgreSQL 16** on `127.0.0.1:5433` and **Redis 7** on
`127.0.0.1:6379`. Both bind to loopback only.

##### 2. API

```bash
cd api

# with uv
uv sync
cp .env.example .env          # Windows: copy .env.example .env

# or with a plain virtualenv
python -m venv .venv
.venv\Scripts\activate        # Windows
pip install -e .              # runtime dependencies
pip install --group dev       # pytest, mypy, ruff, httpx (pip >= 25.1)

# generate the two secrets the API needs
python -c "import base64,os,secrets; print('AEGIS_SECRET_KEY=' + secrets.token_urlsafe(48)); print('AEGIS_AGENT_KEY_WRAP_KEY=' + base64.b64encode(os.urandom(32)).decode())"

# paste those two lines into api/.env, then:
python -m alembic upgrade head
python -m app.server --port 8000
```

> **Windows note:** run the API with `python -m app.server`, not
> `uvicorn app.main:app`. Psycopg3's async connection pool cannot use
> Windows' default `ProactorEventLoop`; `app/server.py` selects a
> `SelectorEventLoop` before the loop is created. On Linux and macOS plain
> `uvicorn app.main:app --port 8000` is fine.

Check it:

```bash
curl http://127.0.0.1:8000/readyz
# {"status":"ok","environment":"local","database":"up","redis":"up",...}
```

##### 3. Web

```bash
cd web
npm install
npm run dev
```

Open <http://localhost:3000>, register a passkey and land on the dashboard.

| Service | URL |
|---|---|
| Dashboard | <http://localhost:3000/dashboard> |
| API docs | <http://127.0.0.1:8000/docs> |
| API readiness | <http://127.0.0.1:8000/readyz> |
| PostgreSQL | `127.0.0.1:5433` (`aegis` / `aegis_local_dev`) |
| Redis | `127.0.0.1:6379` |

##### 4. (Optional) Enable the real sandbox

The E2B sandbox needs an API key. Without it the workflow still runs and the
treasury still debits — the tool reports that it could not authenticate and the
agent sees the failure.

```bash
export E2B_API_KEY=e2b_...          # Linux/macOS
set E2B_API_KEY=e2b_...             # Windows PowerShell
```

---

#### Running the end-to-end demo

`api/scripts/simulate_agent_workflow.py` walks the whole happy path without a
browser:

1. opens an owner session (Redis-backed cookie);
2. mints an agent passport (ed25519 keypair, wrapped at rest);
3. issues a short-lived `agent-passport+jwt`;
4. funds the agent's treasury wallet;
5. starts a LangGraph workflow;
6. follows the server-sent-event feed and detects the human-in-the-loop pause;
7. approves the interrupt and resumes the graph;
8. waits for the E2B sandbox to run and the treasury to be debited;
9. prints the final ledger balances, the sandbox stdout and the ledger rows.

```bash
# the API must be running
cd api
python scripts/simulate_agent_workflow.py
```

Useful flags:

```bash
python scripts/simulate_agent_workflow.py --reject          # reject the approval
python scripts/simulate_agent_workflow.py --cookie "$TOKEN"  # reuse an existing session
python scripts/simulate_agent_workflow.py --api http://127.0.0.1:8000
python scripts/simulate_agent_workflow.py --credit-minor 50000
python scripts/simulate_agent_workflow.py --code "print(2 ** 10)"
```

Expected output (abridged):

```
==========================================================================
5. Start the LangGraph workflow
==========================================================================
   thread id                   thread_...
   status                      paused
   human approval required     True
   -> state  step=initialized   status=running
   -> state  step=tool_called   status=paused
   -> interrupt  hitl
   OK  paused at the human-in-the-loop node (cost 500 minor units)
...
==========================================================================
9. Final treasury ledger
==========================================================================
   balance before              100.00 USD (10000 minor)
   balance after                95.00 USD (9500 minor)
   total spent (daily)          5.00 USD (500 minor)
```

If `E2B_API_KEY` is not set the script says so explicitly and still shows the
debit: the treasury wrote the charge before it called the sandbox.

With `--reject` the approval is refused instead: the tool never runs, the
wallet is **not** charged and the script exits `0`, because a rejection is the
intended outcome of that run.

---

#### Tests and quality gates

```bash
cd api

# unit + integration suite (71 tests)
python -m pytest tests/ -q

# lint
python -m ruff check app/ tests/ scripts/

# strict type checking
python -m mypy app/
python -m mypy tests/

# everything in one go
python -m pytest tests/ -q && python -m ruff check app/ tests/ scripts/ && python -m mypy app/ tests/
```

```bash
cd web

# type check
npx tsc --noEmit

# lint
npm run lint

# production build
npm run build
```

The Python suite talks to the **real** Postgres and Redis, but every test runs
inside a transaction that is rolled back, so no test data survives a run. Redis
uses database 15 and is flushed around each test.

---

#### API surface

All routes are under `/api/v1` and require an owner session cookie unless
noted. Unsafe methods additionally require a trusted `Origin` header.

##### Identity

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/auth/register/options` | Begin passkey registration |
| `POST` | `/auth/register/verify` | Finish registration, open a session |
| `POST` | `/auth/login/options` | Begin passkey login |
| `POST` | `/auth/login/verify` | Finish login, open a session |
| `POST` | `/auth/logout` | Revoke the session |
| `GET` | `/auth/me` | Current owner and passkey count |

##### Agents and wallets

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/agents` | Mint an agent and its ed25519 passport |
| `GET` | `/agents` | List the caller's agents |
| `GET` | `/agents/{id}` | Read one agent |
| `POST` | `/agents/{id}/passport` | Issue a fresh `agent-passport+jwt` |
| `GET` | `/agents/{id}/public-key` | Verification material for offline checks |
| `POST` | `/agents/{id}/revoke` | Revoke an agent passport (idempotent) |
| `GET` | `/agents/{id}/wallet` | Read the treasury wallet |
| `POST` | `/agents/{id}/wallet/credit` | Top up the wallet |

##### Orchestration

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/workflows/start` | Start a workflow execution |
| `GET` | `/workflows` | List the caller's threads, newest first |
| `GET` | `/workflows/{thread_id}/state` | Current state of one thread |
| `GET` | `/workflows/{thread_id}/stream` | Server-sent events for one thread |
| `POST` | `/workflows/{thread_id}/resume` | Deliver the human decision |
| `POST` | `/workflows/{thread_id}/cancel` | Cancel a running workflow |

The SSE contract is:

| Event | Payload |
|---|---|
| `state` | The full `WorkflowStateResponse` for one transition. |
| `interrupt` | The pending human-approval payload. |
| `done` | `{"status": ..., "paused": bool}` — the terminal marker. |
| `error` | `{"error": "..."}` — the stream could not be produced. |

##### Gateway, audit and probes

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/gateway/whoami` | Identity behind a signed request (passport required) |
| `POST` | `/gateway/echo` | Signed echo with a body-digest check (passport required) |
| `GET` | `/audit-logs` | Read-only view over the ledger, newest first |
| `GET` | `/meta` | Build and environment info |
| `GET` | `/healthz` | Liveness probe |
| `GET` | `/readyz` | Readiness probe (Postgres + Redis) |

---

#### Data model

| Table | Purpose |
|---|---|
| `users` | Human principals, WebAuthn handles, status |
| `webauthn_credentials` | Passkey public keys, signature counters |
| `agents` | Ed25519 passports, scopes, spend ceilings, wallet counters |
| `policies` | Versioned authorization rules |
| `audit_logs` | Append-only intercepts, debits and refunds, hash-chained |
| `workflow_sessions` | Thread index: owner, agent, status, current step |
| `checkpoints` / `checkpoint_writes` / `checkpoint_blobs` | LangGraph durable state |

`workflow_sessions` is the authoritative index for thread ownership. The
checkpoint tables hold msgpack blobs and cannot answer ownership questions, so
every thread lookup is scoped through the index. A thread that belongs to
another owner is reported as **404**, not 403, so the API never confirms that
somebody else's thread id exists.

---

#### Configuration

All settings live in `api/.env` and are prefixed with `AEGIS_`.

| Variable | Default | Notes |
|---|---|---|
| `AEGIS_APP_ENV` | `local` | `local` / `test` / `staging` / `production` |
| `AEGIS_DATABASE_URL` | `postgresql+asyncpg://aegis:aegis_local_dev@127.0.0.1:5433/aegispass` | |
| `AEGIS_REDIS_URL` | `redis://127.0.0.1:6379/0` | |
| `AEGIS_SECRET_KEY` | — | Session signing secret. Required outside `local`. |
| `AEGIS_AGENT_KEY_WRAP_KEY` | — | Base64 32-byte KEK for the private seeds. Required outside `local`. |
| `AEGIS_CORS_ORIGINS` | `http://localhost:3000` | Comma-separated. |
| `E2B_API_KEY` | — | E2B sandbox key. Without it the tool reports the failure. |
| `E2B_SANDBOX_COST_MINOR` | `500` | Price of one sandbox execution. |
| `E2B_SANDBOX_TIMEOUT_SECONDS` | `30` | Hard execution timeout. |

The config fails closed: booting in `production` without a real secret or a
wrap key raises immediately.

---

#### Design rules

These hold everywhere in the codebase and are enforced by the test suite:

- **Money is integers.** Every amount is `*_minor` with an ISO-4217 currency.
  No `float`, no implicit rounding.
- **Identity is asymmetric.** Agents hold ed25519 passports; only the public
  key is readable, and the private seed is only ever seen in an unwrapped
  buffer inside the process that signs.
- **The debit is bound to the payer.** The tool cannot be pointed at another
  agent: the paying id comes from trusted workflow state, not from the model's
  arguments.
- **Audit is append-only.** `audit_logs` has no update path, carries a
  SHA-256 hash chain and is protected by a Postgres trigger.
- **Config fails closed.** Production refuses to boot with a development
  secret or a debug flag.
- **Validation is strict.** Pydantic models use `extra="forbid"` and
  `strict=True`; unknown fields and lossy coercions are rejected.
- **Ownership is enforced server-side.** Every thread and agent lookup is
  scoped to the caller.

---

#### Phases

- [x] Phase 1 — Scaffolding, Postgres/Redis, core models
- [x] Phase 2 — Agent Passport (WebAuthn + ed25519 + RFC 9421 middleware)
- [x] Phase 3 — LangGraph orchestration & Postgres checkpoints
- [x] Phase 4 — E2B sandboxed tools & atomic treasury ledger
- [x] Phase 5 — System integration, observability dashboard & end-to-end demo
### Aegis_pass
