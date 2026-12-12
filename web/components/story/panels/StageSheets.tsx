/* eslint-disable @next/next/no-img-element */
// The two beats that are drawn flat: the dossier sheets and the drain check.
import { claim, dossier, formatDate, metric, result } from "@/lib/case";

export function DossierSheets({ active }: { active: boolean }) {
  const rti = dossier.rti_draft.split("\n\n");
  return (
    <div className="sheets" data-active={active} aria-hidden={!active}>
      <div className="sheet sheet-rti">
        <h3>Application under the Right to Information Act, 2005</h3>
        {rti.slice(0, 7).map((part) => (
          <p key={part}>{part}</p>
        ))}
      </div>
      <div className="sheet sheet-dossier">
        <header>
          <h3>Evidence dossier</h3>
          <span className="num">{dossier.id}</span>
        </header>
        <p className="sheet-place">{result.aoi.name}</p>
        <div className="sheet-pair">
          {(["before", "after"] as const).map((side) => (
            <figure key={side}>
              <img src={`/data/ganga/${side}.jpg`} alt={`Satellite image ${side} the works`} />
              <figcaption className="num">{formatDate(result.change[side].date)}</figcaption>
            </figure>
          ))}
        </div>
        <table className="num">
          <tbody>
            <tr>
              <th>New surface</th>
              <td>
                {metric("changed_length_km").toFixed(1)} of {metric("audited_length_km").toFixed(1)} km
              </td>
            </tr>
            <tr>
              <th>Changed area</th>
              <td>{result.change.changed_area_ha} ha</td>
            </tr>
            <tr>
              <th>Verdict</th>
              <td>{dossier.verdict.value}</td>
            </tr>
            <tr>
              <th>Sources</th>
              <td>{claim.sources.length} cited</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DrainSketch({ active }: { active: boolean }) {
  return (
    <div className="drain" data-active={active} aria-hidden={!active}>
      <svg
        viewBox="0 0 640 360"
        role="img"
        aria-label="Illustration: the ground along a drain falls towards the outlet, except one stretch that rises and is marked."
      >
        <g className="drain-grid">
          {[90, 150, 210, 270].map((y) => (
            <line key={y} x1="40" x2="600" y1={y} y2={y} />
          ))}
        </g>
        <path className="drain-ground" d="M40 96 140 128 236 162 300 204 366 190 420 170 468 212 540 248 600 268V310H40Z" />
        <path className="drain-fall" pathLength={1} d="M40 96 140 128 236 162 300 204" />
        <path className="drain-rise" pathLength={1} d="M300 204 366 190 420 170" />
        <path className="drain-fall drain-after" pathLength={1} d="M420 170 468 212 540 248 600 268" />
        <circle cx="600" cy="268" r="5" className="drain-outlet" />
        <text x="40" y="338">
          Inlet
        </text>
        <text x="600" y="338" textAnchor="end">
          Outlet
        </text>
        <text x="362" y="146" textAnchor="middle" className="drain-flag">
          Ground rises
        </text>
      </svg>
    </div>
  );
}
