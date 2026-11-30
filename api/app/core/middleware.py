"""Request correlation: every log line and audit row carries one request id."""

from __future__ import annotations

import logging
import time
import uuid

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

logger = logging.getLogger("aegispass.http")

REQUEST_ID_HEADER = "X-Request-ID"
_TRUSTED_INBOUND_HEADER = "x-request-id"


class RequestContextMiddleware(BaseHTTPMiddleware):
    """Attach a request id, time the request and log one access line."""

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        inbound = request.headers.get(_TRUSTED_INBOUND_HEADER, "")
        request_id = inbound if _is_valid(inbound) else uuid.uuid4().hex
        request.state.request_id = request_id

        started = time.perf_counter()
        request.state.started_at = started
        try:
            response = await call_next(request)
        except Exception:
            duration_ms = round((time.perf_counter() - started) * 1000, 2)
            logger.exception(
                "unhandled request error",
                extra={
                    "request_id": request_id,
                    "duration_ms": duration_ms,
                    "event_type": "http.unhandled_error",
                },
            )
            raise

        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        response.headers[REQUEST_ID_HEADER] = request_id
        response.headers["X-Response-Time-ms"] = f"{duration_ms:.2f}"
        logger.info(
            "%s %s -> %s",
            request.method,
            request.url.path,
            response.status_code,
            extra={"request_id": request_id, "duration_ms": duration_ms},
        )
        return response


def _is_valid(value: str) -> bool:
    return 8 <= len(value) <= 64 and value.replace("-", "").isalnum()
