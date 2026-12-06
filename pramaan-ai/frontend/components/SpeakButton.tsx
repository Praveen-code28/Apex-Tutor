"use client";

import { useEffect, useRef, useState } from "react";

import { Loader, Volume2, Square } from "@/components/icons";
import { ApiError, synthesize } from "@/lib/api";

interface SpeakButtonProps {
  text: string;
}

export function SpeakButton({ text }: SpeakButtonProps) {
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  async function toggle() {
    setError(null);
    if (state === "playing") {
      audioRef.current?.pause();
      setState("idle");
      return;
    }
    setState("loading");
    try {
      const blob = await synthesize(text.slice(0, 2200));
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => setState("idle");
      audio.onerror = () => {
        setState("idle");
        setError("Could not play the audio.");
      };
      await audio.play();
      setState("playing");
    } catch (err) {
      setState("idle");
      if (err instanceof ApiError && err.status === 503) {
        setError("Sarvam voice is not configured.");
      } else {
        setError(err instanceof ApiError ? err.message : "Speech synthesis failed.");
      }
    }
  }

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        className="btn btn-quiet !p-1.5"
        onClick={toggle}
        disabled={state === "loading"}
        aria-label={state === "playing" ? "Stop speech" : "Read this answer aloud"}
        title={error ?? "Sarvam text-to-speech"}
      >
        {state === "loading" ? (
          <Loader className="h-3.5 w-3.5" />
        ) : state === "playing" ? (
          <Square className="h-3 w-3" />
        ) : (
          <Volume2 className={`h-3.5 w-3.5 ${error ? "text-rose" : ""}`} />
        )}
      </button>
    </span>
  );
}
