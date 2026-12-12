"use client";

import { useEffect, useRef } from "react";

import Check from "@/components/Check";
import Count from "@/components/story/panels/Count";
import { downloadText } from "@/lib/case";
import type { Dossier } from "@/lib/contract";

const value = (dossier: Dossier, name: string) => dossier.change?.metrics.find((m) => m.name === name)?.value;

export default function VerdictPanel({ dossier, service }: { dossier: Dossier; service: boolean }) {
  const { verdict, gate, change, terrain } = dossier;
  const panel = useRef<HTMLElement>(null);
  // the verdict lands below the log, so bring it into view once
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panel.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [dossier.id]);
  const changed = value(dossier, "changed_length_km");
  const audited = value(dossier, "audited_length_km");
  const figures = [
    change?.changed_area_ha != null && { label: "Changed area", value: change.changed_area_ha, unit: "ha" },
    terrain?.max_gradient_pct != null && { label: "Steepest gradient", value: terrain.max_gradient_pct, unit: "%" },
  ].filter((f): f is { label: string; value: number; unit: string } => Boolean(f));

  return (
    <section ref={panel} className="rail-part result" aria-live="polite">
      <p className="verdict" data-tone={verdict.value === "Verified" ? "ink" : "signal"}>
        <strong>{verdict.value}</strong>
        <span>
          confidence <span className="num">{verdict.confidence}</span>
        </span>
      </p>
      <p>{verdict.summary}</p>
      {verdict.reasons.map((reason) => (
        <p key={reason} className="muted">
          {reason}
        </p>
      ))}

      <dl className="figures">
        {changed != null && audited != null && (
          <div className="figure-lead">
            <dt>New surface along the audited line</dt>
            <dd className="num">
              <Count value={changed} decimals={1} active />
              <small> of {audited.toFixed(1)} km</small>
            </dd>
          </div>
        )}
        {figures.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd className="num">
              <Count value={f.value} decimals={2} active />
              <small> {f.unit}</small>
            </dd>
          </div>
        ))}
      </dl>

      <ul className="gate" aria-label="Honesty gate">
        {gate.checks.map((check) => (
          <li key={check.name} data-passed={check.passed}>
            {check.passed ? <Check /> : <span className="fail">Failed: </span>}
            {check.detail}
          </li>
        ))}
      </ul>

      <details>
        <summary>Findings</summary>
        {dossier.narrative.split("\n\n").map((part) => (
          <p key={part}>{part}</p>
        ))}
      </details>
      <details>
        <summary>Sources</summary>
        <ul className="sources">
          {dossier.sources.map((source) => (
            <li key={source.url}>
              <a href={source.url} target="_blank" rel="noreferrer">
                {source.title}
              </a>
            </li>
          ))}
        </ul>
      </details>

      <div className="downloads">
        {service ? (
          <a className="button" href={`/api/dossier/${dossier.id}/pdf`} download>
            Download dossier PDF
          </a>
        ) : (
          <button className="button" disabled>
            Download dossier PDF
          </button>
        )}
        <button className="button button-line" onClick={() => downloadText(`rti-${dossier.id}.txt`, dossier.rti_draft)}>
          Download RTI draft
        </button>
      </div>
      {!service && <p className="muted">The PDF is built by the audit service, which is not running.</p>}
    </section>
  );
}
