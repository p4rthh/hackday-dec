// Headless screenshots of a route at desktop and phone size, for visual review.
//
//   node scripts/shoot.mjs /            every 15% of the page, plus each pinned beat
//   node scripts/shoot.mjs /audit
//
// SHOOT_URL (default http://localhost:3102), SHOOT_OUT (default /tmp/claude-shots),
// SHOOT_ONLY=desktop|phone, SHOOT_BEATS=hero,claim to limit the run.
// SHOOT_CLICK="Run audit" presses that button on an unpinned page and shoots again.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const route = process.argv[2] ?? "/";
const base = process.env.SHOOT_URL ?? "http://localhost:3102";
const out = `${process.env.SHOOT_OUT ?? "/tmp/claude-shots"}/${route === "/" ? "home" : route.replaceAll("/", "")}`;
const only = process.env.SHOOT_ONLY;
const beatFilter = process.env.SHOOT_BEATS?.split(",");
const sizes = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  for (const [name, viewport] of Object.entries(sizes)) {
    if (only && only !== name) continue;
    const page = await browser.newPage({ viewport });
    page.on("console", (m) => m.type() === "error" && console.log(`[${name} console] ${m.text().slice(0, 300)}`));
    page.on("pageerror", (e) => console.log(`[${name} error] ${e.message}`));
    await page.goto(base + route, { waitUntil: "load", timeout: 90_000 });
    await page.waitForTimeout(5000);

    const shoot = async (label, y, settle = 3200) => {
      await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), y);
      await page.waitForTimeout(settle);
      await page.screenshot({ path: `${out}/${name}-${label}.png` });
    };

    const beats = await page.evaluate(() =>
      [...document.querySelectorAll("[data-beat]")].map((section) => {
        const copy = section.firstElementChild;
        const stickyTop = parseFloat(getComputedStyle(copy).top) || 0;
        const top = section.getBoundingClientRect().top + window.scrollY - stickyTop;
        return { beat: section.dataset.beat, top, pinned: section.offsetHeight - copy.offsetHeight };
      }),
    );
    const height = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);

    if (!beats.length) {
      await shoot("top", 0, 9000);
      const press = process.env.SHOOT_CLICK;
      if (press) {
        await page.getByRole("button", { name: press }).first().click();
        await page.waitForTimeout(3500);
        await page.screenshot({ path: `${out}/${name}-running.png` });
        await page.waitForTimeout(16000);
        await page.screenshot({ path: `${out}/${name}-after.png`, fullPage: name === "phone" });
      }
    } else {
      for (const { beat, top, pinned } of beats) {
        if (beatFilter && !beatFilter.includes(beat)) continue;
        await shoot(`beat-${beat}`, Math.max(0, top + pinned * (beat === "hero" ? 0 : 0.9)));
      }
    }
    if (!beatFilter) for (let pct = 0; pct <= 100 && height > 0; pct += 15) await shoot(`at-${String(pct).padStart(3, "0")}`, (height * pct) / 100);
    if (!beatFilter && height > 0) await shoot("at-100", height);
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(out);
