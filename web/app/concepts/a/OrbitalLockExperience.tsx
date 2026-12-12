"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import BeforeAfterCompare from "../_components/BeforeAfterCompare";
import { useConceptScroll } from "../_components/useConceptScroll";
import {
  CorridorSplitDiagram,
  CorridorVectorIcon,
  DemContourIcon,
  GeoAuditReticleLogo,
  HonestyGateShieldIcon,
  RtiDocumentIcon,
  SatellitePassIcon,
  SpectralLayerIcon,
} from "../_components/VectorIcons";
import { CONCEPT_CASES, PITCH_LINE, SUB_PITCH, type ConceptCase } from "../_data/auditCases";
import OrbitalLockScene from "./OrbitalLockScene";

const BEATS = [
  { code: "01", label: "ORBIT LOCK" },
  { code: "02", label: "OPTICAL WIPE" },
  { code: "03", label: "AUDIT STREAM" },
  { code: "04", label: "DEM VECTOR" },
  { code: "05", label: "RTI DOSSIER" },
];

export default function OrbitalLockExperience() {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { scrollState, activeBeat, reducedMotion, jumpToBeat } = useConceptScroll(scrollContainerRef);

  const [caseId, setCaseId] = useState<ConceptCase["id"]>("road");
  const [inspectMode, setInspectMode] = useState(false);
  const [compareRatio, setCompareRatio] = useState(0.5);
  const [copiedRti, setCopiedRti] = useState(false);
  const [altitudeKm, setAltitudeKm] = useState("786.0");

  const activeCase = CONCEPT_CASES[caseId];

  // Lightweight altitude display update tied to beat/scroll without React per-frame thrash
  useEffect(() => {
    const id = window.setInterval(() => {
      const p = scrollState.current.progress;
      const alt = Math.max(0.18, 786 * Math.pow(1 - Math.min(0.99, p), 2.4));
      setAltitudeKm(alt >= 10 ? alt.toFixed(1) : alt.toFixed(2));
    }, 120);
    return () => window.clearInterval(id);
  }, [scrollState]);

  const handleCopyRti = async () => {
    try {
      await navigator.clipboard.writeText(activeCase.dossier.rti_draft);
      setCopiedRti(true);
      window.setTimeout(() => setCopiedRti(false), 1800);
    } catch {
      setCopiedRti(true);
    }
  };

  const beforeImg = caseId === "lake" ? "/concepts/b/sat-before-lake.png" : "/concepts/a/sat-before-road.png";
  const afterImg = caseId === "lake" ? "/concepts/b/sat-after-lake.png" : "/concepts/a/sat-after-road.png";

  return (
    <div
      style={{
        background: "#05070B",
        color: "#F1F5F9",
        fontFamily: "var(--font-public), system-ui, sans-serif",
        position: "relative",
      }}
    >
      {/* Full-Bleed WebGL Stage */}
      <OrbitalLockScene
        scrollState={scrollState}
        activeCase={activeCase}
        inspectMode={inspectMode}
        reducedMotion={reducedMotion}
        compareRatio={compareRatio}
      />

      {/* Tactical HUD Corner Reticles (Static, pointer-events: none) */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          inset: "12px",
          border: "1px solid rgba(0, 229, 255, 0.14)",
          pointerEvents: "none",
          zIndex: 20,
        }}
      />

      {/* Top Orbital HUD Bar */}
      <header
        style={{
          position: "fixed",
          top: "12px",
          left: "12px",
          right: "12px",
          zIndex: 30,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          padding: "10px 18px",
          background: "rgba(5, 7, 11, 0.88)",
          borderBottom: "1px solid rgba(0, 229, 255, 0.24)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GeoAuditReticleLogo size={24} style={{ color: "#00E5FF" }} />
          <div>
            <div
              style={{
                fontFamily: "var(--font-chakra), sans-serif",
                fontWeight: 700,
                fontSize: "15px",
                letterSpacing: "0.08em",
                color: "#F1F5F9",
              }}
            >
              GEOAUDIT <span style={{ color: "#00E5FF" }}>// ORBITAL LOCK</span>
            </div>
            <div
              className="tabular-nums"
              style={{
                fontFamily: "var(--font-jbmono), monospace",
                fontSize: "11px",
                color: "#8EA4C0",
              }}
            >
              {activeCase.coordinatesLabel} · ALT {altitudeKm} KM · {activeCase.spectralBadge}
            </div>
          </div>
        </div>

        {/* Case Switcher + Manual Orbit + Concept Switcher */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
          {(["road", "lake", "drain"] as const).map((id) => {
            const active = caseId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setCaseId(id)}
                className="concept-btn concept-focus"
                style={{
                  fontFamily: "var(--font-jbmono), monospace",
                  fontSize: "11px",
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  padding: "6px 10px",
                  border: active ? "1px solid #00E5FF" : "1px solid #1E293B",
                  background: active ? "rgba(0, 229, 255, 0.14)" : "#0B111C",
                  color: active ? "#00E5FF" : "#94A3B8",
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
              fontFamily: "var(--font-jbmono), monospace",
              fontSize: "11px",
              padding: "6px 10px",
              border: inspectMode ? "1px solid #FFB020" : "1px solid #1E293B",
              background: inspectMode ? "rgba(255, 176, 32, 0.16)" : "#0B111C",
              color: inspectMode ? "#FFB020" : "#CBD5E1",
              cursor: "pointer",
            }}
          >
            {inspectMode ? "LOCK SCROLL CAM" : "FREE 3D ORBIT"}
          </button>

          <nav
            aria-label="Concept switcher"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "4px",
              marginLeft: "6px",
              paddingLeft: "10px",
              borderLeft: "1px solid #1E293B",
              fontFamily: "var(--font-jbmono), monospace",
              fontSize: "11px",
            }}
          >
            <span style={{ color: "#64748B", marginRight: "4px" }}>CONCEPT</span>
            <Link
              href="/concepts/a"
              style={{
                padding: "4px 8px",
                background: "#00E5FF",
                color: "#05070B",
                fontWeight: 700,
                textDecoration: "none",
              }}
            >
              A
            </Link>
            <Link
              href="/concepts/b"
              style={{
                padding: "4px 8px",
                border: "1px solid #1E293B",
                color: "#94A3B8",
                textDecoration: "none",
              }}
            >
              B
            </Link>
            <Link
              href="/concepts/c"
              style={{
                padding: "4px 8px",
                border: "1px solid #1E293B",
                color: "#94A3B8",
                textDecoration: "none",
              }}
            >
              C
            </Link>
          </nav>
        </div>
      </header>

      {/* Right-Edge Telemetry Chapter Rail */}
      <aside
        aria-label="Scroll beat navigation"
        style={{
          position: "fixed",
          right: "22px",
          top: "50%",
          transform: "translateY(-50%)",
          zIndex: 30,
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
        {BEATS.map((beat, idx) => {
          const isActive = activeBeat === idx;
          return (
            <button
              key={beat.code}
              type="button"
              onClick={() => jumpToBeat(idx)}
              className="concept-btn concept-focus"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                gap: "8px",
                background: "transparent",
                border: "none",
                cursor: "pointer",
                padding: "4px 0",
                color: isActive ? "#00E5FF" : "#64748B",
                fontFamily: "var(--font-jbmono), monospace",
                fontSize: "11px",
              }}
            >
              <span style={{ opacity: isActive ? 1 : 0.65 }}>{beat.label}</span>
              <span
                style={{
                  width: isActive ? "22px" : "10px",
                  height: "2px",
                  background: isActive ? "#00E5FF" : "#334155",
                  transition: "width 200ms cubic-bezier(0.23, 1, 0.32, 1), background-color 180ms ease",
                }}
              />
            </button>
          );
        })}
      </aside>

      {/* 5-Beat Scroll Narrative Overlay */}
      <main ref={scrollContainerRef} style={{ position: "relative", zIndex: 10 }}>
        {/* BEAT 1: CLAIM HEADLINE & ORBITAL APPROACH */}
        <section
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "flex-end",
            padding: "110px 6vw 64px",
            pointerEvents: inspectMode ? "none" : "auto",
          }}
        >
          <div style={{ maxWidth: "660px" }}>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "5px 10px",
                border: "1px solid rgba(255, 176, 32, 0.45)",
                background: "rgba(5, 7, 11, 0.85)",
                color: "#FFB020",
                fontFamily: "var(--font-jbmono), monospace",
                fontSize: "11px",
                letterSpacing: "0.08em",
                marginBottom: "18px",
              }}
            >
              <SatellitePassIcon size={14} />
              <span>{activeCase.districtTag}</span>
            </div>

            <h1
              style={{
                fontFamily: "var(--font-chakra), sans-serif",
                fontSize: "clamp(2.4rem, 5.4vw, 4.7rem)",
                fontWeight: 700,
                lineHeight: 0.98,
                letterSpacing: "-0.025em",
                marginBottom: "18px",
                textShadow: "0 2px 24px rgba(0, 0, 0, 0.85)",
              }}
            >
              {PITCH_LINE}
            </h1>

            <p
              style={{
                fontSize: "16px",
                lineHeight: 1.55,
                color: "#CBD5E1",
                maxWidth: "56ch",
                marginBottom: "24px",
                background: "rgba(5, 7, 11, 0.78)",
                padding: "12px 16px",
                borderLeft: "2px solid #00E5FF",
              }}
            >
              <strong style={{ color: "#F8FAFC" }}>Filed claim:</strong> {activeCase.dossier.claim.text}.{" "}
              {SUB_PITCH}
            </p>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "center" }}>
              <button
                type="button"
                onClick={() => jumpToBeat(1)}
                className="concept-btn concept-focus"
                style={{
                  fontFamily: "var(--font-chakra), sans-serif",
                  fontWeight: 700,
                  fontSize: "13px",
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  padding: "12px 22px",
                  background: "#00E5FF",
                  color: "#05070B",
                  border: "none",
                  cursor: "pointer",
                }}
              >
                INITIATE ORBITAL DIVE →
              </button>
              <span
                style={{
                  fontFamily: "var(--font-jbmono), monospace",
                  fontSize: "12px",
                  color: "#94A3B8",
                }}
              >
                SCROLL TO PLUNGE THROUGH CLOUD STRATA
              </span>
            </div>
          </div>
        </section>

        {/* BEAT 2: SATELLITE BEFORE/AFTER SWIPE */}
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
              background: "rgba(8, 12, 20, 0.92)",
              border: "1px solid #1E293B",
              padding: "20px",
              opacity: activeBeat >= 1 ? 1 : 0.75,
              transform: activeBeat >= 1 || reducedMotion ? "scale(1)" : "scale(0.96)",
              transition: "transform 280ms cubic-bezier(0.23, 1, 0.32, 1), opacity 240ms ease-out",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "12px",
                fontFamily: "var(--font-jbmono), monospace",
                fontSize: "11px",
                color: "#00E5FF",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <SpectralLayerIcon size={15} />
                SENTINEL-2 L2A TEMPORAL WIPE
              </span>
              <span>10 M / PIXEL</span>
            </div>

            <BeforeAfterCompare
              beforeSrc={beforeImg}
              afterSrc={afterImg}
              beforeLabel={activeCase.beforeLabel}
              afterLabel={activeCase.afterLabel}
              variant="telemetry"
              className="w-full"
            />

            <div style={{ marginTop: "14px" }}>
              <label
                htmlFor="orbital-terrain-wipe"
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontFamily: "var(--font-jbmono), monospace",
                  fontSize: "11px",
                  color: "#94A3B8",
                  marginBottom: "6px",
                }}
                className="tabular-nums"
              >
                <span>SYNC 3D TERRAIN SHADER WIPE</span>
                <span>{Math.round(compareRatio * 100)}%</span>
              </label>
              <input
                id="orbital-terrain-wipe"
                type="range"
                min={0.05}
                max={0.95}
                step={0.01}
                value={compareRatio}
                onChange={(e) => setCompareRatio(parseFloat(e.target.value))}
                style={{ width: "100%", accentColor: "#00E5FF", cursor: "pointer" }}
              />
            </div>
          </div>
        </section>

        {/* BEAT 3: GEMINI AUDIT LOG TICKING & EXPLODED SPECTRAL STACK */}
        <section
          style={{
            minHeight: "105vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            padding: "96px 7vw",
            pointerEvents: inspectMode ? "none" : "auto",
          }}
        >
          <div
            style={{
              width: "min(520px, 100%)",
              background: "rgba(8, 12, 20, 0.94)",
              border: "1px solid #1E293B",
              padding: "22px",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                borderBottom: "1px solid #1E293B",
                paddingBottom: "12px",
                marginBottom: "14px",
              }}
            >
              <h2
                style={{
                  fontFamily: "var(--font-chakra), sans-serif",
                  fontSize: "20px",
                  fontWeight: 700,
                  letterSpacing: "0.02em",
                }}
              >
                GEMINI AUDITOR TOOL TRACE
              </h2>
              <span
                style={{
                  fontFamily: "var(--font-jbmono), monospace",
                  fontSize: "11px",
                  color: "#00E096",
                }}
              >
                CODE-VERIFIED
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {activeCase.toolSequence.map((evt, idx) => {
                const lit = activeBeat >= 2 || idx < 2;
                return (
                  <div
                    key={evt.seq}
                    style={{
                      padding: "10px 12px",
                      background: lit ? "#0D1524" : "#070B12",
                      border: lit ? "1px solid rgba(0, 229, 255, 0.28)" : "1px solid #141C2B",
                      opacity: lit ? 1 : 0.45,
                      transition: `opacity 240ms ease ${idx * 45}ms, border-color 240ms ease ${idx * 45}ms`,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontFamily: "var(--font-jbmono), monospace",
                        fontSize: "12px",
                        color: "#00E5FF",
                        marginBottom: "4px",
                      }}
                      className="tabular-nums"
                    >
                      <span>
                        [{evt.seq.toString().padStart(2, "0")}] {evt.tool}()
                      </span>
                      <span style={{ color: "#94A3B8" }}>{evt.duration_ms} ms</span>
                    </div>
                    <div style={{ fontSize: "13px", color: "#E2E8F0", marginBottom: "3px" }}>
                      {evt.summary}
                    </div>
                    <div
                      style={{
                        fontFamily: "var(--font-jbmono), monospace",
                        fontSize: "11px",
                        color: "#00E096",
                      }}
                    >
                      ✓ {evt.codeCheck}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* BEAT 4: CORRIDOR / LAKE LIGHTING UP WITH MEASURED NUMBER */}
        <section
          style={{
            minHeight: "105vh",
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "flex-start",
            padding: "96px 6vw 72px",
            pointerEvents: inspectMode ? "none" : "auto",
          }}
        >
          <div
            style={{
              width: "min(560px, 100%)",
              background: "rgba(5, 7, 11, 0.92)",
              border: "1px solid rgba(255, 59, 92, 0.4)",
              padding: "24px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontFamily: "var(--font-jbmono), monospace",
                fontSize: "11px",
                color: "#FF3B5C",
                marginBottom: "10px",
              }}
            >
              <CorridorVectorIcon size={16} />
              <span>DETERMINISTIC SPATIAL MEASUREMENT</span>
            </div>

            <div
              className="tabular-nums"
              style={{
                fontFamily: "var(--font-chakra), sans-serif",
                fontSize: "clamp(2.2rem, 4.4vw, 3.5rem)",
                fontWeight: 700,
                lineHeight: 1.02,
                color: "#F8FAFC",
                marginBottom: "8px",
              }}
            >
              {activeCase.headlineStat}
            </div>

            <p style={{ fontSize: "15px", color: "#CBD5E1", lineHeight: 1.5, marginBottom: "16px" }}>
              {activeCase.headlineSub}
            </p>

            <div
              style={{
                background: "#0B111C",
                border: "1px solid #1E293B",
                padding: "12px",
                marginBottom: "12px",
              }}
            >
              <CorridorSplitDiagram builtFraction={caseId === "road" ? 0.26 : caseId === "lake" ? 0.62 : 0.14} />
              <div
                className="tabular-nums"
                style={{
                  fontFamily: "var(--font-jbmono), monospace",
                  fontSize: "11px",
                  color: "#94A3B8",
                  marginTop: "6px",
                }}
              >
                {activeCase.measuredDeltaLabel}
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontFamily: "var(--font-jbmono), monospace",
                fontSize: "11px",
                color: "#00E5FF",
              }}
              className="tabular-nums"
            >
              <DemContourIcon size={15} />
              <span>{activeCase.elevationSummary}</span>
            </div>
          </div>
        </section>

        {/* BEAT 5: EVIDENCE DOSSIER & RTI ACT 2005 CARD */}
        <section
          style={{
            minHeight: "105vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "96px 6vw",
            pointerEvents: inspectMode ? "none" : "auto",
          }}
        >
          <div
            style={{
              width: "min(960px, 100%)",
              background: "rgba(7, 10, 16, 0.96)",
              border: "1px solid #263248",
              padding: "28px",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
              gap: "24px",
              transform: activeBeat >= 4 || reducedMotion ? "scale(1)" : "scale(0.95)",
              opacity: activeBeat >= 4 ? 1 : 0.72,
              transition: "transform 300ms cubic-bezier(0.23, 1, 0.32, 1), opacity 260ms ease-out",
            }}
          >
            <div>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "4px 10px",
                  border: "1px solid #FFB020",
                  color: "#FFB020",
                  fontFamily: "var(--font-jbmono), monospace",
                  fontSize: "11px",
                  marginBottom: "14px",
                }}
              >
                <HonestyGateShieldIcon size={14} />
                <span>VERDICT · {activeCase.verdictStamp}</span>
              </div>

              <h2
                style={{
                  fontFamily: "var(--font-chakra), sans-serif",
                  fontSize: "26px",
                  fontWeight: 700,
                  marginBottom: "10px",
                }}
              >
                Evidence Dossier #{activeCase.dossier.id.toUpperCase()}
              </h2>

              <p style={{ fontSize: "14px", lineHeight: 1.6, color: "#CBD5E1", marginBottom: "16px" }}>
                {activeCase.dossier.verdict.summary}
              </p>

              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {activeCase.gateChecks.map((check) => (
                  <div
                    key={check.name}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "12px",
                      padding: "8px 10px",
                      background: "#0B111C",
                      border: `1px solid ${check.passed ? "rgba(0, 224, 150, 0.3)" : "rgba(255, 59, 92, 0.5)"}`,
                      fontFamily: "var(--font-jbmono), monospace",
                      fontSize: "11px",
                    }}
                    className="tabular-nums"
                  >
                    <span style={{ color: check.passed ? "#00E096" : "#FF3B5C" }}>
                      {check.passed ? "PASS" : "CAP"} · {check.name}
                    </span>
                    <span style={{ color: "#94A3B8", textAlign: "right" }}>{check.detail}</span>
                  </div>
                ))}
              </div>
            </div>

            <div
              style={{
                background: "#0B111C",
                border: "1px solid #1E293B",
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
                    gap: "8px",
                    fontFamily: "var(--font-jbmono), monospace",
                    fontSize: "11px",
                    color: "#00E5FF",
                    marginBottom: "10px",
                  }}
                >
                  <RtiDocumentIcon size={15} />
                  <span>RTI ACT 2005 · SECTION 6(1) DRAFT</span>
                </div>
                <pre
                  style={{
                    fontFamily: "var(--font-jbmono), monospace",
                    fontSize: "12px",
                    lineHeight: 1.55,
                    color: "#E2E8F0",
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
                    fontFamily: "var(--font-chakra), sans-serif",
                    fontWeight: 700,
                    fontSize: "12px",
                    letterSpacing: "0.06em",
                    padding: "10px 16px",
                    background: copiedRti ? "#00E096" : "#00E5FF",
                    color: "#05070B",
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  {copiedRti ? "COPIED RTI REQUEST ✓" : "COPY RTI APPLICATION"}
                </button>
                <button
                  type="button"
                  onClick={() => jumpToBeat(0)}
                  className="concept-btn concept-focus"
                  style={{
                    fontFamily: "var(--font-jbmono), monospace",
                    fontSize: "11px",
                    padding: "10px 14px",
                    background: "transparent",
                    color: "#94A3B8",
                    border: "1px solid #263248",
                    cursor: "pointer",
                  }}
                >
                  RETURN TO ORBIT ↑
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
