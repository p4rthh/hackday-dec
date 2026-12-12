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
  async rewrites() {
    return api ? [{ source: "/api/:path*", destination: `${api}/:path*` }] : [];
  },
};
