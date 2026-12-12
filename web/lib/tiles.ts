// Fetches the basemap tiles a camera will need before it gets there, so that a flight
// draws from the browser cache instead of waiting on the network mid-move.

const SOURCE = "https://tiles.openfreemap.org/planet";

export interface View {
  lng: number;
  lat: number;
  zoom: number;
  width: number;
  height: number;
}

let template: Promise<string | null> | null = null;
const asked = new Set<string>();

function tileUrls(view: View, url: string): string[] {
  if (!Number.isFinite(view.zoom)) return [];
  const z = Math.max(0, Math.min(14, Math.floor(view.zoom)));
  const count = 2 ** z;
  // tile units covered by the screen at this camera
  const size = 512 * 2 ** (view.zoom - z);
  const halfX = view.width / size / 2;
  const halfY = view.height / size / 2;
  const x = ((view.lng + 180) / 360) * count;
  const rad = (view.lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(Math.PI / 4 + rad / 2)) / Math.PI) / 2) * count;
  const urls: string[] = [];
  for (let i = Math.floor(x - halfX); i <= Math.floor(x + halfX); i++)
    for (let j = Math.floor(y - halfY); j <= Math.floor(y + halfY); j++)
      if (j >= 0 && j < count)
        urls.push(url.replace("{z}", `${z}`).replace("{x}", `${((i % count) + count) % count}`).replace("{y}", `${j}`));
  return urls;
}

export async function warmTiles(views: View[]): Promise<void> {
  template ??= fetch(SOURCE)
    .then((response) => response.json())
    .then((json) => json.tiles[0] as string)
    .catch(() => null);
  const url = await template;
  if (!url) return;
  const queue = views.flatMap((view) => tileUrls(view, url)).filter((u) => !asked.has(u));
  queue.forEach((u) => asked.add(u));
  // one HTTP/2 connection carries these; a limit leaves room for the tiles on screen
  const next = async (): Promise<void> => {
    const address = queue.shift();
    if (!address) return;
    await fetch(address)
      .then((response) => response.arrayBuffer())
      .catch(() => {});
    return next();
  };
  await Promise.all(Array.from({ length: 12 }, next));
}
