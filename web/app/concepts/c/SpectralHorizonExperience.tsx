"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import BeforeAfterCompare from "../_components/BeforeAfterCompare";
import { useConceptScroll } from "../_components/useConceptScroll";
import {
  GeoAuditReticleLogo,
  HonestyGateShieldIcon,
  RtiDocumentIcon,
  SpectralLayerIcon,
} from "../_components/VectorIcons";
import { CONCEPT_CASES, SUB_PITCH, type ConceptCase } from "../_data/auditCases";
import SpectralHorizonScene from "./SpectralHorizonScene";

const YEARS = [1984, 1998, 2012, 2021, 2026];

export default function SpectralHorizonExperience() {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { scrollState, activeBeat, reducedMotion, jumpToBeat } = useConceptScroll(scrollContainerRef);

  const [caseId, setCaseId] = useState<ConceptCase["id"]>("lake");
  const [inspectMode, setInspectMode] = useState(false);
  const [timelineYear, setTimelineYear] = useState(2026);
  const [copiedRti, setCopiedRti] = useState(false);

  const activeCase = CONCEPT_CASES[caseId];
  const beforeImg = caseId === "lake" ? "/concepts/b/sat-before-lake.png" : "/concepts/a/sat-before-road.png";
  const afterImg = "/concepts/c/spectral-falsecolor.png";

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
      className="spectral-shell"
      style={{
        background: "#0B0C0E",
        color: "#E8EAED",
        fontFamily: "var(--font-hanken), system-ui, sans-serif",
        position: "relative",
      }}
    >
      <SpectralHorizonScene
        scrollState={scrollState}
        activeCase={activeCase}
        inspectMode={inspectMode}
        reducedMotion={reducedMotion}
        compareRatio={0.5}
        timelineYear={timelineYear}
      />

      {/* Minimal Brutalist Top Strip */}
      <header
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 40,
          padding: "14px 24px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "14px",
          flexWrap: "wrap",
          background: "linear-gradient(180deg, rgba(11,12,14,0.92) 0%, rgba(11,12,14,0) 100%)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <GeoAuditReticleLogo size={24} style={{ color: "#C6FF33" }} />
          <span
            style={{
              fontFamily: "var(--font-unbounded), sans-serif",
              fontWeight: 700,
              fontSize: "14px",
              letterSpacing: "0.04em",
            }}
          >
            GEOAUDIT <span style={{ color: "#C6FF33" }}>SPECTRAL</span>
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          {(["lake", "road", "drain"] as const).map((id) => {
            const active = caseId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setCaseId(id)}
                className="concept-btn concept-focus"
                style={{
                  fontFamily: "var(--font-fira), monospace",
                  fontSize: "11px",
                  textTransform: "uppercase",
                  padding: "6px 12px",
                  background: active ? "#C6FF33" : "#14161B",
                  color: active ? "#0B0C0E" : "#A0A6B0",
                  border: active ? "1px solid #C6FF33" : "1px solid #262A33",
                  fontWeight: active ? 700 : 500,
                  cursor: "pointer",
                }}
              >
                {id}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setInspectMode((v) => !v)}
            className="concept-btn concept-focus"
            style={{
              fontFamily: "var(--font-fira), monospace",
              fontSize: "11px",
              padding: "6px 12px",
              background: inspectMode ? "#3B82F6" : "#14161B",
              color: "#E8EAED",
              border: "1px solid #262A33",
              cursor: "pointer",
            }}
          >
            {inspectMode ? "EXIT 3D FREE CAM" : "3D FREE ORBIT"}
          </button>

          <nav
            aria-label="Concept switcher"
            style={{
              display: "flex",
              gap: "4px",
              paddingLeft: "10px",
              borderLeft: "1px solid #262A33",
              fontFamily: "var(--font-fira), monospace",
              fontSize: "11px",
            }}
          >
            <Link
              href="/concepts/a"
              style={{ padding: "5px 9px", border: "1px solid #262A33", color: "#A0A6B0", textDecoration: "none" }}
            >
              A
            </Link>
            <Link
              href="/concepts/b"
              style={{ padding: "5px 9px", border: "1px solid #262A33", color: "#A0A6B0", textDecoration: "none" }}
            >
              B
            </Link>
            <Link
              href="/concepts/c"
              style={{ padding: "5px 9px", background: "#C6FF33", color: "#0B0C0E", fontWeight: 700, textDecoration: "none" }}
            >
              C
            </Link>
          </nav>
        </div>
      </header>

      {/* Bottom Chronological JRC + Sentinel Scrubber Dock */}
      <footer
        style={{
          position: "fixed",
          bottom: "14px",
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 40,
          background: "rgba(11, 12, 14, 0.92)",
          border: "1px solid #2A2E38",
          padding: "8px 14px",
          display: "flex",
          alignItems: "center",
          gap: "10px",
          maxWidth: "calc(100vw - 24px)",
          overflowX: "auto",
        }}
      >
        <span
          style={{
            fontFamily: "var(--font-fira), monospace",
            fontSize: "10px",
            color: "#7C838F",
            whiteSpace: "nowrap",
          }}
        >
          JRC WATER TIMELINE
        </span>
        {YEARS.map((yr) => {
          const active = timelineYear === yr;
          return (
            <button
              key={yr}
              type="button"
              onClick={() => setTimelineYear(yr)}
              className="concept-btn concept-focus tabular-nums"
              style={{
                fontFamily: "var(--font-fira), monospace",
                fontSize: "11px",
                padding: "4px 9px",
                background: active ? "#C6FF33" : "transparent",
                color: active ? "#0B0C0E" : "#A0A6B0",
                border: active ? "1px solid #C6FF33" : "1px solid #262A33",
                fontWeight: active ? 700 : 400,
                cursor: "pointer",
              }}
            >
              {yr}
            </button>
          );
        })}
        <span
          className="tabular-nums"
          style={{
            fontFamily: "var(--font-fira), monospace",
            fontSize: "10px",
            color: "#3B82F6",
            paddingLeft: "8px",
            borderLeft: "1px solid #262A33",
            whiteSpace: "nowrap",
          }}
        >
          BEAT 0{activeBeat + 1}/05
        </span>
      </footer>

      {/* 5 Kinetic Portal Scroll Chapters */}
      <main ref={scrollContainerRef} style={{ position: "relative", zIndex: 10 }}>
        {/* BEAT 1: MONUMENTAL KINETIC HEADLINE OVER SWATH PORTAL */}
        <section
          style={{
            minHeight: "105vh",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            textAlign: "center",
            padding: "110px 6vw 90px",
            pointerEvents: inspectMode ? "none" : "auto",
          }}
        >
          <div
            style={{
              fontFamily: "var(--font-fira), monospace",
              fontSize: "11px",
              letterSpacing: "0.12em",
              color: "#C6FF33",
              marginBottom: "18px",
              padding: "5px 12px",
              border: "1px solid rgba(198, 255, 51, 0.35)",
              background: "rgba(11, 12, 14, 0.85)",
            }}
          >
            {activeCase.districtTag} · {activeCase.coordinatesLabel}
          </div>

          <h1
            style={{
              fontFamily: "var(--font-unbounded), sans-serif",
              fontSize: "clamp(2.3rem, 6.2vw, 5.4rem)",
              fontWeight: 900,
              lineHeight: 0.96,
              letterSpacing: "-0.03em",
              maxWidth: "16ch",
              marginBottom: "22px",
              textShadow: "0 4px 30px rgba(0,0,0,0.85)",
            }}
          >
            BUILT ON PAPER.{" "}
            <span style={{ color: "#C6FF33" }}>MISSING FROM SPACE.</span>
          </h1>

          <p
            style={{
              fontSize: "17px",
              lineHeight: 1.55,
              color: "#C5CBD4",
              maxWidth: "56ch",
              marginBottom: "28px",
              background: "rgba(11, 12, 14, 0.82)",
              padding: "12px 18px",
            }}
          >
            <strong style={{ color: "#FFFFFF" }}>{activeCase.dossier.claim.text}.</strong> {SUB_PITCH}
          </p>

          <button
            type="button"
            onClick={() => jumpToBeat(1)}
            className="concept-btn concept-focus"
            style={{
              fontFamily: "var(--font-unbounded), sans-serif",
              fontSize: "12px",
              fontWeight: 700,
              padding: "14px 26px",
              background: "#C6FF33",
              color: "#0B0C0E",
              border: "none",
              cursor: "pointer",
            }}
          >
            ENTER SWATH TUNNEL ↓
          </button>
        </section>

        {/* BEAT 2: DIAGONAL SPECTRAL LASER COMPARISON */}
        <section
          style={{
            minHeight: "105vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            padding: "96px 6vw",
            pointerEvents: inspectMode ? "none" : "auto",
          }}
        >
          <div
            style={{
              width: "min(580px, 100%)",
              background: "#121418",
              border: "1px solid #2A2E38",
              padding: "20px",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontFamily: "var(--font-fira), monospace",
                fontSize: "11px",
                color: "#C6FF33",
                marginBottom: "12px",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <SpectralLayerIcon size={15} />
                OPTICAL VS FALSE-COLOR INFRARED
              </span>
              <span>BAND 8 + MNDWI</span>
            </div>

            <BeforeAfterCompare
              beforeSrc={beforeImg}
              afterSrc={afterImg}
              beforeLabel={activeCase.beforeLabel}
              afterLabel="False-Color Infrared Composite"
              variant="spectral"
              className="w-full"
            />
          </div>
        </section>

        {/* BEAT 3: 360 TURNTABLE & DETERMINISTIC CALL MATRIX */}
        <section
          style={{
            minHeight: "105vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-start",
            padding: "96px 6vw",
            pointerEvents: inspectMode ? "none" : "auto",
          }}
        >
          <div
            style={{
              width: "min(560px, 100%)",
              background: "rgba(18, 20, 24, 0.94)",
              border: "1px solid #2A2E38",
              padding: "24px",
            }}
          >
            <h2
              style={{
                fontFamily: "var(--font-unbounded), sans-serif",
                fontSize: "20px",
                fontWeight: 700,
                marginBottom: "14px",
              }}
            >
              TOOL PIPELINE // 400-NODE DEM MATRIX
            </h2>

            <div style={{ display: "grid", gap: "8px" }}>
              {activeCase.toolSequence.map((evt, idx) => (
                <div
                  key={evt.seq}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "34px 1fr auto",
                    gap: "12px",
                    alignItems: "start",
                    padding: "10px",
                    background: "#0B0C0E",
                    border: activeBeat >= 2 || idx < 2 ? "1px solid #C6FF33" : "1px solid #1E222A",
                    opacity: activeBeat >= 2 || idx < 2 ? 1 : 0.45,
                    transition: `opacity 240ms ease ${idx * 40}ms`,
                  }}
                >
                  <span
                    className="tabular-nums"
                    style={{
                      fontFamily: "var(--font-fira), monospace",
                      fontSize: "11px",
                      color: "#C6FF33",
                    }}
                  >
                    0{evt.seq}
                  </span>
                  <div>
                    <div
                      style={{
                        fontFamily: "var(--font-fira), monospace",
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "#FFFFFF",
                      }}
                    >
                      {evt.tool}
                    </div>
                    <div style={{ fontSize: "13px", color: "#B8BFC9", marginTop: "2px" }}>
                      {evt.summary}
                    </div>
                  </div>
                  <span
                    className="tabular-nums"
                    style={{
                      fontFamily: "var(--font-fira), monospace",
                      fontSize: "11px",
                      color: "#3B82F6",
                    }}
                  >
                    {evt.duration_ms}ms
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* BEAT 4: GIANT MEASURED NUMBER IN CANYON FLYTHROUGH */}
        <section
          style={{
            minHeight: "105vh",
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "flex-start",
            padding: "96px 6vw 100px",
            pointerEvents: inspectMode ? "none" : "auto",
          }}
        >
          <div style={{ maxWidth: "740px" }}>
            <div
              style={{
                fontFamily: "var(--font-fira), monospace",
                fontSize: "12px",
                color: "#FF3B30",
                marginBottom: "8px",
                background: "rgba(11, 12, 14, 0.88)",
                display: "inline-block",
                padding: "4px 10px",
                border: "1px solid #FF3B30",
              }}
            >
              MEASURED SPACE ANOMALY · JRC {timelineYear}
            </div>

            <div
              className="tabular-nums"
              style={{
                fontFamily: "var(--font-unbounded), sans-serif",
                fontSize: "clamp(2.8rem, 7vw, 6rem)",
                fontWeight: 900,
                lineHeight: 0.94,
                letterSpacing: "-0.03em",
                color: "#C6FF33",
                marginBottom: "14px",
                textShadow: "0 6px 32px rgba(0,0,0,0.9)",
              }}
            >
              {activeCase.headlineStat}
            </div>

            <p
              style={{
                fontSize: "17px",
                lineHeight: 1.5,
                color: "#E8EAED",
                background: "rgba(11, 12, 14, 0.86)",
                padding: "14px 18px",
                borderLeft: "2px solid #C6FF33",
              }}
            >
              {activeCase.headlineSub} — {activeCase.measuredDeltaLabel}.
            </p>
          </div>
        </section>

        {/* BEAT 5: BRUTALIST EVIDENCE & RTI VAULT */}
        <section
          style={{
            minHeight: "105vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "96px 6vw 110px",
            pointerEvents: inspectMode ? "none" : "auto",
          }}
        >
          <div
            style={{
              width: "min(980px, 100%)",
              background: "#121418",
              border: "1px solid #C6FF33",
              padding: "28px",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
              gap: "24px",
            }}
          >
            <div>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontFamily: "var(--font-fira), monospace",
                  fontSize: "11px",
                  color: "#FF3B30",
                  border: "1px solid #FF3B30",
                  padding: "4px 10px",
                  marginBottom: "14px",
                }}
              >
                <HonestyGateShieldIcon size={14} />
                <span>{activeCase.verdictStamp}</span>
              </div>

              <h2
                style={{
                  fontFamily: "var(--font-unbounded), sans-serif",
                  fontSize: "24px",
                  fontWeight: 700,
                  marginBottom: "12px",
                }}
              >
                {activeCase.dossier.claim.place}
              </h2>

              <p style={{ fontSize: "15px", lineHeight: 1.6, color: "#C5CBD4", marginBottom: "18px" }}>
                {activeCase.dossier.verdict.summary}
              </p>

              <div style={{ display: "grid", gap: "8px" }}>
                {activeCase.gateChecks.map((check) => (
                  <div
                    key={check.name}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "12px",
                      padding: "8px 10px",
                      background: "#0B0C0E",
                      border: `1px solid ${check.passed ? "#262A33" : "#FF3B30"}`,
                      fontFamily: "var(--font-fira), monospace",
                      fontSize: "11px",
                    }}
                  >
                    <span style={{ color: check.passed ? "#C6FF33" : "#FF3B30" }}>
                      {check.passed ? "PASS" : "GATE CAP"} · {check.name}
                    </span>
                    <span style={{ color: "#9AA2AE", textAlign: "right" }}>{check.detail}</span>
                  </div>
                ))}
              </div>
            </div>

            <div
              style={{
                background: "#0B0C0E",
                border: "1px solid #262A33",
                padding: "18px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: "14px",
              }}
            >
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    fontFamily: "var(--font-fira), monospace",
                    fontSize: "11px",
                    color: "#3B82F6",
                    marginBottom: "10px",
                  }}
                >
                  <RtiDocumentIcon size={15} />
                  <span>RTI ACT 2005 EVIDENCE FILING</span>
                </div>
                <pre
                  style={{
                    fontFamily: "var(--font-fira), monospace",
                    fontSize: "12px",
                    lineHeight: 1.55,
                    color: "#D6DCE5",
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
                    fontFamily: "var(--font-unbounded), sans-serif",
                    fontSize: "11px",
                    fontWeight: 700,
                    padding: "11px 18px",
                    background: copiedRti ? "#3B82F6" : "#C6FF33",
                    color: copiedRti ? "#FFFFFF" : "#0B0C0E",
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  {copiedRti ? "COPIED TO CLIPBOARD ✓" : "COPY RTI REQUEST"}
                </button>
                <button
                  type="button"
                  onClick={() => jumpToBeat(0)}
                  className="concept-btn concept-focus"
                  style={{
                    fontFamily: "var(--font-fira), monospace",
                    fontSize: "11px",
                    padding: "11px 14px",
                    background: "transparent",
                    color: "#A0A6B0",
                    border: "1px solid #262A33",
                    cursor: "pointer",
                  }}
                >
                  RESET TUNNEL ↑
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
