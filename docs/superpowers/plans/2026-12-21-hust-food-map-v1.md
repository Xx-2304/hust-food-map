# HUST Food Map V1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng ứng dụng web V1 cho sinh viên Bách khoa tìm kiếm 10 quán ăn giả lập trên bản đồ OpenStreetMap thực tế, so sánh dự báo thời gian **Đặt trước** vs **Đến quán mới gọi** tại thời điểm hiện tại kèm **xu hướng 10 phút tới**, kiểm tra kịp giờ về lớp và xem đường đi bộ.

**Architecture:** SQLite v4 sinh danh mục 10 quán trên đồ thị đường đi bộ WGS84 quanh HUST và 6 kịch bản demo (`tools/simulate.py`, `tools/export.py` → `public/data/discovery.json`). Song song, pipeline học máy (`tools/train_wait.py`) huấn luyện mô hình dự báo thời gian bếp sẵn sàng (`target_ready_s`) và nhận món (`target_completed_s`) từ 100.000 đơn lịch sử 90 ngày (`public/data/wait.json`). Ứng dụng React/TypeScript/Tailwind v4/Leaflet chạy Dijkstra trên đồ thị HUST, hiển thị nền OpenStreetMap thật, tính song song 2 chế độ Đặt trước / Đến quán mới gọi và xu hướng 10 phút tới trên cùng trạng thái bộ lọc.

**Tech Stack:** Python 3.13, sqlite3, pytest, numpy, scikit-learn, React 19, Vite, TypeScript (strict), Tailwind CSS v4 (`@tailwindcss/vite`), Leaflet + OpenStreetMap tiles, Vitest, Playwright.

**Spec:** [Thiết kế & Kiến trúc V1 (10 quán · OSM · 2 chế độ)](../specs/2026-12-21-hust-food-map-v1-design.md) · [Đặc tả dài hạn](../specs/HUST_Food_Map_SPEC.md) · [SQLite mẫu v4 (chỉ đọc)](../specs/hust-food-map-sample.sqlite3)

## Global Constraints

- Chỉ triển khai trải nghiệm sinh viên (F01, F02, F03 mở rộng 2 chế độ + xu hướng 10 phút). Đích cuối là **Xem đường đi**. Không triển khai giỏ hàng, gửi đơn đặt trước thật, QR, thanh toán, đăng nhập hay bảng người bán.
- Dự báo tại **thời điểm hiện tại** (giờ Việt Nam `Asia/Ho_Chi_Minh`, `07:00–18:00`) cho **2 chế độ song song**: **Đặt trước** và **Đến quán mới gọi**, kèm **xu hướng 10 phút tới** (Đông hơn / Ổn định / Vắng hơn). Không có bộ chọn ngày/giờ lịch sử tự do; chỉ có thanh chuyển kịch bản demo gọn (`quiet`, `rush`, `group_rush`, `sold`, `closed`, `lunch`) phục vụ demo và kiểm thử.
- Bản đồ nền là **OpenStreetMap thực tế** (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, ghi công `© OpenStreetMap contributors`). Mọi vị trí 10 quán ăn và dữ liệu đơn hàng đều là **giả lập** và luôn hiển thị nhãn rõ ràng trên giao diện. GPS chỉ kích hoạt khi người dùng bấm chọn, không lưu lịch sử vị trí.
- Đơn vị: VND nguyên, giây (`_s`), mét (`meters`), tốc độ đi bộ `1,2 m/s`, trao món cuối `FINAL_HANDOFF_S = 10` giây, giao diện tiếng Việt đáp ứng từ chiều rộng `360 px`.
- Môi trường Windows PowerShell 5.1: dùng `py -3`, `npm.cmd`, `npx.cmd` (không dùng `npm`/`npx` trực tiếp do ExecutionPolicy, không dùng `&&`).
- Không ghi đè [hust-food-map-sample.sqlite3](../specs/hust-food-map-sample.sqlite3) hay `data/order-history.sqlite3` / `data/training-orders.csv`. Chạy test nhanh riêng biệt khỏi `tests/test_student_context.py` (vốn dựng lại 100.000 đơn rất nặng). Mỗi task chỉ `git add` đúng file của task và test liên quan trước khi commit.

## Review Focus

1. **T1 · Nhất quán 10 quán & `ready_s`:** Cùng seed sinh cùng 50 đơn demo; chỉ cộng `handoff_s` một lần mỗi đơn; luôn lưu `ready_s = finished_s - 10` để `order_events` đủ 200 sự kiện; từ chối số lượng âm hoặc món khác quán.
2. **T3 · Không rò rỉ dữ liệu & đúng đơn 100k:** Tập train < validation < test theo `ordered_at`; đổi nhãn tập test giữ nguyên mô hình; chỉ dùng cột biết trước lúc đặt (cấm đưa snapshot tải bếp vào mô hình Live).
3. **T4 · Phụ phí bắt buộc, chuyển ô 15 phút & không cộng chờ 2 lần:** Món `A1` (`28.000 + 5.000 = 33.000đ`) bị loại ở ngân sách `30.000đ` trong khi `F1` (`29.000đ`) vẫn lọt; walk-in tra mô hình tại `now + walk_s` (xử lý đúng khi đi bộ sang ô 15 phút kế tiếp) và không cộng hàng chờ hai lần; ngoài `07:00–18:00` trả trạng thái ngoài giờ.
4. **T5 · Phân biệt hết món vs đóng cửa & giữ trạng thái bộ lọc:** Khi `A1` hết món (`sold`) quán `A` vẫn mở bán 3 món khác; khi `A` đóng (`closed`) toàn bộ món `A` ẩn khỏi danh sách khả dụng; đổi kịch bản hoặc mở chi tiết rồi quay lại phải giữ nguyên tìm kiếm, ngân sách và điểm xuất phát.
5. **T6 · Từ chối GPS, ngoài khu vực HUST & thiếu đường về lớp:** Từ chối GPS hoặc tọa độ cách HUST > 1.500 m vẫn chọn tay được `D3`; đồ thị bị ngắt trả `null` và bỏ kết luận kịp giờ; đổi giữa Danh sách ↔ Bản đồ OSM giữ nguyên bộ lọc.

---

## Cấu trúc tệp & Trách nhiệm

| Đường dẫn | Trách nhiệm |
|---|---|
| `.gitignore` | Bỏ qua `node_modules/`, `dist/`, `data/*.sqlite3`, `data/*.csv`, `playwright-report/`, `test-results/`, `.pytest_cache/` |
| `data/catalog.json` | Danh mục 10 quán (`A–J`), 40 món (`A1–J4`), 23 nút HUST WGS84 (`lat`, `lng`), 28 cạnh đường đi bộ, 6 ca demo |
| `tools/schema.sql`, `tools/simulate.py` | Lược đồ SQLite v4 (có `lat`, `lng`) và trình mô phỏng dựng `data/demo.sqlite3` gọi `tools/student_context.add_context` |
| `tools/export.py` | Xuất `public/data/discovery.json` chuẩn hóa (không chứa đơn cá nhân / tương lai) |
| `tools/train_wait.py` | Huấn luyện & chọn mô hình từ `data/training-orders.csv` → `public/data/wait.json` |
| `src/discovery/types.ts` | Kiểu dữ liệu chung cho `DiscoveryDataset`, `WaitTable`, `Filter`, `TimingComparison`, `Trend10m`, `RankResult` |
| `src/discovery/predict.ts` | Tính dự báo **Đặt trước** vs **Đến quán mới gọi** (cả Demo & Live ML) + **xu hướng 10 phút tới** |
| `src/discovery/rank.ts` | Chuẩn hóa tiếng Việt không dấu, lọc, gom theo quán, xếp hạng và phân loại quán đóng/hết món |
| `src/discovery/deadline.ts` | Tính thời gian khứ hồi về lớp (`roundTripSec`, `evaluateDeadline`) cho cả 2 chế độ |
| `src/map/route.ts` | Dijkstra hai chiều trên `paths` + hàm `nearestOrigin` (Haversine, bán kính 1.500 m) |
| `src/map/MapView.tsx` | Bản đồ Leaflet dùng tile OpenStreetMap thực tế, 10 ghim quán, polyline tuyến đi bộ, nút GPS |
| `src/discovery/Explore.tsx`, `StoreDetails.tsx` | Giao diện tìm quán, so sánh 2 chế độ + xu hướng 10 phút, chi tiết thực đơn & nút Xem đường đi |
| `tests/*.py`, `src/**/*.test.ts`, `tests/*.spec.ts` | Kiểm thử Python (pytest), unit test TS (Vitest), và kiểm thử E2E (Playwright) |

---

### Task 1: Khởi tạo Git, danh mục 10 quán HUST WGS84 & trình mô phỏng SQLite v4

**Files:**
- Create: `.gitignore`, `data/catalog.json`, `tools/schema.sql`, `tools/simulate.py`
- Test: `tests/test_simulate.py`

**Interfaces:**
- Consumes: `tools/student_context.py` (`add_context(db)`), cấu trúc 10 quán / 40 món từ `tools/extra_stores.sql` và spec thiết kế V1 mục 3 & 5.2.
- Produces: `build(path: Path, seed: int = 42) -> None` trong `tools/simulate.py` dựng mới DB SQLite v4 hoàn chỉnh (`campus_nodes` có `lat, lng`, `paths`, `campus_routes`, `stores`, `menu`, `runs`, `conditions`, `sold_out`, `orders`, `order_items`, `order_service`, `store_snapshots` và toàn bộ view v4 gồm `order_totals`, `order_summary`, `order_events`, `student_options`).

- [ ] **Step 1: Chuẩn bị môi trường Python, `.gitignore` và Git**

Tạo `.gitignore` bỏ qua `node_modules/`, `dist/`, `.pytest_cache/`, `__pycache__/`, `playwright-report/`, `test-results/`, `data/*.sqlite3`, `data/*.csv`, `data/replay/`. Kiểm tra và khởi tạo Git nếu chưa có `.git`. Cài `pytest` và `scikit-learn`:

```powershell
if (-not (Test-Path .git)) { git init }
py -3 -m pip install pytest scikit-learn
```

Expected: `git status` chạy thành công và `py -3 -m pytest --version` in phiên bản pytest.

- [ ] **Step 2: Viết kiểm thử đỏ trong `tests/test_simulate.py`**

```python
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
            for t in ("stores", "menu", "campus_nodes", "paths", "campus_routes",
                      "runs", "orders", "order_items", "order_events")
        }
        assert counts == {
            "stores": 10, "menu": 40, "campus_nodes": 23, "paths": 28,
            "campus_routes": 50, "runs": 6, "orders": 50, "order_items": 52,
            "order_events": 200,
        }
        g1 = con.execute(
            "SELECT portions, total_vnd, expected_service_s, finished_s - ready_s "
            "FROM order_summary WHERE order_id='group_rush-001'"
        ).fetchone()
        assert g1 == (3, 89000, 420, 10)
        assert con.execute("SELECT max(finished_s) FROM order_summary WHERE run='rush'").fetchone()[0] == 900
        rows1 = con.execute("SELECT order_id, store, placed_s, started_s, ready_s, finished_s FROM order_summary ORDER BY order_id").fetchall()
    with sqlite3.connect(db2) as con2:
        rows2 = con2.execute("SELECT order_id, store, placed_s, started_s, ready_s, finished_s FROM order_summary ORDER BY order_id").fetchall()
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
```

- [ ] **Step 3: Xác nhận test đỏ**

Run: `py -3 -m pytest tests/test_simulate.py -q`  
Expected: FAIL với `ModuleNotFoundError: No module named 'tools.simulate'`.

- [ ] **Step 4: Tạo `data/catalog.json`, `tools/schema.sql` và triển khai `build(path: Path, seed: int = 42) -> None` trong `tools/simulate.py`**

- `data/catalog.json`: Ghi đầy đủ 23 `campus_nodes` (kèm `lat`, `lng`, `x_m`, `y_m`, `label`, `kind`), 28 `paths` với độ dài mét Haversine chính xác từ mục 3.4 của spec, 10 `stores` (`A–J`, giờ mở `07:00–18:00`, `B` có `lanes=2`), 40 `menu` (`A1–J4`), 6 `runs` (`quiet`, `rush`, `group_rush`, `sold`, `closed`, `lunch` với `start_utc=1797827400` tức 11:30 21/12/2026 VN), kèm trường `meta.source = "synthetic"` và `meta.map_attribution = "© OpenStreetMap contributors"`.
- `tools/schema.sql`: Tạo lược đồ SQLite v4 (`STRICT`, `PRAGMA user_version=4`), giữ đầy đủ khóa ngoại kép `(order_id, store)` và `(store, item)`, cột `lat REAL NOT NULL, lng REAL NOT NULL` trên `campus_nodes`, cột `ready_s` trên `order_service`, bảng `store_snapshots`, `campus_routes`, và các view `order_totals`, `order_summary`, `order_events`, `student_options`.
- `tools/simulate.py`:
  - Xóa/tạo mới tệp DB tại `path` (không bao giờ đụng `docs/superpowers/specs/hust-food-map-sample.sqlite3`).
  - Nạp `data/catalog.json`, sinh 50 đơn demo với mã `{run}-{seq:03d}` (`rush`: 10 đơn `1×A1` lúc 0s; `group_rush`: 2 đơn đầu `2×A1+1×A2`, 8 đơn sau `1×A1` lúc 0s; `lunch`: 30 đơn trải 3 ô 5 phút `6, 16, 8` dùng `Random(seed)` chọn giây + món từ 40 món sắp theo mã, `Random(seed + 1000)` nhân `triangular(0.8, 1.4, 1.0)`).
  - Xếp FIFO từng quán theo `(placed_s, seq)`, gán vào lane rảnh sớm nhất (hòa chọn lane nhỏ hơn), lưu `ready_s = finished_s - 10`.
  - Gọi `tools.student_context.add_context(db)` để tính `campus_routes` (50 tuyến) và `store_snapshots` (public snapshots tại `0, 300, 600, 900`).

- [ ] **Step 5: Xác nhận test xanh**

Run: `py -3 -m pytest tests/test_simulate.py -q`  
Expected: `2 passed`.

- [ ] **Step 6: Commit**

```powershell
git add .gitignore data/catalog.json tools/schema.sql tools/simulate.py tests/test_simulate.py
git commit -m "feat: build 10-store HUST OSM catalog and deterministic SQLite v4 simulator"
```

---

### Task 2: Xuất gói dữ liệu demo 10 quán cho web (không rò rỉ tương lai)

**Files:**
- Create: `tools/export.py`, `public/data/discovery.json`
- Test: `tests/test_forecast.py`

**Interfaces:**
- Consumes: `tools/simulate.py` (`build`), `tools/student_context.py` (`workload`), DB SQLite v4 (`campus_nodes`, `paths`, `stores`, `menu`, `runs`, `conditions`, `sold_out`, `store_snapshots`, `student_options`).
- Produces:
  - `export(db: sqlite3.Connection, path: Path) -> None` xuất JSON chuẩn hóa gồm các khóa top-level: `meta`, `nodes`, `paths`, `stores`, `menu`, `runs`, `conditions`, `sold_out`, `snapshots` (chỉ lấy `store_snapshots WHERE order_id IS NULL`).
  - CLI `py -3 -m tools.export` dựng mới `data/demo.sqlite3` bằng `simulate.build()` và xuất `public/data/discovery.json`.

- [ ] **Step 1: Viết kiểm thử đỏ trong `tests/test_forecast.py`**

```python
import json, sqlite3
from pathlib import Path
from tools.simulate import build
from tools.student_context import workload
from tools.export import export
from types import SimpleNamespace

def test_no_future_leakage():
    o = SimpleNamespace(placed_s=220, started_s=220, finished_s=572, expected_service_s=330, lane=1, portions=2)
    before = workload([o], 222, 1)
    o.finished_s = 999
    assert workload([o], 222, 1) == before

def test_ten_store_options_and_rush_vs_group_rush(tmp_path: Path):
    db_path = tmp_path / "demo.sqlite3"
    out_path = tmp_path / "discovery.json"
    build(db_path, seed=42)
    with sqlite3.connect(db_path) as con:
        assert con.execute("SELECT count(*) FROM student_options").fetchone()[0] == 4800
        q = con.execute("""
            SELECT run, walk_s, wait_at_store_s, total_s
            FROM student_options
            WHERE origin='D3' AND item='A1' AND as_of_s=0 AND run IN ('quiet','rush','group_rush')
            ORDER BY run
        """).fetchall()
        assert q == [
            ("group_rush", 68, 1072, 1320),
            ("quiet", 68, 0, 248),
            ("rush", 68, 832, 1080),
        ]
        # Ở phút 15 của rush, quán A trở về 248s (68s đi + 180s phục vụ)
        rush15 = con.execute(
            "SELECT walk_s, wait_at_store_s, total_s FROM student_options "
            "WHERE origin='D3' AND item='A1' AND run='rush' AND as_of_s=900"
        ).fetchone()
        assert rush15 == (68, 0, 248)
        export(con, out_path)

    payload = json.loads(out_path.read_text(encoding="utf-8"))
    assert set(payload.keys()) >= {"meta", "nodes", "paths", "stores", "menu", "runs", "conditions", "sold_out", "snapshots"}
    assert len(payload["stores"]) == 10
    assert len(payload["menu"]) == 40
    assert len(payload["nodes"]) == 23
    assert len(payload["paths"]) == 28
    assert len(payload["snapshots"]) == 240  # 6 runs * 4 timestamps * 10 stores
    # Đảm bảo có lat/lng và không rò rỉ đơn cá nhân
    assert all("lat" in n and "lng" in n for n in payload["nodes"])
    assert "orders" not in payload and "order_items" not in payload
    assert all("order_id" not in s for s in payload["snapshots"])
```

- [ ] **Step 2: Xác nhận test đỏ**

Run: `py -3 -m pytest tests/test_forecast.py -q`  
Expected: FAIL với `ModuleNotFoundError: No module named 'tools.export'`.

- [ ] **Step 3: Triển khai `tools/export.py` và chạy xuất `public/data/discovery.json`**

- `export(db: sqlite3.Connection, path: Path) -> None`: đọc trực tiếp các bảng chuẩn hóa với tên trường khớp SQLite (`nodes`: `node, label, kind, lat, lng`; `paths`: `node_a, node_b, meters`; `stores`: `store, name, lanes, opens_local, closes_local, handoff_s, store_type, node`; `menu`: `item, store, name, price_vnd, required_vnd, service_s, category`; `runs`: `run, seed, start_utc, config`; `conditions`: `run, store, is_open`; `sold_out`: `run, item`; `snapshots`: `run, store, as_of_s, pending_orders, pending_portions, queued_orders, active_stations, busy_stations, backlog_work_s, estimated_queue_s, service_factor` — chỉ lọc `WHERE order_id IS NULL`).
- Khối `if __name__ == "__main__"`: gọi `build(ROOT / "data/demo.sqlite3", seed=42)` rồi `export(con, ROOT / "public/data/discovery.json")`.
- Chạy `py -3 -m tools.export`.

- [ ] **Step 4: Xác nhận test xanh**

Run: `py -3 -m pytest tests/test_forecast.py -q`  
Expected: `2 passed`, file `public/data/discovery.json` tồn tại và nhỏ hơn 100 KB.

- [ ] **Step 5: Commit**

```powershell
git add tools/export.py public/data/discovery.json tests/test_forecast.py
git commit -m "feat: export normalized 10-store HUST discovery dataset"
```

---

### Task 3: Huấn luyện mô hình dự báo thời gian & xu hướng 10 phút tới (Python ML)

**Files:**
- Create: `tools/train_wait.py`, `public/data/wait.json`
- Test: `tests/test_train_wait.py`

**Interfaces:**
- Consumes: `data/training-orders.csv` (100.000 đơn, 90 ngày, 10 quán `A–J`, 40 món `A1–J4`, 72 cột).
- Produces:
  - `train_and_export(csv_path: Path, out_path: Path) -> dict` trong `tools/train_wait.py`.
  - `public/data/wait.json` có cấu trúc:
    ```json
    {
      "version": "v1-10stores",
      "source": "synthetic",
      "model": "<selected model name>",
      "final_handoff_s": 10,
      "slot_start": 28,
      "slot_count": 44,
      "slot_minutes": 15,
      "metrics": {
        "train_rows": 59983,
        "val_rows": 19992,
        "test_rows": 20025,
        "baseline_val_mae_s": 0.0,
        "selected_val_mae_s": 0.0,
        "test_mae_s": 0.0,
        "test_p90_s": 0.0,
        "test_within_180s_pct": 0.0,
        "single_portion_test_mae_s": 0.0
      },
      "ready_s": { "A1": [[/* 44 ints */], "...7 weekdays (0=Mon..6=Sun)..."] },
      "completed_s": { "A1": [[/* 44 ints */], "...7 weekdays..."] },
      "store_load_s": { "A": [[/* 44 ints */], "...7 weekdays..."] }
    }
    ```

- [ ] **Step 1: Viết kiểm thử đỏ trong `tests/test_train_wait.py`**

```python
import csv, json
from pathlib import Path
from tools.train_wait import load_dataset, train_and_export

CSV_PATH = Path("data/training-orders.csv")

def test_fixture_order_and_chronological_splits():
    rows = load_dataset(CSV_PATH)
    target = next(r for r in rows if r["order_id"] == "2026-09-22-A-0342")
    assert (target["target_ready_s"], target["target_completed_s"]) == (345, 355)
    by_split = {s: [r["ordered_at"] for r in rows if r["split"] == s] for s in ("train", "validation", "test")}
    assert (len(by_split["train"]), len(by_split["validation"]), len(by_split["test"])) == (59983, 19992, 20025)
    assert max(by_split["train"]) < min(by_split["validation"])
    assert max(by_split["validation"]) < min(by_split["test"])

def test_no_test_target_leakage_and_wait_json_contract(tmp_path: Path):
    # Tạo bản sao nhỏ hoặc thay đổi target của tập test để chứng minh mô hình không bị ảnh hưởng
    out1 = tmp_path / "wait1.json"
    out2 = tmp_path / "wait2.json"
    mutated = tmp_path / "mutated.csv"
    with CSV_PATH.open(encoding="utf-8-sig") as src, mutated.open("w", encoding="utf-8-sig", newline="") as dst:
        reader = csv.DictReader(src)
        writer = csv.DictWriter(dst, fieldnames=reader.fieldnames)
        writer.writeheader()
        for row in reader:
            if row["split"] == "test":
                row["target_completed_s"] = "9999"
                row["target_ready_s"] = "9989"
            writer.writerow(row)
    train_and_export(CSV_PATH, out1)
    train_and_export(mutated, out2)
    w1 = json.loads(out1.read_text(encoding="utf-8"))
    w2 = json.loads(out2.read_text(encoding="utf-8"))
    assert w1["ready_s"] == w2["ready_s"]
    assert w1["completed_s"] == w2["completed_s"]
    assert w1["store_load_s"] == w2["store_load_s"]
    assert len(w1["ready_s"]) == 40 and len(w1["completed_s"]) == 40 and len(w1["store_load_s"]) == 10
    assert len(w1["ready_s"]["A1"]) == 7 and len(w1["ready_s"]["A1"][0]) == 44
    assert w1["metrics"]["test_mae_s"] > 0 and 0 <= w1["metrics"]["test_within_180s_pct"] <= 100
```

- [ ] **Step 2: Xác nhận test đỏ**

Run: `py -3 -m pytest tests/test_train_wait.py -q`  
Expected: FAIL với `ModuleNotFoundError: No module named 'tools.train_wait'`.

- [ ] **Step 3: Triển khai `tools/train_wait.py` và chạy sinh `public/data/wait.json`**

- Chỉ sử dụng đầu vào biết lúc đặt: mã quán (one-hot 10 quán), `weekday`, `minute_of_day`, `is_weekend`, `slot_15min`, và 40 cột `qty_A1..qty_J4`. Tuyệt đối không đưa các cột snapshot tải bếp (`pending_*`, `estimated_*`, `service_factor`, `orders_last_*`) hay timestamp/ID vào ma trận đặc trưng.
- Mốc so sánh: trung vị theo `(store, slot_15min)` trên tập `train` (lùi về trung vị theo `store`).
- Ứng viên học máy: `sklearn.tree.DecisionTreeRegressor` với `max_depth ∈ (6, 10, 14)`, `min_samples_leaf=20`, `random_state=42`. Chọn mô hình có MAE thấp nhất trên `validation` cho `target_completed_s` và huấn luyện tương ứng cho `target_ready_s` (đảm bảo `completed_s[i] >= ready_s[i]`).
- Xuất bảng tra cho 40 món một suất (`qty_<item>=1`, các `qty_*` khác = `0`) tại tâm mỗi ô 15 phút (`minute_of_day = slot * 15 + 7`, `slot = 28..71`, `weekday = 0..6`), và `store_load_s[store]` = trung bình dự báo `completed_s` trên 4 món của quán tại từng `(weekday, slot)` để tính xu hướng 10 phút tới.
- Ghi chỉ số đánh giá (MAE, P90, tỷ lệ trong ±180 s trên toàn tập test và riêng nhóm `portions == 1`) vào `metrics`.
- Chạy `py -3 -m tools.train_wait`.

- [ ] **Step 4: Xác nhận test xanh**

Run: `py -3 -m pytest tests/test_train_wait.py -q`  
Expected: `2 passed`, file `public/data/wait.json` tồn tại và nhỏ hơn 300 KB.

- [ ] **Step 5: Commit**

```powershell
git add tools/train_wait.py public/data/wait.json tests/test_train_wait.py
git commit -m "feat: train dual-target walk-in and pre-order wait model from 100k order history"
```

---

### Task 4: Thiết lập Frontend, engine dự báo 2 chế độ + xu hướng 10 phút & bộ lọc xếp hạng

**Files:**
- Create: `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `vitest.config.ts`, `src/discovery/types.ts`, `src/discovery/predict.ts`, `src/discovery/rank.ts`, `src/map/route.ts`
- Test: `src/discovery/predict.test.ts`, `src/discovery/rank.test.ts`, `src/map/route.test.ts`

*(Lưu ý: đưa `src/map/route.ts` vào đây cùng `rank.ts` vì `rank()` dùng Dijkstra trên `discovery.paths` để tính `walkSec` từ mọi điểm xuất phát mà không trùng lặp công thức.)*

**Interfaces:**
- Consumes: `public/data/discovery.json`, `public/data/wait.json`.
- Produces:
  - `src/map/route.ts`:
    - `route(paths: PathEdge[], from: string, to: string): Walk | null` với `Walk = { nodes: string[]; meters: number; walkSec: number }` (`walkSec = Math.round(meters / 1.2)`).
    - `nearestOrigin(nodes: CampusNode[], lat: number, lng: number, maxMeters?: number): string | null` (mặc định `maxMeters = 1500`).
  - `src/discovery/predict.ts`:
    - `predictLiveTiming(waitTable: WaitTable, now: Date, walkSec: number, item: string, baseServiceSec: number): DualTiming | null` (trả `null` nếu ngoài `07:00–18:00` giờ VN; nội suy tuyến tính giữa 2 ô 15 phút kề nhau; tra `completed_s` tại `now + walkSec` cho `walkIn` và `ready_s` tại `now` cho `preOrder`).
    - `predictDemoTiming(snapshot: StoreSnapshot, walkSec: number, baseServiceSec: number, asOfUtcSec: number): DualTiming` (tính đồng thời `walkIn` và `preOrder` từ `estimated_queue_s` & `service_factor`).
    - `predictTrend10m(waitTable: WaitTable, store: string, now: Date): Trend10m` trả `{ direction: 'rising' | 'easing' | 'steady' | 'closed'; deltaSec: number; label: string }` (ngưỡng `±30s` giữa `now` và `now + 10 phút`).
  - `src/discovery/rank.ts`:
    - `rank(data: DiscoveryDataset, waitTable: WaitTable, filter: Filter): RankResult` trả `{ hits: StoreHit[]; unavailable: UnavailableStore[]; emptyReasons: EmptyReason[] }`.
    - `Filter` gồm: `mode: 'live' | 'demo'`, `run: string`, `asOfSec: number`, `now: Date`, `origin: string`, `query: string`, `maxVnd: number | null`, `category: string | null`, `maxDistanceM: number | null`, `maxWaitSec: number | null` (lọc theo thời gian chờ tại quầy của chế độ đang chọn), `orderMode: 'walk_in' | 'pre_order'`, `sortBy: 'fastest' | 'cheapest' | 'nearest'`.

- [ ] **Step 1: Khởi tạo dự án Node/Vite/TS/Tailwind v4/Vitest**

```powershell
npm.cmd init -y
npm.cmd install react react-dom leaflet
npm.cmd install -D vite @vitejs/plugin-react typescript @types/react @types/react-dom @types/leaflet vitest @playwright/test tailwindcss @tailwindcss/vite
```

Cấu hình `tsconfig.json` (`strict: true`, `jsx: "react-jsx"`), `vite.config.ts` (plugin `react()` và `tailwindcss()`), `vitest.config.ts` (`include: ['src/**/*.test.ts']`), và các script trong `package.json`:
- `"dev": "vite"`
- `"data": "py -3 -m tools.export"`
- `"train": "py -3 -m tools.train_wait"`
- `"test": "vitest run"`
- `"test:e2e": "playwright test"`
- `"build": "npm run data && tsc --noEmit && vite build"` *(chạy qua `cmd.exe` của npm nên `&&` hoạt động chuẩn trên Windows khi gọi `npm.cmd run build`)*.

- [ ] **Step 2: Viết các unit test đỏ (`route.test.ts`, `predict.test.ts`, `rank.test.ts`)**

- `src/map/route.test.ts`:
  ```ts
  expect(route(data.paths, 'D3', 'A')).toEqual({ nodes: ['D3', 'J_D3_TDN', 'A'], meters: 82, walkSec: 68 })
  expect(route(data.paths, 'D3', 'B')?.meters).toBe(237)
  expect(route(data.paths, 'D3', 'F')?.meters).toBe(313)
  expect(route([], 'D3', 'A')).toBeNull()
  expect(nearestOrigin(data.nodes, 21.00478, 105.84502)).toBe('D3')
  expect(nearestOrigin(data.nodes, 21.05, 105.90)).toBeNull() // ngoài 1.500 m
  ```
- `src/discovery/predict.test.ts`:
  ```ts
  // Demo quiet D3 -> A1 (walk=68, service=180, queue=0)
  expect(quietTiming.walkIn.totalSec).toBe(248)
  expect(quietTiming.preOrder.totalSec).toBe(180)
  expect(quietTiming.preOrder.leaveInSec).toBe(102)
  // Demo rush D3 -> A1 (queue=900)
  expect(rushTiming.walkIn.waitAtStoreSec).toBe(832)
  expect(rushTiming.walkIn.totalSec).toBe(1080)
  expect(rushTiming.preOrder.leaveInSec).toBe(1002)
  expect(rushTiming.preOrder.waitIfLeaveOnTimeSec).toBe(0)
  // Live ML: chuyển ô 15 phút khi đi bộ (10:57 + 4 phút = 11:01), không cộng chờ 2 lần
  // Ngoài giờ 07:00-18:00 (22:00 VN) trả null
  expect(predictLiveTiming(waitTable, new Date('2026-12-21T15:00:00Z'), 68, 'A1', 180)).toBeNull()
  // Xu hướng 10 phút tới: kiểm tra rising / easing / steady trên bảng synthetic rõ ràng
  ```
- `src/discovery/rank.test.ts`:
  ```ts
  // Tìm "com ga" và "CƠM GÀ" cho cùng kết quả
  expect(ids('quiet', 35000, 'walk_in')).toEqual(['A', 'F', 'B'])
  expect(ids('rush', 35000, 'walk_in')).toEqual(['F', 'B', 'A'])
  expect(ids('quiet', 30000, 'walk_in')).toEqual(['F']) // A1 (28k+5k=33k) bị loại do phụ phí bắt buộc
  expect(ids('quiet', 28000, 'walk_in')).toEqual([])
  expect(ids('sold', 35000, 'walk_in')).toEqual(['F', 'B'])
  expect(resultSold.unavailable.find(u => u.store === 'A')?.reason).toBe('sold_out')
  expect(resultClosed.unavailable.find(u => u.store === 'A')?.reason).toBe('closed')
  // Live mode tại 11:30 VN trả về đủ 10 quán đang mở với cả walkIn, preOrder và trend10m
  expect(liveAll.hits).toHaveLength(10)
  ```

- [ ] **Step 3: Xác nhận test đỏ**

Run: `npx.cmd vitest run`  
Expected: FAIL vì chưa có `route.ts`, `predict.ts`, `rank.ts`.

- [ ] **Step 4: Triển khai `types.ts`, `route.ts`, `predict.ts` và `rank.ts`**

- `route.ts`: Dijkstra vô hướng trên `paths`, trả `null` nếu không có đường; `nearestOrigin` dùng công thức Haversine lọc trên các nút `kind === 'CLASSROOM' || kind === 'GATE'`.
- `predict.ts`: Chuẩn hóa giờ địa phương Việt Nam (`UTC+7`, dùng phép tính UTC cố định `+7 * 3600` để không phụ thuộc múi giờ máy chạy test); nội suy tuyến tính trên `waitTable.ready_s`, `waitTable.completed_s`, `waitTable.store_load_s`; trả rõ cả `walkIn` và `preOrder` (kèm `savedTotalSec`, `savedWaitSec`, `leaveInSec`, `readyAtUtcSec`).
- `rank.ts`: Chuẩn hóa tiếng Việt (`normalize('NFD')`, bỏ dấu thanh, chuyển `đ/Đ` → `d`, chữ thường); đánh giá từng quán (phân biệt `closed`, `sold_out`, `no_route`, `over_budget`, `too_far`, `too_long`); chọn món khớp tốt nhất mỗi quán theo `orderMode` (`walk_in` hoặc `pre_order`) và `sortBy`; sinh `emptyReasons` rõ ràng (kể cả giải thích phụ phí bắt buộc khi `price_vnd <= maxVnd < price_vnd + required_vnd`).

- [ ] **Step 5: Xác nhận test xanh**

Run: `npx.cmd vitest run`  
Expected: PASS toàn bộ `route.test.ts`, `predict.test.ts`, `rank.test.ts`.

- [ ] **Step 6: Commit**

```powershell
git add package.json package-lock.json vite.config.ts tsconfig.json vitest.config.ts src/discovery/types.ts src/discovery/predict.ts src/discovery/rank.ts src/map/route.ts src/discovery/predict.test.ts src/discovery/rank.test.ts src/map/route.test.ts
git commit -m "feat: implement dual walk-in/pre-order prediction, 10m trend, routing, and store ranking"
```

---

### Task 5: Giao diện tìm quán cho sinh viên (So sánh Đặt trước vs Đến quán & Xu hướng 10 phút)

**Files:**
- Create: `index.html`, `src/main.tsx`, `src/styles.css`, `src/discovery/Explore.tsx`, `src/discovery/StoreDetails.tsx`, `playwright.config.ts`
- Test: `tests/explore.spec.ts`

**Interfaces:**
- Consumes: `rank`, `Filter`, `StoreHit`, `UnavailableStore`, `DiscoveryDataset`, `WaitTable` từ Task 4.
- Produces:
  - `Explore()` giữ trạng thái `Filter` duy nhất (mặc định chế độ **Hiện tại**, có bộ chuyển kịch bản demo gọn).
  - `StoreDetails({ hit, store, menu, mode, onBack, onShowRoute })` hiển thị thực đơn đầy đủ (giá gốc + phụ phí), giờ mở cửa, bảng đối chiếu chi tiết **Đặt trước** vs **Đến quán mới gọi**, xu hướng 10 phút tới và nút **"Xem đường đi"**.

- [ ] **Step 1: Cài Chromium cho Playwright và cấu hình `playwright.config.ts`**

Run: `npx.cmd playwright install chromium`  
Tạo `playwright.config.ts` với `testDir: './tests'`, `testMatch: /.*\.spec\.ts/`, `use: { baseURL: 'http://127.0.0.1:4173' }`, và `webServer: { command: 'npm.cmd run dev -- --host 127.0.0.1 --port 4173', url: 'http://127.0.0.1:4173', reuseExistingServer: true }`.

- [ ] **Step 2: Viết kiểm thử E2E đỏ trong `tests/explore.spec.ts`**

Kiểm tra trên màn hình `360 × 800`:
- Hiển thị nhãn dữ liệu giả lập + 10 quán ăn ở chế độ mặc định (hoặc chuyển sang ca `quiet` 11:30 nếu chạy test ngoài 07:00–18:00).
- Chuyển ca `quiet` (11:30), tìm `"com ga"`, ngân sách `35.000`: kết quả đầu là `Cơm Sân Trường`, thẻ hiển thị cả 2 mốc **Đặt trước** và **Đến quán mới gọi** cùng nhãn **10 phút tới**.
- Đổi sang ca `rush` (11:30): `Cơm Nhà Bếp Nhỏ` vượt lên #1 (xếp trên `Bếp Góc Phố` và `Cơm Sân Trường`), `Cơm Sân Trường` hiện thời gian chờ và gợi ý giờ xuất phát nếu đặt trước.
- Giảm ngân sách xuống `30.000`: còn `Cơm Nhà Bếp Nhỏ` (`29.000`), và hiển thị lý do loại `Cơm Sân Trường` do phụ phí bắt buộc `5.000`.
- Mở chi tiết quán rồi bấm quay lại: ô tìm kiếm vẫn giữ `'com ga'` và điểm đi vẫn là `D3`.

- [ ] **Step 3: Xác nhận test đỏ**

Run: `npx.cmd playwright test tests/explore.spec.ts`  
Expected: FAIL vì chưa có giao diện ứng dụng.

- [ ] **Step 4: Triển khai `index.html`, `src/main.tsx`, `src/styles.css`, `Explore.tsx`, `StoreDetails.tsx`**

- `src/styles.css`: dùng `@import "tailwindcss";` (Tailwind v4) và import `leaflet/dist/leaflet.css`.
- `Explore.tsx`:
  - Tải song song `/data/discovery.json` và `/data/wait.json`.
  - Hiển thị rõ biểu ngữ *"Dữ liệu quán & dự báo là giả lập · Bản đồ nền OpenStreetMap"*.
  - Bộ lọc gọn dùng tốt từ `360 px`: chọn điểm đi (`D3`, `Thư viện TQB`, `C1`, `B1`, `Cổng Parabol`), ô tìm món/quán, ngân sách, loại món, chọn ưu tiên xếp hạng (**Đến quán mới gọi** vs **Đặt trước**), sắp xếp (Nhanh nhất / Rẻ nhất / Gần nhất), và ngăn chọn kịch bản Demo (`Hiện tại` | `quiet` | `rush` | `group_rush` | `sold` | `closed` | `lunch` + mốc `11:30`..`11:45`).
  - Nếu đang ở chế độ `Hiện tại` ngoài khung `07:00–18:00`, hiện thông báo rõ giờ mở cửa kèm nút 1 bấm *"Xem thử ca trưa 11:30"*.
  - Mỗi thẻ quán hiển thị song song 2 khối rõ ràng:
    1. **Đặt trước ngay**: giờ nhận món, giờ nên xuất phát (ví dụ *"Xuất phát ngay"* hoặc *"Xuất phát sau 16 phút"*), thời gian chờ tại quầy.
    2. **Đến quán mới gọi**: đi bộ + chờ + phục vụ và giờ nhận món.
    3. Huy hiệu **Xu hướng 10 phút tới** (`Đông hơn` / `Ổn định` / `Vắng hơn`) và lý do gợi ý (ví dụ *"Đi xa hơn 3 phút, có món sớm hơn 11 phút"*).
  - Khu vực cuối danh sách phân biệt rõ quán **hết món** với quán **tạm đóng**; khi kết quả rỗng hiện lý do và nút nới bộ lọc thủ công (không tự ý xóa bộ lọc).

- [ ] **Step 5: Xác nhận test xanh**

Run: `npx.cmd playwright test tests/explore.spec.ts`  
Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add index.html src/main.tsx src/styles.css src/discovery/Explore.tsx src/discovery/StoreDetails.tsx playwright.config.ts tests/explore.spec.ts
git commit -m "feat: build student discovery UI comparing pre-order vs walk-in and 10m trend"
```

---

### Task 6: Bản đồ OpenStreetMap thực tế, GPS tùy chọn & kiểm tra kịp giờ về lớp

**Files:**
- Create: `src/discovery/deadline.ts`, `src/map/MapView.tsx`
- Modify: `src/discovery/Explore.tsx`, `src/discovery/StoreDetails.tsx`
- Test: `src/discovery/deadline.test.ts` (Vitest), `tests/map.spec.ts` (Playwright)

**Interfaces:**
- Consumes: `route`, `nearestOrigin` (Task 4), `DiscoveryDataset`, `RankResult` (Task 4–5).
- Produces:
  - `src/discovery/deadline.ts`:
    - `roundTripSec(totalSec: number, eatSec: number, back: Walk | null, bufferSec: number): number | null`
    - `evaluateDeadline(timing: DualTiming, availableSec: number, eatSec: number, back: Walk | null, bufferSec: number): DeadlineResult` trả riêng trạng thái kịp/trễ (`slackSec`, `onTime`) cho cả `walkIn` và `preOrder`.
  - `src/map/MapView.tsx`: Component Leaflet dùng tile OpenStreetMap thực tế (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, attribution `© OpenStreetMap contributors`), hiển thị đủ 10 ghim quán theo tọa độ WGS84 (màu + chữ trạng thái tải bếp: xanh/vàng/đỏ/xám khi đóng), vẽ tuyến polyline đi bộ theo nút đường từ `origin` đến quán đang chọn, bấm ghim mở chi tiết quán, giữ nguyên bộ lọc khi chuyển Danh sách ↔ Bản đồ.

- [ ] **Step 1: Viết kiểm thử đỏ (Vitest `deadline.test.ts` + Playwright `tests/map.spec.ts`)**

- `src/discovery/deadline.test.ts`:
  ```ts
  const backA = { nodes: ['A', 'J_D3_TDN', 'D3'], meters: 82, walkSec: 68 }
  const backB = { nodes: ['B', 'J_TDN_MID', 'J_D3_TDN', 'D3'], meters: 237, walkSec: 198 }
  expect(roundTripSec(248, 600, backA, 120)).toBe(1036) // A quiet walk-in: 17.3 phút (kịp 20p)
  expect(roundTripSec(438, 600, backB, 120)).toBe(1356) // B quiet walk-in: 22.6 phút (trễ 20p)
  expect(roundTripSec(240, 600, backB, 120)).toBe(1158) // B quiet pre-order: 19.3 phút (kịp 20p!)
  expect(roundTripSec(438, 600, null, 120)).toBeNull()
  ```
- `tests/map.spec.ts`:
  - Giả lập từ chối quyền GPS (`context.clearPermissions()`), bấm nút định vị → báo lỗi rõ ràng và vẫn chọn tay được `D3`.
  - Chặn request tile ảnh OSM bằng ảnh 1×1 PNG giả lập trong Playwright test (để test chạy nhanh & không phụ thuộc mạng ngoài, đồng thời vẫn xác nhận URL tile là `tile.openstreetmap.org` và dòng ghi công `OpenStreetMap` hiển thị!).
  - Tìm `"com ga"` ở ca `quiet`, chuyển sang chế độ **Bản đồ**, xác nhận hiển thị đủ 10 ghim quán và ô tìm kiếm vẫn giữ `'com ga'`.
  - Bấm **"Xem đường đi"** của `Cơm Sân Trường` → thấy tuyến đường polyline và khoảng cách `82 m`.
  - Nhập còn `20 phút` tới tiết sau tại `D3` (ăn 10 phút, dự phòng 2 phút): xác nhận `A` kịp ở cả 2 chế độ, còn `B` trễ nếu đến quán mới gọi nhưng **kịp nếu đặt trước**.

- [ ] **Step 2: Xác nhận test đỏ**

Run: `npx.cmd vitest run src/discovery/deadline.test.ts` và `npx.cmd playwright test tests/map.spec.ts`  
Expected: FAIL vì chưa có `deadline.ts` và `MapView.tsx`.

- [ ] **Step 3: Triển khai `src/discovery/deadline.ts`, `src/map/MapView.tsx` và tích hợp vào `Explore.tsx` / `StoreDetails.tsx`**

- `MapView.tsx`: khởi tạo Leaflet (`L.map`), layer `L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors', maxZoom: 19 })`, marker tương tác (có `aria-label` và hỗ trợ bàn phím), vẽ `L.polyline` theo tọa độ `[lat, lng]` của `Walk.nodes`, tự `fitBounds` gọn quanh tuyến khi chọn quán. Gắn nhãn cố định *"Bản đồ OpenStreetMap · 10 quán giả lập"*.
- `Explore.tsx`: thêm nút chuyển **Danh sách ↔ Bản đồ**, nút **"Dùng GPS"** (chỉ gọi khi bấm, có thông báo ngoài vùng HUST hoặc bị từ chối), và bộ nhập **"Tiết học tiếp theo"** (giảng đường về + số phút còn lại + thời gian ăn + dự phòng).
- `StoreDetails.tsx`: hiển thị đánh giá kịp/trễ giờ về lớp cho cả **Đặt trước** và **Đến quán mới gọi**, cùng nút **"Xem đường đi"** chuyển thẳng sang bản đồ và tô sáng tuyến.

- [ ] **Step 4: Xác nhận test xanh**

Run: `npx.cmd vitest run` và `npx.cmd playwright test tests/map.spec.ts`  
Expected: PASS toàn bộ unit test và `map.spec.ts`.

- [ ] **Step 5: Commit**

```powershell
git add src/discovery/deadline.ts src/discovery/deadline.test.ts src/map/MapView.tsx src/discovery/Explore.tsx src/discovery/StoreDetails.tsx tests/map.spec.ts
git commit -m "feat: add OpenStreetMap Leaflet view, GPS fallback, and dual-mode class deadline"
```

---

### Task 7: Kiểm thử xuyên suốt V1, hướng dẫn chạy lại & nghiệm thu

**Files:**
- Create: `README.md`, `docs/acceptance/student-v1.md`
- Test: `tests/student-v1.spec.ts`

**Interfaces:**
- Consumes: Toàn bộ hệ thống T1–T6.
- Produces: Bản build tĩnh `dist/`, tài liệu `README.md` (lệnh tái tạo dữ liệu, huấn luyện, chạy dev, test và build trên Windows PowerShell), báo cáo nghiệm thu `docs/acceptance/student-v1.md`.

- [ ] **Step 1: Viết kiểm thử xuyên suốt `tests/student-v1.spec.ts`**

Kiểm tra luồng sinh viên trọn vẹn trên cả `360 × 800` và `1280 × 800`:
- `sameSearchDifferentCrowd`: từ `D3`, tìm `"com ga"`, ngân sách `35.000`, đổi lần lượt `quiet (11:30)` → `rush (11:30)` → `rush (11:45)` → thứ tự quán #1 là `['A', 'F', 'A']`.
- `walkInVsPreOrderAndTrend`: kiểm tra cả hai case **Đặt trước** và **Đến quán mới gọi** cùng nhãn **xu hướng 10 phút tới** hiển thị đồng bộ trên thẻ và chi tiết quán.
- `availabilityAndMap`: kiểm tra `sold` (phân biệt `A1` hết món với quán `A` mở) vs `closed` (quán `A` đóng, ghim xám trên bản đồ OSM), bấm **"Xem đường đi"** và xác nhận bản đồ vẽ tuyến không mất bộ lọc.
- `liveModeCurrentClock`: mở trang mặc định (không cần đăng nhập), xác nhận hoạt động sạch không lỗi console.

- [ ] **Step 2: Xác nhận test & viết `README.md`, `docs/acceptance/student-v1.md`**

Chạy thử `npx.cmd playwright test tests/student-v1.spec.ts` để ghi nhận kết quả hoặc sửa lỗi tích hợp nếu phát sinh. Viết `README.md` (cách cài đặt, `npm.cmd run data`, `npm.cmd run train`, `npm.cmd run dev`, `npm.cmd run build`, các lệnh test, lưu ý về dữ liệu giả lập & ghi công OSM) và điền kết quả kiểm chứng thực tế vào `docs/acceptance/student-v1.md`.

- [ ] **Step 3: Chạy toàn bộ bộ kiểm thử & build xác nhận xanh**

```powershell
py -3 -m pytest tests/test_simulate.py tests/test_forecast.py tests/test_train_wait.py -q
npx.cmd vitest run
npx.cmd playwright test
npm.cmd run build
```

*(Ghi chú: `tests/test_student_context.py` dựng lại 100.000 đơn lịch sử nên chạy riêng khi cần xác minh pipeline lịch sử: `py -3 -m unittest tests.test_student_context -v`.)*

Expected: Toàn bộ pytest (nhanh), Vitest, Playwright đều PASS và `dist/` build thành công không lỗi TypeScript.

- [ ] **Step 4: Commit**

```powershell
git add README.md docs/acceptance/student-v1.md tests/student-v1.spec.ts
git commit -m "test: verify end-to-end 10-store OSM student discovery V1"
```

---

## Phiếu chốt chức năng V1

| Thử trên cùng một thiết bị (`360 px` & Laptop) | Quan sát mong đợi | Giữ / Sửa / Bỏ |
|---|---|---|
| Mở app mặc định (không đăng nhập) | Hiện 10 quán giả lập trên nền bản đồ OpenStreetMap HUST, dự báo tại giờ hiện tại (hoặc gợi ý chuyển ca trưa nếu ngoài 07:00–18:00) | — |
| `D3`, `35.000đ`, `"com ga"`, `11:30` | `quiet` chọn `A`, `rush` chọn `F` (trên `B` và `A`), `rush 11:45` chọn lại `A` | — |
| So sánh Đặt trước vs Đến quán mới gọi | `quiet`: Đặt trước rút ngắn tổng thời gian; `rush`: Đặt trước gợi ý giờ xuất phát để chờ 0 phút tại quầy | — |
| Xu hướng 10 phút tới | Hiện rõ quán sắp đông hơn / ổn định / vắng hơn trong 10 phút tới | — |
| So sánh `A` trong `rush` và `group_rush` | Cùng 10 đơn, giờ nhận món đổi từ `11:48` thành `11:52` | — |
| Giảm ngân sách xuống `30.000đ` rồi `28.000đ` | `30.000đ` còn `F1` (`29k`) và giải thích phụ phí `5k` của `A1`; `28.000đ` rỗng và cho nới thủ công | — |
| `sold` rồi `closed` tại quán `A` | Phân biệt rõ `A1` hết món (quán vẫn mở) với quán `A` tạm đóng (ghim xám) | — |
| Từ chối GPS, chọn `D3`, đổi Danh sách ↔ Bản đồ OSM | Giữ nguyên bộ lọc, vẽ tuyến theo đường phố HUST, ghi công OpenStreetMap | — |
| Còn `20 phút` về `D3` (ăn 10p + dự phòng 2p) | `quiet`: `A` kịp cả 2 chế độ; `B` trễ nếu đến quán mới gọi nhưng kịp nếu đặt trước; `rush`: `A` trễ | — |
