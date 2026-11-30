"""End-to-end demonstration of the AegisPass workflow.

The script walks the whole happy path of the system, exactly as a judge
would:

1. open an owner session (Redis-backed cookie);
2. mint an agent passport (ed25519 keypair, wrapped at rest);
3. issue a short-lived ``agent-passport+jwt``;
4. fund the agent's treasury wallet;
5. start a LangGraph workflow;
6. follow the server-sent-event feed and detect the human-in-the-loop pause;
7. approve the interrupt and resume the graph;
8. wait for the E2B sandbox to run and the treasury to be debited;
9. print the final ledger balances and the sandbox stdout.

Usage::

    python scripts/simulate_agent_workflow.py
    python scripts/simulate_agent_workflow.py --reject
    python scripts/simulate_agent_workflow.py --cookie "$AEGIS_SESSION_COOKIE"

The API must be running (``uvicorn app.main:app --port 8000``). If no
session cookie is supplied, the script provisions a demo owner and opens a
session for it directly in Redis - that is the same session the browser
would hold.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import uuid
from pathlib import Path
from typing import Any

import httpx
from redis.asyncio import Redis
from sqlalchemy import select

# Allow ``python scripts/simulate_agent_workflow.py`` from the api/ folder.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import settings
from app.core.security.session import create_session
from app.db.session import SessionFactory, dispose_engine
from app.models.enums import UserStatus
from app.models.user import User

DEFAULT_API_URL = os.getenv("AEGIS_API_URL", "http://127.0.0.1:8000")
DEFAULT_ORIGIN = os.getenv("AEGIS_WEB_ORIGIN", "http://localhost:3000")
DEMO_EMAIL = os.getenv("AEGIS_DEMO_EMAIL", "demo@example.com")

# The amount credited to the wallet before the sandbox run. It has to cover
# the sandbox price (500 minor units by default) plus a little headroom.
DEFAULT_CREDIT_MINOR = 10_000


# --- Presentation ------------------------------------------------------------


class Console:
    """Tiny pretty-printer so the demo output is readable at a glance."""

    def __init__(self) -> None:
        self._step = 0

    def heading(self, title: str) -> None:
        self._step += 1
        line = "=" * 74
        print(f"\n{line}\n{self._step}. {title}\n{line}")

    def field(self, label: str, value: Any) -> None:
        print(f"   {label:<26} {value}")

    def note(self, message: str) -> None:
        print(f"   -> {message}")

    def success(self, message: str) -> None:
        print(f"   OK  {message}")

    def failure(self, message: str) -> None:
        print(f"   !!  {message}")


def money(amount_minor: int, currency: str = "USD") -> str:
    """Format minor units as a human-readable amount."""
    return f"{amount_minor / 100:,.2f} {currency} ({amount_minor} minor)"


# --- Session provisioning ----------------------------------------------------


async def provision_demo_owner() -> tuple[User, Redis, str]:
    """Find or create the demo owner and open a session for it.

    Returns the owner, the Redis client (the caller closes it) and the
    session cookie value.
    """
    redis = Redis.from_url(str(settings.redis_url), decode_responses=True)
    await redis.ping()

    async with SessionFactory() as session:
        user = await session.scalar(select(User).where(User.email == DEMO_EMAIL))
        if user is None:
            user = User(
                id=uuid.uuid4(),
                email=DEMO_EMAIL,
                display_name="AegisPass Demo",
                status=UserStatus.ACTIVE,
                email_verified_at=User.__table__.c.created_at.default,
                webauthn_user_handle=os.urandom(32),
            )
            session.add(user)
            await session.commit()
            await session.refresh(user)

    token, _ = await create_session(redis, user.id)
    return user, redis, token


# --- HTTP helpers ------------------------------------------------------------


class ApiError(RuntimeError):
    """Raised when the API answers with a non-2xx status."""

    def __init__(self, status: int, body: str) -> None:
        self.status = status
        self.body = body
        super().__init__(f"HTTP {status}: {body}")


async def request(
    client: httpx.AsyncClient,
    method: str,
    path: str,
    **kwargs: Any,
) -> Any:
    """Perform a request and decode the JSON body."""
    response = await client.request(method, path, **kwargs)
    if response.status_code >= 400:
        raise ApiError(response.status_code, response.text)
    if response.headers.get("content-type", "").startswith("application/json"):
        return response.json()
    return response.text


async def read_sse(
    client: httpx.AsyncClient,
    path: str,
    console: Console,
) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    """Consume the SSE feed and return the states plus the interrupt payload.

    The stream replays the recorded transitions, emits the current state and
    then surfaces the pending human-approval interrupt.
    """
    states: list[dict[str, Any]] = []
    interrupt: dict[str, Any] | None = None

    async with client.stream("GET", path) as response:
        if response.status_code >= 400:
            body = await response.aread()
            raise ApiError(response.status_code, body.decode("utf-8", "replace"))

        event_name = "message"
        data_lines: list[str] = []

        async def flush() -> None:
            nonlocal event_name, data_lines, interrupt
            if not data_lines:
                event_name = "message"
                return
            payload = json.loads("\n".join(data_lines))
            if event_name == "state":
                states.append(payload)
                console.note(
                    f"state  step={payload.get('current_step', '?'):<16} "
                    f"status={payload.get('status', '?')}"
                )
            elif event_name == "interrupt":
                interrupt = payload
                console.note(f"interrupt  {payload.get('type', '?')}")
            elif event_name == "done":
                console.note(f"done  status={payload.get('status', '?')}")
            elif event_name == "error":
                console.failure(f"stream error: {payload.get('error', '?')}")
            event_name = "message"
            data_lines = []

        async for raw_line in response.aiter_lines():
            line = raw_line.rstrip("\r")
            if line == "":
                await flush()
                continue
            if line.startswith("event:"):
                event_name = line[len("event:") :].strip()
            elif line.startswith("data:"):
                value = line[len("data:") :]
                if value.startswith(" "):
                    value = value[1:]
                data_lines.append(value)
        await flush()

    return states, interrupt


# --- The demo ----------------------------------------------------------------


async def run_demo(args: argparse.Namespace) -> int:
    console = Console()
    cookie = args.cookie
    redis: Redis | None = None

    try:
        # --- 1. Session ------------------------------------------------------
        console.heading("Open an owner session")
        if cookie:
            console.note("using the supplied session cookie")
            owner_id = "(existing session)"
        else:
            owner, redis, token = await provision_demo_owner()
            cookie = token
            owner_id = str(owner.id)
            console.note(f"provisioned demo owner {owner.email}")
        console.field("cookie name", settings.session_cookie_name)
        console.field("owner id", owner_id)

        headers = {
            "cookie": f"{settings.session_cookie_name}={cookie}",
            "origin": DEFAULT_ORIGIN,
            "accept": "application/json",
        }

        async with httpx.AsyncClient(
            base_url=args.api,
            headers=headers,
            timeout=httpx.Timeout(args.timeout, connect=10.0),
        ) as client:
            me = await request(client, "GET", "/api/v1/auth/me")
            console.success(f"authenticated as {me['user']['email']}")

            # --- 2. Mint the agent ------------------------------------------
            console.heading("Mint an agent passport (ed25519)")
            agent = await request(
                client,
                "POST",
                "/api/v1/agents",
                json={
                    "name": args.agent_name,
                    "description": "Minted by simulate_agent_workflow.py",
                    "scopes": [
                        "treasury:read",
                        "treasury:debit",
                        "tools:e2b:execute",
                    ],
                    "currency": "USD",
                    "spend_limit_per_tx_minor": 5_000,
                    "spend_limit_daily_minor": 50_000,
                    "spend_limit_monthly_minor": 500_000,
                    "requires_hitl": True,
                },
            )
            agent_id = str(agent["id"])
            console.field("agent id", agent_id)
            console.field("key id", agent["key_id"])
            console.field("key algorithm", agent["key_algorithm"])
            console.field("fingerprint", agent["key_fingerprint"])
            console.field("requires human approval", agent["requires_hitl"])

            # --- 3. Issue the passport JWT ----------------------------------
            console.heading("Issue the agent-passport+jwt")
            passport = await request(
                client, "POST", f"/api/v1/agents/{agent_id}/passport"
            )
            console.field("token type", passport["token_type"])
            console.field("key id", passport["key_id"])
            console.field("expires in", f"{passport['expires_in']}s")
            console.field("scopes", ", ".join(passport["claims"]["scopes"]))
            console.field(
                "spend limits",
                f"tx={passport['claims']['spend_limits']['per_tx_minor']} "
                f"day={passport['claims']['spend_limits']['daily_minor']} "
                f"month={passport['claims']['spend_limits']['monthly_minor']}",
            )
            console.note(f"token starts with {passport['token'][:32]}...")

            # --- 4. Fund the wallet -----------------------------------------
            console.heading("Fund the treasury wallet")
            wallet = await request(
                client,
                "POST",
                f"/api/v1/agents/{agent_id}/wallet/credit",
                json={"amount_minor": args.credit_minor, "reason": "demo_top_up"},
            )
            console.field("balance", money(wallet["balance_minor"], wallet["currency"]))
            console.field(
                "daily ceiling", money(wallet["limit_daily_minor"], wallet["currency"])
            )
            console.field(
                "monthly ceiling", money(wallet["limit_monthly_minor"], wallet["currency"])
            )
            balance_before = int(wallet["balance_minor"])

            # --- 5. Start the workflow --------------------------------------
            console.heading("Start the LangGraph workflow")
            started = await request(
                client,
                "POST",
                "/api/v1/workflows/start",
                json={
                    "agent_id": agent_id,
                    "initial_message": "Execute the demo snippet in the E2B sandbox.",
                    "metadata": {"code": args.code},
                },
            )
            thread_id = str(started["thread_id"])
            console.field("thread id", thread_id)
            console.field("run id", started["run_id"])
            console.field("status", started["status"])
            console.field("current step", started["current_step"])
            console.field("human approval required", started["hitl_required"])

            # --- 6. Follow the SSE feed -------------------------------------
            console.heading("Follow the server-sent-event feed")
            states, interrupt = await read_sse(
                client, f"/api/v1/workflows/{thread_id}/stream", console
            )
            console.field("state transitions replayed", len(states))

            if interrupt is None:
                console.failure("no human-in-the-loop interrupt was raised")
                return 1

            console.success(
                f"paused at the human-in-the-loop node "
                f"(cost {interrupt.get('cost_minor', '?')} minor units)"
            )
            context = interrupt.get("context", {})
            console.field("action", context.get("action"))
            console.field("risk level", context.get("risk_level"))
            console.field("suggested action", context.get("suggested_action"))

            # --- 7. Approve and resume --------------------------------------
            console.heading(
                "Reject the approval" if args.reject else "Approve and resume the workflow"
            )
            resumed = await request(
                client,
                "POST",
                f"/api/v1/workflows/{thread_id}/resume",
                json={
                    "approved": not args.reject,
                    "rejection_reason": "rejected by the demo script" if args.reject else None,
                    "reviewer_notes": "simulate_agent_workflow.py",
                },
            )
            console.field("status", resumed["status"])
            console.field("current step", resumed["current_step"])
            console.field("human approved", resumed["hitl_approved"])
            if resumed.get("error"):
                console.failure(f"workflow error: {resumed['error']}")

            # --- 8. Read the sandbox output ---------------------------------
            console.heading("Sandbox output")
            tool_results = resumed.get("tool_results") or []
            if not tool_results:
                console.note("the tool did not run")
            for result in tool_results:
                payload = result.get("result", {})
                console.field("tool", result.get("name"))
                console.field("success", payload.get("success"))
                if payload.get("stdout"):
                    print()
                    print("   --- sandbox stdout ---")
                    for line in str(payload["stdout"]).rstrip().splitlines():
                        print(f"   | {line}")
                    print("   --- end stdout ---")
                    print()
                if payload.get("stderr"):
                    print("   --- sandbox stderr ---")
                    for line in str(payload["stderr"]).rstrip().splitlines():
                        print(f"   | {line}")
                    print("   --- end stderr ---")
                    print()
                if payload.get("error"):
                    console.failure(str(payload["error"]))

            # --- 9. Final ledger balances -----------------------------------
            console.heading("Final treasury ledger")
            final_wallet = await request(client, "GET", f"/api/v1/agents/{agent_id}/wallet")
            balance_after = int(final_wallet["balance_minor"])
            console.field("balance before", money(balance_before, final_wallet["currency"]))
            console.field("balance after", money(balance_after, final_wallet["currency"]))
            console.field(
                "total spent (daily)",
                money(final_wallet["spent_daily_minor"], final_wallet["currency"]),
            )
            console.field(
                "total spent (monthly)",
                money(final_wallet["spent_monthly_minor"], final_wallet["currency"]),
            )

            # --- 10. The append-only ledger ---------------------------------
            console.heading("Append-only audit ledger (newest first)")
            logs = await request(
                client, "GET", "/api/v1/audit-logs?limit=8&agent_id=" + agent_id
            )
            for entry in logs["items"]:
                amount = entry.get("amount_minor")
                amount_text = "-" if amount is None else str(amount)
                console.note(
                    f"#{entry['sequence']:<5} {entry['event_type']:<28} "
                    f"{amount_text:>8} {entry.get('currency') or '':<4} "
                    f"hash={entry['entry_hash'][:16]}..."
                )

            print()
            if resumed["status"] == "completed":
                console.success("workflow completed end to end")
                return 0
            if args.reject:
                # A rejection is the intended outcome of this run, not a bug:
                # the graph reports it as a failure and the wallet is untouched.
                if balance_after == balance_before:
                    console.success(
                        "workflow was rejected as requested; the wallet was not charged"
                    )
                    return 0
                console.failure("a rejected workflow must not charge the wallet")
                return 1
            console.failure(f"workflow finished in status {resumed['status']}")
            return 1

    except ApiError as exc:
        print(f"\nAPI error: {exc}", file=sys.stderr)
        return 2
    except httpx.HTTPError as exc:
        print(f"\nCould not reach the API at {args.api}: {exc}", file=sys.stderr)
        print("Start it with: python -m app.server --port 8000", file=sys.stderr)
        return 2
    finally:
        if redis is not None:
            await redis.aclose()
        await dispose_engine()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run the AegisPass end-to-end workflow demonstration.",
    )
    parser.add_argument(
        "--api",
        default=DEFAULT_API_URL,
        help=f"Base URL of the FastAPI server (default: {DEFAULT_API_URL}).",
    )
    parser.add_argument(
        "--cookie",
        default=os.getenv("AEGIS_SESSION_COOKIE"),
        help="Existing session cookie value. One is provisioned if omitted.",
    )
    parser.add_argument(
        "--agent-name",
        default=f"demo-agent-{uuid.uuid4().hex[:8]}",
        help="Name of the agent that is minted for the demo.",
    )
    parser.add_argument(
        "--credit-minor",
        type=int,
        default=DEFAULT_CREDIT_MINOR,
        help=f"Minor units credited to the wallet (default: {DEFAULT_CREDIT_MINOR}).",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=180.0,
        help="Per-request timeout in seconds (default: 180).",
    )
    parser.add_argument(
        "--reject",
        action="store_true",
        help="Reject the human approval instead of granting it.",
    )
    parser.add_argument(
        "--code",
        default=(
            "print('Hello from the AegisPass E2B sandbox!')\n"
            "values = [n * n for n in range(1, 6)]\n"
            "print('squares:', values)\n"
            "print('sum:', sum(values))"
        ),
        help="Python source the sandbox should execute.",
    )
    return parser.parse_args()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(run_demo(parse_args())))
