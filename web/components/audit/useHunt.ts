"use client";

// One scan at a time: streamed from the hunter service, or an example when it is not there.
import { useCallback, useEffect, useRef, useState } from "react";

import { apiUrl, checkService, hasLiveApi } from "@/lib/api";
import type { AuditEvent } from "@/lib/contract";
import { EXAMPLE, readScan, type Watchlist } from "@/lib/hunter";

export interface Hunt {
  status: "idle" | "running" | "done" | "failed";
  source: "service" | "example" | null;
  region: string;
  events: AuditEvent[];
  watchlist: Watchlist | null;
  error: string | null;
  /** why the recorded scan is showing when a live one was asked for */
  note: string | null;
}

const IDLE: Hunt = { status: "idle", source: null, region: "", events: [], watchlist: null, error: null, note: null };

export function useHunt() {
  const [hunt, setHunt] = useState<Hunt>(IDLE);
  const cancel = useRef<() => void>(() => {});

  const example = useCallback((region: string, note: string | null = null) => {
    setHunt({ ...IDLE, status: "running", source: "example", region, note });
    const timers = EXAMPLE.events.map((event, i) =>
      window.setTimeout(() => setHunt((h) => ({ ...h, events: [...h.events, event] })), 350 * (i + 1)),
    );
    timers.push(
      window.setTimeout(
        () => setHunt((h) => ({ ...h, status: "done", watchlist: EXAMPLE })),
        350 * (EXAMPLE.events.length + 1),
      ),
    );
    cancel.current = () => timers.forEach(clearTimeout);
  }, []);

  const run = useCallback(
    async (region: string, live = false) => {
      cancel.current();
      // the recorded district replays at once; the static deployment has no service to ask
      if (!hasLiveApi || (!live && region.toLowerCase() === EXAMPLE.region.toLowerCase())) return example(region);
      const abort = new AbortController();
      cancel.current = () => abort.abort();
      setHunt({ ...IDLE, status: "running", source: "service", region });
      const { up } = await checkService();
      if (abort.signal.aborted) return;
      if (!up) return example(region);
      const fail = (error: string) => {
        // the recorded district falls back to its own scan; no other place is shown in its stead
        if (region.toLowerCase() === EXAMPLE.region.toLowerCase()) {
          abort.abort();
          return example(region, "The live scan did not go through.");
        }
        setHunt((h) => ({ ...h, status: "failed", error }));
      };
      try {
        const response = await fetch(apiUrl("/hunter/scan"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
          body: JSON.stringify({ region }),
          signal: abort.signal,
        });
        if (!response.ok) {
          // not running (the proxy answers 500 or 502), or not deployed (no such route)
          if (response.status === 500 || response.status === 502) return example(region);
          const detail = await response
            .json()
            .then((body) => body.detail)
            .catch(() => null);
          if (response.status === 404 && (!detail || detail === "Not Found")) return example(region);
          // e.g. demo mode, which only replays recorded districts
          return fail(typeof detail === "string" ? detail : "The hunter service did not take this district.");
        }
        if (!response.body) return fail("The hunter service sent nothing back.");
        let finished = false;
        await readScan(response.body, {
          event: (event) => {
            if (!abort.signal.aborted) setHunt((h) => ({ ...h, events: [...h.events, event] }));
          },
          watchlist: (watchlist) => {
            finished = true;
            setHunt((h) => ({ ...h, status: "done", watchlist }));
          },
          failed: (message) => {
            finished = true;
            fail(message);
          },
        });
        if (!finished) fail("The scan stopped before it finished. Run it again.");
      } catch {
        if (!abort.signal.aborted) fail("The connection to the hunter service dropped. Run the scan again.");
      }
    },
    [example],
  );

  useEffect(() => () => cancel.current(), []);

  return { hunt, run, example };
}
