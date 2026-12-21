import csv
import json
from pathlib import Path

from tools.train_wait import load_dataset, train_and_export

CSV_PATH = Path("data/training-orders.csv")


def test_fixture_order_and_chronological_splits():
    rows = load_dataset(CSV_PATH)
    target = next(r for r in rows if r["order_id"] == "2026-09-22-A-0342")
    assert (target["target_ready_s"], target["target_completed_s"]) == (345, 355)
    by_split = {
        s: [r["ordered_at"] for r in rows if r["split"] == s]
        for s in ("train", "validation", "test")
    }
    assert (
        len(by_split["train"]),
        len(by_split["validation"]),
        len(by_split["test"]),
    ) == (59983, 19992, 20025)
    assert max(by_split["train"]) < min(by_split["validation"])
    assert max(by_split["validation"]) < min(by_split["test"])


def test_no_test_target_leakage_and_wait_json_contract(tmp_path: Path):
    out1 = tmp_path / "wait1.json"
    out2 = tmp_path / "wait2.json"
    mutated = tmp_path / "mutated.csv"
    snapshot_cols = (
        "pending_orders",
        "pending_portions",
        "queued_orders",
        "backlog_work_s",
        "estimated_queue_s",
        "service_factor",
        "estimated_service_s",
        "estimated_total_s",
        "orders_last_5min",
        "orders_last_15min",
    )
    with (
        CSV_PATH.open(encoding="utf-8-sig") as src,
        mutated.open("w", encoding="utf-8-sig", newline="") as dst,
    ):
        reader = csv.DictReader(src)
        writer = csv.DictWriter(dst, fieldnames=reader.fieldnames)
        writer.writeheader()
        for row in reader:
            if row["split"] == "test":
                row["target_completed_s"] = "9999"
                row["target_ready_s"] = "9989"
            for col in snapshot_cols:
                row[col] = "9999"
            writer.writerow(row)

    train_and_export(CSV_PATH, out1)
    train_and_export(mutated, out2)

    w1 = json.loads(out1.read_text(encoding="utf-8"))
    w2 = json.loads(out2.read_text(encoding="utf-8"))
    assert w1["ready_s"] == w2["ready_s"]
    assert w1["completed_s"] == w2["completed_s"]
    assert w1["store_load_s"] == w2["store_load_s"]
    assert w1["model"] == w2["model"]
    assert w1["metrics"]["baseline_val_mae_s"] == w2["metrics"]["baseline_val_mae_s"]
    assert w1["metrics"]["selected_val_mae_s"] == w2["metrics"]["selected_val_mae_s"]

    assert w1["version"] == "v1-10stores"
    assert w1["source"] == "synthetic"
    assert w1["final_handoff_s"] == 10
    assert w1["slot_start"] == 28
    assert w1["slot_count"] == 44
    assert w1["slot_minutes"] == 15

    assert len(w1["ready_s"]) == 40
    assert len(w1["completed_s"]) == 40
    assert len(w1["store_load_s"]) == 10
    assert len(w1["ready_s"]["A1"]) == 7 and len(w1["ready_s"]["A1"][0]) == 44
    assert len(w1["store_load_s"]["A"]) == 7 and len(w1["store_load_s"]["A"][0]) == 44

    for item in w1["ready_s"]:
        for wd in range(7):
            for slot in range(44):
                r_val = w1["ready_s"][item][wd][slot]
                c_val = w1["completed_s"][item][wd][slot]
                assert isinstance(r_val, int) and r_val >= 0
                assert isinstance(c_val, int) and c_val >= r_val

    for store in w1["store_load_s"]:
        for wd in range(7):
            for slot in range(44):
                s_val = w1["store_load_s"][store][wd][slot]
                assert isinstance(s_val, int) and s_val >= 0

    metrics = w1["metrics"]
    assert metrics["train_rows"] == 59983
    assert metrics["val_rows"] == 19992
    assert metrics["test_rows"] == 20025
    assert metrics["test_mae_s"] > 0
    assert metrics["test_p90_s"] > 0
    assert metrics["single_portion_test_mae_s"] > 0
    assert 0 <= metrics["test_within_180s_pct"] <= 100
    assert out1.stat().st_size < 300_000
