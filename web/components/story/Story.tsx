"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { preload } from "react-dom";

import Check from "@/components/Check";
import HuntFeed from "@/components/HuntFeed";
import Profile from "@/components/Profile";
import { BUNDLE } from "@/lib/basemap";
import { drain, lake, lakeFigures } from "@/lib/water";
import { claim, dossier, downloadText, formatDate, gate, metric, result } from "@/lib/case";
import { EXAMPLE, EXAMPLE_NOTE, highlights } from "@/lib/hunter";

import AuditLog from "./panels/AuditLog";
import Count from "./panels/Count";
import { DossierSheets } from "./panels/StageSheets";
import {
  activeIndex,
  BEATS,
  beatIndex,
  emit,
  onStory,
  progressOf,
  range,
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
  hero: 2.4,
  claim: 1.9,
  compare: 2.1,
  audit: 3,
  verdict: 2.2,
  dossier: 1.8,
  water: 2.2,
  drain: 1.6,
  hunt: 2.6,
};

/** Scroll spent moving on to the next beat, where one screen height is not enough. */
const HANDOFF: Partial<Record<Beat, number>> = { hero: 1.8 };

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
  const input = useRef<HTMLInputElement>(null);
  useEffect(
    () =>
      onStory(() => {
        input.current!.value = `${Math.round(wipePosition() * 1000)}`;
      }),
    [],
  );
  return (
    <div className="scrubber">
      <span className="num">{formatDate(result.change.before.date)}</span>
      <input
        ref={input}
        type="range"
        min={0}
        max={1000}
        defaultValue={0}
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
      <div className="b b-stamp card">
        <p className="verdict">
          <strong>{dossier.verdict.value}</strong>
          <span>
            confidence <span className="num">{dossier.verdict.confidence}</span>
          </span>
        </p>
        <p className="fine">It does not show that the road was finished, open or built to specification on any date.</p>
      </div>
      <dl className="b b-lead card figures">
        <div className="figure-lead">
          <dt>New surface along the audited line</dt>
          <dd className="num">
            <Count value={metric("changed_length_km")} decimals={1} active={active} />
            <small> of {metric("audited_length_km").toFixed(1)} km</small>
          </dd>
        </div>
      </dl>
      <div className="b b-checks card">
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
          <span className="key key-new">New surface</span>
          <span className="key key-signal">No new surface</span>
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

/** The claims arrive one by one as you scroll: each is read, then kept or struck out. */
function HuntScan() {
  const rows = highlights(EXAMPLE);
  const shown = useStory(() => Math.floor(range(progressOf("hunt"), 0, 0.82) * (rows.length + 1) + 1e-6), 0);
  // the first few are already there when the beat arrives
  const count = Math.max(shown, 2);
  return (
    <div className="hunt-card card">
      <p className="hunt-head">
        <span>
          {EXAMPLE.region} · {EXAMPLE.articles_found} articles found
        </span>
        <small>{EXAMPLE_NOTE}</small>
      </p>
      <HuntFeed rows={rows.slice(0, count).map((row, i) => (i === count - 1 && count <= rows.length ? { ...row, stage: "found" } : row))} />
    </div>
  );
}

export default function Story() {
  // asked for with the page itself, ahead of the script that draws the map
  preload(`${BUNDLE}/style.json`, { as: "fetch", crossOrigin: "anonymous" });
  preload(`${BUNDLE}/img/ganga-before.webp`, { as: "image" });
  preload(`${BUNDLE}/img/ganga-after.webp`, { as: "image" });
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
              <p className="note">The pin marks the audited stretch near Hardoi.</p>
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
            <p className="b b-b card">
              We audit a <span className="num">{metric("audited_length_km")} km</span> sample of it near Hardoi, Uttar
              Pradesh. Nothing here speaks for the rest of the road.
            </p>
            <p className="b b-note">
              Sentinel-2, {formatDate(result.change.before.date)}, before the works, on an OpenStreetMap basemap.
            </p>
          </Layer>

          <Layer beat="compare">
            <h2 className="b b-head">
              <Words text="Same ground, five years apart." />
            </h2>
            <Slot beat="compare" />
            <div className="b b-a card">
              <p>
                Cloud-free Sentinel-2 composites from {formatDate(result.change.before.date)} and{" "}
                {formatDate(result.change.after.date)}, three scenes each, from the same season.
              </p>
              <p>Keep scrolling to wipe from one to the other, or drag the handle.</p>
            </div>
            <div className="b b-b card">
              <Scrubber />
            </div>
          </Layer>

          <Layer beat="audit">
            <h2 className="b b-head">
              <Words text="Gemini runs the audit. Code does the measuring." />
            </h2>
            <Slot beat="audit" />
            <div className="b b-a card">
              <AuditLog />
            </div>
            <div className="b b-b card">
              <Profile
                points={result.detail.gradient_profile}
                label={`Ground along the line, steepest ${result.terrain.max_gradient_pct}%`}
              />
            </div>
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
            <div className="b b-a card">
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
            <div className="b b-a card">
              <p>Bellandur Lake, Bengaluru. Water seen inside the mapped outline:</p>
              <dl className="figures">
                {lake.change.water_area_series.map((point) => (
                  <div key={point.date}>
                    <dt>{formatDate(point.date)}</dt>
                    <dd className="num">
                      {point.value.toFixed(2)}
                      <small> ha</small>
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="fine">
                Water has covered up to <span className="num">{lakeFigures.historic.toFixed(2)} ha</span> here since 1984. Two
                snapshots do not establish restoration or desilting.
              </p>
            </div>
            <p className="b b-note card legend">
              <span className="key key-water">Water, later image</span>
              <span className="key key-signal">
                Possible built-up, <span className="num">{lakeFigures.builtProxy.toFixed(2)} ha</span>, unverified
              </span>
              <span className="key key-historic">Historic water</span>
            </p>
          </Layer>

          <Layer beat="drain">
            <h2 className="b b-head">
              <Words text="A drain has to run downhill." />
            </h2>
            <Slot beat="drain" />
            <p className="b b-b card">
              A mapped drain near Bellandur, <span className="num">{Math.round(drain.detail.length_m)} m</span> long.
              Part of it is a tunnel, and a surface model cannot see inside one.
            </p>
            <div className="b b-a card">
              <p className="verdict">
                <strong>{drain.gate.max_verdict}</strong>
              </p>
              <Profile points={drain.flow.profile} label="Ground above the drain, inlet to outlet" />
              <p className="fine">{drain.detail.note}</p>
            </div>
          </Layer>

          <Layer beat="hunt">
            <h2 className="b b-head">
              <Words text="Don’t have a claim? Name a district." />
            </h2>
            <div className="b b-b">
              <HuntScan />
            </div>
            <div className="b b-a card">
              <p>
                The hunter reads local news and keeps only claims that are written in the article and can be checked from
                space. Each one set aside shows the rule that did it, and the best go to audit.
              </p>
              <p className="actions">
                <Link className="button" href="/audit?tab=hunt">
                  Hunt in your district
                </Link>
              </p>
            </div>
          </Layer>
        </Stage>

        <div className="tracks">
          {BEATS.map((beat) => (
            <section
              key={beat}
              id={beat}
              data-beat-track
              data-handoff={HANDOFF[beat]}
              style={{ "--length": LENGTH[beat] } as CSSProperties}
            />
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
          Contains Copernicus Sentinel data and Copernicus DEM GLO-30 via Microsoft Planetary Computer. Historic water
          from JRC Global Surface Water. Basemap from OpenFreeMap, © OpenMapTiles, data © OpenStreetMap contributors.
        </p>
      </footer>
    </main>
  );
}
