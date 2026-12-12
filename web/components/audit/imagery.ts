// What the map draws for a site: georeferenced before/after imagery and measured layers.
import segments from "@/data/ganga/segments.json";
import drainLine from "@/data/water/c103-line.json";
import { apiUrl, hasLiveApi } from "@/lib/api";
import { claim, result } from "@/lib/case";
import { BUNDLE } from "@/lib/basemap";
import { staticCaseForDossier } from "@/lib/cases";
import type { Dossier } from "@/lib/contract";
import { lake } from "@/lib/water";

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
  /** properties.kind picks the paint: changed | unchanged | outline | drain | area */
  features: Feature[];
}

type Corners = NonNullable<Site["imagery"]>["corners"];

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
    before: `${BUNDLE}/img/ganga-before.webp`,
    after: `${BUNDLE}/img/ganga-after.webp`,
    beforeDate: result.change.before.date,
    afterDate: result.change.after.date,
    corners: result.detail.image_corners as Corners,
  },
  features: segmentFeatures(segments as unknown as GeoJSON.FeatureCollection),
};

const boundsOf = (points: number[][]): Site["bounds"] => [
  Math.min(...points.map((p) => p[0])),
  Math.min(...points.map((p) => p[1])),
  Math.max(...points.map((p) => p[0])),
  Math.max(...points.map((p) => p[1])),
];

export const lakeSite: Site = {
  key: "bellandur",
  bounds: lake.aoi.bbox as Site["bounds"],
  imagery: {
    before: `${BUNDLE}/img/bellandur-before.webp`,
    after: `${BUNDLE}/img/bellandur-after.webp`,
    beforeDate: lake.change.before.date,
    afterDate: lake.change.after.date,
    corners: lake.detail.image_corners as Corners,
  },
  features: [{ type: "Feature", properties: { kind: "outline" }, geometry: lake.aoi.geometry as GeoJSON.Geometry }],
};

export const drainSite: Site = {
  key: "c103-drain",
  bounds: boundsOf(drainLine.geometry.coordinates),
  imagery: null,
  features: [{ type: "Feature", properties: { kind: "drain" }, geometry: drainLine.geometry as GeoJSON.Geometry }],
};

/** The site of a finished audit. Files of a live audit are read from the service. */
export async function siteOf(dossier: Dossier): Promise<Site> {
  const cached = staticCaseForDossier(dossier);
  if (cached?.uiId === "road") return roadSite;
  if (cached?.uiId === "lake") return lakeSite;
  if (cached?.uiId === "drain") return drainSite;

  const before = dossier.change?.before;
  if (before?.image_url?.includes("/cases/ganga-expressway-hardoi/")) return roadSite;
  const area: Feature = { type: "Feature", properties: { kind: "area" }, geometry: dossier.aoi.geometry as GeoJSON.Geometry };
  const site: Site = { key: dossier.id, bounds: dossier.aoi.bbox, imagery: null, features: [area] };
  const folder = before?.image_url?.match(/^(\/(?:roads|water)\/files\/\w+\/[\w-]+)\//)?.[1];
  if (!hasLiveApi || !folder || !dossier.change) return site;
  try {
    const read = async (name: string) => {
      const response = await fetch(apiUrl(`${folder}/${name}`));
      if (!response.ok) throw new Error(name);
      return response.json();
    };
    // only road audits measure segments
    const [detail, measured] = await Promise.all([read("result.json"), read("segments.geojson").catch(() => null)]);
    return {
      ...site,
      imagery: {
        before: apiUrl(before!.image_url!),
        after: apiUrl(dossier.change.after.image_url!),
        beforeDate: before!.date,
        afterDate: dossier.change.after.date,
        corners: detail.detail.image_corners,
      },
      features: measured ? segmentFeatures(measured) : [area],
    };
  } catch {
    return site;
  }
}
