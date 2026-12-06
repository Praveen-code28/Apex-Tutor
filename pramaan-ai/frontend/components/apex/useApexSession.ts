"use client";

import { useCallback, useEffect, useState } from "react";

import { ApiError, getSession, getSessionGraph } from "@/lib/api";
import type { CurriculumGraph, SessionDetail } from "@/lib/types";

export function useApexSession(sessionId: string) {
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [graph, setGraph] = useState<CurriculumGraph | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const [detail, curriculum] = await Promise.all([
        getSession(sessionId),
        getSessionGraph(sessionId),
      ]);
      setSession(detail);
      setGraph(curriculum);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? `${err.message} (HTTP ${err.status})`
          : "Could not reach the studio API. Is the server running on port 8000?",
      );
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshGraph = useCallback(async () => {
    try {
      const [detail, curriculum] = await Promise.all([
        getSession(sessionId),
        getSessionGraph(sessionId),
      ]);
      setSession(detail);
      setGraph(curriculum);
    } catch {
      // A stale graph is acceptable; the current mastery remains visible.
    }
  }, [sessionId]);

  return { session, graph, error, loading, load, refreshGraph, setSession };
}
