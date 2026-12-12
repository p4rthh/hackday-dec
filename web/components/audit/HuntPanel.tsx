"use client";

import { useState } from "react";

import HuntFeed from "@/components/HuntFeed";
import { EXAMPLE, huntItems, type WatchItem } from "@/lib/hunter";

import type { Hunt } from "./useHunt";

interface Props {
  hunt: Hunt;
  run: (region: string) => void;
  open: (item: WatchItem) => void;
}

export default function HuntPanel({ hunt, run, open }: Props) {
  const [region, setRegion] = useState(hunt.region);
  const items = huntItems(hunt.events);
  const running = hunt.status === "running";
  const rejected = items.filter((i) => i.stage === "rejected" || i.stage === "dropped").length;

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
          value={region}
          placeholder="District or city"
          onChange={(event) => setRegion(event.target.value)}
        />
        <button className="button" disabled={!region.trim() || running}>
          {running ? "Hunting" : "Hunt for claims"}
        </button>
        {hunt.status === "idle" && (
          <p className="muted">
            The hunter reads local news, throws out what cannot be checked and queues the rest for audit.
          </p>
        )}
        {hunt.source === "example" && (
          <p className="notice" role="status">
            The hunter service is not available, so nothing was searched for {hunt.region}. {EXAMPLE.note}
          </p>
        )}
        {hunt.error && (
          <p className="error" role="alert">
            {hunt.error}
          </p>
        )}
      </form>

      {hunt.watchlist && (
        <section className="rail-part">
          <h2>Watchlist</h2>
          {hunt.watchlist.items.length === 0 && <p className="muted">No checkable claim was found.</p>}
          <ol className="watch">
            {hunt.watchlist.items.map((item) => (
              <li key={item.claim.id}>
                <button type="button" onClick={() => open(item)}>
                  <span className="watch-rank num">{item.rank}</span>
                  <span>{item.claim.text}</span>
                  <small>
                    {item.claim.type.replace("_", " ")}
                    {item.verdict ? ` · ${item.verdict}` : ""} · Open audit
                  </small>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}

      {items.length > 0 && (
        <section className="rail-part">
          <h2>Scan log</h2>
          <p className="muted" aria-live="polite">
            <span className="num">{items.length}</span> articles, <span className="num">{rejected}</span> set aside
          </p>
          <HuntFeed items={items} />
        </section>
      )}
    </>
  );
}
