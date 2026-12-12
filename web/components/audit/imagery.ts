// What the map draws for a site: georeferenced before/after imagery and measured layers.
import lake from "@/data/bellandur/layers.json";
import segments from "@/data/ganga/segments.json";
import { claim, result } from "@/lib/case";
import type { Dossier } from "@/lib/contract";

export type Feature = GeoJSON.Feature<GeoJSON.Geometry, Record<string, unknown>>;

export interface Site {
  key: string;
  bounds: [number, number, number, number];
  imagery: {
    before: string;
    after: string;
    beforeDate: string;
    afterDate: string;
    /** NW, NE, SE, SW */
    corners: [[number, number], [number, number], [number, number], [number, number]];
  } | null;
  /** properties.kind picks the paint: changed | unchanged | centreline | outline | contour | drainage | area */
  features: Feature[];
}

type Corners = NonNullable<Site["imagery"]>["corners"];

const lines = (kind: string, paths: number[][][]): Feature => ({
  type: "Feature",
  properties: { kind },
  geometry: { type: "MultiLineString", coordinates: paths },
});

function segmentFeatures(collection: GeoJSON.FeatureCollection): Feature[] {
  return collection.features.map((f) => ({
    ...f,
    properties: { kind: f.properties?.status === "changed" ? "changed" : "unchanged" },
  }));
}

export const roadSite: Site = {
  key: claim.id,
  bounds: result.aoi.bbox as Site["bounds"],
  imagery: {
    before: "/data/ganga/before.jpg",
    after: "/data/ganga/after.jpg",
    beforeDate: result.change.before.date,
    afterDate: result.change.after.date,
    corners: result.detail.image_corners as Corners,
  },
  features: segmentFeatures(segments as unknown as GeoJSON.FeatureCollection),
};

export const lakeSite: Site = {
  key: "bellandur",
  bounds: (() => {
    const points = lake.outline.flat();
    const lon = points.map((p) => p[0]);
    const lat = points.map((p) => p[1]);
    return [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)];
  })(),
  imagery: null,
  features: [lines("drainage", lake.drainage), lines("contour", lake.contour), lines("outline", lake.outline)],
};

/** The site of a finished audit. Files of a live audit are read from the service. */
export async function siteOf(dossier: Dossier): Promise<Site> {
  const before = dossier.change?.before;
  if (before?.image_url?.includes("/cases/ganga-expressway-hardoi/")) return roadSite;
  const area: Feature = { type: "Feature", properties: { kind: "area" }, geometry: dossier.aoi.geometry as GeoJSON.Geometry };
  const site: Site = { key: dossier.id, bounds: dossier.aoi.bbox, imagery: null, features: [area] };
  const folder = before?.image_url?.match(/^(\/roads\/files\/\w+\/[\w-]+)\//)?.[1];
  if (!folder || !dossier.change) return site;
  try {
    const read = async (name: string) => {
      const response = await fetch(`/api${folder}/${name}`);
      if (!response.ok) throw new Error(name);
      return response.json();
    };
    const [detail, measured] = await Promise.all([read("result.json"), read("segments.geojson")]);
    return {
      ...site,
      imagery: {
        before: `/api${before!.image_url}`,
        after: `/api${dossier.change.after.image_url}`,
        beforeDate: before!.date,
        afterDate: dossier.change.after.date,
        corners: detail.detail.image_corners,
      },
      features: segmentFeatures(measured),
    };
  } catch {
    return site;
  }
}
