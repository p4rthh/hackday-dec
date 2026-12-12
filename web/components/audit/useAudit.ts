"use client";

// One audit at a time: streamed from the service, or replayed from the cached recording
// when the service is not running. Starting a new one cancels the last.
import { useCallback, useEffect, useRef, useState } from "react";

import { dossier as recording } from "@/lib/case";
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

  const replay = useCallback(() => {
    const timers: number[] = [];
    let at = 0;
    setAudit({ ...IDLE, status: "running", source: "replay" });
    for (const event of recording.events) {
      // the service paces its replay the same way
      at += Math.min(3000, Math.max(600, event.duration_ms ?? 0)) * (event.status === "started" ? 0.2 : 1);
      timers.push(window.setTimeout(() => setAudit((a) => ({ ...a, events: [...a.events, event] })), at));
    }
    timers.push(window.setTimeout(() => setAudit((a) => ({ ...a, status: "done", dossier: recording })), at + 300));
    cancel.current = () => timers.forEach(clearTimeout);
  }, []);

  const run = useCallback(
    (query: Query) => {
      cancel.current();
      const stream = new EventSource(`/api/agent/audit/stream?${new URLSearchParams(query)}`);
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
        if ("case" in query) return replay();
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

  useEffect(() => () => cancel.current(), []);

  return { audit, run, reset };
}
