# Báo cáo nghiệm thu HUST Food Map V1 (Trải nghiệm sinh viên)

- **Nhánh:** `feat/hust-food-map-v1`
- **Phạm vi:** 10 quán ăn giả lập (`A–J`, 40 món `A1–J4`) quanh khuôn viên ĐHBK Hà Nội trên nền bản đồ OpenStreetMap thực tế, dự báo song song **Đặt trước ngay** vs **Đến quán mới gọi** tại thời điểm hiện tại + **xu hướng 10 phút tới**, kiểm tra kịp giờ về lớp và tuyến đi bộ.
- **Tuyên bố minh bạch:** Toàn bộ vị trí 10 quán, trạng thái bếp và 100.000 đơn hàng huấn luyện là **giả lập**; bản đồ nền thuộc `© OpenStreetMap contributors`.

---

## 1. Kết quả chạy kiểm thử & build thực tế

Toàn bộ 4 lệnh kiểm chứng sau đã chạy nối tiếp trên Windows PowerShell 5.1 sau lần chỉnh sửa cuối cùng và đều đạt trạng thái **PASS** (mã thoát `0`):

| Hạng mục | Lệnh chạy | Kết quả thực tế |
|---|---|---|
| Kiểm thử Python nhanh | `py -3 -m pytest tests/test_simulate.py tests/test_forecast.py tests/test_train_wait.py -q` | `6 passed in 9.41s` |
| Unit test TypeScript | `npx.cmd vitest run` | `4 passed (4)`, `27 passed (27)` (`263ms`): `predict.test.ts` (8), `route.test.ts` (5), `deadline.test.ts` (5), `rank.test.ts` (9) |
| Kiểm thử E2E Playwright | `npx.cmd playwright test` | `16 passed (10.6s)`: `explore.spec.ts` (3), `map.spec.ts` (5), `student-v1.spec.ts` (8 — chạy đủ `360×800` & `1280×800`) |
| Đóng gói tĩnh & kiểm tra kiểu | `npm.cmd run build` (`tools.export` + `tsc --noEmit` + `vite build`) | Thành công (`302ms`): `dist/index.html` (`0.43 kB`), `dist/assets/index-Dxm4wlhi.css` (`41.98 kB`), `dist/assets/index-xvHTdv9Q.js` (`438.37 kB`) |
| Tính xác định dữ liệu xuất | `git diff --stat public/data/discovery.json` (sau khi chạy `npm.cmd run build`) | Trống (`0` thay đổi — tái tạo `discovery.json` xác định hoàn toàn) |

*(Ghi chú: Bộ kiểm thử lịch sử nặng `tests/test_student_context.py` dựng lại 100.000 đơn được tách riêng theo quy ước kế hoạch, chạy độc lập bằng `py -3 -m unittest tests.test_student_context -v` khi cần xác minh lại pipeline lịch sử.)*

---

## 2. Chỉ số mô hình dự báo trực tiếp (`public/data/wait.json`)

- **Phiên bản & nguồn:** `version = "v1-10stores"`, `source = "synthetic"`, `final_handoff_s = 10`
- **Cấu trúc bảng tra:** `40` món × `7` thứ × `44` ô 15 phút (`slot_start = 28` → `07:00`, `slot_count = 44` → `18:00`, `slot_minutes = 15`)
- **Mô hình được chọn trên validation:** `DecisionTreeRegressor(max_depth=14,min_samples_leaf=20)`

| Chỉ số (`metrics`) | Giá trị đo thực tế |
|---|---:|
| Số đơn huấn luyện (`train_rows`) | `59.983` |
| Số đơn thẩm định (`val_rows`) | `19.992` |
| Số đơn kiểm thử (`test_rows`) | `20.025` |
| MAE baseline trung vị trên validation (`baseline_val_mae_s`) | `74,72 giây` |
| MAE mô hình chọn trên validation (`selected_val_mae_s`) | `57,02 giây` |
| MAE trên tập test (`test_mae_s`) | `57,09 giây` |
| P90 sai số tuyệt đối trên test (`test_p90_s`) | `131,23 giây` |
| Tỷ lệ đơn sai số ≤ 3 phút (`test_within_180s_pct`) | `94,21%` |
| MAE đơn 1 suất trên test (`single_portion_test_mae_s`) | `52,08 giây` |

---

## 3. Phiếu chốt chức năng V1

| Mã kiểm chứng | Yêu cầu nghiệm thu V1 | Bằng chứng kiểm thử | Kết quả quan sát |
|---|---|---|---|
| **V1-01 · Mở trang mặc định không đăng nhập** | Mở web mặc định ở chế độ **Hiện tại** (`07:00–18:00` giờ VN) hoặc hiện banner ngoài giờ kèm nút chuyển 1 chạm `Xem thử ca trưa 11:30`; hiện nhãn dữ liệu giả lập & ghi công OSM; 0 lỗi console/pageerror | `student-v1.spec.ts` (`liveModeCurrentClock` trên `360×800` và `1280×800`), `explore.spec.ts` | **ĐẠT** — `scenario-live` mặc định bật, 0 `console.error`, 0 `pageerror`, đầy đủ banner/footer giả lập & `© OpenStreetMap contributors` |
| **V1-02 · Cùng tìm kiếm, khác độ đông** | Từ `D3`, tìm `"com ga"`, ngân sách `35.000đ`, đổi `quiet (11:30)` → `rush (11:30)` → `rush (11:45)` cho thứ tự quán #1 là `['A', 'F', 'A']` và giữ nguyên bộ lọc | `student-v1.spec.ts` (`sameSearchDifferentCrowd`), `rank.test.ts`, `explore.spec.ts` | **ĐẠT** — Thứ tự #1 đúng `A` (`Cơm Sân Trường`) → `F` (`Cơm Nhà Bếp Nhỏ`) → `A` (`Cơm Sân Trường`), giữ nguyên `D3`, `com ga`, `35000` |
| **V1-03 · So sánh 2 chế độ & xu hướng 10 phút** | Hiển thị song song **Đặt trước ngay** và **Đến quán mới gọi** cùng nhãn **10 phút tới** đồng bộ giữa thẻ và `StoreDetails`; quán `A` lúc `11:30` đổi từ `11:48` (`rush`) sang `11:52` (`group_rush`) | `student-v1.spec.ts` (`walkInVsPreOrderAndTrend`), `predict.test.ts`, `test_forecast.py` | **ĐẠT** — Cả thẻ và `StoreDetails` hiển thị đồng nhất `11:48` (chờ quầy `0 phút` khi đặt trước đúng giờ vs `13p52s` khi đến quán) và `11:52` ở `group_rush` |
| **V1-04 · Phụ phí bắt buộc & lọc không dấu** | `"com ga"` khớp `"Cơm gà"`; ngân sách `30.000đ` loại `A1` (`28.000 + 5.000 = 33.000đ`) trong khi giữ `F1` (`29.000đ`); giải thích lý do vượt ngân sách & không tự xóa bộ lọc khi rỗng | `rank.test.ts`, `explore.spec.ts` | **ĐẠT** — `A1` bị loại với thông báo `phụ phí bắt buộc`, nút nới bộ lọc thủ công hoạt động đúng |
| **V1-05 · Phân biệt hết món vs đóng cửa** | `sold`: `A1` hết món nhưng quán `A` vẫn mở bán 3 món khác; `closed`: quán `A` tạm đóng, ẩn khỏi danh sách khả dụng và ghim xám (`rgb(113, 113, 122)`) trên bản đồ OSM | `student-v1.spec.ts` (`availabilityAndMap`), `rank.test.ts`, `explore.spec.ts` | **ĐẠT** — `sold` giữ đủ 10 quán mở khi bỏ lọc `com ga`; `closed` còn 9 quán mở và ghim `A` đổi màu xám + nhãn `Tạm đóng` |
| **V1-06 · Bản đồ OpenStreetMap thực tế & tuyến đi bộ** | Dùng tile OSM thật (stub trong E2E), đủ 10 ghim WGS84, bấm **Xem đường đi** vẽ polyline trên `.leaflet-overlay-pane`, ghi công `OpenStreetMap`, giữ nguyên bộ lọc & hỗ trợ bàn phím / GPS fallback | `student-v1.spec.ts` (`availabilityAndMap`), `map.spec.ts`, `route.test.ts` | **ĐẠT** — Vẽ 2 path (casing + stroke), `A` cách `D3` `82 m`, `J` cách `D3` `345 m`, giữ focus bàn phím & chặn callback GPS cũ |
| **V1-07 · Kịp giờ về lớp (20 phút về D3)** | Kiểm tra riêng 2 chế độ cho hạn 20 phút (ăn 10 phút, dự phòng 2 phút, về `D3`): `A` kịp cả 2 chế độ, `B` trễ nếu đến quán mới gọi (`22p36s`) nhưng **kịp nhờ đặt trước** (`19p18s`) | `student-v1.spec.ts`, `map.spec.ts`, `deadline.test.ts` | **ĐẠT** — Badge trên thẻ, `MapView` và `StoreDetails` khớp nhau hoàn toàn |
| **V1-08 · Tương thích di động & máy tính** | Không tràn ngang (`scrollWidth <= innerWidth`) trên cả `360×800` và `1280×800` | `student-v1.spec.ts` (chạy trên cả 2 viewport), `explore.spec.ts`, `map.spec.ts` | **ĐẠT** — Toàn bộ 8 test case trên `360×800` và `1280×800` đều không tràn ngang |
| **V1-09 · Phạm vi V1 & tính xác định backend** | Không có giỏ hàng/thanh toán/QR/đăng nhập/bảng người bán; cùng seed `42` sinh cùng 50 đơn demo & 200 `order_events`; không rò rỉ dữ liệu tương lai trong ML | `test_simulate.py`, `test_forecast.py`, `test_train_wait.py` | **ĐẠT** — 6/6 pytest nhanh PASS |
