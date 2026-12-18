"use client";

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

type MaintenanceContextValue = {
  enabled: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};

const MaintenanceContext = createContext<MaintenanceContextValue>({
  enabled: false,
  loading: true,
  error: null,
  refresh: async () => {},
});

export function MaintenanceModeProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/ops/maintenance", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Maintenance status request failed (${response.status}).`);
      }
      const status: { enabled?: unknown } = await response.json();
      if (typeof status.enabled !== "boolean") {
        throw new Error("Maintenance status response was invalid.");
      }
      setEnabled(status.enabled);
      setError(null);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Maintenance status is temporarily unavailable.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (active) await refresh();
      if (active) timer = setTimeout(poll, 60_000);
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [refresh]);

  return (
    <MaintenanceContext.Provider value={{ enabled, loading, error, refresh }}>
      {enabled && (
        <div
          role="status"
          aria-live="polite"
          className="border-b border-amber-500/40 bg-amber-950/70 px-4 py-3 text-center text-sm text-amber-100"
        >
          We’re performing maintenance. You can continue browsing, but changes
          cannot be saved right now. Your drafts remain available.
        </div>
      )}
      {error && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-center gap-3 border-b border-amber-500/40 bg-amber-950/70 px-4 py-3 text-sm text-amber-100"
        >
          <span>Service status could not be checked. A write may be unavailable.</span>
          <button type="button" className="underline" onClick={() => void refresh()}>
            Retry
          </button>
        </div>
      )}
      {children}
    </MaintenanceContext.Provider>
  );
}

export function useMaintenanceMode() {
  return useContext(MaintenanceContext);
}
