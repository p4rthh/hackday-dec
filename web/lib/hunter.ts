// The Claim Hunter's stream, turned into what the screen shows. Everything this side
// assumes about backend/hunter's event and watchlist shapes lives in this file.
import example from "@/data/hunter/scan.json";
import type { AuditEvent, Claim, Verdict } from "@/lib/contract";

export interface WatchItem {
  rank: number;
  claim: Claim;
  verdict?: Verdict["value"];
}

export interface Watchlist {
  region: string;
  items: WatchItem[];
}

export const EXAMPLE = example as unknown as { note: string; events: AuditEvent[]; watchlist: Watchlist };

export type Stage = "found" | "claim" | "scored" | "queued" | "audited" | "rejected" | "dropped";

/** One article as the scan has treated it so far. */
export interface HuntItem {
  key: string;
  title: string;
  outlet: string;
  stage: Stage;
  /** the rule that rejected it, as the backend names it */
  rule: string | null;
  note: string;
  rank: number | null;
}

const RULES: Record<string, string> = {
  announcement_only: "A promise, not a finished work",
  no_location: "No single place to look at",
};

export const ruleLabel = (rule: string) => RULES[rule] ?? rule.replace(/_/g, " ");

const text = (value: unknown) => (typeof value === "string" && value ? value : null);

export function huntItems(events: AuditEvent[]): HuntItem[] {
  const items = new Map<string, HuntItem>();
  for (const event of events) {
    const [step, rule] = event.tool.split(":");
    if (step === "search" || event.status === "started") continue;
    const args = event.args;
    const key = text(args.url) ?? text(args.claim_id) ?? text(args.title) ?? `${event.seq}`;
    const item = items.get(key) ?? {
      key,
      title: text(args.title) ?? text(args.claim) ?? text(args.url) ?? event.summary,
      outlet: text(args.outlet) ?? "",
      stage: "found" as Stage,
      rule: null,
      note: "",
      rank: null,
    };
    item.note = event.summary;
    if (step === "filtered" && args.kept === false) item.stage = "dropped";
    else if (step === "extracted") item.stage = "claim";
    else if (step === "rejected") {
      item.stage = "rejected";
      item.rule = rule ?? text(args.rule) ?? "unnamed rule";
    } else if (step === "scored") item.stage = "scored";
    else if (step === "queued") {
      item.stage = "queued";
      item.rank = typeof args.rank === "number" ? args.rank : null;
    } else if (step === "verdict") item.stage = "audited";
    items.set(key, item);
  }
  return Array.from(items.values());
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
