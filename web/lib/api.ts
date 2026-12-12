// Backend connection settings. When NEXT_PUBLIC_GEOAUDIT_API is unset in production,
// the web app runs purely from the prebuilt static files under /cases/.
const configured = (process.env.NEXT_PUBLIC_GEOAUDIT_API ?? "").trim().replace(/\/+$/, "");

/** True when a live backend is configured or running locally in dev. */
export const hasLiveApi = Boolean(configured) || process.env.NODE_ENV === "development";

/** Same-origin /api path, proxied by next.config.mjs rewrites to avoid CORS issues. */
export const apiUrl = (path: string): string => `/api${path.startsWith("/") ? path : `/${path}`}`;

export interface Service {
  up: boolean;
  /** the service runs Gemini for real, not only recordings */
  live: boolean;
}

/** Asks /health, giving up after 2.5 s so that a sleeping instance never holds up the page. */
export async function checkService(): Promise<Service> {
  if (hasLiveApi) {
    try {
      const response = await fetch(apiUrl("/health"), { cache: "no-store", signal: AbortSignal.timeout(2500) });
      const body = response.ok ? await response.json() : null;
      if (body?.status === "ok") return { up: true, live: body.live === true };
    } catch {
      // asleep or unreachable
    }
  }
  return { up: false, live: false };
}

let warming: Promise<unknown> | null = null;

/** One unhurried ping per page load: it wakes the instance, and resolves once it has answered. */
export function warmService(): Promise<unknown> {
  if (!hasLiveApi) return Promise.resolve();
  return (warming ??= fetch(apiUrl("/health"), { cache: "no-store" }).catch(() => {}));
}
