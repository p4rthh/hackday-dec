"use client";

import { useCallback, useRef, useState } from "react";
import { SwipeCaliperGlyph } from "./VectorIcons";

interface BeforeAfterCompareProps {
  beforeSrc: string;
  afterSrc: string;
  beforeLabel: string;
  afterLabel: string;
  variant: "telemetry" | "editorial" | "spectral";
  initialSplit?: number;
  className?: string;
}

export default function BeforeAfterCompare({
  beforeSrc,
  afterSrc,
  beforeLabel,
  afterLabel,
  variant,
  initialSplit = 52,
  className = "",
}: BeforeAfterCompareProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState(initialSplit);
  const draggingRef = useRef(false);

  const updateFromClientX = useCallback((clientX: number) => {
    const el = frameRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
    setSplit(Math.min(96, Math.max(4, Math.round(pct * 10) / 10)));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setSplit((s) => Math.max(4, s - 4));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setSplit((s) => Math.min(96, s + 4));
    }
  };

  const isDiagonal = variant === "spectral";
  const rightInset = Math.max(0, 100 - split);
  const clipStyle = isDiagonal
    ? {
        clipPath: `polygon(0 0, ${Math.min(100, split + 7)}% 0, ${Math.max(0, split - 7)}% 100%, 0 100%)`,
      }
    : {
        clipPath: `inset(0 ${rightInset}% 0 0)`,
      };

  const lineAccent =
    variant === "telemetry"
      ? "#00E5FF"
      : variant === "editorial"
        ? "#B87D14"
        : "#C6FF33";

  const surfaceBg =
    variant === "editorial" ? "#EAE4D7" : "#07090D";

  return (
    <div
      ref={frameRef}
      role="slider"
      tabIndex={0}
      aria-label="Before and after satellite imagery comparison slider"
      aria-valuemin={4}
      aria-valuemax={96}
      aria-valuenow={Math.round(split)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      className={`concept-focus ${className}`}
      style={{
        position: "relative",
        width: "100%",
        aspectRatio: "16 / 11",
        overflow: "hidden",
        userSelect: "none",
        touchAction: "none",
        cursor: "ew-resize",
        background: surfaceBg,
      }}
    >
      {/* After layer (base) */}
      <img
        src={afterSrc}
        alt={afterLabel}
        draggable={false}
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          objectFit: "cover",
        }}
      />

      {/* Before layer (hardware-accelerated clip-path) */}
      <img
        src={beforeSrc}
        alt={beforeLabel}
        draggable={false}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover",
          willChange: "clip-path",
          ...clipStyle,
        }}
      />

      {/* Divider line */}
      {isDiagonal ? (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
          }}
        >
          <line
            x1={Math.min(100, split + 7)}
            y1="0"
            x2={Math.max(0, split - 7)}
            y2="100"
            stroke={lineAccent}
            strokeWidth="0.6"
          />
        </svg>
      ) : (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: `${split}%`,
            width: "1.5px",
            transform: "translateX(-50%)",
            background: lineAccent,
            pointerEvents: "none",
          }}
        />
      )}

      {/* Handle */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          top: "50%",
          left: `${split}%`,
          transform: "translate(-50%, -50%)",
          width: "36px",
          height: "36px",
          borderRadius: variant === "spectral" ? "2px" : "9999px",
          background: variant === "editorial" ? "#FAF7F0" : "#0B0E14",
          border: `1.5px solid ${lineAccent}`,
          color: lineAccent,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          pointerEvents: "none",
          boxShadow: "0 4px 14px rgba(0, 0, 0, 0.35)",
        }}
      >
        <SwipeCaliperGlyph size={16} />
      </div>

      {/* Labels */}
      <div
        style={{
          position: "absolute",
          top: "12px",
          left: "12px",
          padding: "5px 9px",
          background: variant === "editorial" ? "rgba(250, 247, 240, 0.94)" : "rgba(5, 7, 11, 0.88)",
          color: variant === "editorial" ? "#17191C" : "#F1F5F9",
          border: `1px solid ${variant === "editorial" ? "#C8C1B4" : "rgba(255,255,255,0.18)"}`,
          fontSize: "11px",
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          pointerEvents: "none",
        }}
        className="tabular-nums"
      >
        BEFORE · {beforeLabel}
      </div>

      <div
        style={{
          position: "absolute",
          bottom: "12px",
          right: "12px",
          padding: "5px 9px",
          background: variant === "editorial" ? "rgba(250, 247, 240, 0.94)" : "rgba(5, 7, 11, 0.88)",
          color: variant === "editorial" ? "#17191C" : "#F1F5F9",
          border: `1px solid ${lineAccent}`,
          fontSize: "11px",
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          pointerEvents: "none",
        }}
        className="tabular-nums"
      >
        AFTER · {afterLabel}
      </div>
    </div>
  );
}
