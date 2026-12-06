# AegisPass — Hackathon Submission & Pitch Assets

AegisPass is an API gateway and treasury for autonomous agents. A human signs in with a passkey; an agent carries an Ed25519 Agent Passport; every agent call to the gateway is signed; every debit is written before the tool runs; every decision lands in an append-only, hash-chained ledger.

This document contains the three submission assets:

1. a word-for-word 2:00 video script, timed to the live UI;
2. the two-slide pitch deck, with exact slide copy and speaker notes;
3. the live demo click-path, including pre-flight, recovery, and reset.

Key technical claims are tied to the file that implements them in the evidence table at the end. The honest limitations are stated there too. Do not claim more than the table proves.

---

## 1. The 2:00 video script

**Recording setup:** 1440 × 900, 100% zoom, cursor visible. Pre-enrol the passkey, mint `Ledger Clerk`, and top the wallet to `USD 200.00` before recording. Record the dashboard in one continuous take; cut only between the landing page and the desk if needed. Read at about 155 words per minute; the script is about 310 words.

**Current-environment note:** the local host does not have the E2B Python package installed, so the sandbox refuses the run after the debit. That failure is part of the recording because it proves the ordering. On a host with E2B installed, keep the same structure and say “the debit landed before the code ran; here is the output.” Never claim a successful sandbox run you did not capture.

| Time | On screen | Voice-over |
|---|---|---|
| 0:00 | Landing page, hero. Slow push toward “Identity and money for autonomous agents.” | The internet was built for humans: a browser, a password, a card, a click. An autonomous agent has none of those. It has a key, a budget, and a job to do. So how do you let it act without letting it run wild? |
| 0:12 | Landing page, Agent Passport specimen. Highlight `alg EdDSA / Ed25519` and the signature sentence. | AegisPass is the API gateway and treasury for agents. A human signs in with a passkey. Each agent carries an Ed25519 Agent Passport. Every agent call is signed over the method, path, authority, and the query and body digest when present, and a stolen token alone is useless. |
| 0:30 | Cut to the approval desk. Select `Ledger Clerk`, click **Start workflow**. | This is the approval desk. I start a workflow. LangGraph pauses at the human-in-the-loop node before any tool runs. The pending debit arrives here, with the code the agent wants to run and its price. |
| 0:44 | Seal panel. Point at Agent, Tool `e2b_code_executor`, Debit `USD 5.00`, Balance now. Keep the code preview visible. | Ledger Clerk asks to execute in an E2B microVM. Approval debits five dollars from its wallet before the sandbox starts. Nothing has run yet. |
| 0:55 | Click **Approve debit**. Hold on `Settled.` while the wallet changes `USD 200.00` → `USD 195.00`. Scroll the ledger to the new `treasury.deduction` row. | I approve. The treasury locks the wallet row, checks the per-transaction, daily, and monthly ceilings and the balance, then writes the debit and the audit entry in one transaction. Settled. Two hundred dollars becomes one ninety-five, and the row is already in the chain. |
| 1:13 | Sandbox output panel. Highlight “The sandbox refused the run. The debit is already in the ledger.” | The sandbox refuses this run, because the local host has no E2B package. That is the ordering guarantee. The debit was written before execution, and the transaction commits after the tool returns, so the ledger carries the charge even when the tool fails. Deduct first, execute second. |
| 1:32 | Audit ledger. Point at `prev_hash` / `entry_hash` and the line “Append-only. UPDATE and DELETE are rejected by a trigger.” | Every entry after the first carries the previous hash. A Postgres trigger rejects updates and deletes. Audit reads are owner-scoped. The ledger you see is the ledger you get. |
| 1:44 | Click **Start workflow** again. Wait for `Approval required.`, then click **Reject request**. Hold on the rejected seal. | Now I start another run and reject it. No debit. No treasury row. The balance does not move. A refusal is a recorded decision, not a silent failure. |
| 1:56 | Wide shot: rejected seal in front, the settled deduction row still visible above it. Cut to the AegisPass wordmark. | Yes or no, on the record. AegisPass. |

**If you need to trim:** cut the clause “with the code the agent wants to run and its price” at 0:30 and “and the row is already in the chain” at 0:55. Do not cut the sandbox ordering beat; it is the security argument.

---

## 2. The two-slide pitch deck

### Slide 1 — The problem and the architecture

**Eyebrow:** `01 / THE PROBLEM`

**Headline:** The internet has no identity or budget for an agent.

**Subhead:** AegisPass gives every agent a passport, a policy, and a wallet — and gives the human the final say.

**Left column — “What breaks today”**

- **Bearer tokens are copyable.** An agent needs proof of possession, not just a secret in a header.
- **Spend has no receipt.** A model can request work; it cannot be trusted to say what it cost or whether it paid.
- **Execution is a black box.** If the audit trail can be edited, it is not an audit trail.
- **The fix is not another wrapper.** It is identity, policy, money, and execution in one ordered system.

**Right column — architecture (five rows, top to bottom)**

1. **Human principal** — WebAuthn passkey, revocable server-side session. No password to phish.
2. **Control plane** — Next.js 15 App Router, server-side proxy. Agent secrets never enter the browser.
3. **Gateway** — FastAPI verifies `agent-passport+jwt` and an RFC 9421 signature over the exact request. Redis consumes the nonce, so a replay dies at the edge.
4. **Orchestration** — LangGraph `StateGraph` with `PostgresSaver`; the graph pauses at the HITL node before the tool node.
5. **Execution and state** — E2B Firecracker microVM, metered per run; Postgres 16 holds treasury, audit chain, and checkpoints; Redis 7 holds sessions, challenges, and replay guards.

**Bottom strip — the Agent Passport contract**

| Field | Value |
|---|---|
| `typ` | `agent-passport+jwt` |
| `alg` | `EdDSA / Ed25519` |
| `ttl` | `300s` |
| Key handling | Public key on the agent record; private seed wrapped with AES-256-GCM |
| Request proof | Signature over `@method`, `@path`, `@authority`, plus `@query` and `content-digest` when present |
| Replay | Nonce consumed atomically in Redis only after the signature verifies |
| Scopes | Recorded on the passport; per-route scope gating is explicitly roadmap, not a claim |

**Diagram source (if the slide uses Mermaid):**

```mermaid
flowchart LR
  H[Human + passkey] --> W[Next.js control plane]
  W --> G[FastAPI gateway]
  G --> P[Passport + RFC 9421 verification]
  G --> T[Treasury]
  G --> L[LangGraph StateGraph]
  L --> C[(PostgresSaver)]
  L --> E[E2B microVM]
  T --> D[(Postgres 16)]
  P --> R[(Redis 7 nonces)]
```

**Speaker note (20 seconds):** “The passport is the identity. The signature is the proof. The gateway is the enforcement point. LangGraph is the workflow. E2B is the blast radius. Every layer has one job, and the human sits above the expensive one.”

---

### Slide 2 — The atomic ledger

**Eyebrow:** `02 / THE GUARANTEE`

**Headline:** Deduct first. Execute second. Prove both.

**Visual:** a four-step horizontal timeline — `LOCK → CHECK → WRITE → EXECUTE` — with a brace under `CHECK` and `WRITE` labelled **one Postgres transaction; commit after EXECUTE returns**. Place `docs/screenshots/04-settled.png` beside it, cropped to the seal and the `treasury.deduction` row.

**Left column — “Security guarantees”**

- **Serialize.** `SELECT … FOR UPDATE` locks the agent row; concurrent debits queue instead of racing.
- **Authorize under lock.** Per-transaction, daily, and monthly ceilings plus available balance are checked after the lock, not before it.
- **Write atomically.** The balance mutation and the hash-chained audit row commit in the same transaction. A database failure leaves neither.
- **Order the money.** The debit is written under the row lock before `sandbox.run_code`; if the treasury refuses, the sandbox is never created. The transaction commits when the tool returns, so a failed tool still leaves the charge and its audit row.
- **Make history immutable.** A Postgres trigger rejects `UPDATE` and `DELETE`; each row after the first commits to its predecessor's hash; an advisory lock serializes appends.
- **Scope the read.** The audit API returns only entries owned by the signed-in human.

**Right column — “What the judge sees”**

- Wallet: `USD 200.00` → `USD 195.00`.
- Ledger: a new `treasury.deduction` row with `USD 200.00 to USD 195.00`.
- Seal: `Settled. The debit is in the ledger.`
- Reject path: balance unchanged, no deduction row, seal reads `Rejected / NO DEBIT`.

**Bottom strip — failure semantics**

- **Debit refused:** no sandbox is created, no code runs, nothing is charged.
- **Sandbox fails after debit:** the charge stands and the failure is recorded. There is no silent refund and no missing receipt.

**Speaker note (20 seconds):** “The interesting part is not that we can debit. It is that the debit and the audit row are one transaction, and the sandbox cannot start until the debit is authorized under the row lock. The transaction commits when the tool returns, so if the tool fails, the receipt still exists. That is the difference between a demo and a control plane.”

---

## 3. Live demo click-path

The live path takes about 90 seconds. Rehearse it once. The passkey enrolment must not happen on stage.

### Pre-flight (10 minutes before)

1. Start infrastructure and confirm both containers are healthy:

   ```powershell
   docker compose up -d
   docker compose ps
   ```

2. Start the API from `api/` with the Windows entry point:

   ```powershell
   cd api
   .venv\Scripts\python.exe -m app.server --port 8000
   ```

3. Start the web app from `web/`:

   ```powershell
   cd web
   npm run dev
   ```

4. Open `http://127.0.0.1:8000/readyz` and confirm `database` and `redis` both report `up`.

5. Open `http://localhost:3000/register` and enrol a passkey. Keep this browser profile and tab open.

6. On `http://localhost:3000/dashboard`, mint the demo agent:

   - Name: `Ledger Clerk`
   - Scopes: `treasury:read`, `treasury:debit`, `tools:e2b:execute`
   - Ceilings: `50.00` per transaction, `500.00` daily, `5000.00` monthly
   - Human in the loop: on

7. Top up the treasury wallet until it reads `USD 200.00`.

8. Set the browser window to at least 1440 × 900 at 100% zoom, so the settled ledger row is visible without scrolling. At 1280 × 720 the row sits below the fold.

9. Keep a second terminal ready with the headless fallback, and leave the API running:

   ```powershell
   cd api
   .venv\Scripts\python.exe scripts\simulate_agent_workflow.py
   ```

10. Optional rehearsal: run the fallback once with `--reject` to confirm the rejection path, then top the wallet back up to `USD 200.00`.

### Click path

1. **`http://localhost:3000/dashboard`** at 0:30. The Agent select shows `Ledger Clerk`. Click **Start workflow**.
   - Say: “The graph pauses at the human-in-the-loop node before any tool runs.”
   - Expect: status `Approval required.`, the stage marks Approval, and the seal shows `Ledger Clerk asks to run code in the E2B sandbox. This will debit USD 5.00 from its wallet before the sandbox starts.`
   - If it stalls: wait 10 seconds, then click **Start workflow** once more. A second pause is harmless.

2. **Seal panel** at 0:44. Read the fact row: Agent, Tool `e2b_code_executor`, Debit `USD 5.00`, Balance now. Point at the code preview. Click **Show full code** only if a judge asks.
   - Say: “Approving debits USD 5.00 before the sandbox starts. Nothing has run yet.”

3. **Click Approve debit** at 0:55. Expect the seal to pass through `Sealed.` and settle on `Settled. The debit is in the ledger.`, with `USD 5.00` and `Debited. Balance USD 195.00.`
   - Say: “The treasury locks the wallet row, then writes the debit and the audit entry in one transaction.”
   - Expect the wallet to read `USD 195.00` and the ledger to show a new `treasury.deduction` row with `USD 200.00 to USD 195.00`.
   - If the row is out of view: scroll the ledger panel; do not resize the window.

4. **Sandbox output panel** at 1:13. The panel reads `The sandbox refused the run. The debit is already in the ledger.` and the error is `ModuleNotFoundError: No module named 'e2b_code_interpreter'`.
   - Say: “The sandbox refuses the run, because this machine has no E2B package. That is the point: the treasury wrote the debit before execution, not after it.”
   - Do not claim a successful sandbox run. The package is not installed in this environment, and the panel says so.

5. **Audit ledger panel** at 1:32. Point at the row hashes and the panel line `Append-only. UPDATE and DELETE are rejected by a trigger.`
   - Say: “Each entry carries the previous hash, and Postgres rejects updates and deletes on the table.”

6. **Start workflow again, then Reject request** at 1:44. Wait for `Approval required.`, then click **Reject request**.
   - Say: “Rejected. No debit, no treasury row, and the balance does not move.”
   - Expect: status `Rejected. No debit was requested.`, the disc reads `Rejected / NO DEBIT`, the fact row shows Debit `Declined`, and the balance still reads `USD 195.00`.

7. **Close** on the rejected seal, with the settled `treasury.deduction` row still visible above it. Stop talking at 2:00.

### Keeping dead air at zero

- Narrate while the workflow starts. The pause is the product: “The graph is durable; the decision is the only thing it is waiting for.”
- Never debug on stage. If a step takes longer than 10 seconds, switch to the fallback and keep the same narrative.
- Keep the ledger row visible before you click Approve. If you have to scroll after settling, you lose the visual proof.
- If a judge asks about the sandbox error, answer with the ordering rule, not an excuse: “The debit is intentionally before execution; the failure is recorded, not hidden.”
- Do not open a terminal unless the fallback is needed. The UI is the argument.

### If something breaks

| Symptom | What to do | What to say |
|---|---|---|
| The page shows an error and the API status dots are dark | Run the fallback script from pre-flight. It prints the pause, the approval, the debit, and the ledger rows. | “Let me show you the same run without the browser.” |
| The live feed stops | Refresh `http://localhost:3000/dashboard`, then select the newest thread in the Threads row. State hydrates from Postgres. | “The workflow state is durable, so a refresh loses nothing.” |
| The passkey prompt fails or there are no passkeys | Do not enrol on stage. Use the browser profile prepared in pre-flight. | “The session is already open; that is the passkey from earlier.” |
| The balance is not `USD 200.00` | Top up in the wallet panel before starting. The spoken line only claims a USD 5.00 drop. | “I’ll top the wallet up to a round number first.” |
| The reject step runs after a settle and the ledger already has a deduction | Point at the existing row and the unchanged balance, not at the row count. | “No new row, and no change in the balance.” |

### Reset between rehearsals

Top up in the treasury panel until the balance reads `USD 200.00`. The top-up writes its own `treasury.refund` row, so the ledger will show a refund above the next deduction. That is expected and honest: the refund is a ledger entry, not an edit.

---

## Appendix A — Claims and evidence

| Claim in the pitch | Where to check it |
|---|---|
| The treasury locks the agent row for the decision | `api/app/services/treasury.py:175` (`SELECT ... FOR UPDATE`) |
| Ceilings and balance are checked under that lock | `api/app/services/treasury.py:263-305` |
| Balance and audit row commit in one transaction | `api/app/services/treasury.py:308-339`, inside the caller-owned session transaction |
| The treasury writes the debit before the sandbox starts | `api/app/orchestration/tools/e2b_sandbox.py:196` (debit), `:226` (sandbox executes) |
| The transaction commits after the tool returns | `api/app/orchestration/graph.py:67-69` (session scope around the tool node), `api/app/db/session.py:58` (`commit`) |
| The request signature is bound to the passport | `api/app/api/middleware/agent_passport.py:197` (`verify_request_signature` with the agent key id) |
| The passport is EdDSA / Ed25519 with a short TTL | `api/app/core/security/passport.py:25-26`, `api/app/core/config.py:93` (default 300s) |
| The private seed is wrapped with AES-256-GCM | `api/app/core/crypto/envelope.py:64-94` |
| Replays are rejected by consuming a nonce in Redis | `api/app/core/security/http_signature.py:390-455` |
| The graph pauses before the tool runs | `api/app/orchestration/graph.py:88-89`, `api/app/orchestration/nodes.py:274` (`interrupt`) |
| The decision comes from a passkey session | `api/app/api/v1/orchestration.py:443` (`CurrentUser` on resume), `api/app/api/middleware/human_session.py` |
| Audit rows are hash-chained | `api/app/core/security/audit.py:82-125` (advisory lock, previous hash, `entry_hash = sha256(...)`) |
| Postgres rejects UPDATE and DELETE on audit rows | `api/alembic/versions/20261128_fac5355fc62e_initial_schema.py:418-437` |
| Audit reads are owner-scoped | `api/app/api/v1/routes/audit.py:43-45` |
| Rejection writes no debit | Verified in the browser: balance and deduction rows unchanged after **Reject request** |
| A rejection is recorded as a denied workflow event | `api/app/api/v1/orchestration.py:492-505` (`hitl_rejected`, `AuditOutcome.DENY`) |

## Appendix B — What this demo does not claim

- **Per-route scope enforcement is not implemented.** The passport records scopes, and the landing page says so. Do not say the gateway gates each route by scope.
- **The E2B sandbox does not execute in this environment.** The debit and the failure are the evidence for ordering, not for a successful run.
- **“Durable charge across a crash” is not claimed.** The debit is written under the row lock before the sandbox starts, but the transaction commits when the tool returns (`api/app/db/session.py:58`). A process crash during execution can roll the debit back. The guarantee is “no unpaid execution”, plus a recorded charge when the tool fails normally.
- **The E2B tool is the only registered executor today.** Any new tool must adopt the same ordering rule before it ships.
- **The gateway surface is deliberately small.** `GET /api/v1/gateway/whoami` and `POST /api/v1/gateway/echo` require the passport and signature. Workflow start and resume are human-session control-plane actions. Do not describe the whole API as passport-authenticated.
- **Passkeys are bound to the serving origin.** A different hostname needs a new enrolment; do not improvise one on stage.

## Appendix C — Submission assets

| Asset | Path |
|---|---|
| Landing page | `docs/screenshots/01-landing.png` |
| Desk, idle | `docs/screenshots/02-desk-idle.png`, `02-desk-idle-full.png` |
| HITL approval pending | `docs/screenshots/03-approval-requested.png` |
| Settled debit | `docs/screenshots/04-settled.png`, `04-settled-full.png` |
| 1280 × 720 fold | `docs/screenshots/05-settled-720.png` |
| Mobile settled | `docs/screenshots/06-settled-390.png` |
| Rejected, no debit | `docs/screenshots/07-rejected.png` |
| Passkey login | `docs/screenshots/08-login.png` |
| End-to-end script | `api/scripts/simulate_agent_workflow.py` |

## Appendix D — The one-sentence version

If you have ten seconds in a hallway: **“AegisPass gives an AI agent a passport, a budget, and a receipt — and a human approves the expensive step before the money moves.”**
