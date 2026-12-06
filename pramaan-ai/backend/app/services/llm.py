from __future__ import annotations

import hashlib
import json
import logging
import math
import re
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any

import httpx

from app.config import Settings

logger = logging.getLogger("apex.llm")


class LLMUnavailable(RuntimeError):
    pass


@dataclass(frozen=True)
class LLMResponse:
    text: str
    provider: str
    model: str | None = None
    degraded: bool = False
    error: str | None = None


@dataclass(frozen=True)
class EmbeddingResult:
    vectors: list[list[float]]
    model: str
    degraded: bool = False


@dataclass
class LLMClient:
    settings: Settings
    http: httpx.AsyncClient
    errors: list[str] = field(default_factory=list)

    @property
    def descriptions(self) -> dict[str, str]:
        return {
            "chat": "ollama",
            "critic": "ollama",
            "embeddings": "ollama",
        }

    # ── chat ──────────────────────────────────────────────────
    async def generate(
        self,
        *,
        system: str,
        messages: list[dict[str, str]],
        fallback: str,
        json_schema: dict[str, Any] | None = None,
        temperature: float = 0.4,
        max_tokens: int = 1200,
    ) -> LLMResponse:
        model = self.settings.primary_local_model
        try:
            text = await self._ollama_chat(
                system,
                messages,
                json_schema,
                temperature,
                max_tokens,
                model=model,
            )
            return LLMResponse(text, "ollama", model)
        except Exception as exc:  # noqa: BLE001 - local fallback is intentional
            message = f"ollama: {type(exc).__name__}: {exc}"
            self.errors.append(message)
            logger.warning("Ollama chat failed: %s", message)
            if self.settings.is_production:
                raise LLMUnavailable(message) from exc
            return LLMResponse(fallback, "offline", None, degraded=True, error=message)

    async def judge_leakage(
        self,
        *,
        system: str,
        user: str,
        schema: dict[str, Any],
    ) -> tuple[dict[str, Any] | None, str | None]:
        """Return (judgement, provider). None means no semantic judge was reachable."""
        try:
            text = await self._ollama_chat(
                system,
                [{"role": "user", "content": user}],
                schema,
                0.0,
                500,
                model=self.settings.ollama_critic_model or None,
            )
            parsed = extract_json(text)
            if isinstance(parsed, dict):
                return parsed, "ollama"
        except Exception as exc:  # noqa: BLE001
            logger.warning("Ollama critic failed: %s", exc)
        return None, None

    async def _ollama_chat(
        self,
        system: str,
        messages: list[dict[str, str]],
        schema: dict[str, Any] | None,
        temperature: float,
        max_tokens: int,
        model: str | None = None,
    ) -> str:
        body: dict[str, Any] = {
            "model": model or self.settings.primary_local_model,
            "messages": [{"role": "system", "content": system}, *messages],
            "stream": False,
            "options": {"temperature": temperature, "num_predict": max_tokens},
            # Reasoning models otherwise put the answer in `message.thinking`
            # and leave `message.content` empty.
            "think": self.settings.ollama_think,
        }
        if schema:
            body["format"] = schema
        response = await self.http.post(
            f"{self.settings.ollama_base_url.rstrip('/')}/api/chat",
            json=body,
            timeout=httpx.Timeout(180, connect=5),
        )
        response.raise_for_status()
        data = response.json()
        text = (data.get("message") or {}).get("content", "").strip()
        if not text:
            raise RuntimeError("Ollama returned an empty completion")
        return text

    # ── embeddings ────────────────────────────────────────────
    async def embed(self, texts: list[str]) -> EmbeddingResult:
        if not texts:
            return EmbeddingResult([], "none")
        try:
            vectors = await self._ollama_embed(texts)
            return EmbeddingResult(vectors, self.settings.ollama_embedding_model)
        except Exception as exc:  # noqa: BLE001 - dev fallback is intentional
            self.errors.append(f"ollama embeddings: {type(exc).__name__}: {exc}")
            logger.warning("Ollama embeddings failed: %s", exc)
            if self.settings.is_production or not self.settings.allow_hash_embeddings:
                raise LLMUnavailable(f"Ollama embeddings failed: {exc}") from exc
            model = f"dev-hash-{self.settings.embedding_dim}"
            return EmbeddingResult(
                [hash_embedding(text, self.settings.embedding_dim) for text in texts],
                model,
                degraded=True,
            )

    async def _ollama_embed(self, texts: list[str]) -> list[list[float]]:
        response = await self.http.post(
            f"{self.settings.ollama_base_url.rstrip('/')}/api/embed",
            json={"model": self.settings.ollama_embedding_model, "input": texts},
            timeout=httpx.Timeout(120, connect=5),
        )
        response.raise_for_status()
        vectors = response.json().get("embeddings") or []
        if len(vectors) != len(texts):
            raise RuntimeError("Ollama embedding count mismatch")
        for vector in vectors:
            if len(vector) != self.settings.embedding_dim:
                raise RuntimeError(
                    f"Ollama embedding dimension {len(vector)} != {self.settings.embedding_dim}"
                )
        return [_normalise(vector) for vector in vectors]

    async def aclose(self) -> None:
        await self.http.aclose()


# ── helpers ───────────────────────────────────────────────────
def _normalise(values: list[float]) -> list[float]:
    norm = math.sqrt(sum(float(value) ** 2 for value in values))
    if norm <= 1e-12:
        return [0.0 for _ in values]
    return [float(value) / norm for value in values]


_TOKEN = re.compile(r"[a-zA-Z0-9]+")


def hash_embedding(text: str, dimensions: int = 768) -> list[float]:
    """Deterministic signed feature hashing. Development fallback, not semantic."""
    vector = [0.0] * dimensions
    tokens = [token.lower() for token in _TOKEN.findall(text)]
    features: list[tuple[str, float]] = [(token, 1.0) for token in tokens]
    features.extend(
        (f"{left}_{right}", 0.5) for left, right in zip(tokens, tokens[1:], strict=False)
    )
    for feature, weight in features:
        digest = hashlib.sha256(feature.encode("utf-8")).digest()
        index = int.from_bytes(digest[:8], "big") % dimensions
        sign = 1.0 if digest[8] & 1 else -1.0
        vector[index] += sign * weight
    return _normalise(vector)


_FENCE = re.compile(r"```[a-zA-Z0-9_-]*\s*(.*?)\s*```", re.DOTALL)
_SPECIAL_TOKEN = re.compile(r"<\|[^|>]+\|>")
_MISSING = object()


def _iter_json_candidates(text: str) -> Iterator[str]:
    """Yield balanced JSON-looking spans, ignoring prose around them.

    The scanner is string-aware, so braces inside JSON strings do not affect
    depth. It also recovers nested objects when the outer wrapper is malformed
    or truncated by the model.
    """
    length = len(text)
    index = 0
    while index < length:
        if text[index] not in "[{":
            index += 1
            continue

        stack: list[str] = []
        in_string = False
        escaped = False
        for end in range(index, length):
            char = text[end]
            if in_string:
                if escaped:
                    escaped = False
                elif char == "\\":
                    escaped = True
                elif char == '"':
                    in_string = False
                continue

            if char == '"':
                in_string = True
            elif char in "[{":
                stack.append(char)
            elif char in "]}":
                if not stack:
                    break
                opener = stack.pop()
                if (opener == "{" and char != "}") or (opener == "[" and char != "]"):
                    break
                if not stack:
                    yield text[index : end + 1]
                    index = end
                    break
        index += 1


def _try_json(candidate: str) -> Any:
    try:
        return json.loads(candidate)
    except (json.JSONDecodeError, TypeError):
        return _MISSING


def extract_json(text: str) -> Any:
    """Extract the first useful JSON object/array from model output.

    Local models often prepend conversational filler ("Here is the output:"),
    wrap the payload in markdown fences, or append a short explanation. We
    ignore all of that and parse balanced JSON spans instead of relying on the
    first `{` / last `}` heuristic.
    """
    if not text:
        return None

    cleaned = _SPECIAL_TOKEN.sub("", text.strip().lstrip("\ufeff"))

    # Prefer fenced payloads, then the raw response, then balanced spans.
    candidates: list[str] = [match.group(1).strip() for match in _FENCE.finditer(cleaned)]
    candidates.append(cleaned)
    candidates.extend(_iter_json_candidates(cleaned))

    for candidate in candidates:
        parsed = _try_json(candidate)
        if parsed is _MISSING:
            continue
        # Ignore empty noise such as the `{}` a model may leave in prose.
        if isinstance(parsed, (dict, list)) and not parsed:
            continue
        return parsed

    return None
