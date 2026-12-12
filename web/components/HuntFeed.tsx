// The claims of a scan: rejected ones are struck through with the rule that rejected
// them, the rest move on to the audit.
import type { HuntRow } from "@/lib/hunter";

export default function HuntFeed({ rows }: { rows: HuntRow[] }) {
  return (
    <ul className="hunt-feed">
      {rows.map((row) => (
        <li key={row.key} data-stage={row.stage}>
          <p className="hunt-title">
            <span>{row.text}</span>
          </p>
          <p className="hunt-status">
            {row.stage === "found" ? (
              "Reading"
            ) : (
              <>
                {row.rule && <code>{row.rule}</code>}
                {row.note}
              </>
            )}
          </p>
          {row.source && <p className="hunt-source">{row.source}</p>}
        </li>
      ))}
    </ul>
  );
}
