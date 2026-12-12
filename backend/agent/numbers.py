"""The numbers check: a figure survives in the narrative only if a tool produced it.

Also drops accusatory wording. Both work sentence by sentence: a failing sentence is
removed and reported, never edited.
"""

from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass, field

MONTHS = {m: i for i, m in enumerate(
    ("january", "february", "march", "april", "may", "june", "july", "august",
     "september", "october", "november", "december"), 1)}
MONTHS |= {name[:3]: i for name, i in list(MONTHS.items())}
WORDS = {w: i for i, w in enumerate(
    ("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen "
     "fifteen sixteen seventeen eighteen nineteen twenty").split())}
WORDS |= {"thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80,
          "ninety": 90, "hundred": 100, "half": 0.5}
UNITS = r"(?:km|kilomet(?:re|er)s?|met(?:re|er)s?|hectares?|ha|per\s?cent|percent|%|days?|months?|years?)"

# A number that is not part of a name such as Sentinel-2, GLO-30, L2A or B11.
NUMBER = re.compile(r"(?<![A-Za-z0-9_.])(?<![A-Za-z]-)(\d+(?:,\d{2,3})*(?:\.\d+)?)(?![\d]|[A-Z]\d)")
ISO_DATE = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")
_MONTH = "|".join(sorted(MONTHS, key=len, reverse=True))
DAY_MONTH = re.compile(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+({_MONTH})\b,?\s*(\d{{4}})?", re.I)
MONTH_DAY = re.compile(rf"\b({_MONTH})\s+(\d{{1,2}})(?:st|nd|rd|th)?\b,?\s*(\d{{4}})?", re.I)
SPELLED = re.compile(rf"\b({'|'.join(WORDS)})[\s-]+(?={UNITS}(?![A-Za-z]))", re.I)
ACCUSATION = re.compile(
    r"\b(fraud\w*|scam\w*|corrupt\w*|embezzl\w*|siphon\w*|fake[ds]?|falsif\w*|lie[ds]?|lying|"
    r"misappropriat\w*|cheat\w*|bogus|never (?:built|constructed|done)|(?:was|were) not (?:built|constructed))\b",
    re.I,
)
# Keys whose values are identifiers or bulk samples: allowing them would allow almost any figure.
SKIP_KEYS = {
    "id", "aoi_id", "claim_id", "run_id", "url", "image_url", "overlay_url", "contours_url", "seq",
    "coordinates", "geometry", "bbox", "profile", "gradient_profile", "segments", "catchment",
    "image_corners", "files", "timings_s", "sources", "timestamp", "duration_ms",
}


def number_values(text: str) -> list[float]:
    return [float(m.replace(",", "")) for m in NUMBER.findall(text)]


@dataclass
class Allowed:
    numbers: set[float] = field(default_factory=set)
    dates: set[dt.date] = field(default_factory=set)

    def add(self, value, key: str = "") -> None:
        if key in SKIP_KEYS or isinstance(value, bool) or value is None:
            return
        if isinstance(value, dict):
            for k, v in value.items():
                self.add(v, str(k))
            if value.get("unit") == "fraction" and isinstance(value.get("value"), (int, float)):
                self.numbers.add(abs(value["value"]) * 100)
        elif isinstance(value, (list, tuple)):
            for item in value:
                self.add(item, key)
        elif isinstance(value, (int, float)):
            self.numbers.add(abs(float(value)))
            if key.endswith("fraction") or key == "confidence":
                self.numbers.add(abs(float(value)) * 100)
        elif isinstance(value, dt.date):
            self._date(value)
        elif isinstance(value, str):
            for y, m, d in ISO_DATE.findall(value):
                try:
                    self._date(dt.date(int(y), int(m), int(d)))
                except ValueError:
                    pass
            self.numbers.update(number_values(ISO_DATE.sub(" ", value)))

    def _date(self, value: dt.date) -> None:
        self.dates.add(value)
        self.numbers.add(float(value.year))

    def has_number(self, token: str) -> bool:
        """True when some allowed value rounds to the figure as written."""
        text = token.replace(",", "")
        decimals = len(text.split(".")[1]) if "." in text else 0
        value, slack = float(text), 0.5 * 10**-decimals + 1e-9
        return any(abs(value - n) <= slack for n in self.numbers)

    def has_day(self, day: int, month: int, year: int | None) -> bool:
        return any(d.day == day and d.month == month and year in (None, d.year) for d in self.dates)


def unsupported(sentence: str, allowed: Allowed) -> list[str]:
    """Figures in the sentence that no tool result produced."""
    bad: list[str] = []

    def iso(m):
        try:
            if dt.date(int(m[1]), int(m[2]), int(m[3])) in allowed.dates:
                return " "
        except ValueError:
            pass
        bad.append(m[0])
        return " "

    def written(day_group, month_group):
        def check(m):
            year = int(m[3]) if m[3] else None
            if not allowed.has_day(int(m[day_group]), MONTHS[m[month_group].lower()], year):
                bad.append(m[0].strip())
            return " "
        return check

    rest = ISO_DATE.sub(iso, sentence)
    rest = DAY_MONTH.sub(written(1, 2), rest)
    rest = MONTH_DAY.sub(written(2, 1), rest)
    bad += [t for t in NUMBER.findall(rest) if not allowed.has_number(t)]
    bad += [w for w in SPELLED.findall(rest) if not allowed.has_number(str(WORDS[w.lower()]))]
    return bad


def sentences(text: str) -> list[str]:
    return [s for s in re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(])|\n+", text.strip()) if s.strip()]


def check_narrative(text: str, allowed: Allowed) -> tuple[str, list[str]]:
    """The narrative without unsupported sentences, plus one flag per removal."""
    kept, flags = [], []
    for sentence in sentences(text):
        bad = unsupported(sentence, allowed)
        if bad:
            flags.append(f"Removed a sentence with figures no measurement produced: {', '.join(bad)}")
        elif found := ACCUSATION.search(sentence):
            flags.append(f"Removed a sentence with accusatory wording: {found[0]}")
        else:
            kept.append(sentence.strip())
    return " ".join(kept), flags
