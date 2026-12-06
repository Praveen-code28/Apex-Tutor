# Architecture

Apex Tutor is a single-tenant demo of a stateful tutor. The interesting part is
not the chat box; it is the loop that turns a conversation into measured,
inspectable learning evidence.

```
┌────────────────────────────── Next.js 15 ──────────────────────────────┐
│ Landing /studio/[id] /receipts/[id]                                    │
│  ChatPanel ── POST SSE ──┐   CurriculumGraph   MasteryPanel   Receipt  │
└──────────────────────────┼─────────────────────────────────────────────┘
                           │ fetch /api/v1
┌──────────────────────────▼─────────────────────────────────────────────┐
│ FastAPI                                                                │
│  sessions.py  ── SSE adapter ──► LangGraph                             │
│  receipts.py  ── chain verification                                    │
│  voice.py     ── Sarvam STT/TTS                                        │
└──────────┬───────────────────────────────────────────────┬─────────────┘
           │ asyncpg (search_path=public,extensions)       │ httpx
┌──────────▼──────────────────────────────┐   ┌────────────▼─────────────┐
│ Postgres 16 + pgvector                  │   │ Gemini / Groq / Ollama   │
│  curriculum, state, turns, receipts     │   │ Sarvam (voice, optional) │
│  SQL functions own every atomic write   │   └──────────────────────────┘
└─────────────────────────────────────────┘
```

## Why a graph, not a chain

`LearnerSessionState` is a `TypedDict` carried through LangGraph nodes. It
holds the working set for one turn — concept, history, retrieved chunks,
draft, critique, analytics. Durable conversation history is **not** stored in
the checkpointer; it lives in `session_turns`, so a restart never loses a
learner's transcript.

```
START
  └─ triage ──┬─ tutor ────────┐
              ├─ socratic ─────┤
              │                └─ critic ──┬─ END
              │                            └─ socratic (revision, max 2)
              ├─ diagnostic ── END
              ├─ assessment ── analytics ── END
              └─ motivation ── END
```

Intent routing is deterministic (`route_intent`), so tests can exercise each
branch without a live model. The critic is the only node allowed to release
text: `events.stream_tokens` is called only after `route_after_critic`
returns `end`. This is the **pre-stream guardrail** that prevents an answer
from appearing in the browser and then being retracted.

## State model

| Concern | Where | Notes |
| --- | --- | --- |
| Transcript | `session_turns` | Append-only, `seq` assigned under an advisory lock |
| Knowledge | `learner_concept_state.p_known` | RT-BKT posterior per learner × concept |
| Memory | `stability`, `difficulty`, `fsrs_due` | FSRS-6 via `py-fsrs` (`fsrs` package) |
| Calibration | `brier_last`, learner `brier_score` | Brier error against the learner's confidence |
| Mastery | `composite_mastery` | Weighted blend of knowledge, recall, transfer, teach-back |
| Proof | `receipts` | Per-learner SHA-256 chain |

### RT-BKT update

`services/bkt.py` implements a Bayesian Knowledge Tracing update with
slip/guess and a per-concept prior (seeded from difficulty). Scores are
converted to a binary correctness signal with a softened boundary, then the
posterior is blended into `composite_mastery` alongside FSRS retrievability,
transfer and teach-back scores. Hake gain is computed from the before/after
mastery pair so improvement is visible even when the absolute prior is high.

### FSRS-6 scheduling

`services/fsrs_service.py` maps the rubric score to an FSRS rating
(`Again` / `Hard` / `Good` / `Easy`) and schedules the next review with the
21-weight FSRS-6 defaults. `enable_fuzzing=False` keeps demos deterministic.
The due date, stability, difficulty, state and lapse flag are returned in the
`analytics` SSE event and persisted by `apply_learning_review`.

## Atomic writers (PL/pgSQL)

All multi-row invariants are enforced in the database, not in Python:

| Function | Guarantee |
| --- | --- |
| `append_session_turn` | `pg_advisory_xact_lock('turn:<session>')` + `seq = max+1` |
| `apply_learning_review` | Locks the `(learner, concept)` state row, writes `review_events`, updates state in one transaction |
| `append_learning_receipt` | Per-learner lock, `seq = max+1`, `prev_hash` from the prior receipt |
| `verify_receipt_chain` | Recomputes every digest in order and checks linkage |
| `match_curriculum_chunks` | pgvector cosine similarity inside the concept scope |
| `concept_prerequisites` | Recursive prerequisite walk for the graph and diagnostics |

Receipt digest:

```
sha256(canonical_json + "|" + coalesce(prev_hash, "genesis") + "|" + seq)
```

`canonical_json` is built in Python from a stable payload (no floats with
platform-dependent formatting), stored verbatim, and re-hashed by the verify
endpoint. Changing any byte of an earlier receipt invalidates every later
digest in that learner's chain.

## Retrieval

`RAGService.retrieve` embeds the learner query (Gemini or Ollama
`nomic-embed-text`, 768 dims) and calls `match_curriculum_chunks`. If the
provider fails it degrades to full-text search (`tsv` + `plainto_tsquery`) and
reports `retrieval:embeddings` in the `done` event. If no chunks are embedded
at all, it returns concept-scoped chunks ordered by creation so the tutor still
has grounded material.

`scripts/ingest_curriculum.py` fills NULL embeddings in batches. It is
idempotent (`where embedding is null`) and supports `--all`, `--limit`,
`--dry-run`, and `--batch-size`.

`data/ingest_ncert_rag.py` loads the full NCERT dataset into the same table.
Each `(subject, grade, topic)` group becomes one concept whose metadata has
`rag_only = true`, and the group's explanations plus deduplicated Q&A pairs
are packed into 500–1000 token chunks. Concept slugs and chunk UUIDs are
derived deterministically from the source keys, so a rerun updates existing
rows through `on conflict` rather than duplicating them. The repository hides
`rag_only` concepts from concept listing and the studio graph, keeping the
curated 10-concept demo surface intact while retrieval still reaches the full
corpus.

## English-only policy

Language is a server constant, not a request field. `DEFAULT_LANGUAGE = "en-US"`
lives in `app/schemas.py`; the session API ignores any client-supplied locale,
`learners`/`learning_sessions` enforce `language = 'en-US'` with a check
constraint, and Sarvam STT/TTS requests always send `en-US`. System prompts in
`app/agents/prompts.py` contain no language placeholder, so an agent cannot be
switched into a non-English language or code-mixed register. The teach-back
assessment casts the learner as a teacher explaining the idea to a **Novice
AI** peer.

## Provider ladder

```
chat:   Ollama PRIMARY_LOCAL_MODEL → deterministic offline reply (dev only)
critic: Ollama OLLAMA_CRITIC_MODEL (or primary) → heuristic leak detector
embed:  Ollama nomic-embed-text → dev hash vectors (degraded, dev only)
```

`LLMClient.generate`, `judge_leakage`, and `embed` keep the Ollama path
explicit; there are no cloud LLM providers or API-key branches. Failures are
collected in `degraded` and surfaced in the SSE `done` event and the studio
banner.

## Security and honesty boundaries

- No secrets are stored in the repo; `.env` is gitignored and `.env.example`
  contains empty placeholders only.
- CORS is an explicit allowlist; credentials are disabled.
- Voice uploads are capped at 12 MB and must be audio/video MIME types.
- The math tool rejects interpreter syntax (`;`, `__`, `import`, etc.) before
  calling SymPy.
- The receipt explicitly says **not a credential**: it proves integrity of a
  tutoring record, not identity or unaided ability.
