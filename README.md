# Bách khoa Food Map

Tìm địa điểm ăn uống quanh Đại học Bách khoa Hà Nội bằng tên quán, địa chỉ hoặc món. Danh sách và bản đồ dùng chung danh mục 20 địa điểm có tọa độ từ OpenStreetMap. Mỗi quán có 12 món. Thực đơn, giá, số quầy, đơn hàng và thời gian chờ là dữ liệu mô phỏng. Có thể chọn Tiếng Việt hoặc English trong Cài đặt.

Ứng dụng dùng giờ Việt Nam. Dự báo cập nhật mỗi 30 giây trong khung **07:00 đến trước 00:00**. Ngoài khung này, danh sách và bản đồ vẫn cho xem địa chỉ. Chọn **Bản đồ** trên thẻ quán để xem tuyến đi bộ ước tính. Nút la bàn ở góc phải dưới mở bản đồ toàn màn hình của tất cả quán. Nhập tìm kiếm trên bản đồ để trở về danh sách kết quả.

## Chạy ứng dụng

Dùng Node.js 22.13 trở lên trong dòng 22, hoặc Node.js 24.

```bash
npm ci
npm run dev
npm run build
npm start
```

## Đặt trước mô phỏng

Chọn món và số phần, bấm **Thanh toán bằng QR**, rồi bấm **Xác nhận đơn**. Mã QR dẫn tới video YouTube. Phiếu đặt món được tạo khi máy chủ ghi nhận đơn và có thể xem lại trong **Đơn đã đặt** trên cùng trình duyệt. Số đơn và thời gian chờ được cập nhật trên các thiết bị đang kết nối cùng máy chủ qua Server-Sent Events.

`npm run dev` và `npm start` đều phục vụ API đặt trước. Sau khi build và chạy `npm start`, các thiết bị trong cùng mạng có thể truy cập địa chỉ IP của máy chạy ứng dụng trên cổng 4173. Dùng `HUST_PORT` nếu cần đổi cổng. Dữ liệu đơn đã xác nhận được lưu ở `data/preorders.sqlite3`, có thể đổi đường dẫn bằng `HUST_PREORDER_DB`. Khi triển khai, cần chạy máy chủ Node và giữ tệp SQLite trên vùng lưu trữ bền vững.

## Tạo lại dữ liệu

Dùng Python 3.13 trở lên và cài `numpy`, `scikit-learn` trong môi trường Python đang dùng. Trên Windows có thể thay `python3` bằng `py -3`.

```bash
python3 -m pip install numpy scikit-learn
python3 -m tools.current_model
```

Lệnh huấn luyện tạo `data/current-orders.csv` và hai tệp JSON trong `public/data/`. Dữ liệu gồm 365 ngày với tối thiểu 1.100 đơn mỗi quán mỗi ngày (bản hiện tại có 8.904.742 đơn), có đơn trong mọi khung giờ từ 07:00 đến 23:59. Mô phỏng phân bổ nhu cầu theo từng loại quán, ngày và giờ, rồi mô phỏng hàng đợi nhiều quầy theo thứ tự đến. Tệp CSV lưu một dòng trên mỗi đơn và được Git bỏ qua.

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
