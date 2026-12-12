// Fetches everything the story will ask for, once, so that nothing waits on the network
// while the page is being scrolled. Two stages: what the first beats need, then the rest
// at low priority, so that it never competes with what is on screen. All of it is cached.
import { BUNDLE } from "./basemap";

/** Tiles at the head of the list: the globe and the dive to the first site. */
const FIRST_TILES = 60;

function isFirst(path: string, tile: number): boolean {
  if (path.includes("/tiles/")) return tile < FIRST_TILES;
  if (path.includes("/fonts/")) return /\/(0-255|256-511)\.pbf$/.test(path);
  // the lake images are five beats away
  return !path.includes("bellandur");
}

async function fetchAll(paths: string[], lanes: number, priority: "high" | "low"): Promise<void> {
  const queue = [...paths];
  const next = async (): Promise<void> => {
    const path = queue.shift();
    if (!path) return;
    if (/\.(png|jpg|webp)$/.test(path) && !path.includes("/sprite/")) {
      const image = new Image();
      image.fetchPriority = priority;
      image.src = path;
      await image.decode().catch(() => {});
    } else {
      await fetch(path, { priority })
        .then((response) => response.arrayBuffer())
        .catch(() => {});
    }
    return next();
  };
  await Promise.all(Array.from({ length: lanes }, next));
}

/** Calls `onFirst` once the first beats are in, and resolves when everything is. */
export async function preloadStory(onFirst: () => void): Promise<void> {
  // not under an immutable name: the list changes when the bundle does
  const manifest: string[] = await fetch(`${BUNDLE}/preload.json`)
    .then((response) => response.json())
    .catch(() => []);
  const first: string[] = [];
  const rest: string[] = [];
  let tile = 0;
  for (const path of manifest) (isFirst(path, path.includes("/tiles/") ? tile++ : 0) ? first : rest).push(path);
  await fetchAll(first, 8, "high");
  onFirst();
  await fetchAll(rest, 4, "low");
}
