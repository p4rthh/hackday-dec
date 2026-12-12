/* eslint-disable @next/next/no-img-element */
// The dossier beat: the two documents an audit produces.
import { BUNDLE } from "@/lib/basemap";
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
              <img
                src={`${BUNDLE}/img/ganga-${side}.webp`}
                width={996}
                height={1548}
                alt={`Satellite image ${side} the works`}
              />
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
