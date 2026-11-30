"""Shared request metadata for audit rows."""

from __future__ import annotations

from typing import Any

from starlette.requests import Request


def request_audit_fields(request: Request) -> dict[str, Any]:
    traceparent = request.headers.get("traceparent", "")
    parts = traceparent.split("-")
    trace_id = (
        parts[1]
        if len(parts) >= 4
        and len(parts[1]) == 32
        and all(char in "0123456789abcdef" for char in parts[1])
        else None
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "trace_id": trace_id,
        "http_method": request.method,
        "path": request.url.path,
        "source_ip": request.client.host if request.client else None,
        "user_agent": request.headers.get("user-agent"),
    }
