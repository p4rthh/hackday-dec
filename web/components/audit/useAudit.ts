"use client";

// One audit at a time. A recorded case replays from the cached recording unless a live run is
// asked for; everything else is streamed from the service. Starting a new one cancels the last.
import { useCallback, useEffect, useRef, useState } from "react";

import { apiUrl, checkService, hasLiveApi } from "@/lib/api";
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
  /** why a replay is showing when something else was asked for */
  note: string | null;
}

const IDLE: Audit = { status: "idle", source: null, events: [], dossier: null, error: null, note: null };

export function useAudit() {
  const [audit, setAudit] = useState<Audit>(IDLE);
  const cancel = useRef<() => void>(() => {});

  const replay = useCallback((slug: string, note: string | null = null) => {
    const controller = new AbortController();
    const timers: number[] = [];
    let cancelled = false;
    cancel.current = () => {
      cancelled = true;
      controller.abort();
      timers.forEach(clearTimeout);
    };

    setAudit({ ...IDLE, status: "running", source: "replay", note });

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
    (query: Query, { live = false } = {}) => {
      cancel.current();
      const cached = findStaticCase(query);

      if (cached && !live) return replay(cached.slug);
      if (!hasLiveApi) {
        setAudit({
          ...IDLE,
          status: "failed",
          error: "Static demo mode only replays the cached cases. Pick a cached case below.",
        });
        return;
      }

      let stream: EventSource | null = null;
      let cancelled = false;
      cancel.current = () => {
        cancelled = true;
        stream?.close();
      };
      setAudit({ ...IDLE, status: "running", source: "service" });
      const fail = (error: string) => {
        stream?.close();
        setAudit((a) => ({ ...a, status: "failed", error }));
      };
      // a recorded case always has something true to show for itself; anything else does not
      const recorded = (slug: string) => {
        stream?.close();
        replay(slug, "The live run did not go through, so this is the recorded audit of this case.");
      };

      checkService().then(({ up }) => {
        if (cancelled) return;
        if (!up) {
          if (cached) return recorded(cached.slug);
          return fail("The audit service is asleep or unreachable. Try again in a minute, or pick a cached case.");
        }
        const params = new URLSearchParams("case" in query && cached ? { case: cached.slug } : query);
        stream = new EventSource(apiUrl(`/agent/audit/stream?${params}`));
        let received = 0;
        stream.addEventListener("audit", (message) => {
          received++;
          const event = JSON.parse((message as MessageEvent).data) as AuditEvent;
          setAudit((a) => ({ ...a, events: [...a.events, event] }));
        });
        stream.addEventListener("dossier", (message) => {
          stream?.close();
          const dossier = JSON.parse((message as MessageEvent).data) as Dossier;
          setAudit((a) => ({ ...a, status: "done", dossier }));
        });
        stream.addEventListener("failed", (message) => {
          if (cached) return recorded(cached.slug);
          fail(JSON.parse((message as MessageEvent).data).message);
        });
        stream.onerror = () => {
          if (cached) return recorded(cached.slug);
          if (received) return fail("The connection to the audit service dropped. Run the audit again.");
          // busy, over quota and demo mode all look the same to an event stream
          fail("The audit service could not take this claim just now. Try again later, or pick a cached case.");
        };
      });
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
