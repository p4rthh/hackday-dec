"""The RTI application draft (Right to Information Act, 2005). Template text only, no model."""

from __future__ import annotations

from backend.contract import AOI, ChangeResult, Claim, Verdict, VerdictValue

OPENING = {
    VerdictValue.VERIFIED: (
        "Satellite imagery shows surface change consistent with this claim. It cannot show whether the "
        "work meets the sanctioned specifications, so the records below are requested."
    ),
    VerdictValue.PARTLY_VISIBLE: "Satellite evidence does not show the full work as claimed.",
    VerdictValue.NO_EVIDENCE: "Satellite evidence does not show the change that the claimed work would cause.",
    VerdictValue.CANNOT_TELL: "Satellite evidence does not show whether this work was carried out.",
}


def draft(claim: Claim, aoi: AOI, verdict: Verdict, change: ChangeResult | None = None) -> str:
    west, south, east, north = aoi.bbox
    completed = f", stated completion date {claim.completion_date}" if claim.completion_date else ""
    compared = (
        f" The images compared are Sentinel-2 scenes dated {change.before.date} and {change.after.date}."
        if change else ""
    )
    return f"""To: The Public Information Officer, [name of the department or implementing agency], {claim.place}

Subject: Application under section 6(1) of the Right to Information Act, 2005

Sir/Madam,

I request information about the following public work: "{claim.text[:600]}"
Location: {claim.place} (area between latitude {south:.4f} to {north:.4f}, longitude {west:.4f} to {east:.4f}){completed}.

{OPENING[verdict.value]} {verdict.summary}{compared} This is a request for records, not an allegation.

Please provide certified copies of:
1. The completion certificate of the work, with its date and the certifying officer.
2. The measurement book entries for the work.
3. The administrative and technical sanction, with the sanctioned length, area or depth.
4. The work order, the name of the contractor and the payments made to date.
5. The latitude and longitude of the start and end points, and any geo-tagged photographs.

If any of this information is held by another public authority, please transfer the application under section 6(3) and inform me. Please reply within 30 days as required by section 7(1). I enclose the application fee prescribed under the applicable RTI rules.

Name: [your name]
Address: [your address]
Date: [date]
Signature:
"""
