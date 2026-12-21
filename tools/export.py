"""Export normalized public 10-store HUST discovery dataset without individual orders."""

import json
import sqlite3
from contextlib import closing
from pathlib import Path

if __package__:
    from .simulate import FINAL_HANDOFF_S, ROOT, build
else:
    from simulate import FINAL_HANDOFF_S, ROOT, build

WALK_SPEED_MPS = 1.2
DATASET_VERSION = "v1-10stores"


def _query_dicts(db: sqlite3.Connection, sql: str) -> list[dict]:
    """Execute a SQL query and return rows as dictionaries keyed by column name."""
    cursor = db.execute(sql)
    columns = [col[0] for col in cursor.description]
    return [dict(zip(columns, row)) for row in cursor.fetchall()]


def export(db: sqlite3.Connection, path: Path) -> None:
    """Export normalized public catalog, graph, and snapshot data to compact UTF-8 JSON."""
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)

    runs = _query_dicts(
        db,
        "SELECT run, seed, start_utc, config FROM runs ORDER BY run",
    )
    for row in runs:
        if isinstance(row["config"], str):
            row["config"] = json.loads(row["config"])

    payload = {
        "meta": {
            "source": "synthetic",
            "map_attribution": "© OpenStreetMap contributors",
            "speed_mps": WALK_SPEED_MPS,
            "final_handoff_s": FINAL_HANDOFF_S,
            "version": DATASET_VERSION,
        },
        "nodes": _query_dicts(
            db,
            "SELECT node, label, kind, lat, lng FROM campus_nodes ORDER BY node",
        ),
        "paths": _query_dicts(
            db,
            "SELECT node_a, node_b, meters FROM paths ORDER BY node_a, node_b",
        ),
        "stores": _query_dicts(
            db,
            "SELECT store, name, lanes, opens_local, closes_local, handoff_s, store_type, node "
            "FROM stores ORDER BY store",
        ),
        "menu": _query_dicts(
            db,
            "SELECT item, store, name, price_vnd, required_vnd, service_s, category "
            "FROM menu ORDER BY item",
        ),
        "runs": runs,
        "conditions": _query_dicts(
            db,
            "SELECT run, store, is_open FROM conditions ORDER BY run, store",
        ),
        "sold_out": _query_dicts(
            db,
            "SELECT run, item FROM sold_out ORDER BY run, item",
        ),
        "snapshots": _query_dicts(
            db,
            "SELECT run, store, as_of_s, pending_orders, pending_portions, queued_orders, "
            "active_stations, busy_stations, backlog_work_s, estimated_queue_s, service_factor "
            "FROM store_snapshots WHERE order_id IS NULL ORDER BY run, store, as_of_s",
        ),
    }

    target.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )


def main() -> None:
    """Build the demo SQLite database and export the public discovery JSON."""
    db_path = ROOT / "data" / "demo.sqlite3"
    out_path = ROOT / "public" / "data" / "discovery.json"
    build(db_path, seed=42)
    with closing(sqlite3.connect(db_path)) as con:
        export(con, out_path)


if __name__ == "__main__":
    main()
