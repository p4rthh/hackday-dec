"use client";

import Link from "next/link";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

import Check from "@/components/Check";
import lake from "@/data/bellandur/layers.json";
import { claim, dossier, downloadText, formatDate, gate, metric, result } from "@/lib/case";

import AuditLog from "./panels/AuditLog";
import Count from "./panels/Count";
import { activeIndex, beatIndex, trackScroll, useStory, type Beat } from "./progress";
import Stage from "./Stage";

/** How long each beat stays pinned, in viewport heights of scrolling. */
const LENGTH: Record<Beat, number> = {
  hero: 1.7,
  claim: 1.9,
  compare: 2.1,
  audit: 3,
  verdict: 2,
  dossier: 1.7,
  water: 2,
  drain: 1.6,
};

function Section({ beat, children }: { beat: Beat; children: ReactNode }) {
  const active = useStory(() => activeIndex() === beatIndex(beat), beat === "hero");
  return (
    <section
      className="beat"
      id={beat}
      data-beat={beat}
      data-active={active}
      style={{ "--length": LENGTH[beat] } as CSSProperties}
    >
      <div className="copy">
        <div className="copy-inner">{children}</div>
      </div>
    </section>
  );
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

function Verdict() {
  const active = useStory(() => activeIndex() >= beatIndex("verdict"), false);
  const width = gate("feature_width");
  const cloud = gate("cloud_cover");
  const recency = gate("recency");
  return (
    <>
      <dl className="figures">
        <div className="figure-lead">
          <dt>New surface along the audited line</dt>
          <dd className="num">
            <Count value={metric("changed_length_km")} decimals={1} active={active} />
            <small> of {metric("audited_length_km").toFixed(1)} km</small>
          </dd>
        </div>
        <div>
          <dt>Changed area</dt>
          <dd className="num">
            <Count value={result.change.changed_area_ha} decimals={2} active={active} />
            <small> ha</small>
          </dd>
        </div>
        <div>
          <dt>Steepest ground gradient</dt>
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
      <p className="verdict">
        <strong>{dossier.verdict.value}</strong>
        <span>
          confidence <span className="num">{dossier.verdict.confidence}</span>
        </span>
      </p>
      <p className="fine">
        It does not show that the road was finished, open or built to specification on any date.
      </p>
    </>
  );
}

export default function Story() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => trackScroll(Array.from(root.current!.querySelectorAll<HTMLElement>("[data-beat]"))), []);

  return (
    <main>
      <div className="story" ref={root}>
        <Stage />

        <Section beat="hero">
          <h1>
            The government says it built it. <em>Space says otherwise.</em>
          </h1>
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
        </Section>

        <Section beat="claim">
          <h2>Start with what was said.</h2>
          <ClaimCard />
          <p>
            We audit a <span className="num">{metric("audited_length_km")} km</span> sample of it near Hardoi, Uttar
            Pradesh. Nothing here speaks for the rest of the road.
          </p>
        </Section>

        <Section beat="compare">
          <h2>Same ground, five years apart.</h2>
          <p>
            Cloud-free Sentinel-2 composites from {formatDate(result.change.before.date)} and{" "}
            {formatDate(result.change.after.date)}, three scenes each, from the same season.
          </p>
          <p>Keep scrolling to wipe from one to the other, or drag the handle under the model.</p>
        </Section>

        <Section beat="audit">
          <h2>Gemini runs the audit. Code does the measuring.</h2>
          <AuditLog />
        </Section>

        <Section beat="verdict">
          <h2>On this stretch, space agrees.</h2>
          <Verdict />
        </Section>

        <Section beat="dossier">
          <h2>Every audit ends in a question you can file.</h2>
          <p>
            A one-page dossier with the images, the measurements and the sources, and an application asking for the
            completion certificate and the measurement book.
          </p>
          <p className="actions">
            <button className="button" onClick={() => downloadText("geoaudit-rti-draft.txt", dossier.rti_draft)}>
              Download the RTI draft
            </button>
          </p>
        </Section>

        <Section beat="water">
          <h2>Water gets a harder look.</h2>
          <p>
            A first terrain pass at Bellandur Lake, Bengaluru. The ground near the mapped shore sits around{" "}
            <span className="num">{lake.level_m} m</span>.
          </p>
          <p>
            The contour at that height spills well beyond the lake basin, so GeoAudit does not accept it as the full-tank
            level. This is a terrain study, not a verdict.
          </p>
        </Section>

        <Section beat="drain">
          <h2>A drain has to run downhill.</h2>
          <p>
            For drains and check dams the question is in the ground: does the elevation along the line let water reach the
            outlet, and does a dam sit where water flows at all?
          </p>
        </Section>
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
