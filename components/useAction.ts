"use client";

import { useState, useCallback } from "react";

/**
 * Wraps a Convex mutation so the UI can show the server's own error text.
 * The point is that the thrown AuthError from Convex is what the user sees,
 * which keeps the client honest about where authorisation actually happens.
 */
export function useGuardedAction() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      // Convex prefixes server errors; show the human part.
      const match = raw.match(/Uncaught \w*Error:\s*(.+?)(\s+at\s|$)/);
      setError(match?.[1] ?? raw);
    } finally {
      setBusy(false);
    }
  }, []);

  return { run, error, busy, clearError: () => setError(null) };
}
