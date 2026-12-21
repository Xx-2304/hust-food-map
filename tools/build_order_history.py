"""Build synthetic walk-in order history using the V1 SQLite reference catalog."""

import csv
import json
import random
import sqlite3
from collections import Counter, defaultdict
from contextlib import closing
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

if __package__:
    from .student_context import add_context
else:
    from student_context import add_context

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / "docs/superpowers/specs/hust-food-map-sample.sqlite3"
VIETNAM = timezone(timedelta(hours=7))
END_DAY = date(2026, 12, 21)  # Exclusive
FIRST_DAY = END_DAY - timedelta(days=90)
TOTAL_ORDERS = 100_000
MINIMUM_PER_STORE = 100
EXPANSION_SEED = 20261221
FINAL_HANDOFF_S = 10

# Hourly relative weights, starting at 07:00 and ending at 18:00.
PROFILES = {
    "meal": (3, 4, 4, 7, 19, 21, 10, 6, 6, 8, 12),
    "breakfast": (19, 15, 9, 7, 10, 11, 5, 5, 7, 7, 5),
    "drinks": (7, 10, 9, 8, 7, 12, 10, 9, 12, 10, 6),
}
# Weights apply only to orders above the daily floor.
DEMAND = {
    "A": ("meal", 12), "B": ("meal", 5), "C": ("breakfast", 10),
    "D": ("drinks", 11), "E": ("meal", 8), "F": ("meal", 17),
    "G": ("drinks", 13), "H": ("meal", 9), "I": ("breakfast", 8),
    "J": ("meal", 7),
}


def copy_catalog(db):
    """Copy schema and reference catalog only, leaving demo runs out."""
    with closing(sqlite3.connect(SAMPLE.as_uri() + "?mode=ro", uri=True)) as sample:
        version = sample.execute("PRAGMA user_version").fetchone()[0]
        if version != 4:
            raise ValueError("Expected the V1 sample schema version 4")
        for (sql,) in sample.execute(
            "SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY rowid"
        ):
            db.execute(sql)
        for table in ("campus_nodes", "stores", "menu", "paths"):
            rows = sample.execute(f"SELECT * FROM {table}")
            placeholders = ", ".join("?" for _ in rows.description)
            db.executemany(f"INSERT INTO {table} VALUES ({placeholders})", rows)
    db.execute(f"PRAGMA user_version={version}")
    db.executescript(Path(__file__).with_name("extra_stores.sql").read_text(encoding="utf-8"))
    db.executescript(Path(__file__).with_name("order_observations.sql").read_text(encoding="utf-8"))


def daily_arrivals():
    """Allocate a fixed total while enforcing a daily minimum at every store."""
    rng = random.Random(EXPANSION_SEED)
    days = [FIRST_DAY + timedelta(days=i) for i in range((END_DAY - FIRST_DAY).days)]
    weights = []
    for day in days:
        day_factor = rng.uniform(0.75, 1.25) * (0.4 if day.weekday() >= 5 else 1)
        for _, popularity in DEMAND.values():
            weights.append(day_factor * popularity * rng.uniform(0.6, 1.4))
    surplus = TOTAL_ORDERS - MINIMUM_PER_STORE * len(weights)
    if surplus < 0:
        raise ValueError("Total orders cannot satisfy the minimum per store and day")
    extra = Counter(rng.choices(range(len(weights)), weights=weights, k=surplus))
    for index, day in enumerate(days):
        seed = 42 + index
        demand = random.Random(seed)
        arrivals = []
        for pos, (store, (profile, _)) in enumerate(DEMAND.items()):
            count = MINIMUM_PER_STORE + extra[index * len(DEMAND) + pos]
            hours = demand.choices(range(11), weights=PROFILES[profile], k=count)
            for hour in hours:
                arrivals.append((hour * 3600 + demand.randrange(3600), store))
        yield day, seed, sorted(arrivals)


def generate_day(db, day, seed, arrivals, stores, menu):
    start = datetime.combine(day, time(7), tzinfo=VIETNAM)
    run = day.isoformat()
    days_left = (END_DAY - day).days
    split = "test" if days_left <= 18 else "validation" if days_left <= 36 else "train"
    basket = random.Random(seed + 1000)
    service = random.Random(seed + 2000)
    config = dict(source="synthetic", dataset="history", split=split, expansion_seed=EXPANSION_SEED,
                  basket_seed=seed + 1000, service_seed=seed + 2000,
                  final_handoff_s=FINAL_HANDOFF_S)
    db.execute("INSERT INTO runs VALUES (?,?,?,?)",
               (run, seed, int(start.timestamp()), json.dumps(config)))
    db.executemany("INSERT INTO conditions VALUES (?,?,1)", [(run, s) for s in stores])
    free = {store: [0] * lanes for store, (lanes, _) in stores.items()}

    for seq, (placed, store) in enumerate(arrivals, 1):
        order_id = f"{run}-{store}-{seq:04d}"
        handoff = stores[store][1]
        db.execute("INSERT INTO orders VALUES (?,?,?,?,?,?)",
                   (order_id, run, seq, store, placed, handoff))
        line_count = 2 if basket.random() < 0.15 else 1
        prep = 0
        for item, price, seconds in basket.sample(menu[store], line_count):
            qty = 2 if basket.random() < 0.12 else 1
            prep += qty * seconds
            db.execute("INSERT INTO order_items VALUES (?,?,?,?,?,?)",
                       (order_id, store, item, qty, price, seconds))

        slots = free[store]
        lane = slots.index(min(slots))
        started = max(placed, slots[lane])
        # Packing belongs to kitchen time. Handing over the ready order comes last.
        ready = started + round(prep * service.triangular(0.8, 1.4, 1.0)) + handoff - FINAL_HANDOFF_S
        completed = ready + FINAL_HANDOFF_S
        slots[lane] = completed
        db.execute(
            """INSERT INTO order_service (order_id,lane,started_s,ready_s,finished_s)
               VALUES (?,?,?,?,?)""",
            (order_id, lane + 1, started, ready, completed),
        )


def export_csv(db, path):
    # One observation per order. Dish quantities are known when ordering.
    dishes = [item for (item,) in db.execute("SELECT item FROM menu ORDER BY item")]
    quantities = defaultdict(dict)
    for order_id, item, qty in db.execute("SELECT order_id,item,qty FROM order_items"):
        quantities[order_id][item] = qty
    rows = db.execute("SELECT * FROM training_context ORDER BY ordered_at,order_id")
    with path.open("w", encoding="utf-8-sig", newline="") as output:
        writer = csv.writer(output)
        fields = [field[0] for field in rows.description]
        base_columns = fields.index("is_weekend")
        # Keep the first 44 fields in the same order for existing CSV readers.
        legacy = [item for item in dishes if item[0] in "ABC"]
        extra = [item for item in dishes if item[0] not in "ABC"]
        writer.writerow(fields[:base_columns] + [f"qty_{i}" for i in legacy]
                        + fields[base_columns:] + [f"qty_{i}" for i in extra])
        for row in rows:
            basket = quantities[row[0]]
            writer.writerow([*row[:base_columns], *(basket.get(item, 0) for item in legacy),
                             *row[base_columns:], *(basket.get(item, 0) for item in extra)])


def export_observations(db, path):
    rows = db.execute("SELECT * FROM order_observations ORDER BY as_of_at,order_id")
    with path.open("w", encoding="utf-8-sig", newline="") as output:
        writer = csv.writer(output)
        writer.writerow([column[0] for column in rows.description])
        writer.writerows(rows)


def build(destination):
    destination.mkdir(parents=True, exist_ok=True)
    database = destination / "order-history.sqlite3"
    dataset = destination / "training-orders.csv"
    observations = destination / "order-observations.csv"
    if database.exists() or dataset.exists() or observations.exists():
        raise FileExistsError("Choose an empty output directory to preserve existing history")
    with TemporaryDirectory(dir=destination) as staging:
        staged_db = Path(staging) / database.name
        staged_csv = Path(staging) / dataset.name
        staged_events = Path(staging) / observations.name
        db = sqlite3.connect(staged_db)
        try:
            db.execute("PRAGMA foreign_keys=ON")
            copy_catalog(db)
            stores = {s: (n, h) for s, n, h in db.execute("SELECT store,lanes,handoff_s FROM stores")}
            menu = defaultdict(list)
            for store, item, price, prep in db.execute(
                """SELECT store,item,price_vnd+required_vnd,service_s-handoff_s
                   FROM menu JOIN stores USING(store) ORDER BY item"""
            ):
                menu[store].append((item, price, prep))
            for day, seed, arrivals in daily_arrivals():
                generate_day(db, day, seed, arrivals, stores, menu)
            add_context(db)
            db.commit()
            export_csv(db, staged_csv)
            export_observations(db, staged_events)
            print(db.execute("SELECT split,count(*) FROM training_orders GROUP BY split").fetchall())
        finally:
            db.close()
        staged_db.rename(database)
        staged_csv.rename(dataset)
        staged_events.rename(observations)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "data")
    build(parser.parse_args().out)
