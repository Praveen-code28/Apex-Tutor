"""RFC 9421 HTTP Message Signatures (focused subset).

Why a separate signature at all? The JWT proves *who* the agent is; it is a
bearer token and can be replayed by anyone who steals it. RFC 9421 proves that
the caller controls the passport's private key **and** binds the signature to
this method, path, query, authority and body digest. A stolen JWT is useless
without the key.

Supported components:
  * ``@method``, ``@path``, ``@query``, ``@authority``
  * ``content-digest`` (SHA-256), ``content-type``, ``content-length``, ``accept``

Supported signature parameters: ``created``, ``expires``, ``keyid``, ``nonce``,
``alg`` (must be ``ed25519``). Unsupported parameters are rejected rather than
ignored, so a signer cannot smuggle semantics the verifier does not understand.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import re
import secrets
import time
from collections.abc import Mapping
from dataclasses import dataclass

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from redis.asyncio import Redis
from starlette.requests import Request

from app.core.crypto.ed25519 import public_key_from_raw

SIGNATURE_INPUT_HEADER = "signature-input"
SIGNATURE_HEADER = "signature"
CONTENT_DIGEST_HEADER = "content-digest"
DEFAULT_LABEL = "sig1"
MAX_HEADER_LENGTH = 8192
MAX_NONCE_LENGTH = 128
MAX_CLOCK_SKEW_SECONDS = 300

_DERIVED_COMPONENTS = frozenset({"@method", "@path", "@query", "@authority"})
_ALLOWED_HEADER_COMPONENTS = frozenset(
    {"content-digest", "content-type", "content-length", "accept"}
)
_REQUIRED_COMPONENTS = frozenset({"@method", "@path", "@authority"})
_ALLOWED_PARAMS = frozenset({"created", "expires", "keyid", "nonce", "alg"})

_LABEL_RE = re.compile(r"^[a-z][a-z0-9_-]{0,31}$")
_NONCE_RE = re.compile(r"^[A-Za-z0-9._~-]{8,128}$")
_DIGEST_RE = re.compile(r"(?:^|,)\s*sha-256=:([A-Za-z0-9+/]+={0,2}):\s*(?=,|$)")
_QUOTED_RE = re.compile(r'"((?:[^"\\]|\\.)*)"')


class SignatureError(Exception):
    """HTTP signature verification failed. ``code`` is safe to log."""

    def __init__(self, code: str, message: str = "request signature verification failed") -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True, slots=True)
class SignatureParameters:
    label: str
    raw: str
    components: tuple[str, ...]
    created: int
    expires: int | None
    keyid: str
    nonce: str
    alg: str | None


@dataclass(frozen=True, slots=True)
class VerifiedSignature:
    label: str
    key_id: str
    created: int
    expires: int | None
    nonce: str
    components: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class _RequestParts:
    method: str
    path: str
    query: str
    authority: str
    headers: Mapping[str, str]


# --- Structured-field parsing ---------------------------------------------


def _split_top_level(value: str, separator: str) -> list[str]:
    """Split on ``separator`` outside quoted strings and parentheses."""
    parts: list[str] = []
    start = 0
    depth = 0
    in_quotes = False
    escaped = False
    for index, char in enumerate(value):
        if in_quotes:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_quotes = False
            continue
        if char == '"':
            in_quotes = True
        elif char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
            if depth < 0:
                raise SignatureError("malformed_signature_input")
        elif char == separator and depth == 0:
            parts.append(value[start:index])
            start = index + 1
    if in_quotes or depth != 0:
        raise SignatureError("malformed_signature_input")
    parts.append(value[start:])
    return parts


def _unquote(value: str) -> str:
    if len(value) < 2 or value[0] != '"' or value[-1] != '"':
        raise SignatureError("malformed_signature_input")
    body = value[1:-1]
    return re.sub(r"\\(.)", r"\1", body)


def _find_closing_paren(value: str) -> int:
    in_quotes = False
    escaped = False
    for index, char in enumerate(value):
        if in_quotes:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_quotes = False
            continue
        if char == '"':
            in_quotes = True
        elif char == ")":
            return index
    return -1


def _parse_inner_list(value: str) -> tuple[tuple[str, ...], str]:
    """Return ``(components, params_suffix)`` from a signature-params value."""
    if not value.startswith("("):
        raise SignatureError("malformed_signature_input")
    closing = _find_closing_paren(value)
    if closing < 0:
        raise SignatureError("malformed_signature_input")
    inner = value[1:closing]
    params_suffix = value[closing + 1 :]
    if params_suffix and not params_suffix.startswith(";"):
        raise SignatureError("malformed_signature_input")

    components: list[str] = []
    cursor = 0
    for match in _QUOTED_RE.finditer(inner):
        if inner[cursor : match.start()].strip():
            raise SignatureError("malformed_signature_input")
        components.append(_unquote(match.group(0)).lower())
        cursor = match.end()
    if inner[cursor:].strip():
        raise SignatureError("malformed_signature_input")
    if not components:
        raise SignatureError("empty_signature_components")
    if len(set(components)) != len(components):
        raise SignatureError("duplicate_signature_component")

    return tuple(components), params_suffix


def _parse_params(suffix: str) -> dict[str, str]:
    params: dict[str, str] = {}
    if not suffix:
        return params
    for chunk in _split_top_level(suffix.lstrip(";"), ";"):
        if not chunk:
            raise SignatureError("malformed_signature_input")
        if "=" not in chunk:
            raise SignatureError("malformed_signature_input")
        name, raw_value = chunk.split("=", 1)
        name = name.strip().lower()
        if name not in _ALLOWED_PARAMS:
            raise SignatureError("unsupported_signature_param")
        if name in params:
            raise SignatureError("duplicate_signature_param")
        raw_value = raw_value.strip()
        if raw_value.startswith('"'):
            params[name] = _unquote(raw_value)
        elif re.fullmatch(r"[0-9]{1,12}", raw_value):
            params[name] = raw_value
        else:
            raise SignatureError("malformed_signature_input")
    return params


def parse_signature_input(header_value: str) -> SignatureParameters:
    """Parse exactly one signature from ``Signature-Input``.

    Multiple labels are rejected: accepting one of several would create
    ambiguity about which signature the verifier is meant to trust.
    """
    if not header_value or len(header_value) > MAX_HEADER_LENGTH:
        raise SignatureError("malformed_signature_input")

    members = [member.strip() for member in _split_top_level(header_value, ",") if member.strip()]
    if len(members) != 1:
        raise SignatureError("ambiguous_signature_input")
    member = members[0]
    if "=" not in member:
        raise SignatureError("malformed_signature_input")
    label, value = member.split("=", 1)
    label = label.strip().lower()
    value = value.strip()
    if not _LABEL_RE.fullmatch(label):
        raise SignatureError("malformed_signature_input")

    components, suffix = _parse_inner_list(value)
    params = _parse_params(suffix)

    created_raw = params.get("created")
    if created_raw is None:
        raise SignatureError("missing_created")
    keyid = params.get("keyid")
    if not keyid:
        raise SignatureError("missing_keyid")
    nonce = params.get("nonce")
    if not nonce or not _NONCE_RE.fullmatch(nonce):
        raise SignatureError("invalid_nonce")
    alg = params.get("alg")
    if alg is not None and alg.lower() != "ed25519":
        raise SignatureError("unsupported_algorithm")

    created = int(created_raw)
    expires_raw = params.get("expires")
    expires = int(expires_raw) if expires_raw is not None else None
    if expires is not None and expires <= created:
        raise SignatureError("invalid_expiry")

    return SignatureParameters(
        label=label,
        raw=value,
        components=components,
        created=created,
        expires=expires,
        keyid=keyid,
        nonce=nonce,
        alg=alg,
    )


def parse_signature_header(header_value: str) -> dict[str, bytes]:
    """Parse ``Signature`` as a dictionary of label -> raw signature bytes."""
    if not header_value or len(header_value) > MAX_HEADER_LENGTH:
        raise SignatureError("malformed_signature")
    signatures: dict[str, bytes] = {}
    for member in _split_top_level(header_value, ","):
        member = member.strip()
        if not member:
            continue
        if "=" not in member:
            raise SignatureError("malformed_signature")
        label, value = member.split("=", 1)
        label = label.strip().lower()
        value = value.strip()
        if not _LABEL_RE.fullmatch(label) or label in signatures:
            raise SignatureError("malformed_signature")
        if len(value) < 2 or not value.startswith(":") or not value.endswith(":"):
            raise SignatureError("malformed_signature")
        try:
            signatures[label] = base64.b64decode(value[1:-1], validate=True)
        except (binascii.Error, ValueError) as exc:
            raise SignatureError("malformed_signature") from exc
    if not signatures:
        raise SignatureError("malformed_signature")
    return signatures


# --- Canonicalisation ------------------------------------------------------


def content_digest(body: bytes) -> str:
    digest = base64.b64encode(hashlib.sha256(body).digest()).decode("ascii")
    return f"sha-256=:{digest}:"


def _parts_from_request(request: Request) -> _RequestParts:
    raw_path = request.scope.get("raw_path")
    if isinstance(raw_path, bytes) and raw_path:
        try:
            path = raw_path.decode("ascii")
        except UnicodeDecodeError as exc:
            raise SignatureError("invalid_request_target") from exc
    else:
        path = request.url.path

    raw_query = request.scope.get("query_string", b"")
    try:
        query_text = raw_query.decode("ascii") if isinstance(raw_query, bytes) else str(raw_query)
    except UnicodeDecodeError as exc:
        raise SignatureError("invalid_request_target") from exc
    query = f"?{query_text}" if query_text else "?"

    authority = (request.headers.get("host") or request.url.netloc or "").strip().lower()
    if not authority or any(char in authority for char in ' \t\r\n,@"'):
        raise SignatureError("invalid_authority")

    headers: dict[str, str] = {}
    for name in _ALLOWED_HEADER_COMPONENTS:
        values = request.headers.getlist(name)
        if values:
            headers[name] = ", ".join(value.strip() for value in values)
    return _RequestParts(
        method=request.method,
        path=path,
        query=query,
        authority=authority,
        headers=headers,
    )


def _component_value(parts: _RequestParts, component: str) -> str:
    if component == "@method":
        return parts.method.upper()
    if component == "@path":
        return parts.path
    if component == "@query":
        return parts.query
    if component == "@authority":
        return parts.authority
    if component in _ALLOWED_HEADER_COMPONENTS:
        value = parts.headers.get(component, "")
        if "\r" in value or "\n" in value:
            raise SignatureError("invalid_header_value")
        return value
    raise SignatureError("unsupported_signature_component")


def _build_base(parts: _RequestParts, params: SignatureParameters) -> bytes:
    lines = [
        f'"{component}": {_component_value(parts, component)}' for component in params.components
    ]
    lines.append(f'"@signature-params": {params.raw}')
    return "\n".join(lines).encode("utf-8")


def _verify_content_digest(header_value: str, body: bytes) -> None:
    match = _DIGEST_RE.search(header_value)
    if match is None:
        raise SignatureError("missing_content_digest")
    try:
        expected = base64.b64decode(match.group(1), validate=True)
    except (binascii.Error, ValueError) as exc:
        raise SignatureError("malformed_content_digest") from exc
    actual = hashlib.sha256(body).digest()
    if not hmac.compare_digest(expected, actual):
        raise SignatureError("content_digest_mismatch")


# --- Verification ----------------------------------------------------------


async def verify_request_signature(
    request: Request,
    *,
    body: bytes,
    public_key: bytes,
    expected_key_id: str,
    redis: Redis,
    max_age_seconds: int,
    clock_skew_seconds: int = 0,
    now: int | None = None,
) -> VerifiedSignature:
    """Verify a signed request and atomically consume its nonce.

    The nonce is consumed only *after* the signature verifies, so an attacker
    cannot burn a legitimate agent's nonces without the private key.
    """
    signature_input = request.headers.get(SIGNATURE_INPUT_HEADER)
    signature_header = request.headers.get(SIGNATURE_HEADER)
    if not signature_input or not signature_header:
        raise SignatureError("missing_signature")

    params = parse_signature_input(signature_input)
    signatures = parse_signature_header(signature_header)
    signature = signatures.get(params.label)
    if signature is None:
        raise SignatureError("signature_label_mismatch")

    if not hmac.compare_digest(params.keyid, expected_key_id):
        raise SignatureError("key_id_mismatch")

    moment = int(time.time()) if now is None else int(now)
    skew = max(0, min(clock_skew_seconds, MAX_CLOCK_SKEW_SECONDS))
    max_age = max(1, max_age_seconds)
    if params.created > moment + skew:
        raise SignatureError("signature_in_future")
    if params.created < moment - max_age - skew:
        raise SignatureError("signature_expired")
    if params.expires is not None:
        if params.expires <= moment:
            raise SignatureError("signature_expired")
        if params.expires - params.created > max_age:
            raise SignatureError("signature_window_too_long")

    missing = _REQUIRED_COMPONENTS.difference(params.components)
    if missing:
        raise SignatureError("missing_required_component")
    for component in params.components:
        if component not in _DERIVED_COMPONENTS and component not in _ALLOWED_HEADER_COMPONENTS:
            raise SignatureError("unsupported_signature_component")

    parts = _parts_from_request(request)
    if parts.query != "?" and "@query" not in params.components:
        raise SignatureError("unsigned_query")
    if body and CONTENT_DIGEST_HEADER not in params.components:
        raise SignatureError("unsigned_body")

    if CONTENT_DIGEST_HEADER in params.components:
        digest_header = parts.headers.get(CONTENT_DIGEST_HEADER)
        if not digest_header:
            raise SignatureError("missing_content_digest")
        _verify_content_digest(digest_header, body)
    elif body:
        raise SignatureError("unsigned_body")

    base = _build_base(parts, params)
    try:
        public_key_from_raw(public_key).verify(signature, base)
    except InvalidSignature as exc:
        raise SignatureError("invalid_signature") from exc

    replay_key = f"aegis:http-sig:{expected_key_id}:{params.nonce}"
    # TTL is the remaining validity of the signature: min(expires, created + max_age) - moment
    signature_expiry = params.expires if params.expires is not None else params.created + max_age
    replay_ttl = max(1, signature_expiry - moment)
    fresh = await redis.set(replay_key, "1", nx=True, ex=replay_ttl)
    if not fresh:
        raise SignatureError("replayed_nonce")

    return VerifiedSignature(
        label=params.label,
        key_id=params.keyid,
        created=params.created,
        expires=params.expires,
        nonce=params.nonce,
        components=params.components,
    )


# --- Signing helper (agents, tests, docs) ---------------------------------


def _quote(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def sign_request(
    *,
    method: str,
    path: str,
    authority: str,
    private_key: Ed25519PrivateKey,
    key_id: str,
    query: str = "",
    headers: Mapping[str, str] | None = None,
    body: bytes = b"",
    nonce: str | None = None,
    created: int | None = None,
    expires: int | None = None,
    label: str = DEFAULT_LABEL,
) -> tuple[str, str]:
    """Return ``(Signature-Input, Signature)`` header values for a request.

    This is the reference implementation used by the test-suite and the
    documented agent SDK; production agents are expected to implement the same
    canonicalisation in their own language.
    """
    if not _LABEL_RE.fullmatch(label):
        raise ValueError("invalid signature label")
    if nonce is not None and not _NONCE_RE.fullmatch(nonce):
        raise ValueError("invalid nonce")

    supplied = {name.lower(): value for name, value in (headers or {}).items()}
    unknown = set(supplied).difference(_ALLOWED_HEADER_COMPONENTS)
    if unknown:
        raise ValueError(f"unsupported signed headers: {sorted(unknown)}")

    if body and CONTENT_DIGEST_HEADER not in supplied:
        supplied[CONTENT_DIGEST_HEADER] = content_digest(body)
    if not body:
        supplied.pop(CONTENT_DIGEST_HEADER, None)

    components: list[str] = ["@method", "@path"]
    normalized_query = query if query.startswith("?") else (f"?{query}" if query else "?")
    if normalized_query != "?":
        components.append("@query")
    components.append("@authority")
    if body:
        components.append(CONTENT_DIGEST_HEADER)
    for name in sorted(supplied):
        if name not in components:
            components.append(name)

    moment = int(time.time()) if created is None else int(created)
    if expires is None:
        expires = moment + 300
    if expires <= moment:
        raise ValueError("expires must be after created")
    nonce = nonce or secrets.token_urlsafe(16)

    component_list = "(" + " ".join(_quote(component) for component in components) + ")"
    params_raw = (
        f"{component_list};created={moment};expires={expires};"
        f"keyid={_quote(key_id)};nonce={_quote(nonce)};alg=\"ed25519\""
    )

    parts = _RequestParts(
        method=method,
        path=path,
        query=normalized_query,
        authority=authority.strip().lower(),
        headers=supplied,
    )
    params = SignatureParameters(
        label=label,
        raw=params_raw,
        components=tuple(components),
        created=moment,
        expires=expires,
        keyid=key_id,
        nonce=nonce,
        alg="ed25519",
    )
    signature = private_key.sign(_build_base(parts, params))
    encoded = base64.b64encode(signature).decode("ascii")
    return f"{label}={params_raw}", f"{label}=:{encoded}:"
