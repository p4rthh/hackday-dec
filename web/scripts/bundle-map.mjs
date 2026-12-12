// Bundles everything the story's map loads into public/map/v1, so the story never
// waits on the live tile server. Needs the dev server (PORT, default 3102) running.
//   node scripts/bundle-map.mjs
// Bump the folder name (and BUNDLE in lib/basemap.ts, and next.config.mjs) if files change.
import { chromium } from "playwright";
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { slimTile } from "./slim-tile.mjs";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(web, "public/map/v1");
const OFM = "https://tiles.openfreemap.org";
const PLANET = `${OFM}/planet/20261122_124456_pt`;
const SIZES = [[1440, 900], [1536, 730], [1920, 1080], [1280, 720], [390, 844]];

async function save(url, file) {
  if (existsSync(file)) return true;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(40_000) });
      if (response.status === 404) return false;
      if (!response.ok) throw new Error(`${response.status}`);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, Buffer.from(await response.arrayBuffer()));
      return true;
    } catch (error) {
      if (attempt === 3) console.warn("gave up", url, error.message);
    }
  }
  return false;
}

async function pool(items, work, size = 24) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => { while (queue.length) await work(queue.shift()); }));
}

/** The tiles a camera sees, generously: more when it is tilted. */
function tiles({ lng, lat, zoom, pitch, width, height }) {
  const z = Math.max(0, Math.min(14, Math.floor(zoom)));
  const count = 2 ** z;
  const size = 512 * 2 ** (zoom - z);
  const wide = pitch > 5 ? 1.8 : zoom < 5 ? 1.4 : 1.1;
  const tall = pitch > 5 ? 2.2 : zoom < 5 ? 1.4 : 1.1;
  const halfX = (width * wide) / size / 2;
  const halfY = (height * tall) / size / 2;
  const x = ((lng + 180) / 360) * count;
  const y = ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * count;
  const found = [];
  for (let i = Math.floor(x - halfX); i <= Math.floor(x + halfX); i++)
    for (let j = Math.floor(y - halfY); j <= Math.floor(y + halfY); j++)
      if (j >= 0 && j < count) found.push(`${z}/${((i % count) + count) % count}/${j}`);
  return found;
}

// 1. style, sprite, fonts and images
const style = await (await fetch(`${OFM}/styles/positron`)).json();
await mkdir(out, { recursive: true });
await writeFile(join(out, "style.json"), JSON.stringify(style));
for (const file of ["ofm.json", "ofm.png", "ofm@2x.json", "ofm@2x.png"])
  await save(`${OFM}/sprites/ofm_f384/${file}`, join(out, "sprite", file));
const fonts = [];
for (const stack of ["Noto Sans Regular", "Noto Sans Bold", "Noto Sans Italic"])
  // Latin, then the Devanagari and Kannada names the two cities carry
  for (const range of ["0-255", "256-511", "512-767", "768-1023", "7680-7935", "8192-8447"]) {
    const path = `fonts/${stack}/${range}.pbf`;
    if (await save(`${OFM}/fonts/${encodeURIComponent(stack)}/${range}.pbf`, join(out, path))) fonts.push(path);
  }
const images = [];
for (const name of ["ganga/before.webp", "ganga/after.webp", "bellandur/before.webp", "bellandur/after.webp", "bellandur/overlay.png"]) {
  const file = `img/${name.replace("/", "-")}`;
  await mkdir(join(out, "img"), { recursive: true });
  await copyFile(join(web, "public/data", name), join(out, file));
  images.push(file);
}
console.log("style, sprite, fonts, images: done");

// 2. the tiles along the camera's path, at common screen sizes
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const order = [];
try {
  for (const [width, height] of SIZES) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(`http://localhost:${process.env.PORT ?? 3102}/?bundle`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction("typeof window.storyViews === 'function'", null, { timeout: 90_000 });
    await page.waitForTimeout(1500);
    for (const view of await page.evaluate("window.storyViews()")) order.push(...tiles(view));
    await page.close();
    console.log(`camera path at ${width}x${height}: read`);
  }
  // then scroll the story for real: the globe and the flights ask for tiles the sums above miss
  for (const [width, height] of [[1440, 900], [1536, 730], [390, 844]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    // nothing is drawn, so the camera keeps up with the scroll as it would on a graphics card
    await context.addInitScript(() => {
      for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"])
        WebGL2RenderingContext.prototype[name] = () => {};
    });
    context.on("request", (request) => {
      const tile = request.url().match(/\/map\/v1\/tiles\/(\d+\/\d+\/\d+)\.pbf/);
      if (tile) order.push(tile[1]);
    });
    const page = await context.newPage();
    await page.goto(`http://localhost:${process.env.PORT ?? 3102}/`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(9000);
    for (const seconds of [30, 12])
      await page.evaluate(async (seconds) => {
        const end = document.querySelector(".closing").offsetTop - innerHeight;
        window.scrollTo({ top: 0, behavior: "instant" });
        await new Promise((done) => {
          let start;
          requestAnimationFrame(function step(now) {
            start ??= now;
            const p = Math.min(1, (now - start) / (seconds * 1000));
            window.scrollTo({ top: end * p, behavior: "instant" });
            if (p < 1) requestAnimationFrame(step);
            else done();
          });
        });
      }, seconds);
    await context.close();
    console.log(`scrolled the story at ${width}x${height}`);
  }
} finally {
  await browser.close();
}
// the whole world at the three lowest zooms, for the globe
for (let z = 0; z <= 2; z++) for (let x = 0; x < 2 ** z; x++) for (let y = 0; y < 2 ** z; y++) order.unshift(`${z}/${x}/${y}`);
// how much of the globe is in view depends on the screen and the frame the flight is caught
// on, so take the whole world to zoom 3 and the band over Asia at zoom 4
for (let z = 0; z <= 3; z++)
  for (let x = 0; x < 2 ** z; x++) for (let y = 0; y < 2 ** z; y++) order.push(`${z}/${x}/${y}`);
for (let x = 8; x <= 14; x++) for (let y = 4; y <= 7; y++) order.push(`4/${x}/${y}`);
// keep what earlier runs found: a flight does not stop on the same frames twice
const kept = await readFile(join(out, "preload.json"), "utf8").then(JSON.parse, () => []);
for (const path of kept) order.push(...(path.match(/\/tiles\/(\d+\/\d+\/\d+)\.pbf$/)?.slice(1) ?? []));
const wanted = [...new Set(order)];
console.log("tiles wanted:", wanted.length);
let done = 0;
await pool(wanted, async (tile) => {
  await save(`${PLANET}/${tile}.pbf`, join(out, "tiles", `${tile}.pbf`));
  if (++done % 50 === 0) console.log("tiles", done);
});

// only what is drawn: the style's layers, minus the ones lib/basemap.ts takes out
const drawn = new Set(["building"]);
for (const layer of style.layers)
  if (layer["source-layer"] && !/boundary|admin|shield|airport|highway-name/.test(layer.id)) drawn.add(layer["source-layer"]);
for (const tile of wanted) {
  const file = join(out, "tiles", `${tile}.pbf`);
  if (existsSync(file)) await writeFile(file, slimTile(await readFile(file), drawn));
}

// 3. the preload list, in the order the story needs things
const listed = [
  "style.json", "sprite/ofm.json", "sprite/ofm.png", "sprite/ofm@2x.json", "sprite/ofm@2x.png", ...images, ...fonts,
  ...wanted.map((t) => `tiles/${t}.pbf`).filter((t) => existsSync(join(out, t))),
].map((path) => `/map/v1/${encodeURI(path)}`);
await writeFile(join(out, "preload.json"), JSON.stringify(listed));
let bytes = 0;
for (const entry of await readdir(out, { recursive: true, withFileTypes: true }))
  if (entry.isFile()) bytes += (await stat(join(entry.parentPath, entry.name))).size;
console.log(`bundle: ${listed.length} preloaded files, ${(bytes / 1e6).toFixed(1)} MB`);
