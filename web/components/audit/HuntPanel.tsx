"use client";

import { useEffect, useState } from "react";

import Check from "@/components/Check";
import HuntFeed from "@/components/HuntFeed";
import { apiUrl, hasLiveApi } from "@/lib/api";
import { EXAMPLE, EXAMPLE_DATE, huntSteps, liveRows, watchRows, type WatchItem } from "@/lib/hunter";

import type { Hunt } from "./useHunt";

interface Props {
  hunt: Hunt;
  run: (region: string, live?: boolean) => void;
  /** the service can search for real */
  live: boolean;
  example: (region: string) => void;
  open: (item: WatchItem) => void;
}

/** Districts the service holds a recorded scan for. */
function useRecorded(): string[] {
  const [regions, setRegions] = useState<string[]>([]);
  useEffect(() => {
    if (!hasLiveApi) return;
    fetch(apiUrl("/hunter/cases"))
      .then((response) => (response.ok ? response.json() : []))
      .then((cases: { region: string }[]) => setRegions(cases.map((c) => c.region)))
      .catch(() => {});
  }, []);
  return regions;
}

export default function HuntPanel({ hunt, run, example, open, live }: Props) {
  const [region, setRegion] = useState(hunt.region);
  const recorded = useRecorded();
  const steps = huntSteps(hunt.events);
  const rows = hunt.watchlist ? watchRows(hunt.watchlist) : liveRows(hunt.events);
  const checkable = hunt.watchlist?.items.filter((item) => item.checkability.checkable) ?? [];
  const running = hunt.status === "running";

  return (
    <>
      <form
        className="rail-part"
        onSubmit={(event) => {
          event.preventDefault();
          run(region.trim());
        }}
      >
        <h1>Name a district</h1>
        <label className="sr-only" htmlFor="region">
          District
        </label>
        <input
          id="region"
          className="field"
          list="recorded-regions"
          maxLength={120}
          value={region}
          placeholder="District or city"
          onChange={(event) => setRegion(event.target.value)}
        />
        <datalist id="recorded-regions">
          {recorded.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <button className="button" disabled={!region.trim() || running}>
          {running ? "Hunting" : "Hunt for claims"}
        </button>
        {live && (
          <button
            type="button"
            className="button button-line"
            disabled={!region.trim() || running}
            onClick={() => run(region.trim(), true)}
          >
            Run live with Gemini
          </button>
        )}
        {hunt.status === "idle" && (
          <p className="muted">
            The hunter reads local news, throws out what cannot be checked and queues the rest for audit.
            {recorded.length > 0 && ` Recorded scans: ${recorded.join(", ")}.`}
          </p>
        )}
        {hunt.source === "example" && (
          <p className="notice" role="status">
            {hunt.region.toLowerCase() === EXAMPLE.region.toLowerCase()
              ? `${hunt.note ? `${hunt.note} ` : ""}This is a replay of the scan recorded on ${EXAMPLE_DATE}.`
              : `Nothing was searched for ${hunt.region}. This is the scan of ${EXAMPLE.region} recorded on ${EXAMPLE_DATE}.`}
          </p>
        )}
        {hunt.error && (
          <>
            <p className="error" role="alert">
              {hunt.error}
            </p>
            <button className="button button-line" type="button" onClick={() => example(hunt.region)}>
              Show the recorded scan of {EXAMPLE.region}
            </button>
          </>
        )}
      </form>

      {hunt.watchlist && (
        <section className="rail-part">
          <h2>Watchlist</h2>
          {checkable.length === 0 && <p className="muted">No checkable claim was found.</p>}
          <ol className="watch">
            {checkable.map((item, i) => (
              <li key={item.candidate.id}>
                <button type="button" onClick={() => open(item)}>
                  <span className="watch-rank num">{i + 1}</span>
                  <span>{item.candidate.text}</span>
                  <small>
                    {item.candidate.type.replace("_", " ")}
                    {item.verdict ? ` · ${item.verdict.value} · Open audit` : " · Run audit"}
                  </small>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}

      {steps.length > 0 && (
        <section className="rail-part">
          <h2>Scan log</h2>
          <ol className="log" aria-live="polite">
            {steps.map((step) => (
              <li key={step.tool} data-state={step.done ? "done" : "running"}>
                <span className="log-mark">
                  <Check />
                </span>
                <span className="log-tool">{step.tool}</span>
                <span className="log-time">{step.done ? "" : "running"}</span>
                <span className="log-summary">{step.summary}</span>
              </li>
            ))}
          </ol>
          <HuntFeed rows={rows} />
        </section>
      )}
    </>
  );
}
