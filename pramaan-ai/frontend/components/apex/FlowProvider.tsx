"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export interface ProbeAnswer {
  choice: string;
  confidence: number;
}

export interface DiagnosticRecord {
  goal: string;
  conceptSlug: string;
  conceptTitle: string;
  learnerName: string;
  confidence: number;
  answers: Record<string, ProbeAnswer>;
}

interface FlowState {
  diagnostic: DiagnosticRecord | null;
  sessionId: string | null;
  receiptId: string | null;
  lastConfidence: number;
}

export interface FlowContextValue extends FlowState {
  setDiagnostic: (record: DiagnosticRecord) => void;
  setSession: (sessionId: string) => void;
  setReceipt: (receiptId: string | null) => void;
  setLastConfidence: (confidence: number) => void;
  reset: () => void;
}

const STORAGE_KEY = "apex.flow.v1";

const EMPTY: FlowState = {
  diagnostic: null,
  sessionId: null,
  receiptId: null,
  lastConfidence: 0.6,
};

const FlowContext = createContext<FlowContextValue | null>(null);

function readStorage(): FlowState {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<FlowState>;
    return {
      diagnostic: parsed.diagnostic ?? null,
      sessionId: parsed.sessionId ?? null,
      receiptId: parsed.receiptId ?? null,
      lastConfidence:
        typeof parsed.lastConfidence === "number" ? parsed.lastConfidence : EMPTY.lastConfidence,
    };
  } catch {
    return EMPTY;
  }
}

export function FlowProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<FlowState>(EMPTY);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setState(readStorage());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Session storage can be unavailable in private windows; the flow still works.
    }
  }, [state, hydrated]);

  const setDiagnostic = useCallback((record: DiagnosticRecord) => {
    setState((previous) => ({
      ...previous,
      diagnostic: record,
      lastConfidence: record.confidence,
    }));
  }, []);

  const setSession = useCallback((sessionId: string) => {
    setState((previous) => ({ ...previous, sessionId, receiptId: null }));
  }, []);

  const setReceipt = useCallback((receiptId: string | null) => {
    setState((previous) => ({ ...previous, receiptId }));
  }, []);

  const setLastConfidence = useCallback((confidence: number) => {
    setState((previous) => ({
      ...previous,
      lastConfidence: Math.max(0, Math.min(1, confidence)),
    }));
  }, []);

  const reset = useCallback(() => setState(EMPTY), []);

  const value = useMemo<FlowContextValue>(
    () => ({ ...state, setDiagnostic, setSession, setReceipt, setLastConfidence, reset }),
    [state, setDiagnostic, setSession, setReceipt, setLastConfidence, reset],
  );

  return <FlowContext.Provider value={value}>{children}</FlowContext.Provider>;
}

export function useFlow(): FlowContextValue {
  const context = useContext(FlowContext);
  if (!context) {
    throw new Error("useFlow must be used inside FlowProvider");
  }
  return context;
}
