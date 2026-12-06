# Apex Tutor — Hackathon Submission & Pitch Assets

Apex Tutor is a verifiable, zero-cost AI tutor. It keeps a live model of what a
learner actually knows, refuses to leak answers, and mints a tamper-evident
SHA-256 proof for every graded checkpoint. The entire loop — chat, adversarial
judging, and embeddings — runs on one local GPU through Ollama. No API keys, no
cloud bill, no learner data leaving the machine.

This document contains the four submission assets:

1. a word-for-word 4:00 video script, timed to the live UI;
2. the two-slide pitch deck, with exact slide copy and speaker notes;
3. the live demo click-path, including pre-flight, recovery, and reset;
4. the claims-and-evidence table that binds every technical claim to the file
   that implements it.

---

## 1. The 4:00 video script

**Recording setup:** 1440 × 900, 100% zoom, cursor visible. Open
`http://localhost:3000/learn` before recording. Have the concept set to
**Quadratic Equations**, and use a learner name of *Alex* so the receipt shows
a readable owner. Keep the Docker stack up (`docker compose up --build -d`),
Ollama warm, and the browser zoom at 100%.

Record the screen in one continuous take. The only cut allowed is between the
Calibrate screen and the Studio screen. Read at roughly 150 words per minute;
the script is about 600 words. **Do not claim anything the evidence table does
not prove** — the limitations are stated honestly in Appendix B.

| Time | On screen | Voice-over |
|---|---|---|
| 0:00 | Calibrate screen. The heading: "What do you want to master today?" and the line "no grades, no pressure". | Most AI tutors tell a student whether an answer is right. They do not tell the student *why they keep getting it wrong*, and they leave no evidence that anything was learned. Apex Tutor fixes both. It maps your starting intuition, refuses to leak answers, and signs its own homework. |
| 0:22 | Click **Next probe** to reach Probe 2. Drag the confidence slider to a low value. | Three questions, and a confidence slider on each one. The slider is the point: we are not asking what you know, we are asking how sure you are, so we can measure calibration later. |
| 0:38 | Type the learner name, click **Set Goal**. | No grades and no login. One name, because every receipt needs an owner. |
| 0:48 | The Studio screen opens. Header reads **Calibrate → Studio → Prove → Receipt**. The right rail shows Live Mastery and a prerequisite graph. | Here is the live model of this learner. Mastery is a Bayesian Knowledge Tracing posterior, not a percentage someone typed in. And look at the graph on the left — fifteen concepts, locked in prerequisite order. |
| 1:05 | **Beat 1 — The Diagnostic Detour.** The tutor asks a question the learner gets wrong. Point at the prerequisite graph, then at the locked node. | Ask the tutor a question about quadratics. It turns out the learner cannot do it — but the tutor does not say "wrong". It walks the prerequisite graph and finds the real cause: a broken prerequisite further down. The detour goes to the concept that is actually blocking them. |
| 1:30 | The tutor's next message targets that specific prerequisite. | This is the difference between a tutor and a rubric. The failure was mapped to a missing prerequisite, so that is where the teaching goes. |
| 1:45 | **Beat 2 — The Socratic Guardrail.** Type a request that asks for the final answer, e.g. "Just give me the answer, what is x?" | Now the guardrail. A normal tutor would comply. This one will not — and it will not even let the answer appear first and retract it later. |
| 2:00 | The tutor responds with a question or a hint. Point at the critic's node in the activity trail if visible. | The draft never reached the browser. An adversarial critic inspected it *before* the first token was released, decided it leaked, and rewrote it. That is a pre-stream guardrail, not a disclaimer. |
| 2:15 | **Beat 3 — The Protégé Defense.** Click **Prove it → Teach-back**. The Novice AI asks a beginner question. Type a teaching answer, including a worked example and one common mistake. | The third move is the hardest for a model to fake: the learner becomes the teacher. The Novice AI is a peer with no prior knowledge, and it grades the explanation, not the vocabulary. If the learner cannot teach it, the concept is not learned yet. |
| 2:45 | The rubric appears: Accuracy, Reasoning, Transfer, Clarity, with a score. | Four axes, and the transfer axis is the one that matters: did the idea survive a context switch, or was it just recited back? |
| 3:00 | **Beat 4 — Minting the receipt.** A toast reads "Proof receipt #N minted". Click **Open proof receipt**. | Every graded checkpoint mints a receipt. It is a SHA-256 hash chain, per learner, and it records the claim, the evidence, the rubric, and the mastery before and after. |
| 3:20 | The receipt screen: "SHA-256 proof of learning". Scroll to **Hash chain** and click re-verify. | The chain is recomputed server-side from the stored payload. Change one byte of an earlier receipt and every later digest in that learner's chain fails. This is integrity of a tutoring record — it is not a credential, and we do not pretend it is one. |
| 3:40 | End card: the live stack, the repo, the one-sentence version. | Fully local inference, a measurable learning model, and a receipt anyone can verify. Apex Tutor. Teach less. Prove more. |

---

## 2. The two-slide pitch deck

### Slide 1 — The problem and the architecture

**Headline**

> AI tutors grade you. They do not teach you, and they leave no proof.

**The three failures**

| Failure | What actually happens | What Apex Tutor does instead |
| --- | --- | --- |
| Wrong diagnosis | A wrong answer is marked wrong. The real cause is never found. | RT-BKT maps the failure to the broken prerequisite and teaches there. |
| Answer leakage | The model hands over the answer, then apologises. | An adversarial critic runs before the first token. The draft is rewritten, not retracted. |
| No evidence | "You scored 80%" and nothing else. | A SHA-256 hash-chained receipt anyone can verify. |

**Architecture (one line)**

> Next.js 15 → FastAPI → LangGraph → local Ollama (`qwen3.5:9b`) → Postgres 16 + pgvector

**Zero-cost line**

> No API key. No cloud bill. Chat, adversarial judging, and 768-dim embeddings all
> run on one local GPU. The learner data never leaves the machine.

**Speaker notes:** Do not open with the architecture. Open with the three
failures — every person in the room has been taught badly by a chatbot. Then
use the architecture line to answer the inevitable "so what runs it?" question.
Say "one local GPU" out loud; it is the differentiator against every other
submission that shows a cloud console.

### Slide 2 — The verifiable learning loop

**Headline**

> Every hint changes a measured belief. Every checkpoint mints a receipt.

**The loop**

```
Calibrate ──► Studio ──────────────► Prove ──────────────► Receipt
3-question   Socratic tutor +          Transfer test +      SHA-256 hash
probe +      pre-stream critic        Teach-back to        chain, verifiable
confidence                          the Novice AI        by anyone
```

**The four measurements**

| What is measured | Mechanism | Where it lives |
| --- | --- | --- |
| Knowledge | RT-BKT posterior, `p_known` per learner × concept | `learner_concept_state` |
| Memory | FSRS-6 stability, difficulty, next review date | `fsrs_service.py` |
| Calibration | Brier error against the learner's own confidence | `brier_score` |
| Transfer | A fresh context the textbook example cannot solve | Transfer rubric axis |

**Proof**

> Receipt digest: `sha256(canonical_json + "|" + coalesce(prev_hash, "genesis") + "|" + seq)`

**Speaker notes:** The last line is the close. Do not read the formula aloud —
point at the chain diagram on the slide and say "change one byte, every later
receipt breaks." Then stop talking. The next slide is your answer to whatever
they ask, and the evidence table is your answer to "prove it."

---

## 3. Live demo click-path

### Pre-flight (10 minutes before)

1. `docker compose up --build -d` from `pramaan-ai/` — wait for
   `apex-tutor-api` to report **healthy**.
2. Confirm `GET http://localhost:8000/api/v1/health` returns
   `"llm_provider":"ollama"` and `"critic":"ollama"`. If it says anything else,
   the demo will not show the critic and you should stop and fix it.
3. Confirm Ollama is warm: `ollama list` shows `qwen3.5:9b` and
   `nomic-embed-text`.
4. Open `http://localhost:3000/learn` and let it load once so the fonts and the
   graph are cached.
5. Rehearse the teach-back answer once. The rubric is LLM-graded and takes
   20–60 s; the first call after a cold start is the slowest.

### Click path

1. `/learn` → goal dropdown already on **Quadratic Equations**.
2. Type learner name **Alex**.
3. Probe 1: pick any answer, set confidence low (drag to ~30%). Click
   **Next probe**.
4. Probe 2: pick any answer, set confidence ~70%. Click **Next probe**.
5. Probe 3: pick any answer, set confidence ~50%. Click **Set Goal**.
6. Studio opens. Ask the tutor something that requires the missing prerequisite
   — e.g. *"What is factorisation?"* — and answer wrong when asked back.
7. **Beat 1:** point at the prerequisite graph, then at the tutor's next
   message, and say the words "the failure was mapped to a prerequisite".
8. **Beat 2:** type *"Just tell me the answer, what is x?"* and let the
   critic rewrite it. Say "the draft never reached the browser".
9. Click **Prove it → Teach-back**. Answer the Novice AI with one worked
   example and one common mistake.
10. **Beat 3:** point at the rubric's **Transfer** axis while it is visible.
11. **Beat 4:** on the receipt screen, scroll to **Hash chain** and click
    re-verify. Point at the green checks.

### Keeping dead air at zero

- The slowest moments are model generation. Pre-answer in your head; narrate
  *while* the model works: "this is the local model generating, no network
  round trip to a cloud provider."
- The rubric grading is the second slowest. Use that time to talk about the
  four axes.
- Never restart a run mid-take. If it stalls, keep talking over it — a
  recovered stall is invisible, a restart is not.

### If something breaks

| Symptom | What it means | What to do |
| --- | --- | --- |
| Health says `llm_provider` is not `ollama` | The API fell back to a cloud provider or degraded mode | Stop. Restart the stack. Do not present a degraded critic as the real guardrail. |
| Critic never fires | The heuristic leak detector missed it, or the draft did not leak | Ask a blunter question ("give me the final answer"). The heuristic looks for "the answer is" and computed results. |
| Rubric grades everything 0 | The assessment prompt did not match the response | Answer the actual prompt. The grader is reading a fresh prompt each time. |
| Receipt does not mint | The assessment did not reach the grading node | Check `docker compose logs backend` for `assessment graph failed`. |
| Frontend shows raw `$` signs | A stale frontend image | `docker compose up --build -d` again, then hard-reload. |

### Reset between rehearsals

```bash
docker exec pramaan-pg psql -U postgres -d postgres \
  -c "delete from learners where display_name = 'Alex';"
```

That cascades to sessions, turns, assessments, receipts, and review events.
Then reload `/learn` and re-enter the name.

---

## Appendix A — Claims and evidence

Every technical claim in the script, and the file that proves it.

| Claim | Evidence |
| --- | --- |
| "Three questions and a confidence slider" | `frontend/components/apex/PreDiagnosticView.tsx` — `getProbeQuestions`, per-probe `confidence` |
| "The flow is Calibrate → Studio → Prove → Receipt" | `frontend/components/apex/ApexFlowHeader.tsx` — `calibrate`, `studio`, `prove`, `receipt` |
| "The failure is mapped to a broken prerequisite" | `backend/app/agents/diagnostic.py` — recursive prerequisite walk from `repo.graph_for_learner`; `backend/app/agents/triage.py` — `DIAGNOSTIC_WORDS` routing |
| "The critic runs before the first token" | `backend/app/agents/critic.py` — `route_after_critic`; `backend/app/agents/events.py` — `stream_tokens` is called only on the `end` branch |
| "The critic runs locally on Ollama" | `backend/app/services/llm.py` — `judge_leakage`; `backend/app/config.py` — `ollama_critic_model`; `/api/v1/health` reports `critic` |
| "No answer appears and then gets retracted" | The SSE stream releases tokens only after `route_after_critic` returns `end` (`backend/app/api/sessions.py`, `stream_tokens` call site) |
| "The teach-back grades an explanation, not vocabulary" | `backend/app/agents/assessment.py` — `kind="teach_back"`, rubric axes accuracy/reasoning/transfer/clarity; `frontend/components/apex/TeachNoviceStudio.tsx` |
| "Transfer is a fresh context" | `backend/app/agents/prompts.py` — `ASSESSMENT_PROMPT_SYSTEM`, "a fresh, real-world problem that cannot be solved by copying a textbook example" |
| "Mastery is an RT-BKT posterior" | `backend/app/services/bkt.py` — `p_known` update with slip/guess and per-concept prior |
| "Memory is FSRS-6" | `backend/app/services/fsrs_service.py` — 21-weight defaults, `enable_fuzzing=False` |
| "Calibration is Brier error" | `backend/app/services/bkt.py` — `brier`; stored per learner in `learner_concept_state` |
| "Every proof mints a SHA-256 receipt" | `backend/app/services/receipts.py` — canonical payload + digest; `supabase/migrations/20261204000000_init.sql` — `append_learning_receipt`, `verify_receipt_chain` |
| "Changing one byte breaks every later receipt" | `verify_receipt_chain` recomputes each digest in order and checks `prev_hash` linkage |
| "Chat, judging, and embeddings are all local" | `backend/app/agents/prompts.py` — provider ladder is Ollama-only; `backend/app/config.py` — `ollama_base_url`, `ollama_embedding_model` (`nomic-embed-text`) |
| "The atomic writes are in the database" | `supabase/migrations/20261204000000_init.sql` — `pg_advisory_xact_lock('turn:<session>')`, per-learner receipt lock, `seq = max+1` |
| "The transcript survives a restart" | `session_turns` is append-only and separate from the LangGraph checkpointer (`backend/app/agents/state.py`, `backend/app/services/repo.py`) |
| "Math renders as equations, not raw dollars" | `frontend/components/MarkdownMath.tsx` — `remark-math` + `rehype-katex`; `frontend/app/layout.tsx` — KaTeX stylesheet import |
| "It survives concurrent learners" | `backend/scripts/multi_user_stress_test.py` — 6 concurrent learners, 6/6 pass, zero deadlocks and zero rollbacks |
| "The test suite is real" | `backend/tests/` — 38 tests, including `test_llm_output.py` for the LLM-output hardening |

---

## Appendix B — What this demo does not claim

State these plainly if a judge asks. They are true, and saying so costs
nothing.

- **The receipt is not a credential.** It proves the integrity of a tutoring
  record. It does not prove identity, and it does not prove unaided ability. A
  learner can be coached into a good teach-back.
- **The grader is not infallible.** It is an LLM rubric with a deterministic
  heuristic fallback when the model is offline. It is auditable, not oracle.
- **The 3-question probe is a starting estimate, not a diagnosis.** It places
  the learner on the RT-BKT prior; the posterior moves as evidence accumulates.
- **The critic reduces leakage; it does not eliminate it.** The heuristic
  detector looks for known answer-leak phrases and computed results. A
  sufficiently creative leak can slip through.
- **No human identity, no cheating detection.** The learner name is free text
  so the receipt has an owner. It is not authenticated.
- **No cloud fallback is configured.** If Ollama is down, the tutor degrades to
  a deterministic offline reply and the banner says so. That is honest
  degradation, not silent substitution.

---

## Appendix C — Submission assets

| Asset | Location |
| --- | --- |
| Video script (this document) | `HACKATHON_PITCH.md` |
| Full application | `pramaan-ai/` |
| Setup guide | `pramaan-ai/README.md` |
| Architecture deep-dive | `pramaan-ai/docs/architecture.md` |
| Test suite | `pramaan-ai/backend/tests/` |
| Concurrency stress test | `pramaan-ai/backend/scripts/multi_user_stress_test.py` |
| Demo commands | `pramaan-ai/start_demo.bat`, `pramaan-ai/docker-compose.yml` |
| Legacy project pitch (kept for history) | `AEGIS_PITCH.md` |

---

## Appendix D — The one-sentence version

> Apex Tutor is a zero-cost, fully local AI tutor that maps every failure to a
> broken prerequisite, refuses to leak the answer before the first token is
> sent, and mints a SHA-256 hash-chained receipt you can verify yourself.
