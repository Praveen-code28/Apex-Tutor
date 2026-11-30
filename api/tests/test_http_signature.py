"""RFC 9421 request signatures: canonicalisation, replay and tamper checks."""

from __future__ import annotations

import json
import time
from typing import Any

import pytest
from app.core.crypto.ed25519 import mint_agent_keypair
from app.core.security.http_signature import (
    SignatureError,
    content_digest,
    sign_request,
    verify_request_signature,
)
from starlette.requests import Request


class FakeRedis:
    """Minimal async Redis surface used by the verifier (SET NX EX)."""

    def __init__(self) -> None:
        self.store: dict[str, str] = {}

    async def set(self, key: str, value: str, *, nx: bool = False, ex: int | None = None) -> Any:
        if nx and key in self.store:
            return None
        self.store[key] = value
        return True


def _build_request(
    *,
    method: str,
    path: str,
    query: str = "",
    authority: str = "testserver",
    headers: dict[str, str] | None = None,
    body: bytes = b"",
) -> Request:
    raw_headers: list[tuple[bytes, bytes]] = [(b"host", authority.encode())]
    for name, value in (headers or {}).items():
        raw_headers.append((name.lower().encode(), value.encode()))
    if body:
        raw_headers.append((b"content-length", str(len(body)).encode()))
    scope = {
        "type": "http",
        "method": method,
        "path": path,
        "raw_path": path.encode(),
        "query_string": query.encode(),
        "headers": raw_headers,
        "server": ("testserver", 80),
        "client": ("127.0.0.1", 54321),
        "scheme": "http",
    }
    return Request(scope)


def _signed(
    *,
    method: str = "POST",
    path: str = "/api/v1/gateway/echo",
    query: str = "",
    authority: str = "testserver",
    body: bytes | None = None,
    headers: dict[str, str] | None = None,
    created: int | None = None,
    expires: int | None = None,
    nonce: str | None = None,
) -> tuple[Request, bytes, Any]:
    keypair = mint_agent_keypair()
    body = body if body is not None else json.dumps({"message": "ping"}).encode()
    request_headers = dict(headers or {})
    request_headers.setdefault("content-type", "application/json")
    if body:
        request_headers.setdefault("content-digest", content_digest(body))

    signature_input, signature = sign_request(
        method=method,
        path=path,
        query=query,
        authority=authority,
        private_key=keypair.private_key,
        key_id=keypair.key_id,
        headers=request_headers,
        body=body,
        created=created,
        expires=expires,
        nonce=nonce,
    )
    request = _build_request(
        method=method,
        path=path,
        query=query,
        authority=authority,
        headers={
            **request_headers,
            "signature-input": signature_input,
            "signature": signature,
        },
        body=body,
    )
    return request, body, keypair


async def test_valid_signature_is_accepted() -> None:
    request, body, keypair = _signed()
    redis = FakeRedis()

    verified = await verify_request_signature(
        request,
        body=body,
        public_key=keypair.public_key,
        expected_key_id=keypair.key_id,
        redis=redis,  # type: ignore[arg-type]
        max_age_seconds=300,
    )

    assert verified.key_id == keypair.key_id
    assert "@method" in verified.components
    assert "content-digest" in verified.components
    assert len(redis.store) == 1


async def test_nonce_replay_is_rejected() -> None:
    request, body, keypair = _signed()
    redis = FakeRedis()
    kwargs = {
        "body": body,
        "public_key": keypair.public_key,
        "expected_key_id": keypair.key_id,
        "redis": redis,
        "max_age_seconds": 300,
    }

    await verify_request_signature(request, **kwargs)
    with pytest.raises(SignatureError) as excinfo:
        await verify_request_signature(request, **kwargs)
    assert excinfo.value.code == "replayed_nonce"


async def test_tampered_body_is_rejected() -> None:
    request, body, keypair = _signed()

    with pytest.raises(SignatureError) as excinfo:
        await verify_request_signature(
            request,
            body=body + b" ",
            public_key=keypair.public_key,
            expected_key_id=keypair.key_id,
            redis=FakeRedis(),  # type: ignore[arg-type]
            max_age_seconds=300,
        )
    assert excinfo.value.code == "content_digest_mismatch"


async def test_tampered_path_is_rejected() -> None:
    signed_request, body, keypair = _signed()
    original = signed_request.headers
    tampered = _build_request(
        method="POST",
        path="/api/v1/gateway/other",
        headers={
            "content-type": original["content-type"],
            "content-digest": original["content-digest"],
            "signature-input": original["signature-input"],
            "signature": original["signature"],
        },
        body=body,
    )

    with pytest.raises(SignatureError) as excinfo:
        await verify_request_signature(
            tampered,
            body=body,
            public_key=keypair.public_key,
            expected_key_id=keypair.key_id,
            redis=FakeRedis(),  # type: ignore[arg-type]
            max_age_seconds=300,
        )
    assert excinfo.value.code == "invalid_signature"


async def test_unsigned_query_is_rejected() -> None:
    request, body, keypair = _signed(query="")
    signed = _build_request(
        method="POST",
        path="/api/v1/gateway/echo",
        query="a=1",
        headers={
            "content-type": request.headers["content-type"],
            "content-digest": request.headers["content-digest"],
            "signature-input": request.headers["signature-input"],
            "signature": request.headers["signature"],
        },
        body=body,
    )

    with pytest.raises(SignatureError) as excinfo:
        await verify_request_signature(
            signed,
            body=body,
            public_key=keypair.public_key,
            expected_key_id=keypair.key_id,
            redis=FakeRedis(),  # type: ignore[arg-type]
            max_age_seconds=300,
        )
    assert excinfo.value.code == "unsigned_query"


async def test_expired_signature_is_rejected() -> None:
    now = int(time.time())
    request, body, keypair = _signed(created=now - 1000, expires=now - 900)

    with pytest.raises(SignatureError) as excinfo:
        await verify_request_signature(
            request,
            body=body,
            public_key=keypair.public_key,
            expected_key_id=keypair.key_id,
            redis=FakeRedis(),  # type: ignore[arg-type]
            max_age_seconds=300,
        )
    assert excinfo.value.code == "signature_expired"


async def test_future_signature_is_rejected() -> None:
    now = int(time.time())
    request, body, keypair = _signed(created=now + 1000, expires=now + 1200)

    with pytest.raises(SignatureError) as excinfo:
        await verify_request_signature(
            request,
            body=body,
            public_key=keypair.public_key,
            expected_key_id=keypair.key_id,
            redis=FakeRedis(),  # type: ignore[arg-type]
            max_age_seconds=300,
        )
    assert excinfo.value.code == "signature_in_future"


async def test_wrong_key_and_key_id_are_rejected() -> None:
    request, body, keypair = _signed()
    other = mint_agent_keypair()

    with pytest.raises(SignatureError) as excinfo:
        await verify_request_signature(
            request,
            body=body,
            public_key=other.public_key,
            expected_key_id=keypair.key_id,
            redis=FakeRedis(),  # type: ignore[arg-type]
            max_age_seconds=300,
        )
    assert excinfo.value.code == "invalid_signature"

    with pytest.raises(SignatureError) as excinfo:
        await verify_request_signature(
            request,
            body=body,
            public_key=keypair.public_key,
            expected_key_id="ap_other123456",
            redis=FakeRedis(),  # type: ignore[arg-type]
            max_age_seconds=300,
        )
    assert excinfo.value.code == "key_id_mismatch"


async def test_missing_and_malformed_headers_are_rejected() -> None:
    body = b"{}"
    request = _build_request(method="POST", path="/api/v1/gateway/echo", body=body)

    with pytest.raises(SignatureError) as excinfo:
        await verify_request_signature(
            request,
            body=body,
            public_key=mint_agent_keypair().public_key,
            expected_key_id="ap_test123456",
            redis=FakeRedis(),  # type: ignore[arg-type]
            max_age_seconds=300,
        )
    assert excinfo.value.code == "missing_signature"

    malformed = _build_request(
        method="POST",
        path="/api/v1/gateway/echo",
        headers={"signature-input": "sig1=garbage", "signature": "sig1=:AAAA:"},
        body=body,
    )
    with pytest.raises(SignatureError) as excinfo:
        await verify_request_signature(
            malformed,
            body=body,
            public_key=mint_agent_keypair().public_key,
            expected_key_id="ap_test123456",
            redis=FakeRedis(),  # type: ignore[arg-type]
            max_age_seconds=300,
        )
    assert excinfo.value.code == "malformed_signature_input"


def test_content_digest_format() -> None:
    assert content_digest(b"").startswith("sha-256=:")
    assert content_digest(b"a") != content_digest(b"b")
