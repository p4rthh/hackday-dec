// The browser talks to the audit service through this origin, so no CORS setup is needed.
const api = process.env.GEOAUDIT_API ?? "http://127.0.0.1:8000";

export default {
  // compression would buffer the server-sent audit stream
  compress: false,
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${api}/:path*` }];
  },
};
