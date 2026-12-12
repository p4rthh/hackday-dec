// Backend connection settings. When NEXT_PUBLIC_GEOAUDIT_API is unset in production,
// the web app runs purely from the prebuilt static files under /cases/.
const configured = (process.env.NEXT_PUBLIC_GEOAUDIT_API ?? "").trim().replace(/\/+$/, "");

/** True when a live backend is configured or running locally in dev. */
export const hasLiveApi = Boolean(configured) || process.env.NODE_ENV === "development";

/** Same-origin /api path, proxied by next.config.mjs rewrites to avoid CORS issues. */
export const apiUrl = (path: string): string => `/api${path.startsWith("/") ? path : `/${path}`}`;
