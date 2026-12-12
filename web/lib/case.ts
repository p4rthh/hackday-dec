// Every figure the site shows about the road case is read from the cached case files.
import claimJson from "@/data/ganga/claim.json";
import recordingJson from "@/data/ganga/recording.json";
import resultJson from "@/data/ganga/result.json";
import type { AuditEvent, Claim, Dossier } from "@/lib/contract";

export const claim = claimJson as unknown as Claim;
export const dossier = recordingJson as unknown as Dossier;
export const result = resultJson;

export function metric(name: string): number {
  const found = result.change.metrics.find((m) => m.name === name);
  if (!found) throw new Error(`The cached case has no metric ${name}`);
  return found.value;
}

export function gate(name: string) {
  const found = result.gate.checks.find((c) => c.name === name);
  if (!found) throw new Error(`The cached case has no gate check ${name}`);
  return found;
}

export interface ToolCall {
  tool: string;
  summary: string;
  durationMs: number | null;
  done: boolean;
}

/** One row per tool call, from the started/ok event pairs. */
export function toolCalls(events: AuditEvent[]): ToolCall[] {
  const calls: ToolCall[] = [];
  for (const event of events) {
    const open = calls.find((c) => c.tool === event.tool && !c.done);
    const call = open ?? { tool: event.tool, summary: "", durationMs: null, done: false };
    if (!open) calls.push(call);
    if (event.status !== "started") {
      call.done = true;
      call.summary = event.summary;
      call.durationMs = event.duration_ms;
    }
  }
  return calls;
}

export const TOOL_LABELS: Record<string, string> = {
  find_claim_sources: "Find the source notice",
  get_geometry: "Locate the road",
  fetch_imagery: "Fetch before and after imagery",
  road_corridor: "Measure the corridor",
  decide_verdict: "Apply the honesty gate",
  look_at_images: "Gemini looks at the images",
  write_narrative: "Gemini drafts the findings",
  check_numbers: "Code checks every number",
  lake_audit: "Measure the water",
  flow_check: "Check the drain",
  terrain_profile: "Sample the ground",
};

export function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
