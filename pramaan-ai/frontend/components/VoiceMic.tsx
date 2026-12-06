"use client";

import { useRef, useState } from "react";

import { Mic, Loader, Square, AlertTriangle } from "@/components/icons";
import { ApiError, transcribe } from "@/lib/api";

interface VoiceMicProps {
  disabled?: boolean;
  onTranscript: (text: string) => void;
}

type State = "idle" | "recording" | "transcribing";

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function VoiceMic({ disabled = false, onTranscript }: VoiceMicProps) {
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const stoppedRef = useRef<Promise<void> | null>(null);

  async function startRecording() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser does not expose microphone capture.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      stoppedRef.current = new Promise<void>((resolve) => {
        recorder.onstop = () => {
          stream.getTracks().forEach((track) => track.stop());
          resolve();
        };
      });

      recorder.start();
      setState("recording");
    } catch (err) {
      const message =
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Microphone permission was blocked."
          : "Could not start the microphone.";
      setError(message);
      setState("idle");
    }
  }

  async function stopRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    setState("transcribing");
    recorder.stop();
    await stoppedRef.current;

    const mimeType = recorder.mimeType || "audio/webm";
    const blob = new Blob(chunksRef.current, { type: mimeType });
    chunksRef.current = [];
    recorderRef.current = null;

    if (blob.size < 500) {
      setState("idle");
      setError("That clip was too short — hold the mic a little longer.");
      return;
    }

    try {
      const extension = mimeType.includes("mp4") ? "mp4" : mimeType.includes("ogg") ? "ogg" : "webm";
      const result = await transcribe(blob, `apex-tutor.${extension}`);
      onTranscript(result.transcript);
      setState("idle");
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) {
        setError("Voice is offline: set SARVAM_API_KEY on the API to enable Sarvam STT.");
      } else {
        setError(err instanceof ApiError ? err.message : "Transcription failed.");
      }
      setState("idle");
    }
  }

  const busy = state === "transcribing";

  return (
    <div className="relative">
      <button
        type="button"
        className={`btn h-10 w-10 !rounded-full !p-0 ${
          state === "recording"
            ? "border-rose/60 bg-rose/15 text-rose"
            : "btn-ghost"
        }`}
        onClick={state === "recording" ? stopRecording : startRecording}
        disabled={disabled || busy}
        aria-label={state === "recording" ? "Stop recording" : "Record a voice message"}
        title="Sarvam voice input"
      >
        {busy ? (
          <Loader className="h-4 w-4" />
        ) : state === "recording" ? (
          <Square className="h-3.5 w-3.5" />
        ) : (
          <Mic className="h-4 w-4" />
        )}
        {state === "recording" && (
          <span className="absolute inset-0 -z-10 animate-ping rounded-full bg-rose/30" />
        )}
      </button>

      {error && (
        <div className="absolute bottom-12 right-0 z-20 w-64 rounded-lg border border-rose/40 bg-[#1a0d13] p-2.5 text-[0.68rem] leading-relaxed text-rose shadow-xl">
          <AlertTriangle className="mr-1 inline h-3 w-3" />
          {error}
          <button
            type="button"
            className="ml-2 underline decoration-rose/50"
            onClick={() => setError(null)}
          >
            dismiss
          </button>
        </div>
      )}
    </div>
  );
}
