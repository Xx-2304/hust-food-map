"""Deterministic SQLite v4 simulator for the 10-store HUST Food Map catalog."""

import json
import random
import sqlite3
from contextlib import closing
from pathlib import Path

if __package__:
    from .student_context import add_context
else:
    from student_context import add_context

ROOT = Path(__file__).resolve().parents[1]
CATALOG_PATH = ROOT / "data" / "catalog.json"
SCHEMA_PATH = Path(__file__).with_name("schema.sql")
SAMPLE_PATH = ROOT / "docs" / "superpowers" / "specs" / "hust-food-map-sample.sqlite3"
FINAL_HANDOFF_S = 10


def _demo_orders(run: str, sorted_items: list[str], seed: int) -> list[tuple[int, list[tuple[str, int]]]]:
    """Generate (placed_s, [(item, qty), ...]) tuples for a demo scenario run."""
    if run in ("quiet", "sold", "closed"):
        return []
    if run == "rush":
        return [(0, [("A1", 1)]) for _ in range(10)]
    if run == "group_rush":
        orders: list[tuple[int, list[tuple[str, int]]]] = [
            (0, [("A1", 2), ("A2", 1)]) for _ in range(2)
        ]
        orders.extend((0, [("A1", 1)]) for _ in range(8))
        return orders
    if run == "lunch":
        rng = random.Random(seed)
        arrivals: list[tuple[int, str]] = []
        for window_start, count in ((0, 6), (300, 16), (600, 8)):
            for _ in range(count):
                arrivals.append((rng.randrange(window_start, window_start + 300), rng.choice(sorted_items)))
        arrivals.sort(key=lambda pair: pair[0])
        return [(placed_s, [(item, 1)]) for placed_s, item in arrivals]
    raise ValueError(f"Unknown demo run: {run}")


def _populate_catalog(db: sqlite3.Connection, catalog: dict, seed: int) -> None:
    """Insert static nodes, paths, stores, menu, runs, conditions, and sold_out rows."""
    db.executemany(
        "INSERT INTO campus_nodes (node, label, kind, lat, lng, x_m, y_m) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
            (n["node"], n["label"], n["kind"], n["lat"], n["lng"], n["x_m"], n["y_m"])
            for n in catalog["campus_nodes"]
        ],
    )
    db.executemany(
        "INSERT INTO paths (node_a, node_b, meters) VALUES (?, ?, ?)",
        [(e["node_a"], e["node_b"], e["meters"]) for e in catalog["paths"]],
    )
    db.executemany(
        "INSERT INTO stores (store, name, lanes, opens_local, closes_local, handoff_s, store_type, node) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                s["store"],
                s["name"],
                s["lanes"],
                s["opens_local"],
                s["closes_local"],
                s["handoff_s"],
                s["store_type"],
                s["node"],
            )
            for s in catalog["stores"]
        ],
    )
    db.executemany(
        "INSERT INTO menu (item, store, name, price_vnd, required_vnd, service_s, category) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
            (
                m["item"],
                m["store"],
                m["name"],
                m["price_vnd"],
                m["required_vnd"],
                m["service_s"],
                m["category"],
            )
            for m in catalog["menu"]
        ],
    )

    closed_set = {(c["run"], c["store"]) for c in catalog.get("closed", [])}
    store_ids = [s["store"] for s in catalog["stores"]]
    for run_spec in catalog["runs"]:
        run_id = run_spec["run"]
        config = dict(run_spec["config"])
        config["service_seed"] = seed + 1000
        db.execute(
            "INSERT INTO runs (run, seed, start_utc, config) VALUES (?, ?, ?, ?)",
            (run_id, seed, run_spec["start_utc"], json.dumps(config)),
        )
        db.executemany(
            "INSERT INTO conditions (run, store, is_open) VALUES (?, ?, ?)",
            [(run_id, store_id, 0 if (run_id, store_id) in closed_set else 1) for store_id in store_ids],
        )

    db.executemany(
        "INSERT INTO sold_out (run, item) VALUES (?, ?)",
        [(s["run"], s["item"]) for s in catalog.get("sold_out", [])],
    )


def _simulate_runs(db: sqlite3.Connection, catalog: dict, seed: int) -> None:
    """Insert deterministic FIFO orders and service timings for all demo runs."""
    stores = {s["store"]: (s["lanes"], s["handoff_s"]) for s in catalog["stores"]}
    menu = {
        m["item"]: (
            m["store"],
            m["price_vnd"] + m["required_vnd"],
            m["service_s"] - stores[m["store"]][1],
        )
        for m in catalog["menu"]
    }
    sorted_items = sorted(menu.keys())

    for run_spec in catalog["runs"]:
        run_id = run_spec["run"]
        varied = run_spec["config"].get("mode") == "varied"
        service_rng = random.Random(seed + 1000)
        free = {store_id: [0] * lanes for store_id, (lanes, _) in stores.items()}

        for seq, (placed_s, basket) in enumerate(_demo_orders(run_id, sorted_items, seed), start=1):
            order_id = f"{run_id}-{seq:03d}"
            store_id = menu[basket[0][0]][0]
            handoff_s = stores[store_id][1]
            db.execute(
                "INSERT INTO orders (order_id, run, seq, store, placed_s, handoff_s) VALUES (?, ?, ?, ?, ?, ?)",
                (order_id, run_id, seq, store_id, placed_s, handoff_s),
            )
            expected_service_s = handoff_s
            for item_id, qty in basket:
                item_store, unit_vnd, unit_prep_s = menu[item_id]
                if item_store != store_id:
                    raise ValueError(f"Mixed-store basket in {order_id}: {item_id}")
                expected_service_s += qty * unit_prep_s
                db.execute(
                    "INSERT INTO order_items (order_id, store, item, qty, unit_vnd, unit_prep_s) "
                    "VALUES (?, ?, ?, ?, ?, ?)",
                    (order_id, store_id, item_id, qty, unit_vnd, unit_prep_s),
                )

            actual_service_s = (
                max(FINAL_HANDOFF_S + 1, round(expected_service_s * service_rng.triangular(0.8, 1.4, 1.0)))
                if varied
                else expected_service_s
            )
            slots = free[store_id]
            lane_idx = slots.index(min(slots))
            started_s = max(placed_s, slots[lane_idx])
            finished_s = started_s + actual_service_s
            ready_s = finished_s - FINAL_HANDOFF_S
            slots[lane_idx] = finished_s

            db.execute(
                "INSERT INTO order_service (order_id, lane, started_s, ready_s, finished_s) "
                "VALUES (?, ?, ?, ?, ?)",
                (order_id, lane_idx + 1, started_s, ready_s, finished_s),
            )


def build(path: Path, seed: int = 42) -> None:
    """Create a fresh SQLite v4 database with the 10-store HUST catalog and demo runs."""
    target = Path(path)
    if target.resolve() == SAMPLE_PATH.resolve():
        raise ValueError("Refusing to overwrite read-only reference sample database")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.unlink(missing_ok=True)

    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")

    with closing(sqlite3.connect(target)) as db:
        db.execute("PRAGMA foreign_keys = ON")
        db.executescript(schema_sql)
        _populate_catalog(db, catalog, seed)
        _simulate_runs(db, catalog, seed)
        add_context(db)
        db.commit()


if __name__ == "__main__":
    build(ROOT / "data" / "demo.sqlite3", seed=42)
