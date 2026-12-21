import sqlite3
from pathlib import Path
import pytest
from tools.simulate import build


def test_counts_and_replay(tmp_path: Path):
    db1, db2 = tmp_path / "a.sqlite3", tmp_path / "b.sqlite3"
    build(db1, seed=42)
    build(db2, seed=42)
    with sqlite3.connect(db1) as con:
        assert con.execute("PRAGMA foreign_key_check").fetchall() == []
        counts = {
            t: con.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
            for t in (
                "stores",
                "menu",
                "campus_nodes",
                "paths",
                "campus_routes",
                "runs",
                "orders",
                "order_items",
                "order_events",
            )
        }
        assert counts == {
            "stores": 10,
            "menu": 40,
            "campus_nodes": 23,
            "paths": 28,
            "campus_routes": 50,
            "runs": 6,
            "orders": 50,
            "order_items": 52,
            "order_events": 200,
        }
        g1 = con.execute(
            "SELECT portions, total_vnd, expected_service_s, finished_s - ready_s "
            "FROM order_summary WHERE order_id='group_rush-001'"
        ).fetchone()
        assert g1 == (3, 89000, 420, 10)
        assert con.execute("SELECT max(finished_s) FROM order_summary WHERE run='rush'").fetchone()[0] == 900
        rows1 = con.execute(
            "SELECT order_id, store, placed_s, started_s, ready_s, finished_s "
            "FROM order_summary ORDER BY order_id"
        ).fetchall()
    with sqlite3.connect(db2) as con2:
        rows2 = con2.execute(
            "SELECT order_id, store, placed_s, started_s, ready_s, finished_s "
            "FROM order_summary ORDER BY order_id"
        ).fetchall()
    assert rows1 == rows2


def test_fifo_and_constraints(tmp_path: Path):
    db = tmp_path / "fifo.sqlite3"
    build(db, seed=42)
    with sqlite3.connect(db) as con:
        con.execute("PRAGMA foreign_keys=ON")
        # Không chồng lấn trên cùng (run, store, lane)
        overlaps = con.execute("""
            SELECT a.order_id, b.order_id
            FROM order_summary a JOIN order_summary b
              ON a.run=b.run AND a.store=b.store AND a.lane=b.lane AND a.seq<b.seq
            WHERE a.finished_s > b.started_s
        """).fetchall()
        assert overlaps == []
        # Từ chối số lượng âm và món khác quán
        with pytest.raises(sqlite3.IntegrityError):
            con.execute("INSERT INTO order_items VALUES ('rush-001','A','A2',-1,23000,90)")
        with pytest.raises(sqlite3.IntegrityError):
            con.execute("INSERT INTO order_items VALUES ('rush-001','A','B1',1,32000,210)")
