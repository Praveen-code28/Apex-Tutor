# Apex Tutor

**Teach less. Prove more.**

Apex Tutor is a stateful, English-only NCERT tutor that keeps a live model of
what a learner actually knows. Every hint, diagnostic, and teach-back updates
RT-BKT mastery and FSRS-6 memory, and each graded checkpoint mints a
tamper-evident SHA-256 receipt that anyone can verify.

The product is single-language by design: prompts, grading, receipts, and
voice all run in `en-US`, and clients cannot select another locale. The
teach-back exercise casts the learner as the teacher explaining the idea to a
**Novice AI** peer.

Built for the AegisPass workspace and self-contained in this repository.

---

## What is inside

| Layer | Tech | Responsibility |
| --- | --- | --- |
| Web | Next.js 15 (App Router), React 19, Tailwind 4, React Flow | Studio, SSE chat, prerequisite graph, mastery panel, receipt viewer |
| API | FastAPI, LangGraph, asyncpg | REST + SSE, stateful agent graph, atomic Postgres writes |
| Data | Postgres 16 + pgvector | Curriculum, learners, BKT/FSRS state, turns, receipts |
| LLM | Gemini / Groq / Ollama / deterministic offline | Tutor drafts, grading, embeddings, leak critic |
| Voice | Sarvam AI (optional) | STT (`saaras`) and TTS (`bulbul`) |
| Proof | SHA-256 chain per learner | Tamper-evident proof-of-learning receipts |

### The agent graph

```
START → triage
          ├─ diagnostic  → END
          ├─ tutor       → critic → END
          ├─ socratic ───→ critic → (revise → socratic, max 2)
          ├─ assessment  → analytics → END
          └─ motivation  → END
```

Seven specialised agents (`tutor`, `socratic`, `critic`, `diagnostic`,
`assessment`, `analytics`, `motivation`) plus the triage router. The
adversarial critic runs **before** any answer token is streamed, so a leaking
draft never reaches the browser. Approved text is then emitted as SSE `token`
events.

### The learning loop

1. **Triage** classifies intent and loads learner state + history.
2. **Tutor / Socratic** retrieve curriculum chunks with pgvector and draft a
   Socratic reply (math is checked with SymPy).
3. **Critic** checks for answer leakage (heuristics + optional LLM judge) and
   requests a rewrite before tokens are released.
4. **Assessment → Analytics** grade a transfer task or teach-back, update
   RT-BKT (`p_known`), recompute composite mastery and calibration (Brier),
   and schedule the next review with FSRS-6.
5. **Receipt** commits the assessment, evidence hashes, mastery movement and
   agent trace into a per-learner hash chain.

---

## Quick start

### Option A — Docker Compose (Supabase + api + web)

Prerequisites: Docker Desktop, Ollama on the host, and either the Supabase CLI
or another Postgres 16 + pgvector listening on `127.0.0.1:54322`.

From the repository root, in this order:

```powershell
ollama serve                 # terminal 1 (skip if the tray app already runs it)
supabase start               # terminal 2 (first run: supabase db reset)
docker compose up --build    # terminal 3
# API: http://localhost:8000/docs
# Web: http://localhost:3000
```

Containers reach the host through `host.docker.internal` (Ollama on `11434`,
Postgres on `54322`), which Compose maps with `extra_hosts`. No Supabase key is
needed: the API connects directly to Postgres with `DATABASE_URL`.

Load the recorded-demo telemetry once the API is healthy:

```powershell
docker compose --profile tools run --rm seed-demo
```

This creates Rahul (Class 10), Priya (Class 8) and Meera (Class 9), a 20%→95%
mastery history in `attempt_logs`, matching `learner_concept_state` rows, and
four tamper-evident receipts (Rahul has a two-link chain). Re-run it freely: it
only rebuilds rows for those fixed demo learners.

`start_demo.bat` prints the same checklist during a pitch.

No Supabase CLI? Use the bundled database instead:

```powershell
docker compose --profile local-db up --build
```

Populate semantic embeddings (after the stack is healthy):

```powershell
docker compose --profile tools run --rm ingest
# optional: full NCERT corpus (mounts ./data read-only)
docker compose --profile tools run --rm ncert-ingest
```


If Ollama is not running, everything still works: the API uses a
deterministic offline tutor and hash embeddings, and the UI shows a
"degraded" badge.

### Option B — Local development

**1. Postgres with pgvector**

```powershell
docker run -d --name apex-tutor-pg `
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=postgres `
  -p 54322:5432 pgvector/pgvector:pg16
```

**2. API**

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
copy ..\.env.example .env
uvicorn app.main:app --reload --port 8000
```

The API applies the migration and seeds the demo curriculum on first start
(`AUTO_MIGRATE=true`, `AUTO_SEED=true`).

**3. Embeddings (recommended)**

```powershell
ollama pull nomic-embed-text
.venv\Scripts\python.exe -m scripts.ingest_curriculum
```

Without this step retrieval falls back to Postgres full-text search, and the
UI reports `degraded: retrieval:embeddings`.

**4. Full NCERT corpus (optional)**

`data/ingest_ncert_rag.py` expands retrieval from the 10 demo concepts to the
full NCERT Q&A dataset (`data/raw/Ncert_dataset/NCERT_Dataset.csv`, ~120k
rows → ~30k topics → ~33k chunks):

```powershell
cd ..   # repository root
backend\.venv\Scripts\python.exe data\ingest_ncert_rag.py --dry-run
backend\.venv\Scripts\python.exe data\ingest_ncert_rag.py --limit-topics 100   # smoke
backend\.venv\Scripts\python.exe data\ingest_ncert_rag.py                       # full run
```

- Rows are grouped by `(subject, grade, topic)`; one concept per topic.
- Text is packed into 500–1000 token chunks (conservative estimate, since no
  tokenizer dependency is installed).
- Chunks are embedded through the configured provider (Gemini → Ollama
  `nomic-embed-text`) and upserted into `curriculum_chunks` with deterministic
  UUIDs, so reruns update rows instead of duplicating them.
- Concepts carry `metadata.rag_only = true`, so `/api/v1/concepts`, the
  landing page, and the studio graph keep showing only the curated 10; the
  tutor can still retrieve the NCERT chunks by concept id.
- Filters: `--grade 10`, `--subject Science` (repeatable).
  `--allow-hash-embeddings` is for offline smoke runs only — hash vectors are
  not semantic.

**5. Web**

```powershell
cd frontend
copy .env.example .env.local
npm install
npm run dev
```

Open <http://localhost:3000>.

> Ollama chat model: the default is `qwen3.5:9b`. Pull it with
> `ollama pull qwen3.5:9b`, or set `PRIMARY_LOCAL_MODEL` in `backend/.env` to any
> pulled local model.

---

## Demo walkthrough

1. Open <http://localhost:3000> and start a session (or click **Demo room**,
   seeded session `30000000-0000-4000-8000-000000000001`).
2. Ask a question. Watch the pipeline chips (`triage → tutor → critic`) and
   the "critic cleared the draft before tokens" note.
3. Drag the **confidence** slider before answering — this is what makes the
   Brier calibration honest.
4. In **Prove it**, generate a transfer task or teach-back, answer it, and
   submit. The panel shows score, rubric, mastery before/after, Hake gain,
   Brier error and the next FSRS review.
5. Open the receipt. The verifier recomputes the chain and shows every receipt
   for that learner.

### Verify a receipt by hand

```python
import hashlib, json, urllib.request

base = "http://127.0.0.1:8000/api/v1"
receipt = json.load(urllib.request.urlopen(f"{base}/receipts/<receipt-id>"))

canonical = receipt["canonical"]
previous = receipt["prev_hash"] or "genesis"
digest = hashlib.sha256(
    f"{canonical}|{previous}|{receipt['seq']}".encode("utf-8")
).hexdigest()

assert digest == receipt["sha256"], "receipt was tampered with"
print("verified", receipt["id"], "seq", receipt["seq"])
```

The same check runs at `GET /api/v1/receipts/{id}/verify`, under a per-learner
Postgres advisory lock when a new receipt is appended.

---

## API surface

Base URL: `http://127.0.0.1:8000/api/v1`

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | DB + provider health |
| GET | `/concepts` | Curriculum concepts |
| POST | `/sessions` | Create a learner session |
| GET | `/sessions/{id}` | Session + turns + mastery |
| GET | `/sessions/{id}/graph` | Prerequisite graph with statuses |
| POST | `/sessions/{id}/messages` | SSE tutor stream |
| POST | `/sessions/{id}/assessments` | Create a checkpoint |
| POST | `/sessions/{id}/assessments/{aid}/submit` | Grade + mint receipt |
| GET | `/receipts/{id}` | Receipt payload + canonical form |
| GET | `/receipts/{id}/verify` | Recompute the learner's chain |
| POST | `/voice/stt` | Sarvam speech-to-text |
| POST | `/voice/tts` | Sarvam text-to-speech |

SSE events: `open`, `node`, `token`, `citations`, `critique`, `diagnostic`,
`grading`, `analytics`, `error`, `done`.

Interactive docs: <http://localhost:8000/docs>.

---

## Configuration

Copy `.env.example` to `.env`. Inference is local-only through Ollama; no LLM
API keys are required.

| Variable | Default | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` | Postgres 16 + pgvector; Compose uses `host.docker.internal:54322` |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Local chat + embeddings |
| `PRIMARY_LOCAL_MODEL` | `qwen3.5:9b` | Main tutor/assessment model |
| `OLLAMA_CRITIC_MODEL` | empty | Optional smaller critic model; empty reuses primary |
| `OLLAMA_EMBEDDING_MODEL` | `nomic-embed-text` | 768-dim, matches schema |
| `OLLAMA_THINK` | `false` | Disable reasoning output for thinking models (keeps JSON parseable) |
| `ALLOW_HASH_EMBEDDINGS` | `true` | Dev fallback; set `false` in production |
| `SARVAM_API_KEY` | empty | Voice endpoints return 503 without it |
| `NEXT_PUBLIC_API_BASE_URL` | `http://127.0.0.1:8000/api/v1` | Browser-visible API URL |

Provider path: Ollama → deterministic offline fallback in development. Every
fallback is reported in the `done` event (`degraded: ["llm:offline"]`) and
surfaced in the UI, never hidden.

---

## Repository layout

```
apex-tutor/
├─ backend/
│  ├─ app/
│  │  ├─ agents/          # triage, tutor, socratic, critic, diagnostic,
│  │  │                   # assessment, analytics, motivation, graph
│  │  ├─ api/             # REST + SSE routers
│  │  ├─ services/        # repo, BKT, FSRS, LLM router, RAG, Sarvam, receipts
│  │  ├─ tools/           # SymPy math guard
│  │  ├─ config.py, db.py, schemas.py, main.py
│  ├─ scripts/ingest_curriculum.py
│  ├─ scripts/seed_demo_dashboard.py   # demo learners, attempts, receipts
│  ├─ tests/              # 25 tests
│  └─ pyproject.toml
├─ data/
│  ├─ ingest_ncert_rag.py # NCERT CSV → pgvector (idempotent, RAG-only)
│  └─ raw/Ncert_dataset/  # source CSV (not committed)
├─ frontend/
│  ├─ app/                # landing, studio, receipt routes
│  ├─ components/         # chat, graph, mastery, assessment, voice, receipt
│  └─ lib/                # typed API client, SSE parser, formatting
├─ supabase/
│  ├─ migrations/20261204000000_init.sql
│  ├─ migrations/20261204000001_english_only.sql
│  ├─ migrations/20261204000002_attempt_logs.sql
│  └─ seed.sql            # 10 concepts, 10 edges, 21 curriculum chunks
├─ docker-compose.yml
├─ start_demo.bat         # printed startup order for the live pitch
├─ docs/architecture.md
└─ .env.example
```

---

## Quality checks

```powershell
cd backend
.venv\Scripts\python.exe -m pytest -q
.venv\Scripts\ruff.exe check app scripts

cd ..\frontend
npx tsc --noEmit
npm run build
```

## Demo telemetry

`backend/scripts/seed_demo_dashboard.py` writes the story the pitch needs, not
just a static row:

- Three learners: Rahul (Class 10), Priya (Class 8) and Meera (Class 9).
- 121 practice attempts spread over the last six weeks in `attempt_logs`, with
  mastery climbing from roughly 20% to 72–95% and one deliberate lapse per
  track.
- Matching `learner_concept_state` rows (BKT/FSRS fields, reps, lapses) and
  `review_events`, so the studio graph and mastery panel are populated.
- 11 sessions with seeded welcome turns, five extra grade 8/9 concepts so the
  younger learners have a coherent graph, and four receipts minted through
  `append_learning_receipt` (Rahul's chain has two links).

Run it from the repository root:

```powershell
backend\.venv\Scripts\python.exe backend\scripts\seed_demo_dashboard.py `
  --database-url postgresql://postgres:postgres@127.0.0.1:54322/postgres
```

It replays migrations first, so it is safe to run before the API starts.
`--verify-only` re-checks every receipt chain, and `--skip-embeddings` avoids
the optional Ollama call for the five curated chunks.

In the UI, enter `Rahul (Class 10)` on the landing page and choose Quadratic
Equations: the API reuses the seeded learner, so the studio opens at 95%
mastery with the full graph, attempt history and receipt chain already in place.

## Design notes and limits

- **Durable history, in-memory graph memory.** Turns and mastery live in
  Postgres; LangGraph uses `InMemorySaver` for per-turn working memory. A
  restart does not lose learner data, only transient graph threads.
- **One SQL writer per aggregate.** Turn append, review update, and receipt
  minting are PL/pgSQL functions guarded by advisory locks, so concurrent
  streams cannot duplicate sequence numbers.
- **The receipt is evidence, not a credential.** It proves a specific learner
  answered a specific prompt at a specific time and that the record is
  unmodified. It does not prove identity or unaided ability.
- **Voice is optional.** Without `SARVAM_API_KEY`, the mic and speaker report a
  clear 503 instead of pretending to work.
