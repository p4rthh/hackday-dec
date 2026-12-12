// The stage is never shown empty. A fast scroll can move the camera somewhere the map
// has nothing drawn yet; until it does, the last complete frame stays on screen.
import type { Map as MapLibreMap } from "maplibre-gl";

interface Tiles {
  getRenderableIds(): string[];
  getTileByID(id: string): { hasData(): boolean; tileID: { canonical: { z: number; x: number; y: number } } } | undefined;
}

/** Is there basemap to show under the centre, at a zoom close enough to read as a map? */
function drawn(map: MapLibreMap): boolean {
  // MapLibre's own tile bookkeeping; if it ever moves, fall back to the public test
  const tiles = (map as unknown as { style?: { tileManagers?: Record<string, Tiles> } }).style?.tileManagers?.openmaptiles;
  if (!tiles) return map.areTilesLoaded();
  const { lng, lat } = map.getCenter();
  const wanted = Math.min(Math.floor(map.getZoom()), 14) - 4;
  const x = (lng + 180) / 360;
  const y = (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
  return tiles.getRenderableIds().some((id) => {
    const tile = tiles.getTileByID(id);
    if (!tile?.hasData()) return false;
    const at = tile.tileID.canonical;
    return at.z >= wanted && Math.floor(x * 2 ** at.z) === at.x && Math.floor(y * 2 ** at.z) === at.y;
  });
}

export function holdLastFrame(map: MapLibreMap, over: HTMLCanvasElement) {
  const context = over.getContext("2d")!;
  let kept = 0;
  let holding = false;
  let frozen = false;

  const copy = (scale: number) => {
    const source = map.getCanvas();
    const width = Math.round(source.width / scale);
    const height = Math.round(source.height / scale);
    if (over.width !== width || over.height !== height) {
      over.width = width;
      over.height = height;
    } else context.clearRect(0, 0, width, height);
    context.drawImage(source, 0, 0, width, height);
  };

  map.on("render", () => {
    if (frozen) return;
    const ready = drawn(map);
    if (ready && !holding) {
      // a copy a few times a second is enough to fall back on
      const now = performance.now();
      if (now - kept < 300) return;
      kept = now;
      // at CSS resolution: it is only up for a moment, and a retina copy costs four times as much
      copy(devicePixelRatio);
    } else if (ready) {
      holding = false;
      over.removeAttribute("data-on");
    } else if (kept && !holding) {
      holding = true;
      over.dataset.on = "";
    }
  });

  return {
    /** Puts up a full-resolution still of what is on screen, whatever the map draws next. */
    freeze: () =>
      new Promise<void>((resolve) => {
        map.once("render", () => {
          copy(1);
          frozen = true;
          over.dataset.on = "";
          resolve();
        });
        map.triggerRepaint();
      }),
    release() {
      frozen = false;
      holding = false;
      over.removeAttribute("data-on");
    },
  };
}
