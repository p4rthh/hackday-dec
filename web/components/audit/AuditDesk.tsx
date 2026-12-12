"use client";

import { useEffect, useState } from "react";

import Check from "@/components/Check";
import { apiUrl } from "@/lib/api";
import { TOOL_LABELS, toolCalls } from "@/lib/case";
import { CACHED_CASES, findStaticCase, type CaseUiId } from "@/lib/cases";
import type { WatchItem } from "@/lib/hunter";

import HuntPanel from "./HuntPanel";
import { drainSite, lakeSite, roadSite, siteOf, type Site } from "./imagery";
import MapPane from "./MapPane";
import { useAudit } from "./useAudit";
import { useHunt } from "./useHunt";
import { useService } from "./useService";
import VerdictPanel from "./VerdictPanel";
import WaterSlot from "./WaterSlot";

const SITES: Record<CaseUiId, Site> = { road: roadSite, lake: lakeSite, drain: drainSite };
const DEFAULT_CASE = CACHED_CASES[0];
/** width of the floating panel plus its margin, which the map has to fit around */
const PANEL = 396;

export default function AuditDesk() {
  const { audit, run, reset, show } = useAudit();
  const [picked, setPicked] = useState<CaseUiId | null>(DEFAULT_CASE?.uiId ?? "road");
  const [text, setText] = useState(DEFAULT_CASE?.claimText ?? "");
  const [site, setSite] = useState<Site>(roadSite);
  const [tab, setTab] = useState<"check" | "hunt">("check");
  const { hunt, run: scan, example } = useHunt();
  const service = useService();

  // the story links straight to the hunt
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "hunt") setTab("hunt");
  }, []);

  useEffect(() => {
    if (!audit.dossier) return;
    let current = true;
    siteOf(audit.dossier).then((next) => current && setSite(next));
    return () => void (current = false);
  }, [audit.dossier]);

  const calls = toolCalls(audit.events);
  const running = audit.status === "running";
  // measured layers stay hidden while the audit is still measuring them
  const measured =
    !running ||
    calls.some((c) => (c.tool === "road_corridor" || c.tool === "lake_audit" || c.tool === "flow_check") && c.done);

  const pick = (id: CaseUiId) => {
    const selected = CACHED_CASES.find((c) => c.uiId === id);
    reset();
    setPicked(id);
    setText(selected?.claimText ?? "");
    setSite(SITES[id]);
  };

  /** A watchlist claim opens in the normal audit view. */
  const open = async (item: WatchItem) => {
    reset();
    setPicked(null);
    setText(item.candidate.text);
    setTab("check");
    // a recorded scan's audits are also shipped as files, for when there is no service
    const live = hunt.source === "service";
    if (item.dossier_id) {
      const id = encodeURIComponent(item.dossier_id);
      const response = await fetch(live ? apiUrl(`/dossier/${id}`) : `/hunter/${id}.json`).catch(() => null);
      if (response?.ok) return show(await response.json(), live ? "service" : "replay");
    }
    run({ text: item.candidate.text });
  };

  return (
    <main className="desk">
      <aside className="rail">
        <div className="tabs" role="group" aria-label="Start from">
          <button type="button" aria-pressed={tab === "check"} onClick={() => setTab("check")}>
            Check a claim
          </button>
          <button type="button" aria-pressed={tab === "hunt"} onClick={() => setTab("hunt")}>
            Hunt a district
          </button>
        </div>

        {tab === "hunt" ? (
          <HuntPanel hunt={hunt} run={scan} example={example} open={open} live={service.live} />
        ) : (
          <>
            <form
              className="rail-part"
              onSubmit={(event) => {
                event.preventDefault();
                const matched = findStaticCase({ text: text.trim() });
                run(matched ? { case: matched.slug } : { text: text.trim() });
              }}
            >
              <h1>Check a claim</h1>
              <label className="sr-only" htmlFor="claim">
                Public-works claim
              </label>
              <textarea
                id="claim"
                rows={4}
                value={text}
                placeholder="Paste a news line, a tender notice or a post about a road, lake, dam or drain."
                onChange={(event) => {
                  const value = event.target.value;
                  setText(value);
                  setPicked(findStaticCase({ text: value })?.uiId ?? null);
                }}
              />
              <button className="button" disabled={!text.trim() || running}>
                {running ? "Auditing" : "Run audit"}
              </button>
              {service.live && (
                <button
                  type="button"
                  className="button button-line"
                  disabled={!text.trim() || running}
                  onClick={() => {
                    const matched = findStaticCase({ text: text.trim() });
                    run(matched ? { case: matched.slug } : { text: text.trim() }, { live: true });
                  }}
                >
                  Run live with Gemini
                </button>
              )}
                </form>

            <section className="rail-part">
              <h2>Cached cases</h2>
              <div className="cases">
                {CACHED_CASES.map((c) => (
                  <button key={c.uiId} type="button" aria-pressed={picked === c.uiId} onClick={() => pick(c.uiId)}>
                    <span>{c.title}</span>
                    <small>{c.note}</small>
                  </button>
                ))}
              </div>
            </section>

            {(picked === "lake" || picked === "drain") && audit.status === "idle" ? (
              <WaterSlot key={picked} kind={picked} />
            ) : (
              <section className="rail-part">
                <h2>Audit log</h2>
                {audit.status === "idle" && <p className="muted">Run the audit to watch each tool call as it happens.</p>}
                {audit.source === "replay" && (
                  <p className="muted">
                    {audit.note ?? "Replaying the recorded audit of this case."}
                  </p>
                )}
                {calls.length > 0 && (
                  <ol className="log">
                    {calls.map((call, i) => (
                      <li key={`${call.tool}-${i}`} data-state={call.done ? "done" : "running"}>
                        <span className="log-mark">
                          <Check />
                        </span>
                        <span className="log-tool">{call.tool}</span>
                        <span className="log-time">{call.done ? "" : "running"}</span>
                        <span className="log-summary">{call.summary || TOOL_LABELS[call.tool] || call.tool}</span>
                      </li>
                    ))}
                  </ol>
                )}
                {audit.error && (
                  <p className="error" role="alert">
                    {audit.error}
                  </p>
                )}
              </section>
            )}

            {audit.dossier && <VerdictPanel dossier={audit.dossier} service={audit.source === "service"} />}
          </>
        )}
      </aside>

      <MapPane site={site} measured={measured} inset={PANEL} />
    </main>
  );
}
