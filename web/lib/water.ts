// The two cached water cases, as written by backend/water/.
import lakeJson from "@/data/water/bellandur.json";
import drainJson from "@/data/water/c103.json";

export const lake = lakeJson;
// the cached case has no uphill segments, so their shape has to be stated
type Uphill = { from_m: number; to_m: number; rise_m: number };
export const drain = drainJson as Omit<typeof drainJson, "detail"> & {
  detail: Omit<(typeof drainJson)["detail"], "uphill_segments"> & { uphill_segments: Uphill[] };
};

export type LakeResult = typeof lake;
export type DrainResult = typeof drain;

const metric = (name: string, from: LakeResult = lake) => from.change.metrics.find((m) => m.name === name)?.value;

export const lakeFigures = {
  historic: metric("historic_water_extent")!,
  /** NDBI increase: may be building, may be bare ground. Never shown without "unverified". */
  builtProxy: metric("new_built_up_proxy")!,
};
