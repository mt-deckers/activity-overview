import datetime
import os

import pytest

import fitparse
import import_fit

HERE = os.path.dirname(__file__)
EXPORT = os.path.join(HERE, "exportSportData_459186185021964292_20261113")
UTC = datetime.timezone.utc


def session(start, sport_id, dist_m=5000, secs=1800, pool_m=0.0):
    return {
        "file": "x.fit", "start": start, "sport": "", "sport_id": sport_id,
        "dist_m": dist_m, "secs": secs, "kcal": None, "pool_m": pool_m,
    }


def at(y, m, d, h=8):
    return datetime.datetime(y, m, d, h, tzinfo=UTC)


def test_range_must_be_two_months():
    assert import_fit.parse_range("2026-01..2026-11") == ("2026-01", "2026-11")
    with pytest.raises(SystemExit):
        import_fit.parse_range("2026-01")
    with pytest.raises(SystemExit):
        import_fit.parse_range("2026-13..2026-14")
    with pytest.raises(SystemExit):
        import_fit.parse_range("2026-11..2026-01")


def test_sessions_outside_the_range_are_ignored_not_fatal():
    """An export holds everything; the range decides what gets written."""
    months, stats = import_fit.collect(
        [session(at(2025, 5, 2), 2), session(at(2026, 3, 2), 2)], "2026-01", "2026-12"
    )
    assert list(months) == ["2026-03"]
    assert stats["out_of_range"] == 1


def test_distance_less_sports_are_dropped():
    """Weight training, jump rope and yoga have no kilometres to contribute."""
    months, stats = import_fit.collect(
        [session(at(2026, 3, 2), 10, dist_m=0, secs=4000), session(at(2026, 3, 3), 2)],
        "2026-01", "2026-12",
    )
    assert months["2026-03"] == {"cycled": 5.0}
    assert stats["unmapped_sport"] == 1


def test_aborted_sessions_are_dropped_but_long_gym_sessions_are_not_judged_here():
    """The 60s/100m floor only ever sees mapped sports."""
    months, stats = import_fit.collect(
        [
            session(at(2026, 3, 2), 2, dist_m=0, secs=4),       # watch on, never left
            session(at(2026, 3, 3), 11, dist_m=50, secs=300),   # 50 m "walk"
            session(at(2026, 3, 4), 11, dist_m=4000, secs=3000),
        ],
        "2026-01", "2026-12",
    )
    assert months["2026-03"] == {"walked": 4.0}
    assert stats["junk"] == 2


def test_duplicate_start_times_are_counted_once():
    """A re-export renames every file, so the start time is the only stable identity."""
    start = at(2026, 3, 2)
    months, stats = import_fit.collect(
        [session(start, 2), session(start, 2)], "2026-01", "2026-12"
    )
    assert months["2026-03"] == {"cycled": 5.0}
    assert stats["duplicate"] == 1


def test_sessions_accumulate_within_a_month():
    months, _ = import_fit.collect(
        [session(at(2026, 3, 2), 2, dist_m=1500), session(at(2026, 3, 9), 2, dist_m=2500)],
        "2026-01", "2026-12",
    )
    assert months["2026-03"] == {"cycled": 4.0}


def test_rendered_file_says_not_to_edit_it():
    """Month files are machine-owned; hand edits are lost on the next import."""
    text = import_fit.render("2026-03", {"cycled": 4.0, "walked": 1.234})
    assert "do not edit" in text
    assert "amendments.yml" in text
    assert "cycled: 4.0" in text
    assert "walked: 1.23" in text          # rounded to centimetres
    assert "ran" not in text               # absent sport stays absent, not zero


@pytest.mark.skipif(not os.path.isdir(EXPORT), reason="full export not present")
def test_real_export_parses_and_reconciles():
    """The whole 2176-session dump, end to end."""
    sessions = list(import_fit.read_export(EXPORT))
    assert len(sessions) == 2176
    assert all(s["start"] is not None for s in sessions)

    months, stats = import_fit.collect(sessions, "2023-12", "2026-11")
    assert stats["duplicate"] == 0
    assert sorted(months)[0] == "2024-03"      # export begins 2024-03-17
    assert sorted(months)[-1] == "2026-11"

    # October 2026, the first month that came from FIT rather than a spreadsheet
    assert months["2026-10"]["ran"] == pytest.approx(44.10, abs=0.01)
    assert months["2026-10"]["cycled"] == pytest.approx(302.95, abs=0.01)


@pytest.mark.skipif(not os.path.isdir(EXPORT), reason="full export not present")
def test_zip_bundles_are_read():
    """A multi-sport activity exports as a zip of segments that exist nowhere else."""
    import glob, zipfile
    zips = glob.glob(os.path.join(EXPORT, "*.zip"))
    assert zips, "expected zip bundles in the export"
    with zipfile.ZipFile(zips[0]) as zf:
        inner = [n for n in zf.namelist() if n.endswith(".fit")]
        assert inner
        # the segments are not also present as loose files
        assert not os.path.exists(os.path.join(EXPORT, inner[0]))
        assert fitparse.sessions(zf.read(inner[0]), inner[0])
