import Link from "next/link";
import { GeoAuditReticleLogo } from "./_components/VectorIcons";
import { PITCH_LINE } from "./_data/auditCases";

const CARDS = [
  {
    id: "a",
    href: "/concepts/a",
    title: "Concept A · Orbital Lock",
    subtitle: "Deep-space telemetry HUD & cloud-plunge corridor flyover",
    defaultCase: "Road (4.2 km claimed -> 1.1 km paved)",
    palette: ["#05070B", "#00E5FF", "#00E096", "#FF3B5C"],
    preview: "/concepts/a/earth-india-orbit.png",
  },
  {
    id: "b",
    href: "/concepts/b",
    title: "Concept B · Survey Monument",
    subtitle: "Daylight vellum broadsheet & physical sculpted relief table",
    defaultCase: "Stormwater Drain (+2.4 m uphill crest)",
    palette: ["#F3EFE6", "#17191C", "#C83228", "#0D6E6E"],
    preview: "/concepts/b/india-relief-vellum.png",
  },
  {
    id: "c",
    href: "/concepts/c",
    title: "Concept C · Spectral Horizon",
    subtitle: "Kinetic brutalist swath tunnel & 400-node DEM matrix",
    defaultCase: "Lake Desilting (14 buildings inside FTL)",
    palette: ["#0B0C0E", "#C6FF33", "#3B82F6", "#FF3B30"],
    preview: "/concepts/c/spectral-falsecolor.png",
  },
];

export default function ConceptsIndexPage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#090B10",
        color: "#F1F5F9",
        fontFamily: "var(--font-public), system-ui, sans-serif",
        padding: "48px 6vw",
      }}
    >
      <div style={{ maxWidth: "1180px", margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "18px" }}>
          <GeoAuditReticleLogo size={28} style={{ color: "#00E5FF" }} />
          <span
            style={{
              fontFamily: "var(--font-jbmono), monospace",
              fontSize: "12px",
              letterSpacing: "0.08em",
              color: "#94A3B8",
            }}
          >
            GEOAUDIT · 3D VISUAL DIRECTION GALLERY
          </span>
        </div>

        <h1
          style={{
            fontFamily: "var(--font-chakra), sans-serif",
            fontSize: "clamp(2rem, 4vw, 3.2rem)",
            fontWeight: 700,
            marginBottom: "10px",
          }}
        >
          {PITCH_LINE}
        </h1>
        <p style={{ fontSize: "16px", color: "#94A3B8", maxWidth: "66ch", marginBottom: "36px" }}>
          Three distinct Three.js scroll-choreographed concepts. Open each route to test multi-angle 3D camera flights, interactive before/after wipes, Gemini tool-call traces, and RTI evidence cards.
        </p>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
            gap: "22px",
          }}
        >
          {CARDS.map((c) => (
            <Link
              key={c.id}
              href={c.href}
              className="concept-btn concept-focus"
              style={{
                display: "flex",
                flexDirection: "column",
                border: "1px solid #1E293B",
                background: "#0F141E",
                color: "inherit",
                textDecoration: "none",
                overflow: "hidden",
              }}
            >
              <img
                src={c.preview}
                alt={c.title}
                style={{ width: "100%", height: "200px", objectFit: "cover", display: "block" }}
              />
              <div style={{ padding: "20px" }}>
                <div
                  style={{
                    fontFamily: "var(--font-chakra), sans-serif",
                    fontSize: "20px",
                    fontWeight: 700,
                    marginBottom: "6px",
                  }}
                >
                  {c.title}
                </div>
                <p style={{ fontSize: "14px", color: "#CBD5E1", lineHeight: 1.5, marginBottom: "14px" }}>
                  {c.subtitle}
                </p>
                <div
                  style={{
                    fontFamily: "var(--font-jbmono), monospace",
                    fontSize: "11px",
                    color: "#94A3B8",
                    marginBottom: "14px",
                  }}
                >
                  Default case: {c.defaultCase}
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", gap: "6px" }}>
                    {c.palette.map((hex) => (
                      <span
                        key={hex}
                        style={{
                          width: "16px",
                          height: "16px",
                          background: hex,
                          border: "1px solid rgba(255,255,255,0.2)",
                        }}
                      />
                    ))}
                  </div>
                  <span
                    style={{
                      fontFamily: "var(--font-jbmono), monospace",
                      fontSize: "12px",
                      color: "#00E5FF",
                    }}
                  >
                    OPEN /concepts/{c.id} →
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
