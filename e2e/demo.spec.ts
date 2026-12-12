// Windows Chrome (real GPU) Playwright smoke test and scroll-performance probe.
// Run with Node 22+ (native TypeScript stripping) and Playwright on NODE_PATH:
//   node e2e/demo.spec.ts
// Optional env vars:
//   QA_BASE_URL (default https://geoaudit-cyan.vercel.app)
//   QA_OUT_DIR  (default docs/QA)
//   QA_CHROME_PATH (default C:\Program Files\Google\Chrome\Application\chrome.exe)

import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Page } from "playwright";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright") as typeof import("playwright");

const BASE_URL = (process.env.QA_BASE_URL ?? "https://geoaudit-cyan.vercel.app").replace(/\/+$/, "");
const OUT_DIR = process.env.QA_OUT_DIR ?? path.join("docs", "QA");
const DEFAULT_CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const CHROME_PATH = process.env.QA_CHROME_PATH ?? (existsSync(DEFAULT_CHROME) ? DEFAULT_CHROME : undefined);

interface ViewportSpec {
  name: "desktop" | "mobile";
  width: number;
  height: number;
}

const VIEWPORTS: ViewportSpec[] = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
];

interface BeatSample {
  beat: string;
  top: number;
  pinned: number;
  avgFps: number;
  minFps: number;
  maxFrameMs: number;
  slowFrames33ms: number;
  slowFrames50ms: number;
  blankCanvas: boolean;
  incompleteImages: number;
  activeLayer: string | null;
  perfMeter: string | null;
}

interface CaseResult {
  title: string;
  verdict: string;
  confidence: string;
  swipeStart: number | null;
  swipeAfter: number | null;
  pdfBytes: number;
  pdfHeaderOk: boolean;
  rtiBytes: number;
}

interface HuntResult {
  mode: "service" | "example" | "error";
  watchlistCount: number;
  noticeText: string | null;
}

interface ViewportReport {
  viewport: string;
  webglRenderer: string | null;
  consoleErrors: string[];
  pageErrors: string[];
  failedResponses: string[];
  beats: BeatSample[];
  cases: CaseResult[];
  hunt: HuntResult;
}

function attachListeners(page: Page, consoleErrors: string[], pageErrors: string[], failedResponses: string[]) {
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("response", (res) => {
    if (res.status() >= 400) {
      failedResponses.push(`${res.status()} ${res.url()}`);
    }
  });
}

async function measureScrollAndState(page: Page, targetY: number, durationMs = 700) {
  return page.evaluate(
    async ({ y, duration }) => {
      const startY = window.scrollY;
      const startTime = performance.now();
      const deltas: number[] = [];
      let prev = startTime;

      await new Promise<void>((resolve) => {
        function step(now: number) {
          deltas.push(now - prev);
          prev = now;
          const t = Math.min(1, (now - startTime) / duration);
          const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
          window.scrollTo({ top: startY + (y - startY) * eased, behavior: "instant" });
          if (t < 1) {
            requestAnimationFrame(step);
          } else {
            resolve();
          }
        }
        requestAnimationFrame(step);
      });

      // Settle briefly so async layer reveals / count-ups / map tiles settle
      await new Promise((r) => setTimeout(r, 950));

      const frameTimes = deltas.slice(1).filter((d) => d > 0 && d < 1000);
      const avgMs = frameTimes.length ? frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length : 16.67;
      const maxFrameMs = frameTimes.length ? Math.max(...frameTimes) : 0;
      const slowFrames33ms = frameTimes.filter((d) => d > 33.3).length;
      const slowFrames50ms = frameTimes.filter((d) => d > 50).length;

      const canvases = [...document.querySelectorAll("canvas")];
      const blankCanvas = canvases.length > 0 && canvases.every((c) => c.width === 0 || c.height === 0);
      const incompleteImages = [...document.querySelectorAll("img")].filter(
        (img) => img.offsetParent !== null && (!img.complete || img.naturalWidth === 0),
      ).length;
      const active = document.querySelector(".layer[data-active='true']")?.getAttribute("data-layer") ?? null;
      const perfMeter = document.querySelector(".perf-meter")?.textContent?.trim() ?? null;

      return {
        avgFps: Number((1000 / avgMs).toFixed(1)),
        minFps: Number((1000 / Math.max(maxFrameMs, 16.67)).toFixed(1)),
        maxFrameMs: Number(maxFrameMs.toFixed(1)),
        slowFrames33ms,
        slowFrames50ms,
        blankCanvas,
        incompleteImages,
        activeLayer: active,
        perfMeter,
      };
    },
    { y: targetY, duration: durationMs },
  );
}

async function runHomeSmoke(page: Page, vp: ViewportSpec): Promise<{ renderer: string | null; beats: BeatSample[] }> {
  await page.goto(`${BASE_URL}/?perf`, { waitUntil: "load", timeout: 90_000 });
  await page.waitForSelector("canvas", { timeout: 30_000 });
  await page
    .waitForFunction(() => document.documentElement.dataset.story === "cached", undefined, { timeout: 30_000 })
    .catch(() => {});
  await page.waitForTimeout(1500);

  const renderer = await page.evaluate(() => {
    try {
      const canvas = document.createElement("canvas");
      const gl = (canvas.getContext("webgl2") || canvas.getContext("webgl")) as WebGLRenderingContext | null;
      if (!gl) return null;
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      return dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    } catch {
      return null;
    }
  });

  const tracks = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-beat-track]")].map((el) => ({
      beat: el.id,
      top: Math.round(el.getBoundingClientRect().top + window.scrollY),
      pinned: Math.max(0, Math.round(el.offsetHeight - window.innerHeight)),
    })),
  );
  assert(tracks.length >= 9, `Expected >= 9 story beats, found ${tracks.length}`);

  const shotBeats = new Set(["hero", "compare", "verdict", "water", "hunt"]);
  const beats: BeatSample[] = [];

  for (const track of tracks) {
    const targetY = track.beat === "hero" ? 0 : Math.round(track.top + track.pinned * 0.55);
    const metrics = await measureScrollAndState(page, targetY, 650);
    beats.push({
      beat: track.beat,
      top: track.top,
      pinned: track.pinned,
      ...metrics,
    });
    if (shotBeats.has(track.beat)) {
      await page.screenshot({ path: path.join(OUT_DIR, `home-${vp.name}-${track.beat}.png`) });
    }
  }

  // Scroll all the way to the closing footer
  const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  await measureScrollAndState(page, maxScroll, 650);
  await page.screenshot({ path: path.join(OUT_DIR, `home-${vp.name}-closing.png`) });

  return { renderer, beats };
}

async function fetchDownloadCheck(page: Page, href: string): Promise<{ bytes: number; textHead: string }> {
  const result = await page.evaluate(async (url) => {
    const res = await fetch(url);
    const buf = await res.arrayBuffer();
    const head = new TextDecoder().decode(buf.slice(0, 16));
    return { status: res.status, bytes: buf.byteLength, textHead: head };
  }, href);
  assert.equal(result.status, 200, `Download URL ${href} returned HTTP ${result.status}`);
  assert(result.bytes > 0, `Download URL ${href} returned 0 bytes`);
  return { bytes: result.bytes, textHead: result.textHead };
}

async function runAuditSmoke(page: Page, vp: ViewportSpec): Promise<{ cases: CaseResult[]; hunt: HuntResult }> {
  await page.goto(`${BASE_URL}/audit`, { waitUntil: "load", timeout: 90_000 });
  await page.waitForSelector("canvas", { timeout: 30_000 });
  await page.waitForTimeout(2000);

  const expectedCases = [
    { uiKey: "road", buttonTitle: "Ganga Expressway, Hardoi", expectedVerdict: "Verified", expectSwipe: true },
    { uiKey: "lake", buttonTitle: "Bellandur Lake, Bengaluru", expectedVerdict: "Cannot tell from space", expectSwipe: true },
    { uiKey: "drain", buttonTitle: "C103 drain, Bengaluru", expectedVerdict: "Cannot tell from space", expectSwipe: false },
  ] as const;

  const cases: CaseResult[] = [];

  for (const item of expectedCases) {
    await page.getByRole("button", { name: new RegExp(item.buttonTitle) }).click();
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Run audit" }).click();

    const verdictLoc = page.locator(".result .verdict strong");
    await verdictLoc.waitFor({ state: "visible", timeout: 45_000 });
    await page.waitForTimeout(800);

    const verdict = (await verdictLoc.textContent())?.trim() ?? "";
    assert.equal(verdict, item.expectedVerdict, `Case ${item.buttonTitle} verdict mismatch`);
    const confidence = (await page.locator(".result .verdict .num").textContent())?.trim() ?? "";

    let swipeStart: number | null = null;
    let swipeAfter: number | null = null;
    if (item.expectSwipe) {
      const slider = page.getByRole("slider", { name: /Swipe between the before and after image/i });
      await slider.waitFor({ state: "visible", timeout: 10_000 });
      await slider.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      swipeStart = Number(await slider.getAttribute("aria-valuenow"));
      const box = await slider.boundingBox();
      assert(box, `Swipe slider missing bounding box for ${item.buttonTitle}`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(200);
      swipeAfter = Number(await slider.getAttribute("aria-valuenow"));
      assert(swipeAfter !== swipeStart, `Swipe slider did not move for ${item.buttonTitle} (stayed at ${swipeStart})`);
    }

    const pdfLink = page.getByRole("link", { name: "Download dossier PDF" });
    await pdfLink.waitFor({ state: "visible", timeout: 10_000 });
    const pdfHref = await pdfLink.getAttribute("href");
    assert(pdfHref, `Missing PDF href for ${item.buttonTitle}`);
    const pdfCheck = await fetchDownloadCheck(page, pdfHref);
    assert(pdfCheck.textHead.startsWith("%PDF"), `PDF header mismatch for ${item.buttonTitle}: ${pdfCheck.textHead}`);

    const rtiLink = page.getByRole("link", { name: "Download RTI draft" });
    let rtiBytes = 0;
    if ((await rtiLink.count()) > 0) {
      const rtiHref = await rtiLink.getAttribute("href");
      assert(rtiHref, `Missing RTI href for ${item.buttonTitle}`);
      const rtiCheck = await fetchDownloadCheck(page, rtiHref);
      rtiBytes = rtiCheck.bytes;
    } else {
      const rtiBtn = page.getByRole("button", { name: "Download RTI draft" });
      await rtiBtn.waitFor({ state: "visible", timeout: 5_000 });
      const dlPromise = page.waitForEvent("download", { timeout: 10_000 });
      await rtiBtn.click();
      const dl = await dlPromise;
      const stream = await dl.createReadStream();
      if (stream) {
        for await (const chunk of stream) rtiBytes += chunk.length;
      }
      assert(rtiBytes > 0, `RTI download was empty for ${item.buttonTitle}`);
    }

    await page.screenshot({ path: path.join(OUT_DIR, `audit-${vp.name}-${item.uiKey}.png`), fullPage: vp.name === "mobile" });
    cases.push({
      title: item.buttonTitle,
      verdict,
      confidence,
      swipeStart,
      swipeAfter,
      pdfBytes: pdfCheck.bytes,
      pdfHeaderOk: pdfCheck.textHead.startsWith("%PDF"),
      rtiBytes,
    });
  }

  // Hunt tab check (Hardoi)
  await page.getByRole("button", { name: "Hunt a district" }).click();
  await page.locator("#region").fill("Hardoi");
  await page.getByRole("button", { name: "Hunt for claims" }).click();

  await page.locator(".watch li, .error").first().waitFor({ state: "visible", timeout: 45_000 });
  await page.waitForTimeout(300);
  const watchlistCount = await page.locator(".watch li").count();
  const noticeText = (await page.locator(".notice").count()) > 0 ? (await page.locator(".notice").first().textContent())?.trim() ?? null : null;
  const errorText = (await page.locator(".error").count()) > 0 ? (await page.locator(".error").first().textContent())?.trim() ?? null : null;
  const mode: HuntResult["mode"] = errorText ? "error" : noticeText ? "example" : "service";
  assert(watchlistCount > 0, `Expected Hunt watchlist items > 0, got ${watchlistCount} (mode=${mode}, err=${errorText})`);

  await page.screenshot({ path: path.join(OUT_DIR, `audit-${vp.name}-hunt.png`), fullPage: vp.name === "mobile" });
  return { cases, hunt: { mode, watchlistCount, noticeText } };
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({
    ...(CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: "chrome" }),
    headless: true,
    args: ["--enable-webgl", "--ignore-gpu-blocklist"],
  });

  const reports: ViewportReport[] = [];
  try {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, acceptDownloads: true });
      const page = await context.newPage();
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const failedResponses: string[] = [];
      attachListeners(page, consoleErrors, pageErrors, failedResponses);

      const home = await runHomeSmoke(page, vp);
      const audit = await runAuditSmoke(page, vp);

      assert.equal(consoleErrors.length, 0, `${vp.name} console errors: ${consoleErrors.join(" | ")}`);
      assert.equal(pageErrors.length, 0, `${vp.name} page errors: ${pageErrors.join(" | ")}`);
      assert.equal(failedResponses.length, 0, `${vp.name} HTTP >= 400 responses: ${failedResponses.join(" | ")}`);

      reports.push({
        viewport: `${vp.width}x${vp.height}`,
        webglRenderer: home.renderer,
        consoleErrors,
        pageErrors,
        failedResponses,
        beats: home.beats,
        cases: audit.cases,
        hunt: audit.hunt,
      });
      await context.close();
    }
  } finally {
    await browser.close();
  }

  writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify({ baseUrl: BASE_URL, reports }, null, 2));
  console.log(JSON.stringify({ baseUrl: BASE_URL, reports }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
