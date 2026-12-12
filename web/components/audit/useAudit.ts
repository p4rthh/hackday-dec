"use client";

// One audit at a time: streamed from the service, or replayed from the cached recording
// when the service is not configured or unreachable. Starting a new one cancels the last.
import { useCallback, useEffect, useRef, useState } from "react";

import { apiUrl, hasLiveApi } from "@/lib/api";
import { findStaticCase, loadStaticRecording } from "@/lib/cases";
import type { AuditEvent, Dossier } from "@/lib/contract";

export type Query = { case: string } | { text: string };

export interface Audit {
  status: "idle" | "running" | "done" | "failed";
  /** "service" streams from the backend, "replay" plays the recording in the browser */
  source: "service" | "replay" | null;
  events: AuditEvent[];
  dossier: Dossier | null;
  error: string | null;
}

const IDLE: Audit = { status: "idle", source: null, events: [], dossier: null, error: null };

export function useAudit() {
  const [audit, setAudit] = useState<Audit>(IDLE);
  const cancel = useRef<() => void>(() => {});

  const replay = useCallback((slug: string) => {
    const controller = new AbortController();
    const timers: number[] = [];
    let cancelled = false;
    cancel.current = () => {
      cancelled = true;
      controller.abort();
      timers.forEach(clearTimeout);
    };

    setAudit({ ...IDLE, status: "running", source: "replay" });

    loadStaticRecording(slug, controller.signal)
      .then((recording) => {
        if (cancelled) return;
        let at = 0;
        for (const event of recording.events) {
          // the service paces its replay the same way
          at += Math.min(3000, Math.max(600, event.duration_ms ?? 0)) * (event.status === "started" ? 0.2 : 1);
          timers.push(window.setTimeout(() => setAudit((a) => ({ ...a, events: [...a.events, event] })), at));
        }
        timers.push(
          window.setTimeout(() => setAudit((a) => ({ ...a, status: "done", dossier: recording })), at + 300),
        );
      })
      .catch((error: unknown) => {
        if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return;
        setAudit({ ...IDLE, status: "failed", error: "Could not load the cached recording for this case." });
      });
  }, []);

  const run = useCallback(
    (query: Query) => {
      cancel.current();
      const cached = findStaticCase(query);

      if (!hasLiveApi) {
        if (cached) return replay(cached.slug);
        setAudit({
          ...IDLE,
          status: "failed",
          error:
            "Static demo mode only replays the cached cases. Pick a cached case on the left, or set NEXT_PUBLIC_GEOAUDIT_API to audit live claims.",
        });
        return;
      }

      const params = new URLSearchParams("case" in query && cached ? { case: cached.slug } : query);
      const stream = new EventSource(apiUrl(`/agent/audit/stream?${params}`));
      let received = 0;
      cancel.current = () => stream.close();
      setAudit({ ...IDLE, status: "running", source: "service" });
      const fail = (error: string) => {
        stream.close();
        setAudit((a) => ({ ...a, status: "failed", error }));
      };
      stream.addEventListener("audit", (message) => {
        received++;
        const event = JSON.parse((message as MessageEvent).data) as AuditEvent;
        setAudit((a) => ({ ...a, events: [...a.events, event] }));
      });
      stream.addEventListener("dossier", (message) => {
        stream.close();
        const dossier = JSON.parse((message as MessageEvent).data) as Dossier;
        setAudit((a) => ({ ...a, status: "done", dossier }));
      });
      stream.addEventListener("failed", (message) => fail(JSON.parse((message as MessageEvent).data).message));
      stream.onerror = () => {
        if (received) return fail("The connection to the audit service dropped. Run the audit again.");
        stream.close();
        if (cached) return replay(cached.slug);
        fail(
          "The audit service did not take this claim. It may not be running, or it is in demo mode, which only audits the recorded cases.",
        );
      };
    },
    [replay],
  );

  const reset = useCallback(() => {
    cancel.current();
    setAudit(IDLE);
  }, []);

  /** Shows an audit that has already been run, such as one from a scan's watchlist. */
  const show = useCallback((dossier: Dossier, source: "service" | "replay" = "service") => {
    cancel.current();
    setAudit({ ...IDLE, status: "done", source, events: dossier.events, dossier });
  }, []);

  useEffect(() => () => cancel.current(), []);

  return { audit, run, reset, show };
}
