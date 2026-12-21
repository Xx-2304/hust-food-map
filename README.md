# Bách khoa Food Map (HUST Food Map V1)

Ứng dụng web V1 hỗ trợ sinh viên Đại học Bách khoa Hà Nội (HUST) tìm kiếm món ăn quanh khuôn viên trường trên nền bản đồ **OpenStreetMap thực tế**, so sánh dự báo thời gian theo **2 chế độ song song** tại thời điểm hiện tại — **(1) Đặt trước ngay** và **(2) Đến quán mới gọi** — kèm **xu hướng đông khách 10 phút tới**, kiểm tra kịp giờ về lớp và xem tuyến đi bộ.

> **Lưu ý dữ liệu & bản đồ:** Toàn bộ 10 quán ăn (`A–J`, 40 món `A1–J4`), trạng thái bếp và 100.000 đơn lịch sử huấn luyện đều là **dữ liệu giả lập** phục vụ minh họa và kiểm thử. Bản đồ nền sử dụng dữ liệu từ **OpenStreetMap** (`© OpenStreetMap contributors`).

---

## Phạm vi chức năng V1

- **Bản đồ & Định tuyến đi bộ (`src/map/MapView.tsx`, `src/map/route.ts`):**
  - Hiển thị nền bản đồ Leaflet + OpenStreetMap (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`) với 10 ghim quán giả lập quanh khu vực Đại Cồ Việt – Trần Đại Nghĩa – Tạ Quang Bửu – Lê Thanh Nghị – Giải Phóng.
  - Chọn tay 5 điểm xuất phát chuẩn (`D3`, `LIBRARY`, `C1`, `B1`, `GATE`) hoặc bấm **Dùng GPS** (chỉ kích hoạt khi người dùng chọn, giới hạn bán kính `1.500 m` quanh HUST, không lưu lịch sử vị trí).
  - Tính đường đi bộ ngắn nhất bằng Dijkstra trên đồ thị 23 nút, 28 cạnh với tốc độ `1,2 m/s` (`walk_s = round(meters / 1.2)`).
  - Chuyển qua lại giữa **Danh sách** và **Bản đồ** mà vẫn giữ nguyên bộ lọc.
- **Tìm kiếm, lọc & xếp hạng (`src/discovery/rank.ts`):**
  - Tìm tên món hoặc quán hỗ trợ tiếng Việt có/không dấu (`com ga` ↔ `Cơm gà`).
  - Lọc theo ngân sách tối đa (tính giá trọn gói gồm **phụ phí bắt buộc**), loại món, khoảng cách tối đa, thời gian chờ tối đa.
  - Phân biệt rõ **hết món** (món `A1` hết nhưng quán `A` vẫn mở 3 món khác) với **tạm đóng** (ẩn toàn bộ quán khỏi danh sách khả dụng và đổi ghim xám trên bản đồ).
  - Xếp hạng theo nhanh nhất (chọn ưu tiên theo Đặt trước hoặc Đến quán), rẻ nhất hoặc gần nhất; giữ nguyên bộ lọc khi xem chi tiết hoặc đổi kịch bản.
- **Dự báo 2 chế độ & Xu hướng 10 phút tới (`src/discovery/predict.ts`, `src/discovery/deadline.ts`):**
  - Hoạt động ở chế độ **Hiện tại** (giờ Việt Nam `Asia/Ho_Chi_Minh`, `07:00–18:00`) từ mô hình `DecisionTreeRegressor` huấn luyện trên 100.000 đơn giả lập 90 ngày (`public/data/wait.json`), hoặc cảnh báo ngoài giờ kèm nút chuyển nhanh ca trưa `11:30`.
  - Thanh chuyển kịch bản demo (`quiet`, `rush`, `group_rush`, `sold`, `closed`, `lunch` tại các mốc `11:30–11:45`) phục vụ minh họa và kiểm thử hồi quy xác định.
  - Kiểm tra **kịp giờ về lớp** (tính cả đi bộ tới quán, chờ/làm món, thời gian ăn, đi bộ về giảng đường tiết sau và dự phòng) riêng cho cả 2 chế độ.
- **Ngoài phạm vi V1:** Chưa triển khai giỏ hàng, gửi đơn đặt trước thật, mã QR nhận món, thanh toán, đăng nhập hay bảng điều khiển người bán.

---

## Yêu cầu môi trường (Windows PowerShell)

- **Python 3.13+** (gọi qua `py -3`) và các thư viện:
  ```powershell
  py -3 -m pip install pytest scikit-learn
  ```
- **Node.js 20+** (dùng `npm.cmd` và `npx.cmd` trong Windows PowerShell 5.1 để tránh lỗi ExecutionPolicy và không dùng `&&`):
  ```powershell
  npm.cmd install
  npx.cmd playwright install chromium
  ```

---

## Hướng dẫn chạy lại dữ liệu, huấn luyện, phát triển & kiểm thử

### 1. Tái tạo dữ liệu công khai & huấn luyện mô hình dự báo

```powershell
# Tạo lại data/demo.sqlite3 từ data/catalog.json và xuất public/data/discovery.json
npm.cmd run data

# Huấn luyện DecisionTreeRegressor trên data/training-orders.csv (100.000 đơn) và xuất public/data/wait.json
npm.cmd run train
```

### 2. Chạy ứng dụng web & build bản tĩnh

```powershell
# Chạy máy chủ phát triển Vite (mặc định http://localhost:5173)
npm.cmd run dev

# Xuất lại discovery.json, kiểm tra TypeScript (tsc --noEmit) và đóng gói ra dist/
npm.cmd run build
```

### 3. Chạy bộ kiểm thử

```powershell
# Kiểm thử Python nhanh (mô phỏng SQLite v4, chống rò rỉ tương lai, pipeline train_wait)
py -3 -m pytest tests/test_simulate.py tests/test_forecast.py tests/test_train_wait.py -q

# Kiểm thử Python nặng (dựng lại 100.000 đơn lịch sử — chạy riêng khi cần xác minh pipeline lịch sử)
py -3 -m unittest tests.test_student_context -v

# Unit test TypeScript (predict, rank, deadline, route)
npx.cmd vitest run

# Kiểm thử E2E Playwright (mobile 360x800 & desktop 1280x800, stub tile OSM)
npx.cmd playwright test
```

---

## Cấu trúc thư mục chính

| Đường dẫn | Vai trò |
|---|---|
| `data/catalog.json` | Danh mục 10 quán (`A–J`), 40 món (`A1–J4`), 23 nút WGS84 quanh HUST, 28 cạnh đi bộ, 6 ca demo |
| `tools/schema.sql`, `tools/simulate.py` | Lược đồ SQLite v4 và trình mô phỏng xác định sinh `data/demo.sqlite3` |
| `tools/export.py` | Xuất `public/data/discovery.json` chuẩn hóa (không chứa đơn cá nhân) |
| `tools/train_wait.py` | Huấn luyện & chọn mô hình từ `data/training-orders.csv` → `public/data/wait.json` |
| `src/discovery/` | Logic dự báo (`predict.ts`), xếp hạng/lọc (`rank.ts`), kịp giờ lớp (`deadline.ts`), giao diện (`Explore.tsx`, `StoreDetails.tsx`) |
| `src/map/` | Định tuyến Dijkstra (`route.ts`) và bản đồ Leaflet + OpenStreetMap (`MapView.tsx`) |
| `tests/` | Kiểm thử Python (`test_*.py`) và E2E Playwright (`explore.spec.ts`, `map.spec.ts`, `student-v1.spec.ts`) |
| `docs/acceptance/student-v1.md` | Báo cáo nghiệm thu và phiếu chốt chức năng V1 |
