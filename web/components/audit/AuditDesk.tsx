"use client";

import { useEffect, useState } from "react";

import Check from "@/components/Check";
import lake from "@/data/bellandur/layers.json";
import { claim, TOOL_LABELS, toolCalls } from "@/lib/case";

import { lakeSite, roadSite, siteOf, type Site } from "./imagery";
import MapPane from "./MapPane";
import { useAudit } from "./useAudit";
import VerdictPanel from "./VerdictPanel";
import WaterSlot from "./WaterSlot";

const CASES = [
  { id: "road", title: "Ganga Expressway, Hardoi", note: "Road, recorded audit" },
  { id: "lake", title: "Bellandur Lake, Bengaluru", note: "Lake, terrain study only" },
] as const;

export default function AuditDesk() {
  const { audit, run, reset } = useAudit();
  const [picked, setPicked] = useState<"road" | "lake" | null>("road");
  const [text, setText] = useState(claim.text);
  const [site, setSite] = useState<Site>(roadSite);

  useEffect(() => {
    if (!audit.dossier) return;
    let current = true;
    siteOf(audit.dossier).then((next) => current && setSite(next));
    return () => void (current = false);
  }, [audit.dossier]);

  const calls = toolCalls(audit.events);
  const running = audit.status === "running";
  // measured layers stay hidden while the audit is still measuring them
  const measured = !running || calls.some((c) => c.tool === "road_corridor" && c.done);

  const pick = (id: "road" | "lake") => {
    reset();
    setPicked(id);
    setText(id === "road" ? claim.text : "");
    setSite(id === "road" ? roadSite : lakeSite);
  };

  return (
    <main className="desk">
      <aside className="rail">
        <form
          className="rail-part"
          onSubmit={(event) => {
            event.preventDefault();
            run(text.trim() === claim.text ? { case: claim.id } : { text: text.trim() });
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
              setText(event.target.value);
              setPicked(event.target.value === claim.text ? "road" : null);
            }}
          />
          <button className="button" disabled={!text.trim() || running}>
            {running ? "Auditing" : "Run audit"}
          </button>
        </form>

        <section className="rail-part">
          <h2>Cached cases</h2>
          <div className="cases">
            {CASES.map((c) => (
              <button key={c.id} type="button" aria-pressed={picked === c.id} onClick={() => pick(c.id)}>
                <span>{c.title}</span>
                <small>{c.note}</small>
              </button>
            ))}
          </div>
        </section>

        {picked === "lake" ? (
          <>
            <section className="rail-part">
              <h2>No audit recorded yet</h2>
              <p className="muted">
                The map shows a first terrain pass: the <span className="num">{lake.level_m} m</span> contour spills
                beyond the basin, so it is not accepted as the full-tank level. It is not a verdict.
              </p>
            </section>
            <WaterSlot />
          </>
        ) : (
          <section className="rail-part">
            <h2>Audit log</h2>
            {audit.status === "idle" && <p className="muted">Run the audit to watch each tool call as it happens.</p>}
            {audit.source === "replay" && (
              <p className="muted">The audit service is not running. Replaying the recorded audit of this case.</p>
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
                    <span className="log-summary">{call.summary || TOOL_LABELS[call.tool]}</span>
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
      </aside>

      <MapPane site={site} measured={measured} />
    </main>
  );
}
