import json
import sqlite3
from pathlib import Path
from types import SimpleNamespace

from tools.export import export
from tools.simulate import build
from tools.student_context import workload


def test_no_future_leakage():
    o = SimpleNamespace(
        placed_s=220,
        started_s=220,
        finished_s=572,
        expected_service_s=330,
        lane=1,
        portions=2,
    )
    before = workload([o], 222, 1)
    o.finished_s = 999
    assert workload([o], 222, 1) == before


def test_ten_store_options_and_rush_vs_group_rush(tmp_path: Path):
    db_path = tmp_path / "demo.sqlite3"
    out_path = tmp_path / "nested" / "discovery.json"
    build(db_path, seed=42)
    with sqlite3.connect(db_path) as con:
        assert con.execute("SELECT count(*) FROM student_options").fetchone()[0] == 4800
        q = con.execute(
            """
            SELECT run, walk_s, wait_at_store_s, total_s
            FROM student_options
            WHERE origin='D3' AND item='A1' AND as_of_s=0 AND run IN ('quiet','rush','group_rush')
            ORDER BY run
            """
        ).fetchall()
        assert q == [
            ("group_rush", 68, 1072, 1320),
            ("quiet", 68, 0, 248),
            ("rush", 68, 832, 1080),
        ]
        # At minute 15 of rush, store A returns to 248s (68s walk + 180s service)
        rush15 = con.execute(
            "SELECT walk_s, wait_at_store_s, total_s FROM student_options "
            "WHERE origin='D3' AND item='A1' AND run='rush' AND as_of_s=900"
        ).fetchone()
        assert rush15 == (68, 0, 248)
        export(con, out_path)

    payload = json.loads(out_path.read_text(encoding="utf-8"))
    assert set(payload.keys()) >= {
        "meta",
        "nodes",
        "paths",
        "stores",
        "menu",
        "runs",
        "conditions",
        "sold_out",
        "snapshots",
    }
    assert payload["meta"] == {
        "source": "synthetic",
        "map_attribution": "© OpenStreetMap contributors",
        "speed_mps": 1.2,
        "final_handoff_s": 10,
        "version": "v1-10stores",
    }
    assert len(payload["stores"]) == 10
    assert len(payload["menu"]) == 40
    assert len(payload["nodes"]) == 23
    assert len(payload["paths"]) == 28
    assert len(payload["runs"]) == 6
    assert all(isinstance(r["config"], dict) for r in payload["runs"])
    assert len(payload["conditions"]) == 60
    assert len(payload["snapshots"]) == 240  # 6 runs * 4 timestamps * 10 stores
    # Ensure lat/lng exist and no personal order leakage
    assert all("lat" in n and "lng" in n for n in payload["nodes"])
    assert "orders" not in payload and "order_items" not in payload
    assert all("order_id" not in s for s in payload["snapshots"])
    assert out_path.stat().st_size < 100_000
