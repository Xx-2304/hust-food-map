# HUST Food Map V1 · Thiết kế & Kiến trúc (10 quán · OpenStreetMap · 2 chế độ dự báo)

**Quyết định phạm vi** — V1 tập trung vào trải nghiệm sinh viên tại Đại học Bách khoa Hà Nội (HUST) trên nền **bản đồ OpenStreetMap thực tế** với **10 quán giả lập (`A–J`, 40 món)**. Khi mở ứng dụng, sinh viên xem dự báo tại **thời điểm hiện tại** cho từng quán theo **2 trường hợp song song**: **(1) Đặt trước ngay lúc này rồi đi bộ sang lấy** và **(2) Không đặt trước, đến quán mới gọi món**, kèm **ước tính xu hướng 10 phút tới** (đông hơn / ổn định / vắng hơn) và tuyến đi bộ chi tiết. [Đặc tả dài hạn](HUST_Food_Map_SPEC.md) lưu lộ trình mở rộng (giỏ hàng, thanh toán, QR, bảng người bán).

---

## 1. Câu hỏi của sinh viên & Phạm vi V1

> “Đang ở D3, có 35.000 đồng và còn 20–25 phút trước tiết sau, nên ăn cơm gà ở đâu, đặt trước hay tới nơi mới gọi, và 10 phút nữa quán sẽ đông hơn hay vắng đi?”

Mở web → chọn điểm xuất phát (hoặc bật GPS) → nhập món, ngân sách, khoảng cách/thời gian tối đa → xem ngay 10 quán trên **danh sách** hoặc **bản đồ OpenStreetMap** → so sánh trực tiếp **Đặt trước** vs **Đến quán mới gọi** + **xu hướng 10 phút tới** → mở chi tiết thực đơn, giờ bán, kiểm tra kịp giờ về lớp → **Xem đường đi**. Truy cập ngay, không cần tài khoản.

| Phạm vi | Nội dung V1 |
|---|---|
| **Bản đồ & Định tuyến (F01)** | Leaflet dùng tile **OpenStreetMap thực tế** (`© OpenStreetMap contributors`) quanh HUST; 10 quán giả lập đặt trên mạng đường đi bộ quanh Đại Cồ Việt – Trần Đại Nghĩa – Tạ Quang Bửu – Lê Thanh Nghị – Giải Phóng; GPS theo yêu cầu (có giới hạn bán kính HUST) và chọn tay 5 điểm chuẩn; danh sách ↔ bản đồ giữ nguyên bộ lọc |
| **Tìm kiếm & Xếp hạng (F02)** | Tìm tên món/quán có hoặc không dấu (`com ga` ↔ `Cơm gà`), lọc giá trọn gói (gồm phụ phí bắt buộc), loại món, khoảng cách, thời gian chờ tối đa, đang mở/còn món; phân biệt quán tạm đóng vs hết món; xếp theo nhanh nhất (chọn ưu tiên theo Đặt trước hoặc Đến quán), giá thấp nhất, hoặc gần nhất |
| **Dự báo 2 chế độ & Xu hướng 10 phút (F03)** | Dự báo tại **thời điểm hiện tại** cho cả 2 case: **Đặt trước** (thời gian bếp sẵn sàng, giờ nên xuất phát, thời gian chờ tại quầy, tổng thời gian nhận món) và **Đến quán mới gọi** (đi bộ + chờ tại quầy sau khi trừ thời gian đi + phục vụ). Kèm **xu hướng 10 phút tới** (Đông hơn / Ổn định / Vắng hơn) và kiểm tra kịp giờ quay lại lớp |
| **Chế độ kiểm thử kịch bản demo** | Thanh chọn kịch bản gọn (`quiet`, `rush`, `group_rush`, `sold`, `closed`, `lunch` tại 11:30–11:45) để minh họa và kiểm thử hồi quy xác định; mặc định dùng đồng hồ hiện tại (giờ Việt Nam) với mô hình học từ 100.000 đơn |
| **Để giai đoạn sau (V2+)** | F04–F05: giỏ hàng, gửi đơn đặt trước thật, mã QR, thanh toán, đăng nhập, bảng quản lý bếp/người bán, WebSocket thời gian thực |

---

## 2. Kiến trúc hệ thống (Static Data Pipeline + React/Leaflet)

```text
data/catalog.json (10 quán, 40 món, 23 nút HUST WGS84, 28 cạnh đường đi bộ, 6 ca demo)
       │
       ▼  tools/simulate.py + tools/schema.sql + tools/student_context.py
data/demo.sqlite3 (SQLite v4: orders, order_items, order_service, store_snapshots, student_options)
       │
       ▼  tools/export.py (npm.cmd run data)
public/data/discovery.json  (~35 KB: nodes, paths, stores, menu, runs, conditions, sold_out, snapshots)

data/training-orders.csv (100.000 đơn, 90 ngày, 10 quán, 40 món — sinh bởi tools/build_order_history.py)
       │
       ▼  tools/train_wait.py (npm.cmd run train · scikit-learn DecisionTreeRegressor vs median baseline)
public/data/wait.json       (~110 KB: bảng tra ready_s, completed_s cho 40 món & store_load_s cho 10 quán × 7 thứ × 44 ô 15 phút)

       │
       ▼  React + TypeScript + Tailwind v4 + Leaflet (OSM tiles)
Trình duyệt sinh viên:
  - Dijkstra trên `paths` (src/map/route.ts) → tuyến đi bộ theo đường thực tế + khoảng cách mét + giây đi bộ
  - Engine dự báo 2 chế độ + xu hướng 10 phút (src/discovery/predict.ts)
  - Bộ lọc & xếp hạng phân biệt đóng/hết món (src/discovery/rank.ts)
  - Kiểm tra kịp giờ về lớp cho cả Đặt trước & Đến quán (src/discovery/deadline.ts)
```

**Vì sao xuất JSON chuẩn hóa (`discovery.json` + `wait.json`):**
- Không cần máy chủ backend khi chạy demo hay chia sẻ bản tĩnh; toàn bộ dữ liệu kiểm chứng được bằng SQL và pytest.
- `discovery.json` xuất các bảng chuẩn hóa (240 ảnh chụp công khai `store_snapshots` thay vì lặp 4.800 dòng `student_options`), giúp dung lượng chỉ ~35 KB và cho phép tính tuyến đi bộ bằng Dijkstra từ **bất kỳ điểm nào** trên mạng lưới HUST.
- Không chứa lịch sử đơn cá nhân hay sự kiện tương lai trong dữ liệu web.
- Tách `npm.cmd run data` (xuất nhanh `discovery.json` < 1 giây) khỏi `npm.cmd run train` (huấn luyện ML trên 100.000 đơn ~5 giây) để `npm.cmd run build` luôn nhanh.

---

## 3. Bản đồ OpenStreetMap thực tế & 10 quán giả lập quanh HUST

Nền bản đồ hiển thị bằng Leaflet sử dụng OpenStreetMap tile (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, ghi công `© OpenStreetMap contributors`, tâm `[21.0049, 105.8448]`, mức thu phóng mặc định `16`). Mọi tọa độ mốc giảng đường và đường phố được đối chiếu theo OpenStreetMap khu vực Hai Bà Trưng – Bách khoa; **vị trí và thông tin 10 quán ăn là giả lập**, luôn gắn nhãn minh bạch trên giao diện.

### 3.1. Năm điểm xuất phát / giảng đường chuẩn (`CLASSROOM`, `GATE`)

| Mã nút | Nhãn hiển thị | Loại | Vĩ độ (`lat`) | Kinh độ (`lng`) |
|---|---|---|---:|---:|
| `D3` | Giảng đường D3 | `CLASSROOM` | `21.004773` | `105.845011` |
| `LIBRARY` | Thư viện Tạ Quang Bửu | `CLASSROOM` | `21.004437` | `105.844135` |
| `C1` | Tòa nhà C1 – Đại Cồ Việt | `CLASSROOM` | `21.007050` | `105.843141` |
| `B1` | Nhà B1 – KTX Bách Khoa | `CLASSROOM` | `21.004496` | `105.846619` |
| `GATE` | Cổng Parabol – Giải Phóng | `GATE` | `21.005050` | `105.841450` |

### 3.2. Tám nút giao đường đi bộ (`JUNCTION`)

| Mã nút | Nhãn nút giao | `lat` | `lng` |
|---|---|---:|---:|
| `J_D3_TDN` | Cổng phụ D3 – Trần Đại Nghĩa | `21.004800` | `105.845350` |
| `J_TDN_MID` | Trần Đại Nghĩa – C10 | `21.005850` | `105.844800` |
| `J_TDN_NORTH` | Trần Đại Nghĩa – Đại Cồ Việt | `21.007350` | `105.844150` |
| `J_TDN_SOUTH` | Trần Đại Nghĩa – Lê Thanh Nghị | `21.002850` | `105.845250` |
| `J_TQB_B1` | Tạ Quang Bửu – B1 | `21.004650` | `105.847050` |
| `J_TQB_NORTH` | Tạ Quang Bửu – Ngõ 30 | `21.006300` | `105.846900` |
| `J_TQB_SOUTH` | Tạ Quang Bửu – Lê Thanh Nghị | `21.002950` | `105.846650` |
| `J_CAMPUS_WEST` | Quảng trường C2 – Lối Giải Phóng | `21.004900` | `105.842750` |

### 3.3. Mười quán ăn giả lập (`A–J`, giờ mở cửa `07:00–18:00`)

| Mã quán | Mã nút | Tên quán | Loại hình | Vị trí bếp (`lanes`) | Giao món (`handoff_s`) | Khu vực giả lập trên OSM | `lat` | `lng` | Quãng từ D3 |
|---|---|---|---|---:|---:|---|---:|---:|---:|
| `A` | `A` | Cơm Sân Trường | Căng tin | 2 | 30 | Cạnh D3-5 – Trần Đại Nghĩa | `21.004380` | `105.845420` | 82 m (68 s) |
| `B` | `B` | Bếp Góc Phố | Quán ăn | 2 | 30 | Phố Trần Đại Nghĩa đoạn giữa | `21.006450` | `105.844550` | 237 m (198 s) |
| `C` | `C` | Quầy Bánh Mì | Quầy ăn nhanh | 1 | 15 | Ngã ba Trần Đại Nghĩa – Ngõ 40 | `21.003500` | `105.845200` | 182 m (152 s) |
| `D` | `D` | Trà Sân Gạch | Quầy đồ uống | 1 | 15 | Lối đi D3 – Thư viện TQB | `21.004950` | `105.844450` | 61 m (51 s) |
| `E` | `E` | Phở Giờ Nghỉ | Quán ăn | 2 | 25 | Phố Lê Thanh Nghị | `21.002450` | `105.845950` | 339 m (283 s) |
| `F` | `F` | Cơm Nhà Bếp Nhỏ | Căng tin | 3 | 30 | Khu KTX B10 – Tạ Quang Bửu | `21.005450` | `105.847350` | 313 m (261 s) |
| `G` | `G` | Cà Phê Hiên Xanh | Quầy đồ uống | 2 | 15 | Góc Đại Cồ Việt – C1 | `21.007350` | `105.843550` | 407 m (339 s) |
| `H` | `H` | Mì Trộn Cuối Sân | Quán ăn | 2 | 25 | Lối gần Cổng Parabol – Giải Phóng | `21.004450` | `105.842100` | 364 m (303 s) |
| `I` | `I` | Xôi Góc Thư Viện | Quầy ăn nhanh | 1 | 15 | Góc Thư viện Tạ Quang Bửu | `21.004150` | `105.843800` | 174 m (145 s) |
| `J` | `SHOP_J` | Bếp Chay Lá Non | Quán ăn | 2 | 20 | Ngõ 30 Tạ Quang Bửu | `21.006350` | `105.846450` | 345 m (288 s) |

*Lưu ý về thực đơn 40 món:* 12 món `A1–C4` giữ nguyên từ [hust-food-map-sample.sqlite3](hust-food-map-sample.sqlite3) (`A1` Cơm gà `28.000 + 5.000 = 33.000đ`, `B1` Cơm gà `32.000đ`), bổ sung 28 món `D1–J4` từ [extra_stores.sql](../../../tools/extra_stores.sql) (trong đó có `F1` Cơm gà `29.000đ`, `service_s = 150s`). Do đó tìm `"com ga"` có 3 quán cạnh tranh: `A` (33k), `B` (32k), `F` (29k).

### 3.4. Mạng 28 cạnh đi bộ hai chiều (độ dài Haversine làm tròn mét)

`('D3','J_D3_TDN',35)`, `('D3','D',61)`, `('D','LIBRARY',66)`, `('LIBRARY','I',47)`, `('LIBRARY','J_CAMPUS_WEST',153)`, `('J_CAMPUS_WEST','GATE',136)`, `('J_CAMPUS_WEST','H',84)`, `('H','GATE',95)`, `('J_CAMPUS_WEST','C1',242)`, `('C1','G',54)`, `('G','J_TDN_NORTH',62)`, `('J_TDN_NORTH','B',108)`, `('B','J_TDN_MID',72)`, `('J_TDN_MID','J_D3_TDN',130)`, `('J_TDN_MID','D',106)`, `('J_D3_TDN','A',47)`, `('A','C',100)`, `('C','J_TDN_SOUTH',72)`, `('J_TDN_SOUTH','E',85)`, `('E','J_TQB_SOUTH',91)`, `('J_TQB_SOUTH','B1',172)`, `('J_D3_TDN','B1',136)`, `('B1','J_TQB_B1',48)`, `('J_TQB_B1','F',94)`, `('F','J_TQB_NORTH',105)`, `('J_TQB_NORTH','SHOP_J',47)`, `('SHOP_J','J_TDN_MID',180)`, `('J_TQB_B1','J_TQB_SOUTH',194)`.

**GPS tùy chọn:** Chỉ gọi `navigator.geolocation.getCurrentPosition` khi sinh viên bấm nút *"Dùng vị trí hiện tại"*. Nếu tọa độ trong bán kính `1.500 m` quanh tâm HUST, tự động chọn nút gốc gần nhất (`D3`, `LIBRARY`, `C1`, `B1`, `GATE`); nếu ngoài bán kính hoặc bị từ chối, hiện thông báo rõ và giữ chọn tay. Không lưu lịch sử GPS.

---

## 4. Công thức dự báo 2 chế độ & Xu hướng 10 phút tới

Quy ước chung: tốc độ đi bộ mặc định `1,2 m/s` (`walk_s = round(meters / 1.2)`), thời gian trao món cuối cùng tại quầy `FINAL_HANDOFF_S = 10` giây, mọi thời điểm tính theo giờ Việt Nam (`Asia/Ho_Chi_Minh`, UTC+7).

### 4.1. So sánh 2 chế độ tại thời điểm hiện tại (`now`)

| Chỉ số | Case 1: Đến quán mới gọi (`walk_in`) | Case 2: Đặt trước ngay lúc này (`pre_order`) |
|---|---|---|
| Thời điểm quầy nhận đơn | `t_arrive = now + walk_s` | `now` (ngay lập tức) |
| **Chế độ Kịch bản Demo** (có hàng đợi `estimated_queue_s` & `service_factor`) | `service_s = round(menu.service_s × factor)`<br>`wait_at_store_s = max(0, estimated_queue_s − walk_s)`<br>`total_s = walk_s + wait_at_store_s + service_s` | `kitchen_ready_s = estimated_queue_s + max(1, service_s − 10)`<br>`leave_in_s = max(0, kitchen_ready_s − walk_s)`<br>`wait_if_leave_now_s = max(0, kitchen_ready_s − walk_s)`<br>`wait_if_leave_on_time_s = 0`<br>`total_s = max(kitchen_ready_s, walk_s) + 10` |
| **Chế độ Hiện tại / ML** (tra bảng `wait.json` nội suy tuyến tính giữa hai ô 15 phút kề nhau) | Tra `pred_completed_s = lookup(completed_s, item, now + walk_s)`<br>`total_s = walk_s + pred_completed_s`<br>*(không cộng trùng hàng chờ vì `target_completed_s` đã gồm chờ + làm + giao)* | Tra `pred_ready_s = lookup(ready_s, item, now)`<br>`leave_in_s = max(0, pred_ready_s − walk_s)`<br>`wait_if_leave_now_s = max(0, pred_ready_s − walk_s)`<br>`total_s = max(pred_ready_s, walk_s) + 10` |
| **Lợi ích hiển thị cho sinh viên** | Biết tổng thời gian nếu đi ngay không cần đặt trước | Tiết kiệm thời gian tổng (`saved_total_s = walk_in.total_s − pre_order.total_s`, đặc biệt khi quán vắng) **hoặc** tiết kiệm thời gian đứng chờ tại quầy (`leave_in_s > 0` → *"Nên xuất phát lúc HH:MM để tới nơi nhận ngay"*) |

### 4.2. Dự báo xu hướng 10 phút tới (`trend_10m`)

- Luôn tính từ đường cong tải lịch sử 90 ngày `store_load_s[store]` trong `wait.json` (nội suy tuyến tính theo phút trong ngày tại `t = now` và `t + 10 phút`) để đảm bảo **không rò rỉ đơn tương lai** ở cả chế độ Hiện tại lẫn chế độ Demo.
- `delta_s = round(load(store, now + 10m) − load(store, now))`:
  - `delta_s >= 30`: `direction = 'rising'` → *"10 phút tới: Đông hơn (+X phút)"*
  - `delta_s <= -30`: `direction = 'easing'` → *"10 phút tới: Vắng hơn (−X phút)"*
  - Ngược lại (`-30 < delta_s < 30`): `direction = 'steady'` → *"10 phút tới: Ổn định"*
- Nếu `now + 10 phút` vượt quá `18:00` (hoặc quán đang đóng cửa), hiển thị *"Sắp đóng cửa / Ngoài giờ bán"*.

### 4.3. Kiểm tra kịp giờ về lớp (`deadline`)

Cho hạn vào lớp `availableSec` (ví dụ 20 phút = 1.200 s hoặc 25 phút = 1.500 s), thời gian ăn `eatSec` (mặc định 600 s), dự phòng `bufferSec` (mặc định 120 s), và tuyến quay lại giảng đường `back = route(store.node, nextClassNode)`:

- `roundTripSec = back === null ? null : totalSec + eatSec + back.walkSec + bufferSec`
- `slackSec = roundTripSec === null ? null : availableSec - roundTripSec`
- Tính riêng cho cả `walk_in` và `pre_order`. Nếu `back === null`, bỏ kết luận kịp giờ và hiển thị *"Chưa xác định được đường về lớp"*.

**Ví dụ kiểm chứng tại `D3` lúc `11:30`, tìm `"com ga"`, ngân sách `35.000đ`, hạn `20 phút` (ăn 10 phút + dự phòng 2 phút, về D3):**

| Kịch bản | Quán | Giá | Đi bộ | Đến quán mới gọi (nhận / về lớp) | Đặt trước (xuất phát / nhận / về lớp) |
|---|---|---:|---:|---|---|
| `quiet` | `A` (A1) | 33.000đ | 68 s | 4p08s / 17p16s (**Kịp**) | Sau 1p42s / 3p00s / 16p08s (**Kịp**, sớm hơn 68s) |
| `quiet` | `F` (F1) | 29.000đ | 261 s | 6p51s / 23p12s (Trễ) | Đi ngay / 4p31s / 20p52s (Trễ) |
| `quiet` | `B` (B1) | 32.000đ | 198 s | 7p18s / 22p36s (Trễ) | Sau 32s / 4p00s / 19p18s (**Kịp nhờ đặt trước!**) |
| `rush` (A đông 10 đơn) | `F` (F1) | 29.000đ | 261 s | 6p51s / 23p12s (**#1**, kịp hạn 25p) | Đi ngay / 4p31s / 20p52s |
| `rush` (A đông 10 đơn) | `A` (A1) | 33.000đ | 68 s | 18p00s (chờ 13p52s) / 31p08s (Trễ) | Sau 16p42s / 18p00s (chờ 0s tại quầy) / 31p08s |

---

## 5. Dữ liệu huấn luyện (100.000 đơn · 90 ngày · 10 quán) & Kịch bản Demo

### 5.1. Tập lịch sử huấn luyện (đã tồn tại trong repo)

- Nguồn: [tools/build_order_history.py](../../../tools/build_order_history.py) sinh [data/order-history.sqlite3](../../../data/order-history.sqlite3), [data/training-orders.csv](../../../data/training-orders.csv) (72 cột) và [data/order-observations.csv](../../../data/order-observations.csv).
- Quy mô: **100.000 đơn giả lập** trong **90 ngày** (`2026-09-22` → `2026-12-20`), **10 quán (`A–J`)**, **40 món (`A1–J4`)**, khung giờ `07:00–18:00` (44 ô 15 phút: `slot_15min` từ `28` đến `71`), tối thiểu 100 đơn/quán/ngày.
- Phân tập theo thời gian:
  - `train`: `2026-09-22` → `2026-11-14` (**59.983 đơn**)
  - `validation`: `2026-11-15` → `2026-12-02` (**19.992 đơn**)
  - `test`: `2026-12-03` → `2026-12-20` (**20.025 đơn**)
- Đơn mẫu kiểm chứng (`training-orders.csv`): `2026-09-22-A-0342` (quán `A`, 1 suất, `target_ready_s = 345`, `target_completed_s = 355`, `estimated_queue_s = 239`).
- **Tránh rò rỉ dữ liệu:** Đầu vào mô hình chỉ gồm `store`, `weekday` (`0..6`, Thứ Hai = 0), `minute_of_day`, `is_weekend`, `slot_15min`, và 40 cột `qty_A1..qty_J4`. Loại bỏ mọi ID, `split`, timestamp thô, cột snapshot tải bếp (`pending_*`, `estimated_*`, `service_factor`) và hai cột target.
- **Huấn luyện & Chọn mô hình (`tools/train_wait.py`):** So sánh mốc trung vị theo `(store, slot_15min)` (lùi về trung vị quán) với `sklearn.tree.DecisionTreeRegressor` (`max_depth ∈ {6, 10, 14}`, `min_samples_leaf = 20`, `random_state = 42`) trên MAE validation cho cả `target_ready_s` và `target_completed_s`. Báo cáo MAE, P90 sai số tuyệt đối và tỷ lệ trong ±180 giây trên tập test.

### 5.2. Sáu kịch bản Demo (10 quán, mốc 0 = `11:30` ngày `21/12/2026` giờ Việt Nam)

| Mã kịch bản | Thiết lập | Mục tiêu kiểm chứng |
|---|---|---|
| `quiet` | 10 quán mở, 0 đơn | So sánh chuẩn khi vắng: `A` thắng `F` và `B` từ D3 |
| `rush` | 10 đơn lúc `11:30` ở quán `A` (1 `A1`/đơn, 2 lanes → xong tại `900s`) | `F` và `B` vượt `A` lúc 11:30; lúc 11:45 (`as_of_s=900`) `A` trở lại #1 |
| `group_rush` | 10 đơn lúc `11:30` ở `A`: 2 đơn đầu mỗi đơn `2×A1 + 1×A2` (3 suất, `89.000đ`, `420s`), 8 đơn sau `1×A1` (tổng 14 suất) | Cùng 10 đơn nhưng hàng đợi `A` tăng từ 15 phút lên 19 phút (nhận 11:52 thay vì 11:48) |
| `sold` | `A1` hết món, quán `A` vẫn mở bán `A2, A3, A4` | Phân biệt hết món với đóng cửa |
| `closed` | Quán `A` tạm đóng (`is_open = 0`) | Ẩn toàn bộ món quán `A` khỏi danh sách khả dụng, hiện trạng thái đóng & ghim xám trên bản đồ |
| `lunch` | 30 đơn 1 suất trải đều 40 món (`A1..J4`) trong 15 phút (`6, 16, 8` đơn mỗi 5 phút), `Random(42)` cho lượt đến/món và `Random(1042)` nhân `triangular(0.8, 1.4, 1.0)` cho thời lượng | Kiểm chứng `service_factor` và ước lượng không rò rỉ sự kiện tương lai |

*Tệp tham chiếu cũ:* [hust-food-map-sample.sqlite3](hust-food-map-sample.sqlite3) (3 quán v4) được giữ nguyên không ghi đè để duy trì khả năng tương thích ngược với [tests/test_student_context.py](../../../tests/test_student_context.py).
