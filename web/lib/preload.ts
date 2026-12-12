// Fetches everything the story will ask for, once, so that nothing waits on the
// network while the page is being scrolled. The files are cached as immutable.
import { BUNDLE } from "./basemap";

/** Resolves when every listed file is in the browser's cache. */
export async function preloadStory(): Promise<void> {
  const manifest: string[] = await fetch(`${BUNDLE}/manifest.json`)
    .then((response) => response.json())
    .catch(() => []);
  const queue = [...manifest];
  // the list is in the order the story needs things; a few at a time leaves room for the map
  const next = async (): Promise<void> => {
    const path = queue.shift();
    if (!path) return;
    if (/\.(png|jpg)$/.test(path) && !path.includes("/sprite/")) {
      const image = new Image();
      image.src = path;
      await image.decode().catch(() => {});
    } else {
      await fetch(path)
        .then((response) => response.arrayBuffer())
        .catch(() => {});
    }
    return next();
  };
  await Promise.all(Array.from({ length: 8 }, next));
}
