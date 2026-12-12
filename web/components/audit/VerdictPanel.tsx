"use client";

import { useEffect, useRef } from "react";

import Check from "@/components/Check";
import Profile from "@/components/Profile";
import Count from "@/components/story/panels/Count";
import { apiUrl } from "@/lib/api";
import { downloadText, formatDate } from "@/lib/case";
import { staticCaseForDossier } from "@/lib/cases";
import type { Dossier } from "@/lib/contract";

const value = (dossier: Dossier, name: string) => dossier.change?.metrics.find((m) => m.name === name)?.value;

export default function VerdictPanel({ dossier, service }: { dossier: Dossier; service: boolean }) {
  const { verdict, gate, change, terrain, flow } = dossier;
  const panel = useRef<HTMLElement>(null);
  // the verdict lands below the log, so bring it into view once
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panel.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [dossier.id]);
  const changed = value(dossier, "changed_length_km");
  const audited = value(dossier, "audited_length_km");
  const isLake = dossier.claim.type === "lake_restoration" || dossier.claim.type === "desilting";
  const builtProxy = value(dossier, "new_built_up_proxy");
  const waterSeries = change?.water_area_series ?? [];
  const figures = isLake
    ? [
        ...(waterSeries.length >= 2
          ? [
              { label: `Water on ${formatDate(waterSeries[0].date)}`, value: waterSeries[0].value, unit: "ha" },
              {
                label: `Water on ${formatDate(waterSeries[waterSeries.length - 1].date)}`,
                value: waterSeries[waterSeries.length - 1].value,
                unit: "ha",
              },
            ]
          : []),
        builtProxy != null && { label: "Possible built-up (unverified)", value: builtProxy, unit: "ha" },
      ].filter((f): f is { label: string; value: number; unit: string } => Boolean(f))
    : [
        change?.changed_area_ha != null &&
          (dossier.claim.type !== "drain" || change.changed_area_ha > 0) && {
            label: "Changed area",
            value: change.changed_area_ha,
            unit: "ha",
          },
        terrain?.max_gradient_pct != null && { label: "Steepest gradient", value: terrain.max_gradient_pct, unit: "%" },
      ].filter((f): f is { label: string; value: number; unit: string } => Boolean(f));

  const staticCase = staticCaseForDossier(dossier);
  const pdfHref = service
    ? apiUrl(`/dossier/${dossier.id}/pdf`)
    : staticCase
      ? `/cases/${staticCase.slug}/dossier.pdf`
      : null;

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

      {(changed != null && audited != null) || figures.length > 0 ? (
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
      ) : null}

      {flow?.profile && flow.profile.length > 1 && (
        <Profile points={flow.profile} label="Ground above the drain, inlet to outlet" />
      )}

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
        {pdfHref ? (
          <a className="button" href={pdfHref} download={`geoaudit-${dossier.id}.pdf`}>
            Download dossier PDF
          </a>
        ) : (
          <button className="button" disabled>
            Download dossier PDF
          </button>
        )}
        {!service && staticCase ? (
          <a className="button button-line" href={`/cases/${staticCase.slug}/rti.txt`} download={`rti-${dossier.id}.txt`}>
            Download RTI draft
          </a>
        ) : (
          <button className="button button-line" onClick={() => downloadText(`rti-${dossier.id}.txt`, dossier.rti_draft)}>
            Download RTI draft
          </button>
        )}
      </div>
      {!pdfHref && <p className="muted">The PDF is built by the audit service, which is not running.</p>}
    </section>
  );
}
