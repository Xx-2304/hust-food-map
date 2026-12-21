"""Build the live catalog, generate synthetic order history, and learn shop state."""

import argparse
import csv
import heapq
import json
import random
from collections import deque
from datetime import date, timedelta
from pathlib import Path
from tempfile import NamedTemporaryFile

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
PUBLIC = ROOT / "public/data"
FIRST_DAY = date(2026, 9, 22)
DAYS = 90
MIN_ORDERS = 500
OPEN_MIN = 7 * 60
CLOSE_MIN = 24 * 60
SLOT_MINUTES = 5
SLOT_COUNT = (CLOSE_MIN - OPEN_MIN) // SLOT_MINUTES
HANDOFF = 10
SEED = 42
VERSION = "v2-campus-state"

# Simulated demand shapes for the 17 hourly buckets, 07:00 through 23:59.
PROFILES = {
    "meal": (5, 6, 6, 9, 22, 23, 13, 7, 6, 7, 12, 18, 19, 13, 8, 5, 3),
    "quick": (14, 16, 13, 11, 17, 19, 13, 11, 8, 10, 13, 16, 15, 12, 8, 5, 3),
    "drinks": (8, 12, 14, 13, 11, 10, 9, 10, 13, 15, 14, 15, 16, 16, 14, 9, 4),
}
# All dish names, prices and service times are simulated examples.
MENUS = {
    "meal": [("Cơm gà", "Cơm", 35000, 155), ("Cơm trứng", "Cơm", 26000, 125),
             ("Bún thịt nướng", "Bún", 38000, 175), ("Mì xào rau", "Mì", 33000, 160)],
    "quick": [("Bánh mì gà", "Bánh mì", 29000, 130), ("Cơm gà", "Cơm", 38000, 165),
              ("Khoai chiên", "Ăn vặt", 23000, 110), ("Bánh mì trứng", "Bánh mì", 25000, 105)],
    "drinks": [("Cà phê sữa", "Cà phê", 28000, 105), ("Trà đào", "Trà", 30000, 100),
               ("Trà sữa", "Trà sữa", 35000, 130), ("Bánh mì bơ", "Bánh mì", 19000, 85)],
}
PROFILE_BY_CATEGORY = {"restaurant": "meal", "fast_food": "quick", "cafe": "drinks"}
TYPE_BY_PROFILE = {"meal": "Quán ăn", "quick": "Quầy ăn nhanh", "drinks": "Quán cà phê"}
FIELDS = ("date", "store", "ordered_at", "item", "portions", "lanes",
          "orders_last_15m", "busy_stations", "waiting_orders", "queue_s", "prep_s", "completed_s")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, value):
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        json.dump(value, handle, ensure_ascii=False, separators=(",", ":"))
        temp = Path(handle.name)
    temp.chmod(0o644)
    temp.replace(path)


def build_catalog():
    places = read_json(DATA / "osm-places.json")["places"]
    walking = read_json(DATA / "campus-walks.json")
    stores, menu = [], []
    for index, place in enumerate(places):
        key = f"osm-{place['osm_type']}-{place['osm_id']}"
        profile = PROFILE_BY_CATEGORY[place["category"]]
        lanes = {"meal": 4, "quick": 4, "drinks": 3}[profile] + (index % 3 == 0)
        stores.append(dict(
            store=key, name=place["name"], address=place["address"], node=key,
            source_url=f"https://www.openstreetmap.org/{place['osm_type']}/{place['osm_id']}",
            lanes=lanes, opens_local="07:00", closes_local="24:00",
            handoff_s=HANDOFF, store_type=TYPE_BY_PROFILE[profile],
        ))
        for position, (name, category, price, seconds) in enumerate(MENUS[profile], 1):
            menu.append(dict(
                store=key, item=f"{key}-{position}", category=category, name=name,
                price_vnd=price + (index % 5 - 2) * 1000,
                required_vnd=3000 if profile == "meal" and position == 1 and index % 3 == 0 else 0,
                service_s=seconds + (index % 5 - 2) * 5 + HANDOFF,
            ))
    return dict(
        meta=dict(source="synthetic-operations", map_attribution="© OpenStreetMap contributors",
                  speed_mps=1.2, final_handoff_s=HANDOFF, version=VERSION),
        stores=stores, menu=menu, nodes=walking["nodes"], paths=walking["paths"],
        runs=[], conditions=[], sold_out=[], snapshots=[],
    )


def simulate_day(day, shop_index, profile, store, dishes, writer):
    rng = random.Random(SEED + shop_index * 31337 + day.toordinal() * 1009)
    weekend_factor = 0.7 if day.weekday() >= 5 and profile == "meal" else 1
    count = MIN_ORDERS + round(rng.randint(0, 150) * weekend_factor)
    weights = [weight * rng.uniform(0.75, 1.25) for weight in PROFILES[profile]]
    hourly = list(range(len(weights))) + rng.choices(range(len(weights)), weights=weights, k=count - len(weights))
    arrivals = sorted(hour * 3600 + rng.randrange(3600) for hour in hourly)
    available = [0] * store["lanes"]
    recent = deque()
    waiting_starts = deque()
    cursor = 0
    states = []
    date_label = day.isoformat()

    def observed_state(second):
        while recent and recent[0] <= second - 900:
            recent.popleft()
        while waiting_starts and waiting_starts[0] <= second:
            waiting_starts.popleft()
        return (max(0, available[0] - second), len(recent),
                sum(lane > second for lane in available), len(waiting_starts))

    def place_order(second):
        queue, orders, busy, waiting = observed_state(second)
        item = rng.choice(dishes)
        portions = 2 if rng.random() < 0.12 else 1
        prep = max(1, round((item["service_s"] - HANDOFF) * portions * rng.triangular(0.8, 1.3, 1)))
        starts = second + queue
        if queue > 0:
            waiting_starts.append(starts)
        completed = starts + prep + HANDOFF
        heapq.heapreplace(available, completed)
        recent.append(second)
        opened_second = OPEN_MIN * 60 + second
        hour, remainder = divmod(opened_second, 3600)
        minute, sec = divmod(remainder, 60)
        writer.writerow((date_label, store["store"], f"{date_label}T{hour:02d}:{minute:02d}:{sec:02d}+07:00",
                         item["item"], portions, store["lanes"], orders, busy, waiting, queue, prep, completed - second))

    for slot in range(SLOT_COUNT):
        midpoint = slot * SLOT_MINUTES * 60 + SLOT_MINUTES * 30
        while cursor < len(arrivals) and arrivals[cursor] < midpoint:
            place_order(arrivals[cursor])
            cursor += 1
        states.append(observed_state(midpoint))
    for second in arrivals[cursor:]:
        place_order(second)
    return states, count


def fit(catalog, history_path):
    import numpy as np
    from sklearn.ensemble import HistGradientBoostingRegressor

    stores = catalog["stores"]
    profiles = [next(p for p, kind in TYPE_BY_PROFILE.items() if kind == s["store_type"]) for s in stores]
    menus = {store["store"]: [item for item in catalog["menu"] if item["store"] == store["store"]]
             for store in stores}
    targets = ("queue_s", "orders_15m", "busy_stations", "waiting_orders")
    shape = (DAYS, len(stores), SLOT_COUNT)
    state_values = np.empty((*shape, len(targets)), dtype=np.float32)
    total_orders = 0
    with NamedTemporaryFile(mode="w", encoding="utf-8", newline="", dir=history_path.parent, delete=False) as handle:
        pending = Path(handle.name)
        try:
            writer = csv.writer(handle)
            writer.writerow(FIELDS)
            for day_index in range(DAYS):
                day = FIRST_DAY + timedelta(days=day_index)
                for shop_index, (store, profile) in enumerate(zip(stores, profiles)):
                    states, count = simulate_day(day, shop_index, profile, store, menus[store["store"]], writer)
                    state_values[day_index, shop_index] = states
                    total_orders += count
        except Exception:
            handle.close()
            pending.unlink(missing_ok=True)
            raise
    pending.replace(history_path)

    def features(days):
        days = np.asarray(days)
        weekdays, shops, slots = np.meshgrid(days, np.arange(len(stores)), np.arange(SLOT_COUNT), indexing="ij")
        period = slots / SLOT_COUNT * 2 * np.pi
        return np.column_stack([column.ravel() for column in
                                (shops, weekdays, slots, np.sin(period), np.cos(period),
                                 (weekdays >= 5).astype(int))])

    days = [(FIRST_DAY + timedelta(days=d)).weekday() for d in range(DAYS)]
    train_end, validation_end = 60, 75
    train_features = features(days[:train_end])
    validation_features = features(days[train_end:validation_end])
    test_features = features(days[validation_end:])
    grid_features = features(range(7))
    series = {}
    noise = {}
    errors = {}
    for index, target in enumerate(targets):
        model = HistGradientBoostingRegressor(
            max_iter=90, max_leaf_nodes=55, min_samples_leaf=40, learning_rate=0.12,
            categorical_features=[0, 1], early_stopping=False, random_state=SEED,
        )
        actual = state_values[..., index]
        model.fit(train_features, actual[:train_end].ravel())
        baseline = np.broadcast_to(np.mean(actual[:train_end], axis=(0, 2))[None, :, None], actual[validation_end:].shape)
        predicted_test = model.predict(test_features).reshape(actual[validation_end:].shape)
        errors[target] = dict(
            mae=round(float(np.abs(predicted_test - actual[validation_end:]).mean()), 2),
            baseline_mae=round(float(np.abs(baseline - actual[validation_end:]).mean()), 2),
        )
        grid = np.maximum(0, model.predict(grid_features)).reshape(7, len(stores), SLOT_COUNT)
        precision = 0 if target == "queue_s" else 1
        series[target] = {
            store["store"]: np.round(grid[:, shop], precision).astype(int if precision == 0 else float).tolist()
            for shop, store in enumerate(stores)
        }
        if target == "queue_s":
            validation = model.predict(validation_features).reshape(actual[train_end:validation_end].shape)
            residuals = np.abs(validation - actual[train_end:validation_end])
            amplitudes = np.clip(np.median(residuals, axis=(0, 2)) * 0.25, 4, 20)
            noise = {store["store"]: round(float(amplitudes[shop])) for shop, store in enumerate(stores)}
    return dict(
        version=VERSION, source="synthetic", model="HistGradientBoostingRegressor",
        final_handoff_s=HANDOFF, slot_start=OPEN_MIN // SLOT_MINUTES,
        slot_count=SLOT_COUNT, slot_minutes=SLOT_MINUTES, ready_s={}, completed_s={}, store_load_s={},
        state=dict(**series, noise_s=noise),
        metrics=dict(order_rows=total_orders, min_orders_per_store_day=MIN_ORDERS,
                     days=DAYS, train_days=train_end, validation_days=validation_end-train_end,
                     test_days=DAYS-validation_end, test_state_errors=errors),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog-only", action="store_true")
    parser.add_argument("--history", type=Path, default=DATA / "current-orders.csv")
    args = parser.parse_args()
    catalog = build_catalog()
    if not args.catalog_only:
        wait = fit(catalog, args.history)
        write_json(PUBLIC / "wait.json", wait)
        print(json.dumps(wait["metrics"], ensure_ascii=False))
    write_json(PUBLIC / "discovery.json", catalog)


if __name__ == "__main__":
    main()
