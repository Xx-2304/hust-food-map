# Bách khoa Food Map

Tìm địa điểm ăn uống quanh Đại học Bách khoa Hà Nội bằng tên quán, địa chỉ hoặc món. Danh sách và bản đồ dùng chung danh mục 20 địa điểm có tọa độ từ OpenStreetMap. Mỗi quán có 12 món. Thực đơn, giá, số quầy, đơn hàng và thời gian chờ là dữ liệu mô phỏng. Có thể chọn Tiếng Việt hoặc English trong Cài đặt.

Đặt trước và dự báo hoạt động 24 giờ mỗi ngày theo giờ Việt Nam. Dự báo cập nhật mỗi 30 giây. Chọn **Bản đồ** trên thẻ quán để xem tuyến đi bộ ước tính. Nút la bàn ở góc phải dưới mở bản đồ toàn màn hình của tất cả quán. Nhập tìm kiếm trên bản đồ để trở về danh sách kết quả.

Khi dùng GPS, khoảng cách gồm đoạn đường thẳng tới điểm xuất phát trong khuôn viên và phần tuyến đi bộ có trong bản đồ. Đoạn đường thẳng hiện bằng nét đứt. Tìm kiếm quán, xem thực đơn và bản đồ vẫn dùng được nếu bảng dự báo thời gian chờ tạm lỗi.

## Chạy ứng dụng

Dùng Node.js 22.13 trở lên trong dòng 22, hoặc Node.js 24.

```bash
npm ci
npm run dev
npm run build
npm start
```

## Đặt trước mô phỏng

Chọn món và số phần, bấm **Xem lại đơn thử**, rồi bấm **Xác nhận đơn thử**. App không thu tiền hay gửi đơn tới quán. Mã QR minh họa dẫn tới video YouTube. Nếu chưa nhận được phản hồi, mở lại quán trong cùng tab để thử xác nhận lại đơn đang chờ. Phiếu đặt món được tạo khi máy chủ ghi nhận đơn và có thể xem lại trong **Đơn đã đặt** trên cùng trình duyệt. Số đơn và thời gian chờ được cập nhật trên các thiết bị đang kết nối cùng máy chủ qua Server-Sent Events.

`npm run dev` và `npm start` đều phục vụ API đặt trước. Sau khi build và chạy `npm start`, các thiết bị trong cùng mạng có thể truy cập địa chỉ IP của máy chạy ứng dụng trên cổng 4173. Dùng `HUST_PORT` nếu cần đổi cổng. Để dùng GPS và cài ứng dụng PWA trên điện thoại qua mạng LAN, cần chạy HTTPS bằng cách đặt `HUST_TLS_CERT` và `HUST_TLS_KEY` (hoặc đặt sau reverse proxy HTTPS). Dữ liệu đơn đã xác nhận được lưu ở `data/preorders.sqlite3`, có thể đổi đường dẫn bằng `HUST_PREORDER_DB`. Khi triển khai, cần chạy máy chủ Node và giữ tệp SQLite trên vùng lưu trữ bền vững.

## Cài đặt ứng dụng (PWA)

Ứng dụng hỗ trợ cài đặt trực tiếp lên điện thoại và máy tính qua `manifest.webmanifest` và Service Worker (`public/sw.js`):
- **Android / Chrome / Edge:** mở ứng dụng qua HTTPS (hoặc `localhost`), bấm nút **Cài app** trên thanh tiêu đề hoặc chọn *Cài đặt ứng dụng* trong menu trình duyệt.
- **iPhone / iPad (Safari):** bấm nút **Cài app** để xem hướng dẫn hoặc chọn *Chia sẻ → Thêm vào MH chính*.

## Tạo lại dữ liệu

Dùng Python 3.13 trở lên và cài `numpy`, `scikit-learn` trong môi trường Python đang dùng. Trên Windows có thể thay `python3` bằng `py -3`.

```bash
python3 -m pip install numpy scikit-learn
python3 -m tools.current_model
```

Lệnh huấn luyện tạo `data/current-orders.csv` và hai tệp JSON trong `public/data/`. Dữ liệu có 15.036.742 đơn trong 365 ngày, tối thiểu 1.940 đơn mỗi quán mỗi ngày và có đơn trong cả 24 khung giờ. Hàng đợi mô phỏng theo thứ tự đến và chuyển các đơn đang chờ hoặc đang làm sang ngày kế tiếp khi qua nửa đêm. Tệp CSV lưu một dòng trên mỗi đơn và được Git bỏ qua.

Mô hình `HistGradientBoostingRegressor` học thời gian chờ, số lượt đến trong 15 phút trước, số đơn chưa bắt đầu phục vụ và số quầy bận từ trạng thái bếp lấy mỗi 5 phút. Mô hình dùng 243 ngày đầu để huấn luyện, 61 ngày sau để xác định biên độ nhiễu và 61 ngày cuối để đánh giá. Trình duyệt nội suy dự báo theo thời gian hiện tại và thêm nhiễu nhỏ có thể tái lập theo quán và mốc thời gian. Ngưỡng nhiễu thời gian chờ không vượt quá 20 giây. Đây là trạng thái mô phỏng theo thời gian, không lấy tín hiệu từ bếp thật.

Để chỉ xuất lại danh mục từ địa điểm và tuyến đi bộ đã lưu, dùng `python3 -m tools.current_model --catalog-only`. Khi đổi danh mục hoặc thực đơn, chạy lại cả lệnh huấn luyện để đồng bộ mô hình.

## Nguồn địa điểm và đường đi

- [data/osm-places.json](data/osm-places.json) lưu ID nguồn, tên, tọa độ và địa chỉ. Một số địa chỉ là tên đường hoặc khu nhà do nguồn không có số nhà. Với đối tượng dạng vùng, ghim dùng tâm khung bao.
- [data/campus-walks.json](data/campus-walks.json) lưu các cạnh đường đi bộ được dùng quanh trường. Để tạo lại, tải trích xuất JSON theo URL `source` trong danh mục địa điểm, rồi chạy `python3 -m tools.build_walk_graph <osm-map.json>`.
- Điểm ghim và tuyến đi bộ dùng dữ liệu [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL). Giờ mở cửa và menu thật của từng quán không được dùng để huấn luyện.

## Kiểm thử

```bash
npm test
npm run test:server
npx playwright install chromium
npm run test:e2e
```

Playwright đặt đồng hồ cố định để kiểm tra theo giờ Việt Nam. Dữ liệu kịch bản V1 nằm trong `tests/fixtures/` và chỉ dùng cho unit test. Pipeline Python V1 vẫn chạy riêng để kiểm thử lịch sử. `python3 -m tools.build_order_history` tạo fixture CSV V1 khi chưa có.
