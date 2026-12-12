// The Claim Hunter's stream and watchlist (backend/hunter/README.md), turned into
// what the screen shows.
import recorded from "@/data/hunter/scan.json";
import type { AuditEvent, ClaimType, Source, Verdict } from "@/lib/contract";

// These mirror CandidateClaim, Checkability, RejectedClaim and Watchlist in backend/contract.py.
export interface WatchItem {
  candidate: { id: string; type: ClaimType; text: string; place: string; source: Source };
  checkability: {
    checkable: boolean;
    type_supported: boolean;
    expected_width_ok: boolean;
    date_ok: boolean;
    osm_located: boolean;
  };
  queued: boolean;
  claim_id: string | null;
  dossier_id: string | null;
  verdict: Verdict | null;
  audit_error: string | null;
}

export interface Watchlist {
  id: string;
  region: string;
  generated_at: string;
  articles_found: number;
  articles: Source[];
  items: WatchItem[];
  rejected: { rule: string; detail: string; text: string; place: string; source_url: string }[];
  events: AuditEvent[];
}

/** The scan shown when there is no service. A recorded one can replace the file as it is. */
export const EXAMPLE = recorded as unknown as Watchlist;
export const INVENTED = EXAMPLE.id.startsWith("example");
export const EXAMPLE_NOTE = INVENTED
  ? "Invented articles that show what a scan looks like. Not news, not findings."
  : "A recorded scan.";

export type Stage = "found" | "rejected" | "waiting" | "queued" | "audited" | "failed";

/** One claim as the scan has treated it so far. */
export interface HuntRow {
  key: string;
  text: string;
  source: string;
  stage: Stage;
  /** the rule that set it aside, as the backend names it */
  rule: string | null;
  note: string;
}

const RULES: Record<string, string> = {
  directive_text: "Text that tries to give the system orders",
  unsupported_type: "Not a road, lake, dam or drain",
  empty_claim: "Nothing left to check",
  ungrounded_place: "The place is not in the article",
  ungrounded_quantity: "The figure is not in the article",
  ungrounded_date: "The date is not in the article",
  duplicate: "Already on the list",
};

const text = (value: unknown) => (typeof value === "string" ? value : "");

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

function uncheckable({ checkability: c }: WatchItem): string {
  if (!c.type_supported) return "Not a kind of work that can be checked";
  if (!c.expected_width_ok) return "Too narrow to see from space";
  if (!c.date_ok) return "Its date does not allow a check yet";
  if (!c.osm_located) return "Not found on the map";
  return "Cannot be checked from space";
}

/** The finished scan: what was set aside, then what goes to audit. */
export function watchRows(list: Watchlist): HuntRow[] {
  const titles = new Map(list.articles.map((a) => [a.url, a.title]));
  const rejected = list.rejected.map((r, i): HuntRow => ({
    key: `rejected-${i}`,
    text: r.text || r.place || r.detail,
    source: titles.get(r.source_url) ?? host(r.source_url),
    stage: "rejected",
    rule: r.rule,
    note: RULES[r.rule] ?? r.detail,
  }));
  let rank = 0;
  const items = list.items.map((item): HuntRow => {
    const row = { key: item.candidate.id, text: item.candidate.text, source: item.candidate.source.title, rule: null };
    if (!item.checkability.checkable) return { ...row, stage: "rejected", rule: "not_checkable", note: uncheckable(item) };
    if (item.verdict) return { ...row, stage: "audited", note: item.verdict.value };
    if (item.audit_error) return { ...row, stage: "failed", note: "The audit did not finish" };
    if (item.queued) return { ...row, stage: "queued", note: `To audit, number ${++rank}` };
    return { ...row, stage: "waiting", note: "Checkable, beyond this scan's limit" };
  });
  return [...rejected, ...items];
}

/** A scan still running: only what the events themselves say. */
export function liveRows(events: AuditEvent[]): HuntRow[] {
  const rows = new Map<string, HuntRow>();
  for (const event of events) {
    const [step, rule] = event.tool.split(":");
    const args = event.args;
    if (step === "rejected") {
      const name = rule ?? text(args.rule);
      rows.set(`${event.seq}`, {
        key: `${event.seq}`,
        text: text(args.place) || "A claim",
        source: host(text(args.source_url)),
        stage: "rejected",
        rule: name,
        note: RULES[name] ?? event.summary,
      });
    } else if ((step === "queued" || step === "verdict") && args.claim_id) {
      const key = text(args.claim_id);
      const stage = step === "queued" ? "queued" : event.status === "error" ? "failed" : "audited";
      rows.set(key, { key, text: rows.get(key)?.text ?? event.summary, source: "", stage, rule: null, note: event.summary });
    }
  }
  return Array.from(rows.values());
}

const STEPS = ["search", "fetched", "filtered", "extracted", "scored"];

/** The pipeline's own steps, one line each. */
export function huntSteps(events: AuditEvent[]) {
  const steps = new Map<string, { tool: string; summary: string; done: boolean }>();
  for (const event of events)
    if (STEPS.includes(event.tool))
      steps.set(event.tool, { tool: event.tool, summary: event.summary, done: event.status !== "started" });
  return Array.from(steps.values());
}

/** Splits a server-sent event stream into the events and the final watchlist. */
export async function readScan(
  body: ReadableStream<Uint8Array>,
  on: { event: (e: AuditEvent) => void; watchlist: (w: Watchlist) => void; failed: (message: string) => void },
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done }).replace(/\r/g, "");
    const blocks = buffer.split("\n\n");
    buffer = done ? "" : blocks.pop()!;
    for (const block of blocks) {
      const lines = block.split("\n");
      const name = lines.find((l) => l.startsWith("event:"))?.slice(6).trim();
      const data = lines
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .join("\n");
      if (!data) continue;
      const json = JSON.parse(data);
      if (name === "failed") on.failed(json.message);
      else if (typeof json.tool === "string") on.event(json as AuditEvent);
      else if (Array.isArray(json.items)) on.watchlist(json as Watchlist);
    }
    if (done) return;
  }
}
