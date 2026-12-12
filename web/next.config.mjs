// The browser talks to the audit service through this origin, so no CORS setup is needed.
const api = (
  process.env.NEXT_PUBLIC_GEOAUDIT_API ||
  process.env.GEOAUDIT_API ||
  (process.env.NODE_ENV === "development" ? "http://127.0.0.1:8000" : "")
)
  .trim()
  .replace(/\/+$/, "");

export default {
  // compression would buffer the server-sent audit stream
  compress: false,
  devIndicators: false,
  agentRules: false,
  experimental: {
    // a live lake audit reads several satellite scenes and takes minutes
    proxyTimeout: 600_000,
    agentUpgrade: false,
  },
  async headers() {
    return [
      // versioned: a changed bundle gets a new folder
      { source: "/map/v1/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      // the list of what to preload does change in place; this rule comes second so that it wins
      { source: "/map/v1/preload.json", headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }] },
      { source: "/maplibre/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=604800" }] },
      // satellite images of the recorded cases; their JSON and documents still revalidate
      ...["/data/:path*", "/cases/:path*.png"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "public, max-age=604800" }],
      })),
    ];
  },
  async rewrites() {
    const ofm = "https://tiles.openfreemap.org";
    return {
      afterFiles: api ? [{ source: "/api/:path*", destination: `${api}/:path*` }] : [],
      // only reached when a file is not in the bundle, such as on an unusual screen size
      fallback: [
        { source: "/map/v1/tiles/:path*", destination: `${ofm}/planet/20261122_124456_pt/:path*` },
        { source: "/map/v1/fonts/:path*", destination: `${ofm}/fonts/:path*` },
      ],
    };
  },
};
