"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { CheckCircle2 } from "@/components/icons";

export function useApexToast() {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const show = useCallback((next: string) => {
    setMessage(next);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  return { message, show };
}

export function ApexToast({ message }: { message: string | null }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`apex-shadow fixed bottom-6 right-6 z-[60] items-center gap-2.5 rounded-apex-lg bg-apex-on-surface px-4 py-3 text-apex-surface-lowest ${
        message ? "flex" : "hidden"
      }`}
    >
      <CheckCircle2 className="h-4 w-4 text-apex-primary-soft" />
      <span className="font-apex-label text-apex-label-md">{message}</span>
    </div>
  );
}
