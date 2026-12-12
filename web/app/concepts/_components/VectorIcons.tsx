import React from "react";

interface IconProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

export function GeoAuditReticleLogo({ size = 28, className, style }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      style={style}
      aria-hidden="true"
    >
      <circle cx="16" cy="16" r="12" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 3" />
      <circle cx="16" cy="16" r="5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M16 1v6M16 25v6M1 16h6M25 16h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
      <path d="M10 22l12-12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity="0.65" />
    </svg>
  );
}

export function SatellitePassIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="9" y="9" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3 7l6 3M21 17l-6-3M17 3l-3 6M7 21l3-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M4 15c2.5 2.5 5 3.5 8 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function SpectralLayerIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M12 3l9 4.5-9 4.5-9-4.5L12 3z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M3 12l9 4.5 9-4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 16.5l9 4.5 9-4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CorridorVectorIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M4 19L10 13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M13 10L20 5" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2.5" strokeLinecap="round" />
      <circle cx="4" cy="19" r="2" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="20" cy="5" r="2" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function DemContourIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M3 17c3-5 6-8 9-8s5 4 9 1"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M3 21c4-4 7-6 10-6s5 2.5 8 0.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path d="M12 4v5M9.5 6.5L12 4l2.5 2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HonestyGateShieldIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 3l7 3v5.5c0 4.5-3 7.8-7 9.5-4-1.7-7-5-7-9.5V6l7-3z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M9.5 12.2l1.8 1.8 3.4-3.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function RtiDocumentIcon({ size = 18, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M6 3h8l4 4v14H6V3z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M14 3v4h4M9 12h6M9 15.5h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function SwipeCaliperGlyph({ size = 20, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M12 3v18M8 9l-3 3 3 3M16 9l3 3-3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function IndiaVectorOutline({
  className,
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <svg viewBox="0 0 180 200" fill="none" className={className} style={style} aria-hidden="true">
      <path
        d="M73 10L90 12L97 26L87 38L108 48L125 56L143 52L155 62L147 75L166 72L161 88L142 92L133 82L124 89L129 102L115 117L102 135L89 156L84 185L74 189L66 164L59 140L48 118L36 104L22 93L29 80L43 79L36 65L51 53L62 36L61 20L73 10Z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <circle cx="72" cy="144" r="4" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="72" cy="144" r="10" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" />
    </svg>
  );
}

export function CorridorSplitDiagram({
  builtFraction = 0.26,
  className,
}: {
  builtFraction?: number;
  className?: string;
}) {
  const splitX = 24 + 272 * builtFraction;
  const splitY = 92 - 64 * builtFraction;
  return (
    <svg viewBox="0 0 320 116" fill="none" className={className} aria-hidden="true">
      {/* Grid ticks */}
      <path d="M24 104h272M24 14v90" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1" />
      {/* Built segment */}
      <path
        d={`M24 92 L${splitX.toFixed(1)} ${splitY.toFixed(1)}`}
        stroke="#10B981"
        strokeWidth="4"
        strokeLinecap="round"
      />
      {/* Unpaved gap */}
      <path
        d={`M${splitX.toFixed(1)} ${splitY.toFixed(1)} L296 28`}
        stroke="#EF4444"
        strokeWidth="2.5"
        strokeDasharray="6 5"
        strokeLinecap="round"
      />
      <circle cx="24" cy="92" r="4.5" fill="#10B981" />
      <circle cx={splitX} cy={splitY} r="5" fill="#F59E0B" stroke="#0B0E14" strokeWidth="1.5" />
      <circle cx="296" cy="28" r="4" stroke="#EF4444" strokeWidth="1.5" fill="#0B0E14" />
    </svg>
  );
}
