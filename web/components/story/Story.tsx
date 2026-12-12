"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, type CSSProperties, type ReactNode } from "react";

import Check from "@/components/Check";
import lakeDem from "@/data/bellandur/dem.json";
import lake from "@/data/bellandur/layers.json";
import { claim, dossier, downloadText, formatDate, gate, metric, result } from "@/lib/case";

import AuditLog from "./panels/AuditLog";
import Count from "./panels/Count";
import { DossierSheets, DrainSketch } from "./panels/StageSheets";
import {
  activeIndex,
  BEATS,
  beatIndex,
  emit,
  shownIndex,
  story,
  trackScroll,
  useStory,
  wipePosition,
  type Beat,
} from "./progress";
import { reducedMotion } from "./scene/motion";
import Stage from "./Stage";

/** How long each beat lasts, in viewport heights of scrolling. */
const LENGTH: Record<Beat, number> = {
  hero: 1.7,
  claim: 1.9,
  compare: 2.1,
  audit: 3,
  verdict: 2.2,
  dossier: 1.8,
  water: 2.2,
  drain: 1.6,
};

const ROAD_HEIGHTS = "Copernicus GLO-30 surface, smoothed, heights ×7";

const useShown = (beat: Beat) =>
  useStory(() => (reducedMotion() ? activeIndex() : shownIndex()) === beatIndex(beat), beat === "hero");

/** One beat's copy, placed around the space its subject is composed into. */
function Layer({ beat, children }: { beat: Beat; children: ReactNode }) {
  const active = useShown(beat);
  return (
    <div className="layer" data-layer={beat} data-active={active}>
      {children}
    </div>
  );
}

const Slot = ({ beat, children }: { beat: Beat; children?: ReactNode }) => (
  <div className="slot" data-slot={beat}>
    {children}
  </div>
);

/** A heading that rises into place a word at a time. */
function Words({ text, from = 0 }: { text: string; from?: number }) {
  return text.split(" ").map((word, i) => (
    <Fragment key={i}>
      <span className="w">
        <span style={{ "--w": from + i } as CSSProperties}>{word}</span>
      </span>{" "}
    </Fragment>
  ));
}

function ClaimCard() {
  return (
    <article className="clipping">
      <p className="clipping-line">594 km Ganga Expressway to be completed by December 2025</p>
      <p>
        Direction reported from a Chief Minister&rsquo;s review in October 2025. The road from Meerut to Prayagraj was
        inaugurated on 29 April 2026.
      </p>
      <ul>
        {claim.sources.map((source) => (
          <li key={source.url}>
            <a href={source.url} target="_blank" rel="noreferrer">
              {source.title}
            </a>
          </li>
        ))}
      </ul>
    </article>
  );
}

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

function Verdict() {
  const active = useShown("verdict");
  const width = gate("feature_width");
  const cloud = gate("cloud_cover");
  const recency = gate("recency");
  return (
    <>
      <div className="b b-stamp">
        <p className="verdict">
          <strong>{dossier.verdict.value}</strong>
          <span>
            confidence <span className="num">{dossier.verdict.confidence}</span>
          </span>
        </p>
        <p className="fine">It does not show that the road was finished, open or built to specification on any date.</p>
      </div>
      <dl className="b b-lead figures">
        <div className="figure-lead">
          <dt>New surface along the audited line</dt>
          <dd className="num">
            <Count value={metric("changed_length_km")} decimals={1} active={active} />
            <small> of {metric("audited_length_km").toFixed(1)} km</small>
          </dd>
        </div>
      </dl>
      <div className="b b-checks">
        <dl className="figures">
          <div>
            <dt>Changed area</dt>
            <dd className="num">
              <Count value={result.change.changed_area_ha} decimals={2} active={active} />
              <small> ha</small>
            </dd>
          </div>
          <div>
            <dt>Steepest gradient</dt>
            <dd className="num">
              <Count value={result.terrain.max_gradient_pct} decimals={2} active={active} />
              <small> %</small>
            </dd>
          </div>
        </dl>
        <ul className="gate" aria-label="Honesty gate">
          <li>
            <Check /> Road is <span className="num">{width.value} m</span> wide, needs{" "}
            <span className="num">{width.threshold} m</span>
          </li>
          <li>
            <Check /> Cloud over the site <span className="num">{cloud.value}%</span>, limit{" "}
            <span className="num">{cloud.threshold}%</span>
          </li>
          <li>
            <Check /> Latest image <span className="num">{recency.value} days</span> after the date, needs{" "}
            <span className="num">{recency.threshold}</span>
          </li>
        </ul>
        <p className="legend">
          <span className="key key-paper">New surface</span>
          <span className="key key-signal">Still vegetated</span>
          <span>
            <span className="num">{result.detail.segments.length}</span> segments of 100 m
          </span>
        </p>
      </div>
    </>
  );
}

function Dossier() {
  const active = useShown("dossier");
  return (
    <Slot beat="dossier">
      <DossierSheets active={active} />
    </Slot>
  );
}

function Drain() {
  const active = useShown("drain");
  return (
    <Slot beat="drain">
      <DrainSketch active={active} />
    </Slot>
  );
}

export default function Story() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => trackScroll(Array.from(root.current!.querySelectorAll<HTMLElement>("[data-beat-track]"))), []);

  return (
    <main>
      <div className="story" ref={root}>
        <Stage>
          <Layer beat="hero">
            <h1 className="b b-head">
              <span className="line">
                <Words text="The government says it built it." />
              </span>
              <em className="line">
                <Words text="Space says otherwise." from={7} />
              </em>
            </h1>
            <Slot beat="hero" />
            <div className="b b-a">
              <p className="lede">
                GeoAudit checks public-works claims against satellite imagery and terrain, then drafts the RTI request.
              </p>
              <p className="actions">
                <Link className="button" href="/audit">
                  Open the audit desk
                </Link>
                <a className="quiet-link" href="#claim">
                  Follow one audit
                </a>
              </p>
              <p className="note">Land and rivers from Natural Earth. The mark is the audited stretch.</p>
            </div>
          </Layer>

          <Layer beat="claim">
            <h2 className="b b-head">
              <Words text="Start with what was said." />
            </h2>
            <Slot beat="claim" />
            <div className="b b-a">
              <ClaimCard />
            </div>
            <p className="b b-b">
              We audit a <span className="num">{metric("audited_length_km")} km</span> sample of it near Hardoi, Uttar
              Pradesh. Nothing here speaks for the rest of the road.
            </p>
            <p className="b b-note">
              Sentinel-2, {formatDate(result.change.before.date)}, before the works. {ROAD_HEIGHTS}, colour adjusted.
            </p>
          </Layer>

          <Layer beat="compare">
            <h2 className="b b-head">
              <Words text="Same ground, five years apart." />
            </h2>
            <Slot beat="compare" />
            <div className="b b-a">
              <p>
                Cloud-free Sentinel-2 composites from {formatDate(result.change.before.date)} and{" "}
                {formatDate(result.change.after.date)}, three scenes each, from the same season.
              </p>
              <p>Keep scrolling to wipe from one to the other, or drag the handle.</p>
            </div>
            <div className="b b-b">
              <Scrubber />
            </div>
          </Layer>

          <Layer beat="audit">
            <h2 className="b b-head">
              <Words text="Gemini runs the audit. Code does the measuring." />
            </h2>
            <Slot beat="audit" />
            <div className="b b-a">
              <AuditLog />
            </div>
            <p className="b b-note">
              Lines and patches are what the audit measured. The raised trace is the ground profile, steepest{" "}
              <span className="num">{result.terrain.max_gradient_pct}%</span>.
            </p>
          </Layer>

          <Layer beat="verdict">
            <h2 className="b b-head">
              <Words text="On this stretch, space agrees." />
            </h2>
            <Slot beat="verdict" />
            <Verdict />
          </Layer>

          <Layer beat="dossier">
            <h2 className="b b-head">
              <Words text="Every audit ends in a question you can file." />
            </h2>
            <Dossier />
            <div className="b b-a">
              <p>
                A one-page dossier with the images, the measurements and the sources, and an application asking for the
                completion certificate and the measurement book.
              </p>
              <p className="actions">
                <button className="button" onClick={() => downloadText("geoaudit-rti-draft.txt", dossier.rti_draft)}>
                  Download the RTI draft
                </button>
              </p>
              <p className="note">Both pages come from the recorded audit of this stretch.</p>
            </div>
          </Layer>

          <Layer beat="water">
            <h2 className="b b-head">
              <Words text="Water gets a harder look." />
            </h2>
            <Slot beat="water" />
            <div className="b b-a">
              <p>
                A first terrain pass at Bellandur Lake, Bengaluru. The ground near the mapped shore sits around{" "}
                <span className="num">{lake.level_m} m</span>.
              </p>
              <p>
                The contour at that height spills well beyond the lake basin, so GeoAudit does not accept it as the
                full-tank level. This is a terrain study, not a verdict.
              </p>
            </div>
            <p className="b b-note legend">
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
          </Layer>

          <Layer beat="drain">
            <h2 className="b b-head">
              <Words text="A drain has to run downhill." />
            </h2>
            <Drain />
            <p className="b b-a">
              For drains and check dams the question is in the ground: does the elevation along the line let water reach
              the outlet, and does a dam sit where water flows at all?
            </p>
            <p className="b b-note">Illustration of the check. It is not a measured drain and carries no figures.</p>
          </Layer>
        </Stage>

        <div className="tracks">
          {BEATS.map((beat) => (
            <section key={beat} id={beat} data-beat-track style={{ "--length": LENGTH[beat] } as CSSProperties} />
          ))}
        </div>
      </div>

      <footer className="closing">
        <h2>Paste a claim.</h2>
        <p>A news line, a tender notice or a minister&rsquo;s post. The audit shows every step it takes.</p>
        <Link className="button button-large" href="/audit">
          Open the audit desk
        </Link>
        <p className="attribution">
          Contains Copernicus Sentinel data (2021, 2026) and Copernicus DEM GLO-30 via Microsoft Planetary Computer. Road
          and lake outlines © OpenStreetMap contributors. Land and rivers from Natural Earth.
        </p>
      </footer>
    </main>
  );
}
