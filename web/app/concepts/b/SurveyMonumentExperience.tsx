"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import BeforeAfterCompare from "../_components/BeforeAfterCompare";
import { useConceptScroll } from "../_components/useConceptScroll";
import {
  DemContourIcon,
  GeoAuditReticleLogo,
  HonestyGateShieldIcon,
  IndiaVectorOutline,
  RtiDocumentIcon,
} from "../_components/VectorIcons";
import { CONCEPT_CASES, SUB_PITCH, type ConceptCase } from "../_data/auditCases";
import SurveyMonumentScene from "./SurveyMonumentScene";
import "./survey.css";

export default function SurveyMonumentExperience() {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { scrollState, activeBeat, reducedMotion, jumpToBeat } = useConceptScroll(scrollContainerRef);

  const [caseId, setCaseId] = useState<ConceptCase["id"]>("drain");
  const [inspectMode, setInspectMode] = useState(false);
  const [compareRatio, setCompareRatio] = useState(0.52);
  const [copiedRti, setCopiedRti] = useState(false);

  const activeCase = CONCEPT_CASES[caseId];
  const beforeImg = caseId === "lake" ? "/concepts/b/sat-before-lake.png" : "/concepts/a/sat-before-road.png";
  const afterImg = caseId === "lake" ? "/concepts/b/sat-after-lake.png" : "/concepts/a/sat-after-road.png";

  const handleCopyRti = async () => {
    try {
      await navigator.clipboard.writeText(activeCase.dossier.rti_draft);
      setCopiedRti(true);
      window.setTimeout(() => setCopiedRti(false), 1800);
    } catch {
      setCopiedRti(true);
    }
  };

  return (
    <div
      className="survey-shell"
      style={{
        fontFamily: "var(--font-public), system-ui, sans-serif",
      }}
    >
      {/* Top Broadsheet Masthead */}
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 40,
          height: "56px",
          background: "#FAF7F0",
          borderBottom: "1px solid #D1C9BA",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 20px",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <GeoAuditReticleLogo size={22} />
          <span
            style={{
              fontFamily: "var(--font-spectral), Georgia, serif",
              fontWeight: 700,
              fontSize: "19px",
              letterSpacing: "-0.01em",
            }}
          >
            GeoAudit <span style={{ fontStyle: "italic", fontWeight: 500, color: "#595D62" }}>Survey Monument</span>
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          {(["road", "lake", "drain"] as const).map((id) => {
            const active = caseId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setCaseId(id)}
                className="concept-btn concept-focus"
                style={{
                  fontFamily: "var(--font-martian), monospace",
                  fontSize: "11px",
                  textTransform: "uppercase",
                  padding: "5px 10px",
                  border: active ? "1px solid #17191C" : "1px solid #D1C9BA",
                  background: active ? "#17191C" : "transparent",
                  color: active ? "#FAF7F0" : "#595D62",
                  cursor: "pointer",
                }}
              >
                {id}
              </button>
            );
          })}

          <nav
            aria-label="Concept switcher"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "4px",
              marginLeft: "8px",
              paddingLeft: "10px",
              borderLeft: "1px solid #D1C9BA",
              fontFamily: "var(--font-martian), monospace",
              fontSize: "11px",
            }}
          >
            <Link
              href="/concepts/a"
              style={{ padding: "4px 8px", border: "1px solid #D1C9BA", color: "#595D62", textDecoration: "none" }}
            >
              A
            </Link>
            <Link
              href="/concepts/b"
              style={{ padding: "4px 8px", background: "#C83228", color: "#FAF7F0", fontWeight: 700, textDecoration: "none" }}
            >
              B
            </Link>
            <Link
              href="/concepts/c"
              style={{ padding: "4px 8px", border: "1px solid #D1C9BA", color: "#595D62", textDecoration: "none" }}
            >
              C
            </Link>
          </nav>
        </div>
      </header>

      <div ref={scrollContainerRef} className="survey-grid">
        {/* Right / Sticky 3D Sculpted Relief Stage */}
        <div className="survey-stage-col">
          <SurveyMonumentScene
            scrollState={scrollState}
            activeCase={activeCase}
            inspectMode={inspectMode}
            reducedMotion={reducedMotion}
            compareRatio={compareRatio}
          />

          {/* Quiet Museum Specimen Caption Bar */}
          <div
            style={{
              position: "absolute",
              bottom: "16px",
              left: "16px",
              right: "16px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "10px",
              padding: "10px 14px",
              background: "rgba(250, 247, 240, 0.94)",
              border: "1px solid #D1C9BA",
              pointerEvents: "auto",
            }}
          >
            <div
              className="tabular-nums"
              style={{
                fontFamily: "var(--font-martian), monospace",
                fontSize: "11px",
                color: "#17191C",
              }}
            >
              STAGE 0{activeBeat + 1}/05 · {activeCase.coordinatesLabel} · {activeCase.spectralBadge}
            </div>
            <button
              type="button"
              onClick={() => setInspectMode((v) => !v)}
              className="concept-btn concept-focus"
              style={{
                fontFamily: "var(--font-martian), monospace",
                fontSize: "11px",
                padding: "5px 10px",
                border: "1px solid #17191C",
                background: inspectMode ? "#C83228" : "#FAF7F0",
                color: inspectMode ? "#FAF7F0" : "#17191C",
                cursor: "pointer",
              }}
            >
              {inspectMode ? "Resume Scroll Camera" : "Inspect Relief Table"}
            </button>
          </div>
        </div>

        {/* Left Broadsheet Editorial Narrative */}
        <main className="survey-editorial-col">
          {/* BEAT 1: CLAIM HEADLINE */}
          <section
            style={{
              minHeight: "94vh",
              padding: "48px 34px 56px",
              borderBottom: "1px solid #D1C9BA",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
            }}
          >
            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  borderBottom: "1px solid #17191C",
                  paddingBottom: "10px",
                  marginBottom: "28px",
                  fontFamily: "var(--font-martian), monospace",
                  fontSize: "11px",
                  color: "#595D62",
                }}
              >
                <span>{activeCase.districtTag}</span>
                <span>CASE #{activeCase.id.toUpperCase()}</span>
              </div>

              <h1
                style={{
                  fontFamily: "var(--font-spectral), Georgia, serif",
                  fontSize: "clamp(2.5rem, 4.1vw, 3.8rem)",
                  fontWeight: 600,
                  lineHeight: 1.03,
                  letterSpacing: "-0.025em",
                  marginBottom: "22px",
                }}
              >
                The government says it built it.{" "}
                <span style={{ fontStyle: "italic", color: "#C83228" }}>Space says otherwise.</span>
              </h1>

              <p style={{ fontSize: "17px", lineHeight: 1.62, color: "#2D3136", marginBottom: "24px" }}>
                <strong>Filed Claim:</strong> {activeCase.dossier.claim.text}. {SUB_PITCH}
              </p>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr auto",
                  alignItems: "center",
                  gap: "16px",
                  padding: "16px",
                  background: "#FAF7F0",
                  border: "1px solid #D1C9BA",
                }}
              >
                <div>
                  <div
                    style={{
                      fontFamily: "var(--font-martian), monospace",
                      fontSize: "11px",
                      color: "#595D62",
                      marginBottom: "6px",
                    }}
                  >
                    OFFICIAL COMPLETION DATE
                  </div>
                  <div
                    className="tabular-nums"
                    style={{ fontFamily: "var(--font-spectral), Georgia, serif", fontSize: "22px", fontWeight: 600 }}
                  >
                    {activeCase.dossier.claim.completion_date} · {activeCase.dossier.claim.place}
                  </div>
                </div>
                <IndiaVectorOutline style={{ width: "64px", height: "76px", color: "#0D6E6E", flexShrink: 0 }} />
              </div>
            </div>

            <div style={{ marginTop: "32px", display: "flex", alignItems: "center", gap: "14px" }}>
              <button
                type="button"
                onClick={() => jumpToBeat(1)}
                className="concept-btn concept-focus"
                style={{
                  padding: "12px 20px",
                  background: "#17191C",
                  color: "#FAF7F0",
                  border: "none",
                  fontFamily: "var(--font-martian), monospace",
                  fontSize: "12px",
                  cursor: "pointer",
                }}
              >
                INSPECT NADIR PLATES ↓
              </button>
              <span style={{ fontSize: "13px", color: "#595D62" }}>
                Scroll to drop the relief camera into orthophoto nadir.
              </span>
            </div>
          </section>

          {/* BEAT 2: SATELLITE BEFORE / AFTER CALIPER SWIPE */}
          <section
            style={{
              minHeight: "96vh",
              padding: "56px 34px",
              borderBottom: "1px solid #D1C9BA",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
            }}
          >
            <h2
              style={{
                fontFamily: "var(--font-spectral), Georgia, serif",
                fontSize: "30px",
                fontWeight: 600,
                marginBottom: "10px",
              }}
            >
              Orthophoto Before &amp; After Lightbox
            </h2>
            <p style={{ fontSize: "15px", color: "#595D62", lineHeight: 1.55, marginBottom: "18px" }}>
              Cloud-masked Sentinel-2 Level-2A scenes aligned over the OSM feature envelope. Drag the brass caliper to compare baseline terrain with the post-completion composite.
            </p>

            <div style={{ border: "1px solid #17191C", padding: "10px", background: "#FAF7F0" }}>
              <BeforeAfterCompare
                beforeSrc={beforeImg}
                afterSrc={afterImg}
                beforeLabel={activeCase.beforeLabel}
                afterLabel={activeCase.afterLabel}
                variant="editorial"
                className="w-full"
              />
            </div>

            <div style={{ marginTop: "14px" }}>
              <label
                htmlFor="survey-caliper"
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontFamily: "var(--font-martian), monospace",
                  fontSize: "11px",
                  color: "#595D62",
                  marginBottom: "6px",
                }}
                className="tabular-nums"
              >
                <span>RELIEF TABLE CALIPER POSITION</span>
                <span>{Math.round(compareRatio * 100)}%</span>
              </label>
              <input
                id="survey-caliper"
                type="range"
                min={0.05}
                max={0.95}
                step={0.01}
                value={compareRatio}
                onChange={(e) => setCompareRatio(parseFloat(e.target.value))}
                style={{ width: "100%", accentColor: "#B87D14", cursor: "pointer" }}
              />
            </div>
          </section>

          {/* BEAT 3: STRATA CUTAWAY & SWORN TOOL LEDGER */}
          <section
            style={{
              minHeight: "96vh",
              padding: "56px 34px",
              borderBottom: "1px solid #D1C9BA",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
            }}
          >
            <h2
              style={{
                fontFamily: "var(--font-spectral), Georgia, serif",
                fontSize: "30px",
                fontWeight: 600,
                marginBottom: "8px",
              }}
            >
              Deterministic Audit Ledger
            </h2>
            <p style={{ fontSize: "15px", color: "#595D62", lineHeight: 1.55, marginBottom: "20px" }}>
              Gemini orchestrates six geospatial tools across separated optical, spectral, and DEM strata. Code rejects any figure the engine did not compute.
            </p>

            <div style={{ borderTop: "1px solid #17191C" }}>
              {activeCase.toolSequence.map((evt, idx) => {
                const activeRow = activeBeat >= 2 || idx < 2;
                return (
                  <div
                    key={evt.seq}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "68px 1fr auto",
                      gap: "12px",
                      padding: "12px 6px",
                      borderBottom: "1px solid #D1C9BA",
                      opacity: activeRow ? 1 : 0.45,
                      transition: `opacity 240ms ease ${idx * 45}ms`,
                    }}
                  >
                    <div
                      className="tabular-nums"
                      style={{
                        fontFamily: "var(--font-martian), monospace",
                        fontSize: "11px",
                        color: "#0D6E6E",
                        paddingTop: "2px",
                      }}
                    >
                      STEP 0{evt.seq}
                    </div>
                    <div>
                      <div
                        style={{
                          fontFamily: "var(--font-martian), monospace",
                          fontSize: "12px",
                          fontWeight: 600,
                          marginBottom: "3px",
                        }}
                      >
                        {evt.tool}
                      </div>
                      <div style={{ fontSize: "13px", color: "#2D3136", marginBottom: "2px" }}>
                        {evt.summary}
                      </div>
                      <div
                        style={{
                          fontFamily: "var(--font-martian), monospace",
                          fontSize: "11px",
                          color: "#0D6E6E",
                        }}
                      >
                        {evt.codeCheck}
                      </div>
                    </div>
                    <div
                      className="tabular-nums"
                      style={{
                        fontFamily: "var(--font-martian), monospace",
                        fontSize: "11px",
                        color: "#595D62",
                      }}
                    >
                      {evt.duration_ms}ms
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* BEAT 4: ELEVATION SECTION CUT & MEASURED FINDING */}
          <section
            style={{
              minHeight: "96vh",
              padding: "56px 34px",
              borderBottom: "1px solid #D1C9BA",
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
            }}
          >
            <div style={{ marginBottom: "12px" }}>
              <span className="survey-stamp">CROSS-SECTION ANOMALY</span>
            </div>

            <div
              className="tabular-nums"
              style={{
                fontFamily: "var(--font-spectral), Georgia, serif",
                fontSize: "clamp(2.6rem, 4.2vw, 3.6rem)",
                fontWeight: 700,
                lineHeight: 1.0,
                color: "#C83228",
                marginBottom: "10px",
              }}
            >
              {activeCase.headlineStat}
            </div>

            <p style={{ fontSize: "16px", lineHeight: 1.55, color: "#17191C", marginBottom: "20px" }}>
              {activeCase.headlineSub}
            </p>

            {/* Clean SVG Elevation / Hydrology Profile Graph */}
            <div
              style={{
                background: "#FAF7F0",
                border: "1px solid #17191C",
                padding: "18px",
                marginBottom: "14px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontFamily: "var(--font-martian), monospace",
                  fontSize: "11px",
                  color: "#595D62",
                  marginBottom: "10px",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <DemContourIcon size={14} />
                  COPERNICUS GLO-30 PROFILE
                </span>
                <span>{activeCase.measuredDeltaLabel}</span>
              </div>

              <svg viewBox="0 0 420 130" style={{ width: "100%", height: "130px", display: "block" }}>
                <line x1="28" y1="108" x2="400" y2="108" stroke="#D1C9BA" strokeWidth="1" />
                <line x1="28" y1="18" x2="28" y2="108" stroke="#D1C9BA" strokeWidth="1" />
                {(() => {
                  const pts = activeCase.profileSeries;
                  const minE = Math.min(...pts.map((p) => p.elevM)) - 2;
                  const maxE = Math.max(...pts.map((p) => p.elevM)) + 2;
                  const maxD = Math.max(...pts.map((p) => p.distKm), 0.1);
                  const dPath = pts
                    .map((pt, i) => {
                      const x = 28 + (pt.distKm / maxD) * 365;
                      const y = 104 - ((pt.elevM - minE) / Math.max(1, maxE - minE)) * 82;
                      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
                    })
                    .join(" ");
                  const targetPath = pts.some((p) => p.targetElevM !== undefined)
                    ? pts
                        .map((pt, i) => {
                          const x = 28 + (pt.distKm / maxD) * 365;
                          const val = pt.targetElevM ?? pt.elevM;
                          const y = 104 - ((val - minE) / Math.max(1, maxE - minE)) * 82;
                          return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
                        })
                        .join(" ")
                    : null;

                  return (
                    <>
                      {targetPath && (
                        <path
                          d={targetPath}
                          fill="none"
                          stroke="#0D6E6E"
                          strokeWidth="1.5"
                          strokeDasharray="4 4"
                        />
                      )}
                      <path d={dPath} fill="none" stroke="#C83228" strokeWidth="2.5" />
                      {pts.map((pt, i) => {
                        const x = 28 + (pt.distKm / maxD) * 365;
                        const y = 104 - ((pt.elevM - minE) / Math.max(1, maxE - minE)) * 82;
                        return <circle key={i} cx={x} cy={y} r="3.5" fill="#17191C" />;
                      })}
                    </>
                  );
                })()}
              </svg>

              <div
                className="tabular-nums"
                style={{
                  fontFamily: "var(--font-martian), monospace",
                  fontSize: "11px",
                  color: "#595D62",
                  marginTop: "6px",
                }}
              >
                {activeCase.elevationSummary}
              </div>
            </div>
          </section>

          {/* BEAT 5: LEGAL DOSSIER & RTI FILING */}
          <section style={{ padding: "56px 34px 84px" }}>
            <div
              style={{
                background: "#FAF7F0",
                border: "1.5px solid #17191C",
                padding: "26px",
                transform: activeBeat >= 4 || reducedMotion ? "scale(1)" : "scale(0.96)",
                opacity: activeBeat >= 4 ? 1 : 0.78,
                transition: "transform 280ms cubic-bezier(0.23, 1, 0.32, 1), opacity 240ms ease-out",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: "12px",
                  borderBottom: "1px solid #D1C9BA",
                  paddingBottom: "16px",
                  marginBottom: "16px",
                }}
              >
                <div>
                  <div
                    style={{
                      fontFamily: "var(--font-martian), monospace",
                      fontSize: "11px",
                      color: "#595D62",
                      marginBottom: "6px",
                    }}
                  >
                    OFFICIAL EVIDENCE DOSSIER · {activeCase.dossier.id.toUpperCase()}
                  </div>
                  <h2
                    style={{
                      fontFamily: "var(--font-spectral), Georgia, serif",
                      fontSize: "26px",
                      fontWeight: 600,
                    }}
                  >
                    {activeCase.dossier.claim.place}
                  </h2>
                </div>
                <span className="survey-stamp">{activeCase.verdictStamp}</span>
              </div>

              <p style={{ fontSize: "15px", lineHeight: 1.62, color: "#17191C", marginBottom: "18px" }}>
                {activeCase.dossier.verdict.summary}
              </p>

              {/* Honesty Gate */}
              <div style={{ marginBottom: "20px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    fontFamily: "var(--font-martian), monospace",
                    fontSize: "11px",
                    color: "#0D6E6E",
                    marginBottom: "8px",
                  }}
                >
                  <HonestyGateShieldIcon size={15} />
                  <span>HONESTY GATE VERIFICATION LOG</span>
                </div>
                {activeCase.gateChecks.map((check) => (
                  <div
                    key={check.name}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "10px",
                      padding: "7px 0",
                      borderBottom: "1px solid #E5DFD2",
                      fontFamily: "var(--font-martian), monospace",
                      fontSize: "11px",
                    }}
                    className="tabular-nums"
                  >
                    <span style={{ color: check.passed ? "#0D6E6E" : "#C83228" }}>
                      {check.passed ? "PASS" : "CAP"} · {check.name}
                    </span>
                    <span style={{ color: "#595D62", textAlign: "right" }}>{check.detail}</span>
                  </div>
                ))}
              </div>

              {/* RTI Draft */}
              <div
                style={{
                  background: "#F3EFE6",
                  border: "1px solid #D1C9BA",
                  padding: "16px",
                  marginBottom: "16px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    fontFamily: "var(--font-martian), monospace",
                    fontSize: "11px",
                    color: "#17191C",
                    marginBottom: "8px",
                  }}
                >
                  <RtiDocumentIcon size={14} />
                  <span>DRAFT APPLICATION UNDER SECTION 6(1), RTI ACT 2005</span>
                </div>
                <pre
                  style={{
                    fontFamily: "var(--font-martian), monospace",
                    fontSize: "11.5px",
                    lineHeight: 1.55,
                    color: "#2D3136",
                    whiteSpace: "pre-wrap",
                    margin: 0,
                  }}
                >
                  {activeCase.dossier.rti_draft}
                </pre>
              </div>

              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={handleCopyRti}
                  className="concept-btn concept-focus"
                  style={{
                    padding: "11px 18px",
                    background: copiedRti ? "#0D6E6E" : "#C83228",
                    color: "#FAF7F0",
                    border: "none",
                    fontFamily: "var(--font-martian), monospace",
                    fontSize: "11px",
                    cursor: "pointer",
                  }}
                >
                  {copiedRti ? "RTI FILING COPIED ✓" : "COPY RTI FILING TEXT"}
                </button>
                <button
                  type="button"
                  onClick={() => jumpToBeat(0)}
                  className="concept-btn concept-focus"
                  style={{
                    padding: "11px 16px",
                    background: "transparent",
                    color: "#17191C",
                    border: "1px solid #17191C",
                    fontFamily: "var(--font-martian), monospace",
                    fontSize: "11px",
                    cursor: "pointer",
                  }}
                >
                  TOP OF SURVEY ↑
                </button>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
