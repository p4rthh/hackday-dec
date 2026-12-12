"use client";

import Check from "@/components/Check";
import { dossier, TOOL_LABELS, toolCalls } from "@/lib/case";

import { auditRows, useStory } from "../progress";

const calls = toolCalls(dossier.events);

export default function AuditLog() {
  const shown = useStory(() => auditRows(calls.length), 0);
  return (
    <ol className="log" aria-label="Recorded audit, tool calls in order">
      {calls.map((call, i) => (
        <li key={call.tool} data-state={i < shown ? "done" : i === shown ? "running" : "waiting"}>
          <span className="log-mark">
            <Check />
          </span>
          <span className="log-tool">{call.tool}</span>
          <span className="log-time">
            {call.durationMs && call.durationMs >= 100 ? `${(call.durationMs / 1000).toFixed(1)} s` : ""}
          </span>
          <span className="log-summary">{TOOL_LABELS[call.tool] ?? call.tool}</span>
        </li>
      ))}
    </ol>
  );
}
