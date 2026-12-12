import datetime as dt

from backend.agent.numbers import Allowed, check_narrative


def allowed():
    a = Allowed()
    a.add({"changed_length_km": 1.14, "changed_fraction": 0.262, "metrics": [
        {"name": "delta_ndvi", "value": -0.4763, "unit": "index"}],
        "after": {"date": "2026-03-06"}, "detail": "at least 60 days are needed"})
    a.add({"profile": [{"distance_m": 4200.0, "elevation_m": 918.0}], "id": "aoi-77"})
    a.add({"completion_date": dt.date(2025, 12, 31)})
    return a


def test_invented_number_is_rejected():
    text = "New surface shows on 1.1 km. The contractor billed for 3.7 km."
    kept, flags = check_narrative(text, allowed())
    assert kept == "New surface shows on 1.1 km."
    assert len(flags) == 1 and "3.7" in flags[0]


def test_rounding_percent_dates_and_names_are_accepted():
    text = (
        "New surface shows on 1.1 km, about 26% of the line. NDVI fell by 0.48. "
        "The Sentinel-2 image of 6 March 2026 is compared with the claim of 2025-12-31. "
        "GLO-30 and band B11 are inputs, and 60 days are needed."
    )
    kept, flags = check_narrative(text, allowed())
    assert flags == [] and kept == text


def test_wrong_date_spelled_number_and_bulk_values_are_rejected():
    for sentence in (
        "The work ended on 2024-05-01.",
        "The image is dated 7 March 2026.",
        "Only three kilometres show new surface.",
        "The line is 4200 m long.",  # profile samples are not quotable
        "The site is number 77.",
        "About 1.3 km shows change.",
    ):
        assert check_narrative(sentence, allowed())[0] == "", sentence


def test_accusations_are_removed():
    kept, flags = check_narrative("This is clearly fraud. The road was not built. Imagery is clear.", allowed())
    assert kept == "Imagery is clear." and len(flags) == 2
