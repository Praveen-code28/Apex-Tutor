"""Development server entry point.

Run the API with::

    python -m app.server
    python -m app.server --reload --port 8000

Windows' default event loop (``ProactorEventLoop``) cannot run psycopg3's
asynchronous connection pool, which the LangGraph Postgres checkpointer
needs. The server therefore asks for a ``SelectorEventLoop`` on Windows and
uses the platform default everywhere else.

The loop has to be chosen *before* the event loop is created. Uvicorn imports
the application from inside the running loop, so setting the event loop
policy while ``app.main`` is being imported is already too late - hence this
explicit entry point.
"""

from __future__ import annotations

import argparse
import asyncio
import sys

import uvicorn


def select_loop(use_subprocess: bool = False) -> asyncio.AbstractEventLoop:
    """Create the event loop the API server runs on.

    Args:
        use_subprocess: Set by uvicorn when the server runs in a reload
            subprocess. It does not change the loop choice.

    Returns:
        A ``SelectorEventLoop`` on Windows, the platform default elsewhere.
    """
    _ = use_subprocess
    if sys.platform == "win32":
        return asyncio.SelectorEventLoop()
    return asyncio.new_event_loop()


def main() -> None:
    """Parse the command line and start the API server."""
    parser = argparse.ArgumentParser(description="Run the AegisPass API server.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--reload", action="store_true")
    parser.add_argument("--log-level", default="info")
    args = parser.parse_args()

    uvicorn.run(
        "app.main:app",
        host=args.host,
        port=args.port,
        reload=args.reload,
        log_level=args.log_level,
        loop="app.server:select_loop",
    )


if __name__ == "__main__":
    main()
