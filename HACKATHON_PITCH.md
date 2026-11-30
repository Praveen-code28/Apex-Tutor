# AegisPass pitch

A two-minute pitch, a two-slide deck, and a click-path for the live approval desk. The voice-over runs to 287 words and fits 2:00 at a normal speaking pace. Every technical claim below names the file and line that implements it, so a judge can check the claim while you talk.

## Two-minute voice-over

Read at roughly 145 words per minute. The timestamps are cumulative at 2.4 words per second, so each row starts where the last one ends.

| Time | Voice-over |
|---|---|
| 0:00 | Most agent demos stop at what the model did. They skip two questions: who approved the spend, and who paid for it. AegisPass answers both, and writes the answer into an append-only ledger. |
| 0:14 | A human signs in with a passkey. The agent carries an Ed25519 Agent Passport. A call to the gateway carries a signature over the method, path, query, and body digest, bound to that passport. The gateway refuses a stolen token on its own. |
| 0:32 | This is the approval desk. I start a workflow. The graph pauses at the human-in-the-loop node before any tool runs. The pending debit arrives here, with the code the agent wants to execute and its price. |
| 0:47 | Ledger Clerk asks to run code in the E2B sandbox. Approving debits USD 5.00 from its wallet before the sandbox starts. Nothing has run yet. |
| 0:57 | I approve. The treasury locks the wallet row, checks the ceilings and the balance, then writes the debit and the audit entry in one transaction. Settled. The balance drops by USD 5.00, and the new entry is in the chain. |
| 1:14 | The sandbox refuses the run, because this machine has no E2B package installed. That failure is the point. The treasury wrote the debit before execution, not after it, so the ledger already has the charge. Ordering is the guarantee. |
| 1:30 | Every entry after the first carries the previous hash, and a Postgres trigger rejects updates and deletes on the table. Audit reads are scoped to the owner, so the ledger you see is yours. Now I start a second run and reject it. |
| 1:48 | Rejected. No debit, no treasury row, and the balance does not move. A refusal is a recorded decision, not a silent failure. Yes or no, on the record. |

## Slide 1: the receipt is the product

**Headline:** The receipt is the product

**Visual:** `docs/screenshots/04-settled.png`, cropped to the seal and the highlighted ledger row. Caption: the seal shows Settled, and the debit row is already in the chain.

**Bullets:**

- The treasury locks the wallet row for the decision (`api/app/services/treasury.py:175`).
- The balance and the audit entry commit in one transaction (`api/app/services/treasury.py:308-339`).
- The treasury writes the debit before the sandbox starts (`api/app/orchestration/tools/e2b_sandbox.py:196`, then `:226`).

**Presenter sentence:** “Every claim here points at the line that does it: the lock, the commit, the order.”

## Slide 2: the agent asks, the human answers

**Headline:** The agent asks. The human answers.

**Visual:** `docs/screenshots/03-approval-requested.png` and `docs/screenshots/07-rejected.png` side by side. Captions: Approval required / Rejected, no debit.

**Bullets:**

- The graph pauses before the tool runs (`api/app/orchestration/graph.py:88-89`, `api/app/orchestration/nodes.py:274`).
- The decision comes from a passkey session, not an agent API key.
- Rejection writes no treasury row and moves no balance.

**Presenter sentence:** “Two answers, two outcomes, and the ledger shows which one happened.”

## Live demo runbook

The live path takes about 90 seconds. Rehearse it once before the session, because the passkey enrolment must not happen on stage.

### Pre-flight checklist

Run these 10 minutes before you present:

1. Start the infrastructure and confirm both containers are healthy:

   ```powershell
   docker compose up -d
   docker compose ps
   ```

2. Start the API from `api/` with the Windows entry point, which selects a selector event loop for psycopg3:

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

5. Open `http://localhost:3000/register` and enrol a passkey. Do this before the session, and keep this browser profile and tab open.

6. On `http://localhost:3000/dashboard`, mint the demo agent in the Mint an Agent Passport panel:

   - Name: `Ledger Clerk`
   - Scopes: `treasury:read`, `treasury:debit`, `tools:e2b:execute`
   - Ceilings: `50.00` per transaction, `500.00` daily, `5000.00` monthly
   - Human in the loop: on

7. In the treasury wallet panel, top up until the balance reads `USD 200.00`.

8. Set the browser window to at least 1440 by 900 at 100% zoom, so the settled ledger row is visible without scrolling. At 1280 by 720 the ledger rows sit below the fold.

9. Keep a second terminal ready with the headless fallback, and leave the API running:

   ```powershell
   cd api
   .venv\Scripts\python.exe scripts\simulate_agent_workflow.py
   ```

### Click path

Each step names the URL, the action, the spoken line, and what the screen should show.

1. **`http://localhost:3000/dashboard`** at 0:32. The Agent select shows `Ledger Clerk`. Click **Start workflow**.

   - Say: “The graph pauses at the human-in-the-loop node before any tool runs.”
   - Expect: status `Approval required.`, the stage marks Approval, and the seal shows `Ledger Clerk asks to run code in the E2B sandbox. This will debit USD 5.00 from its wallet before the sandbox starts.`   - If it stalls: wait 10 seconds, then click **Start workflow** once more. A second pause is harmless.

2. **Seal panel** at 0:47. Read the fact row: Agent, Tool `e2b_code_executor`, Debit `USD 5.00`, Balance now. Point at the code preview. Click **Show full code** only if a judge asks.

   - Say: “Approving debits USD 5.00 before the sandbox starts. Nothing has run yet.”

3. **Click Approve debit** at 0:57. Expect the seal to pass through `Sealed.` and settle on `Settled. The debit is in the ledger.`, with `USD 5.00` and `Debited. Balance USD 195.00.`

   - Say: “The treasury locks the wallet row, then writes the debit and the audit entry in one transaction.”
   - Expect the wallet to read `USD 195.00` and the ledger to show a new `treasury.deduction` row with `USD 200.00 to USD 195.00`.
   - If the row is out of view: scroll the ledger panel, do not resize the window.

4. **Sandbox output panel** at 1:14. The panel reads `The sandbox refused the run. The debit is already in the ledger.` and the error is `ModuleNotFoundError: No module named 'e2b_code_interpreter'`.

   - Say: “The sandbox refuses the run, because this machine has no E2B package. That is the point: the treasury wrote the debit before execution, not after it.”
   - Do not claim a successful sandbox run. The package is not installed in this environment, and the panel says so.

5. **Audit ledger panel** at 1:30. Point at the row hashes and the panel line `Append-only. UPDATE and DELETE are rejected by a trigger.`

   - Say: “Each entry carries the previous hash, and Postgres rejects updates and deletes on the table.”

6. **Start workflow again, then Reject request** at 1:48. Wait for `Approval required.`, then click **Reject request**.

   - Say: “Rejected. No debit, no treasury row, and the balance does not move.”
   - Expect: status `Rejected. No debit was requested.`, the disc reads `Rejected / NO DEBIT`, the fact row shows Debit `Declined`, and the balance still reads `USD 195.00`.

7. **Close** on the rejected seal, with the settled `treasury.deduction` row still visible above it. Stop talking at 2:00.

### If something breaks

| Symptom | What to do | What to say |
|---|---|---|
| The page shows an error and the API status dots are dark | Run the fallback script from the pre-flight. It prints the pause, the approval, the debit, and the ledger rows. | “Let me show you the same run without the browser.” |
| The live feed stops | Refresh `http://localhost:3000/dashboard`, then select the newest thread in the Threads row. State hydrates from Postgres. | “The workflow state is durable, so a refresh loses nothing.” |
| The passkey prompt fails or there are no passkeys | Do not enrol on stage. Use the browser profile prepared in pre-flight. | “The session is already open; that is the passkey from earlier.” |
| The balance is not `USD 200.00` | Top up in the wallet panel before starting. The spoken line only claims a USD 5.00 drop. | “I’ll top the wallet up to a round number first.” |
| The reject step runs after a settle and the ledger already has a deduction | Point at the existing row and the unchanged balance, not at the row count. | “No new row, and no change in the balance.” |

### Reset between rehearsals

Top up in the treasury panel until the balance reads `USD 200.00`. The top-up writes its own `treasury.refund` row, so the ledger will show a refund above the next deduction. That is expected and honest: the refund is a ledger entry, not an edit.

## Claims and evidence

| Claim in the pitch | Where to check it |
|---|---|
| The treasury locks the wallet row for the decision | `api/app/services/treasury.py:175` (`SELECT ... FOR UPDATE`) |
| Balance and audit row commit in one transaction | `api/app/services/treasury.py:308-339`, inside the same session transaction |
| The treasury writes the debit before the sandbox starts | `api/app/orchestration/tools/e2b_sandbox.py:196` (debit), `:226` (sandbox executes) |
| The request signature is bound to the passport | `api/app/api/middleware/agent_passport.py:197` (`verify_request_signature` with the agent key id) |
| The graph pauses before the tool runs | `api/app/orchestration/graph.py:88-89`, `api/app/orchestration/nodes.py:274` (`interrupt`) |
| The decision comes from a passkey session | `api/app/api/v1/orchestration.py:443` (`CurrentUser` on resume), `api/app/api/middleware/human_session.py` |
| Audit rows are hash-chained | `api/app/core/security/audit.py:86-125` (previous hash, then `entry_hash = sha256(...)`) |
| Postgres rejects UPDATE and DELETE on audit rows | `api/alembic/versions/20261128_fac5355fc62e_initial_schema.py:420-431` |
| Audit reads are owner-scoped | `api/app/api/v1/routes/audit.py:43-45` |
| Rejection writes no debit | Verified in the browser: balance and deduction rows unchanged after **Reject request** |

### What this demo does not claim

- Per-route scope enforcement is not implemented. The passport records scopes, and the landing page says so. Do not say the gateway gates each route by scope.
- The E2B sandbox does not execute in this environment. The debit and the failure are the evidence for ordering, not for a successful run.
- The treasury commits the debit before it calls the sandbox. A debit that fails its own transaction charges nothing, so “always charged” is wrong.
