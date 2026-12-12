"use client";

// The framed stage: one visual subject at a time, with its caption on solid ink beneath.
import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";

import lakeDem from "@/data/bellandur/dem.json";
import lake from "@/data/bellandur/layers.json";
import { formatDate, result } from "@/lib/case";

import { DossierSheets, DrainSketch } from "./panels/StageSheets";
import { activeIndex, BEATS, emit, progressOf, story, useStory, wipePosition, type Beat } from "./progress";

const Scene = dynamic(() => import("./scene/Scene"), { ssr: false });

/** Without WebGL the story still reads; only the model is missing. */
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p className="no-scene">This browser could not start the 3D view.</p>
    ) : (
      this.props.children
    );
  }
}

const ROAD_HEIGHTS = "Copernicus GLO-30 surface, smoothed, heights ×7";

function Scrubber() {
  const value = useStory(() => Math.round(wipePosition() * 1000), 0);
  return (
    <div className="scrubber">
      <span className="num">{formatDate(result.change.before.date)}</span>
      <input
        type="range"
        min={0}
        max={1000}
        value={value}
        aria-label="Wipe from the before image to the after image"
        onChange={(event) => {
          story.wipe = Number(event.target.value) / 1000;
          emit();
        }}
      />
      <span className="num">{formatDate(result.change.after.date)}</span>
    </div>
  );
}

function Caption({ beat }: { beat: Beat }) {
  switch (beat) {
    case "hero":
      return <p>Land and rivers from Natural Earth. The mark is the audited stretch.</p>;
    case "claim":
      return (
        <p>
          Sentinel-2, {formatDate(result.change.before.date)}, before the works. {ROAD_HEIGHTS}, colour muted.
        </p>
      );
    case "compare":
      return <Scrubber />;
    case "audit":
      return (
        <p>
          Lines and patches are what the audit measured. The raised trace is the ground profile, steepest{" "}
          <span className="num">{result.terrain.max_gradient_pct}%</span>.
        </p>
      );
    case "verdict":
      return (
        <p className="legend">
          <span className="key key-paper">New surface</span>
          <span className="key key-signal">Still vegetated</span>
          <span>
            <span className="num">{result.detail.segments.length}</span> segments of 100 m
          </span>
        </p>
      );
    case "dossier":
      return <p>Both pages come from the recorded audit of this stretch.</p>;
    case "water":
      return (
        <p className="legend">
          <span className="key key-water">Mapped lake</span>
          <span className="key key-signal">
            <span className="num">{lake.level_m}</span> m contour
          </span>
          <span className="key key-steel">Drainage from the DEM</span>
          <span>
            Heights <span className="num">{Math.round(lakeDem.min_m)}</span> to{" "}
            <span className="num">{Math.round(lakeDem.max_m)}</span> m, ×9
          </span>
        </p>
      );
    case "drain":
      return <p>Illustration of the check. It is not a measured drain and carries no figures.</p>;
  }
}

export default function Stage() {
  // the caption follows what is on screen: the globe stays until the claim beat is under way
  const beat = useStory(() => {
    const active = BEATS[activeIndex()];
    return active === "claim" && progressOf("claim") < 0.22 ? "hero" : active;
  }, "hero");
  const frame = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="stage">
      <div className="frame" ref={frame}>
        <div className="canvas" data-hidden={beat === "drain"}>
          <SceneBoundary>
            <Scene visible={visible} />
          </SceneBoundary>
        </div>
        <DossierSheets active={beat === "dossier"} />
        <DrainSketch active={beat === "drain"} />
      </div>
      <div className="caption">
        <Caption beat={beat} />
      </div>
    </div>
  );
}
