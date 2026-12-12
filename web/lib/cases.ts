// Registry of cached cases copied into public/cases/ at build time.
// Supports static replay and prebuilt dossier PDF / RTI downloads when no backend is available.
import casesManifest from "@/public/cases/index.json";
import type { Dossier } from "@/lib/contract";

export type CaseUiId = "road" | "lake" | "drain";

export interface CachedCase {
  uiId: CaseUiId;
  slug: string;
  claimId: string;
  dossierId: string;
  title: string;
  note: string;
  claimText: string;
}

const META: Record<string, { uiId: CaseUiId; title: string; note: string }> = {
  "ganga-expressway-hardoi": {
    uiId: "road",
    title: "Ganga Expressway, Hardoi",
    note: "Road, recorded audit",
  },
  bellandur: {
    uiId: "lake",
    title: "Bellandur Lake, Bengaluru",
    note: "Lake, water seen on two dates",
  },
  "c103-drain": {
    uiId: "drain",
    title: "C103 drain, Bengaluru",
    note: "Drain, ground profile",
  },
};

const ORDER: Record<CaseUiId, number> = { road: 0, lake: 1, drain: 2 };

export const CACHED_CASES: CachedCase[] = casesManifest
  .filter((entry) => entry.slug in META)
  .map((entry) => ({
    ...META[entry.slug],
    slug: entry.slug,
    claimId: entry.claimId,
    dossierId: entry.dossierId,
    claimText: entry.claim.text,
  }))
  .sort((a, b) => ORDER[a.uiId] - ORDER[b.uiId]);

const squash = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

export function findStaticCase(query: { case?: string; text?: string }): CachedCase | null {
  if (query.case) {
    const key = query.case.trim();
    return CACHED_CASES.find((c) => c.uiId === key || c.slug === key || c.claimId === key) ?? null;
  }
  if (query.text) {
    const needle = squash(query.text);
    return CACHED_CASES.find((c) => squash(c.claimText) === needle) ?? null;
  }
  return null;
}

export function staticCaseForDossier(dossier: Pick<Dossier, "id" | "claim">): CachedCase | null {
  return (
    CACHED_CASES.find((c) => c.dossierId === dossier.id || c.claimId === dossier.claim.id) ?? null
  );
}

export async function loadStaticRecording(slug: string, signal?: AbortSignal): Promise<Dossier> {
  const response = await fetch(`/cases/${encodeURIComponent(slug)}/recording.json`, { signal });
  if (!response.ok) throw new Error(`Could not load cached recording for ${slug}`);
  return (await response.json()) as Dossier;
}
