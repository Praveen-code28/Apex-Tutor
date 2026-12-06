from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response

from app.api.deps import get_runtime
from app.schemas import STTOut, TTSIn
from app.services.runtime import Runtime
from app.services.sarvam import SarvamUnavailable

router = APIRouter(prefix="/voice", tags=["voice"])
MAX_AUDIO_BYTES = 12 * 1024 * 1024


@router.post("/stt", response_model=STTOut)
async def speech_to_text(
    file: UploadFile = File(...),
    runtime: Runtime = Depends(get_runtime),
) -> STTOut:
    content = await file.read()
    if not content:
        raise HTTPException(status_code=422, detail="empty audio upload")
    if len(content) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="audio file is larger than 12 MB")
    if not (file.content_type or "").startswith(("audio/", "video/")):
        raise HTTPException(status_code=415, detail="upload an audio file")

    try:
        result = await runtime.sarvam.transcribe(
            filename=file.filename or "recording.webm",
            content=content,
            content_type=file.content_type or "audio/webm",
        )
    except SarvamUnavailable:
        raise
    transcript = result.get("transcript") or ""
    if not transcript:
        raise HTTPException(status_code=422, detail="no speech detected")
    return STTOut(
        transcript=transcript,
        language_code=result.get("language_code"),
        provider="sarvam/saaras",
    )


@router.post("/tts")
async def text_to_speech(
    payload: TTSIn,
    runtime: Runtime = Depends(get_runtime),
) -> Response:
    audio, media_type = await runtime.sarvam.synthesize(
        text=payload.text,
        speaker=payload.speaker,
    )
    return Response(
        content=audio,
        media_type=media_type,
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": 'inline; filename="apex-tutor.wav"',
        },
    )
