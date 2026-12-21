"""Train dual-target walk-in and pre-order wait models from 100k order history."""

import csv
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
from sklearn.tree import DecisionTreeRegressor

ROOT = Path(__file__).resolve().parents[1]
STORES = tuple("ABCDEFGHIJ")
STORE_INDEX = {store: idx for idx, store in enumerate(STORES)}
ITEMS = tuple(f"{store}{num}" for store in STORES for num in range(1, 5))
QTY_COLUMNS = tuple(f"qty_{item}" for item in ITEMS)

INT_COLUMNS = frozenset(
    {
        "weekday",
        "minute_of_day",
        "is_weekend",
        "slot_15min",
        "portions",
        "target_ready_s",
        "target_completed_s",
        *QTY_COLUMNS,
    }
)

SLOT_START = 28
SLOT_COUNT = 44
SLOT_MINUTES = 15
WEEKDAYS = 7
FINAL_HANDOFF_S = 10
DATASET_VERSION = "v1-10stores"
DATASET_SOURCE = "synthetic"

TREE_DEPTHS = (6, 10, 14)
MIN_SAMPLES_LEAF = 20
RANDOM_STATE = 42
FEATURE_COUNT = len(STORES) + 4 + len(QTY_COLUMNS)


def load_dataset(csv_path: Path) -> list[dict]:
    """Load orders from CSV, converting pre-order numeric fields and targets to ints."""
    path = Path(csv_path)
    rows: list[dict] = []
    with path.open(encoding="utf-8-sig", newline="") as fh:
        reader = csv.reader(fh)
        headers = next(reader)
        int_indices = [idx for idx, col in enumerate(headers) if col in INT_COLUMNS]
        col_count = len(headers)
        for raw in reader:
            for idx in int_indices:
                raw[idx] = int(raw[idx])
            rows.append({headers[i]: raw[i] for i in range(col_count)})
    return rows


def _load_split_arrays(csv_path: Path) -> dict[str, dict[str, np.ndarray]]:
    """Stream CSV directly into pre-allocated NumPy feature and target arrays per split."""
    path = Path(csv_path)
    split_counts = {"train": 0, "validation": 0, "test": 0}

    with path.open(encoding="utf-8-sig", newline="") as fh:
        reader = csv.reader(fh)
        headers = next(reader)
        col_idx = {name: idx for idx, name in enumerate(headers)}
        split_i = col_idx["split"]
        for row in reader:
            split = row[split_i]
            if split in split_counts:
                split_counts[split] += 1

    arrays: dict[str, dict[str, np.ndarray]] = {}
    for split, count in split_counts.items():
        arrays[split] = {
            "X": np.zeros((count, FEATURE_COUNT), dtype=np.float32),
            "y_ready": np.zeros(count, dtype=np.float64),
            "y_completed": np.zeros(count, dtype=np.float64),
            "store_idx": np.zeros(count, dtype=np.int32),
            "slot": np.zeros(count, dtype=np.int32),
            "portions": np.zeros(count, dtype=np.int32),
        }

    store_i = col_idx["store"]
    weekday_i = col_idx["weekday"]
    minute_i = col_idx["minute_of_day"]
    weekend_i = col_idx["is_weekend"]
    slot_i = col_idx["slot_15min"]
    portions_i = col_idx["portions"]
    ready_i = col_idx["target_ready_s"]
    completed_i = col_idx["target_completed_s"]
    qty_indices = [col_idx[col] for col in QTY_COLUMNS]
    base_qty_col = len(STORES) + 4

    cursors = {"train": 0, "validation": 0, "test": 0}
    with path.open(encoding="utf-8-sig", newline="") as fh:
        reader = csv.reader(fh)
        next(reader)
        for row in reader:
            split = row[split_i]
            if split not in cursors:
                continue
            pos = cursors[split]
            cursors[split] = pos + 1

            bucket = arrays[split]
            x_row = bucket["X"][pos]
            s_idx = STORE_INDEX[row[store_i]]
            x_row[s_idx] = 1.0
            x_row[10] = float(row[weekday_i])
            x_row[11] = float(row[minute_i])
            x_row[12] = float(row[weekend_i])
            slot_val = int(row[slot_i])
            x_row[13] = float(slot_val)
            for offset, q_i in enumerate(qty_indices):
                q_val = row[q_i]
                if q_val != "0":
                    x_row[base_qty_col + offset] = float(q_val)

            bucket["store_idx"][pos] = s_idx
            bucket["slot"][pos] = slot_val
            bucket["portions"][pos] = int(row[portions_i])
            bucket["y_ready"][pos] = float(row[ready_i])
            bucket["y_completed"][pos] = float(row[completed_i])

    return arrays


def _fit_median_baseline(
    store_idx: np.ndarray,
    slots: np.ndarray,
    y_completed: np.ndarray,
) -> tuple[dict[tuple[int, int], float], dict[int, float], float]:
    """Compute train medians per (store, slot_15min) with fallback to store and global medians."""
    by_store_slot: dict[tuple[int, int], list[float]] = defaultdict(list)
    by_store: dict[int, list[float]] = defaultdict(list)
    for s_idx, slot, y_val in zip(store_idx.tolist(), slots.tolist(), y_completed.tolist()):
        by_store_slot[(s_idx, slot)].append(y_val)
        by_store[s_idx].append(y_val)

    slot_medians = {key: float(np.median(vals)) for key, vals in by_store_slot.items()}
    store_medians = {key: float(np.median(vals)) for key, vals in by_store.items()}
    global_median = float(np.median(y_completed))
    return slot_medians, store_medians, global_median


def _predict_median_baseline(
    store_idx: np.ndarray,
    slots: np.ndarray,
    slot_medians: dict[tuple[int, int], float],
    store_medians: dict[int, float],
    global_median: float,
) -> np.ndarray:
    """Predict completed_s using train (store, slot_15min) medians with store fallback."""
    preds = np.empty(len(store_idx), dtype=np.float64)
    for idx, (s_idx, slot) in enumerate(zip(store_idx.tolist(), slots.tolist())):
        val = slot_medians.get((s_idx, slot))
        if val is None:
            val = store_medians.get(s_idx, global_median)
        preds[idx] = val
    return preds


def _build_grid_features() -> np.ndarray:
    """Build feature matrix for all 40 single-portion items across 7 weekdays and 44 slots."""
    total_rows = len(ITEMS) * WEEKDAYS * SLOT_COUNT
    grid = np.zeros((total_rows, FEATURE_COUNT), dtype=np.float32)
    base_qty_col = len(STORES) + 4

    row_idx = 0
    for item_idx, item in enumerate(ITEMS):
        s_idx = STORE_INDEX[item[0]]
        for weekday in range(WEEKDAYS):
            is_weekend = 1.0 if weekday >= 5 else 0.0
            for slot in range(SLOT_START, SLOT_START + SLOT_COUNT):
                grid[row_idx, s_idx] = 1.0
                grid[row_idx, 10] = float(weekday)
                grid[row_idx, 11] = float(slot * SLOT_MINUTES + 7)
                grid[row_idx, 12] = is_weekend
                grid[row_idx, 13] = float(slot)
                grid[row_idx, base_qty_col + item_idx] = 1.0
                row_idx += 1

    return grid


def train_and_export(csv_path: Path, out_path: Path) -> dict:
    """Train candidate models on train split, select on validation, evaluate on test, and export wait.json."""
    splits = _load_split_arrays(Path(csv_path))
    train = splits["train"]
    val = splits["validation"]
    test = splits["test"]

    slot_medians, store_medians, global_median = _fit_median_baseline(
        train["store_idx"],
        train["slot"],
        train["y_completed"],
    )
    baseline_val_preds = _predict_median_baseline(
        val["store_idx"],
        val["slot"],
        slot_medians,
        store_medians,
        global_median,
    )
    baseline_val_mae = float(np.mean(np.abs(val["y_completed"] - baseline_val_preds)))

    best_depth = TREE_DEPTHS[0]
    best_val_mae = float("inf")
    best_completed_model: DecisionTreeRegressor | None = None

    for depth in TREE_DEPTHS:
        model = DecisionTreeRegressor(
            max_depth=depth,
            min_samples_leaf=MIN_SAMPLES_LEAF,
            random_state=RANDOM_STATE,
        )
        model.fit(train["X"], train["y_completed"])
        val_preds = model.predict(val["X"])
        val_mae = float(np.mean(np.abs(val["y_completed"] - val_preds)))
        if val_mae < best_val_mae:
            best_val_mae = val_mae
            best_depth = depth
            best_completed_model = model

    assert best_completed_model is not None

    ready_model = DecisionTreeRegressor(
        max_depth=best_depth,
        min_samples_leaf=MIN_SAMPLES_LEAF,
        random_state=RANDOM_STATE,
    )
    ready_model.fit(train["X"], train["y_ready"])

    test_ready_preds = np.maximum(0.0, ready_model.predict(test["X"]))
    test_completed_preds = np.maximum(
        test_ready_preds,
        best_completed_model.predict(test["X"]),
    )
    abs_err = np.abs(test["y_completed"] - test_completed_preds)
    single_mask = test["portions"] == 1

    grid_x = _build_grid_features()
    grid_ready = ready_model.predict(grid_x)
    grid_completed = best_completed_model.predict(grid_x)

    ready_table: dict[str, list[list[int]]] = {}
    completed_table: dict[str, list[list[int]]] = {}
    cursor = 0
    for item in ITEMS:
        item_ready: list[list[int]] = []
        item_completed: list[list[int]] = []
        for _wd in range(WEEKDAYS):
            wd_ready: list[int] = []
            wd_completed: list[int] = []
            for _slot in range(SLOT_COUNT):
                r_val = max(0, int(round(float(grid_ready[cursor]))))
                c_val = max(r_val, int(round(float(grid_completed[cursor]))))
                wd_ready.append(r_val)
                wd_completed.append(c_val)
                cursor += 1
            item_ready.append(wd_ready)
            item_completed.append(wd_completed)
        ready_table[item] = item_ready
        completed_table[item] = item_completed

    store_load_table: dict[str, list[list[int]]] = {}
    for store in STORES:
        store_items = [f"{store}{num}" for num in range(1, 5)]
        store_grid: list[list[int]] = []
        for wd in range(WEEKDAYS):
            wd_load: list[int] = []
            for slot_offset in range(SLOT_COUNT):
                avg_val = (
                    sum(completed_table[item][wd][slot_offset] for item in store_items) / 4.0
                )
                wd_load.append(max(0, int(round(avg_val))))
            store_grid.append(wd_load)
        store_load_table[store] = store_grid

    payload = {
        "version": DATASET_VERSION,
        "source": DATASET_SOURCE,
        "model": f"DecisionTreeRegressor(max_depth={best_depth},min_samples_leaf={MIN_SAMPLES_LEAF})",
        "final_handoff_s": FINAL_HANDOFF_S,
        "slot_start": SLOT_START,
        "slot_count": SLOT_COUNT,
        "slot_minutes": SLOT_MINUTES,
        "metrics": {
            "train_rows": int(len(train["y_completed"])),
            "val_rows": int(len(val["y_completed"])),
            "test_rows": int(len(test["y_completed"])),
            "baseline_val_mae_s": round(baseline_val_mae, 2),
            "selected_val_mae_s": round(best_val_mae, 2),
            "test_mae_s": round(float(np.mean(abs_err)), 2),
            "test_p90_s": round(float(np.percentile(abs_err, 90)), 2),
            "test_within_180s_pct": round(float(np.mean(abs_err <= 180.0) * 100.0), 2),
            "single_portion_test_mae_s": round(float(np.mean(abs_err[single_mask])), 2),
        },
        "ready_s": ready_table,
        "completed_s": completed_table,
        "store_load_s": store_load_table,
    }

    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    return payload


def main() -> None:
    """Train the wait model on data/training-orders.csv and export public/data/wait.json."""
    csv_path = ROOT / "data" / "training-orders.csv"
    out_path = ROOT / "data" / "replay" / "wait.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    train_and_export(csv_path, out_path)


if __name__ == "__main__":
    main()
