// The articles of a scan: kept ones move towards the audit, rejected ones are struck
// through with the rule that rejected them.
import { ruleLabel, type HuntItem } from "@/lib/hunter";

function status(item: HuntItem) {
  if (item.stage === "rejected")
    return (
      <>
        <code>{item.rule}</code> {ruleLabel(item.rule!)}
      </>
    );
  if (item.stage === "queued") return item.rank ? `To audit, number ${item.rank}` : "To audit";
  if (item.stage === "found") return "Reading";
  return item.note;
}

export default function HuntFeed({ items }: { items: HuntItem[] }) {
  return (
    <ul className="hunt-feed">
      {items.map((item) => (
        <li key={item.key} data-stage={item.stage}>
          <p className="hunt-title">
            <span>{item.title}</span>
            {item.outlet && <small>{item.outlet}</small>}
          </p>
          <p className="hunt-status">{status(item)}</p>
        </li>
      ))}
    </ul>
  );
}
