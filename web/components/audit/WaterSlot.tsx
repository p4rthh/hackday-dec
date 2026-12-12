"use client";

// The lake and drain panels. They open on the cached results from cases/water/ and can
// run the same measurement again through the audit service.
import { useState } from "react";

import Check from "@/components/Check";
import Profile from "@/components/Profile";
import drainLine from "@/data/water/c103-line.json";
import { apiUrl, checkService } from "@/lib/api";
import { BUNDLE } from "@/lib/basemap";
import { formatDate } from "@/lib/case";
import { drain, lake, lakeFigures, type DrainResult, type LakeResult } from "@/lib/water";

type Run = "cached" | "running" | "fresh" | "failed";

/** Posts to the audit service; the cached result stays on screen until an answer arrives. */
function useRun<T>(initial: T, path: string, body: () => unknown) {
  const [result, setResult] = useState(initial);
  const [state, setState] = useState<Run>("cached");
  const run = async () => {
    setState("running");
    if (!(await checkService()).up) {
      setState("failed");
      return;
    }
    try {
      const response = await fetch(apiUrl(path), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body()),
      });
      if (!response.ok) throw new Error(String(response.status));
      setResult(await response.json());
      setState("fresh");
    } catch {
      setState("failed");
    }
  };
  return { result, state, run };
}

function RunAgain({ state, run, wait }: { state: Run; run: () => void; wait: string }) {
  return (
    <>
      <button type="button" className="button button-line" onClick={run} disabled={state === "running"}>
        {state === "running" ? "Measuring" : "Measure again"}
      </button>
      <p className={state === "failed" ? "error" : "muted"} role="status">
        {
          {
            cached: "Showing the cached result of this case.",
            running: wait,
            fresh: "Measured just now by the audit service.",
            failed: "The audit service could not measure this just now, so the cached result stays on screen.",
          }[state]
        }
      </p>
    </>
  );
}

function Gate({ checks }: { checks: LakeResult["gate"]["checks"] }) {
  return (
    <ul className="gate" aria-label="Honesty gate">
      {checks.map((check) => (
        <li key={check.name}>
          {check.passed ? <Check /> : <span className="fail">Failed: </span>}
          {check.detail}
        </li>
      ))}
    </ul>
  );
}

const span = (scenes: { date: string }[]) => [scenes[0].date, scenes[scenes.length - 1].date];

function Lake() {
  const { result, state, run } = useRun<LakeResult>(lake, "/water/lake/audit", () => ({
    geometry: lake.aoi.geometry,
    before: span(lake.detail.before_scenes),
    after: span(lake.detail.after_scenes),
  }));
  const metric = (name: string) => result.change.metrics.find((m) => m.name === name)?.value;
  const historic = metric("historic_water_extent") ?? lakeFigures.historic;
  const built = metric("new_built_up_proxy") ?? lakeFigures.builtProxy;
  const fresh = state === "fresh";
  const scene = `${BUNDLE}/img/bellandur-after.webp`;
  const overlay = fresh ? apiUrl(result.change.overlay_url) : `${BUNDLE}/img/bellandur-overlay.png`;

  return (
    <>
      <section className="rail-part">
        <h2>Water inside the mapped lake</h2>
        <dl className="bars">
          {result.change.water_area_series.map((point) => (
            <div key={point.date}>
              <dt>{formatDate(point.date)}</dt>
              <dd className="num">{point.value.toFixed(2)} ha</dd>
              <span style={{ transform: `scaleX(${Math.min(1, point.value / historic)})` }} />
            </div>
          ))}
          <div data-kind="historic">
            <dt>Water at its widest, 1984 to 2020</dt>
            <dd className="num">{historic.toFixed(2)} ha</dd>
            <span />
          </div>
        </dl>
        <p className="muted">Two snapshots do not establish restoration, desilting or encroachment.</p>
      </section>
      <section className="rail-part">
        <h2>
          Possible built-up: <span className="num">{built.toFixed(2)} ha</span>
          <span className="tag">Unverified</span>
        </h2>
        <p className="muted">
          This is an NDBI increase, which also responds to bare ground and to changes in water or vegetation. It is not
          confirmed construction or encroachment.
        </p>
        {/* a live result is classified on black, so it is shown on its own */}
        <div className="classes">
          {/* eslint-disable @next/next/no-img-element */}
          {!fresh && <img src={scene} width={599} height={388} alt="" />}
          <img src={overlay} width={599} height={388} alt="Classified pixels around Bellandur Lake" />
          {/* eslint-enable @next/next/no-img-element */}
        </div>
        <p className="legend">
          <span className="key key-water">Water, later image</span>
          <span className="key key-signal">NDBI increase</span>
          <span className="key key-historic">Historic water</span>
        </p>
      </section>
      <section className="rail-part">
        <p className="verdict">
          <span>The gate allows at most</span>
          <strong>{result.gate.max_verdict}</strong>
        </p>
        <Gate checks={result.gate.checks} />
        <RunAgain state={state} run={run} wait="Fetching satellite scenes. This can take a few minutes." />
      </section>
    </>
  );
}

function Drain() {
  const { result, state, run } = useRun<DrainResult>(drain, "/water/flow/audit", () => ({
    geometry: drainLine.geometry,
    buried: drain.detail.buried,
  }));
  return (
    <>
      <section className="rail-part">
        <p className="verdict">
          <strong>{result.gate.max_verdict}</strong>
        </p>
        <Gate checks={result.gate.checks} />
      </section>
      <section className="rail-part">
        <h2>
          Ground above the drain, <span className="num">{Math.round(result.detail.length_m)} m</span>
        </h2>
        <Profile
          points={result.flow.profile}
          uphill={result.detail.uphill_segments}
          label="Inlet to outlet, mapped direction"
        />
        {result.detail.uphill_segments.map((s) => (
          <p key={s.from_m} className="fail">
            Rises {s.rise_m} m between {Math.round(s.from_m)} and {Math.round(s.to_m)} m.
          </p>
        ))}
        <p className="muted">
          Part of this drain is a tunnel. The profile is the surface above it from a 30 m elevation model, shown for
          context; it says nothing about the slope of the drain itself. Flow direction and outlet are unverified.
        </p>
        <RunAgain state={state} run={run} wait="Sampling the elevation model." />
      </section>
    </>
  );
}

export default function WaterSlot({ kind }: { kind: "lake" | "drain" }) {
  return kind === "lake" ? <Lake /> : <Drain />;
}
