"use client";

import { useRef, useState } from "react";

import { Loader, Mic, Square } from "@/components/icons";
import { ApiError, transcribe } from "@/lib/api";

interface ApexVoiceMicProps {
  disabled?: boolean;
  onTranscript: (text: string) => void;
  onError?: (message: string) => void;
}

type State = "idle" | "recording" | "transcribing";

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function ApexVoiceMic({ disabled = false, onTranscript, onError }: ApexVoiceMicProps) {
  const [state, setState] = useState<State>("idle");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const stoppedRef = useRef<Promise<void> | null>(null);

  function report(message: string) {
    onError?.(message);
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia) {
      report("This browser does not expose microphone capture.");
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
      report(message);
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
      report("That clip was too short — hold the mic a little longer.");
      return;
    }

    try {
      const extension = mimeType.includes("mp4")
        ? "mp4"
        : mimeType.includes("ogg")
          ? "ogg"
          : "webm";
      const result = await transcribe(blob, `apex-tutor.${extension}`);
      onTranscript(result.transcript);
      setState("idle");
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) {
        report("Voice is offline: set SARVAM_API_KEY on the API to enable Sarvam STT.");
      } else {
        report(err instanceof ApiError ? err.message : "Transcription failed.");
      }
      setState("idle");
    }
  }

  const busy = state === "transcribing";

  return (
    <button
      type="button"
      onClick={state === "recording" ? stopRecording : startRecording}
      disabled={disabled || busy}
      aria-label={state === "recording" ? "Stop recording" : "Voice input"}
      title="Voice input (Sarvam STT when configured)"
      className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-apex-full transition-colors duration-150 disabled:opacity-50 ${
        state === "recording"
          ? "bg-apex-tertiary-container text-apex-on-tertiary-container"
          : "bg-apex-surface-low text-apex-on-surface-variant hover:bg-apex-surface-container hover:text-apex-on-surface"
      }`}
    >
      {busy ? (
        <Loader className="h-5 w-5" />
      ) : state === "recording" ? (
        <Square className="h-3.5 w-3.5" />
      ) : (
        <Mic className="h-5 w-5" />
      )}
      {state === "recording" && (
        <span className="absolute inset-0 -z-10 animate-ping rounded-apex-full bg-apex-tertiary/30" />
      )}
    </button>
  );
}
