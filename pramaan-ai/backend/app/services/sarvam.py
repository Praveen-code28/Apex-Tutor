from __future__ import annotations

import base64
from dataclasses import dataclass

import httpx

from app.config import Settings

SARVAM_BASE = "https://api.sarvam.ai"

# Apex Tutor is English-only, so every STT/TTS request pins the same locale and
# ignores any caller-supplied language. Code-mixing is never requested.
SARVAM_LANGUAGE_CODE = "en-US"


class SarvamUnavailable(RuntimeError):
    pass


@dataclass
class SarvamService:
    settings: Settings
    http: httpx.AsyncClient

    def _key(self) -> str:
        if not self.settings.sarvam_api_key:
            raise SarvamUnavailable(
                "Sarvam voice is not configured. Set SARVAM_API_KEY to enable STT/TTS."
            )
        return self.settings.sarvam_api_key

    async def transcribe(
        self,
        *,
        filename: str,
        content: bytes,
        content_type: str,
    ) -> dict[str, str | None]:
        key = self._key()
        data = {
            "model": self.settings.sarvam_stt_model,
            "mode": "transcribe",
            "language_code": SARVAM_LANGUAGE_CODE,
        }
        response = await self.http.post(
            f"{SARVAM_BASE}/speech-to-text",
            headers={"api-subscription-key": key},
            data=data,
            files={"file": (filename, content, content_type or "audio/webm")},
            timeout=httpx.Timeout(120, connect=10),
        )
        if response.status_code == 403:
            raise SarvamUnavailable("Sarvam rejected the API key (403).")
        response.raise_for_status()
        payload = response.json()
        return {
            "transcript": str(payload.get("transcript", "")).strip(),
            "language_code": payload.get("language_code") or SARVAM_LANGUAGE_CODE,
        }

    async def synthesize(
        self,
        *,
        text: str,
        speaker: str | None = None,
    ) -> tuple[bytes, str]:
        key = self._key()
        body = {
            "text": text,
            "language_code": SARVAM_LANGUAGE_CODE,
            "model": self.settings.sarvam_tts_model,
            "speaker": speaker or self.settings.sarvam_default_speaker,
        }
        response = await self.http.post(
            f"{SARVAM_BASE}/text-to-speech",
            headers={"api-subscription-key": key, "Content-Type": "application/json"},
            json=body,
            timeout=httpx.Timeout(120, connect=10),
        )
        if response.status_code == 403:
            raise SarvamUnavailable("Sarvam rejected the API key (403).")
        response.raise_for_status()
        payload = response.json()
        audios = payload.get("audios") or []
        if not audios:
            raise SarvamUnavailable("Sarvam returned no audio.")
        audio = base64.b64decode("".join(audios))
        return audio, "audio/wav"
