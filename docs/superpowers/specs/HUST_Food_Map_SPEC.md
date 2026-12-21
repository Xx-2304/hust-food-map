# HUST Food Map — Đặc tả web đặt và nhận món tại Bách khoa Hà Nội

**Phiên bản 1.0 · Phạm vi đồ án môn học · Trạng thái đề xuất triển khai**

Sinh viên đang ở D3, có 35.000 đồng và còn 25 phút trước tiết tiếp theo. Web giúp sinh viên chọn món còn bán, biết đi đường nào, khi nào nên xuất phát và liệu có kịp quay lại lớp. Người bán nhận đơn theo sức phục vụ của bếp và xác nhận giao tại quầy bằng QR hoặc mã đơn.

## 1. Phạm vi và vai trò

| Vai trò | Quyền và màn hình |
|---|---|
| Sinh viên | Bản đồ và danh sách món, chi tiết quán, giỏ hàng, hẹn giờ, đơn của tôi và mã nhận món |
| Người bán | Bảng đơn của quán mình, thực đơn, công suất, đơn trực tiếp, xác nhận giao và thống kê |
| Người điều khiển demo | Tạo dữ liệu mô phỏng, điều chỉnh kịch bản và xem sai số trong môi trường thử nghiệm riêng |

**Phạm vi đã chốt** gồm 5 tính năng F01–F05. Bản đồ thay cho tủ thông minh. Sinh viên tự đến quầy nhận món. Thanh toán chỉ mô phỏng. Không triển khai tủ, giao tận nơi, camera đếm khách hay ứng dụng di động riêng. Chế độ mô phỏng phục vụ kiểm thử, tách khỏi 5 tính năng người dùng.

**Quy ước đề xuất cho bản đầu** gồm mỗi đơn thuộc một quán, khung nhận dài 5 phút, giao diện tiếng Việt, giá nguyên đồng và giờ Việt Nam. Các ngưỡng bên dưới là cấu hình khởi đầu để kiểm thử. Nhóm cần xác minh vị trí quán, cổng, giờ mở cửa và đường đi trước khi dùng ngoài thực địa.

## 2. Năm tính năng chính

### F01. Bản đồ quán ăn tương tác

- Hiển thị khuôn viên và khu vực lân cận trên Leaflet. Cho phép kéo, thu phóng và chuyển qua danh sách mà vẫn giữ bộ lọc.
- Xin quyền GPS khi người dùng chọn định vị. Luôn cho phép chọn giảng đường, cổng hoặc ghim điểm xuất phát thủ công. Khi GPS sai, cho đổi điểm bằng một thao tác.
- Mỗi ghim có tên, trạng thái bằng chữ và màu, khoảng cách đi bộ, giờ nhận sớm nhất và thời điểm cập nhật. Chạm để xem thực đơn, giờ bán, vị trí quầy và đường đi.
- Tải mạng đường đi bộ từ OpenStreetMap bằng OSMnx. Đối chiếu cổng mở, lối nội bộ, rào chắn và lối vào quán. Dùng Dijkstra hoặc A* theo thời gian đi bộ. Hiển thị nguồn bản đồ và ghi công phù hợp.
- Nếu dùng ảnh sơ đồ, cần hiệu chỉnh tỷ lệ và đánh dấu nút giao, cạnh đi bộ. Khi chưa có đường nối, hiển thị “Chưa xác định được đường đi” và loại khỏi xếp hạng theo thời gian. Không gán khoảng cách đường chim bay thành tuyến đi bộ.
- Đo mức tải bằng số phút làm việc đã cam kết chia cho số phút bếp có thể phục vụ trong 15 phút tới. Với nhiều khu chế biến, dùng tỷ lệ cao nhất. Xanh dưới 60%, vàng từ 60% đến dưới 100%, đỏ từ 100%, xám khi đóng hoặc tạm dừng. Hiển thị rõ đây là tải bếp ước tính.

**Nghiệm thu F01** — Từ chối GPS, chọn D3 và mở được tuyến tới quầy. Khi quán tạm dừng, ghim đổi trạng thái và khóa đặt mới trên cả bản đồ lẫn danh sách.

### F02. Tìm kiếm, lọc và đề xuất món

- Tìm theo tên món hoặc quán, hỗ trợ không dấu, chữ hoa và chữ thường. “com ga” phải tìm thấy “Cơm gà”.
- Lọc theo loại món, giá tối đa, khoảng cách, thời hạn nhận, tình trạng còn món và quán đang nhận đơn. Tính tổng giá gồm số lượng, tùy chọn và phụ phí đã biết.
- Áp dụng điều kiện bắt buộc trước khi xếp hạng. Mặc định ưu tiên giờ nhận sớm nhất, sau đó giá thấp hơn và quãng đường ngắn hơn. Cho đổi thứ tự theo giá hoặc khoảng cách.
- Khi có giờ học tiếp theo và vị trí lớp, trừ thời gian ăn, đi từ quán về lớp và dự phòng khỏi giờ vào lớp để tính hạn nhận. Nếu thiếu thông tin, chỉ đánh giá khả năng nhận đúng hạn.
- Hiển thị lý do đề xuất, chẳng hạn “Xa hơn 150 m nhưng nhận sớm hơn 6 phút”. Nếu không có kết quả, nêu bộ lọc cần nới và để người dùng tự quyết định.

**Nghiệm thu F02** — Với ngân sách 30.000 đồng, hệ thống loại món 28.000 đồng có tùy chọn bắt buộc 5.000 đồng. Món hết hàng biến mất khỏi danh sách còn bán.

### F03. Ước tính thời gian nhận món và gợi ý xuất phát

Hiển thị riêng số phút đi bộ, giờ món sẵn sàng, giờ nên đi và giờ dự kiến nhận xong. Trước khi đặt, ghi rõ đây là dự kiến. Sau khi đặt, lưu cả dự báo lúc xác nhận và dự báo mới nhất. Cảnh báo nếu có nguy cơ trễ giờ hẹn.

**Dữ liệu đầu vào**

| Thành phần | Nguồn |
|---|---|
| Thời gian làm món, số suất mỗi mẻ, thời gian đóng gói | Người bán đặt mặc định, sau đó cập nhật từ nhật ký bếp |
| Đơn đang làm, việc còn lại, đơn chờ và đơn hẹn | Trạng thái đơn và lịch sử sự kiện |
| Khách mua trực tiếp | Đơn nhập tại quầy và ước tính phần chưa ghi nhận |
| Năng lực bếp | Số vị trí làm việc độc lập, thiết bị dùng chung và lịch hoạt động |
| Thời gian đi bộ | Chiều dài tuyến đi bộ chia cho tốc độ, mặc định 1,2 m/s |

**Cách tính phiên bản đầu**

1. Khởi tạo thời gian từng món theo quán. Khi có thời điểm bắt đầu và kết thúc hợp lệ, cập nhật EWMA bằng công thức `mới = 0,3 × thực đo + 0,7 × cũ`. Tách thời gian xếp hàng khỏi thời gian chế biến. Chỉ cập nhật cấp món khi có số đo tương ứng. Với đơn nhiều món chỉ có mốc chung, lưu ở cấp đơn.
2. Theo dõi lượng khách theo quán, thứ và ô 15 phút trong 28 ngày gần nhất, ưu tiên tuần mới. Khi app phổ biến hơn, ước tính riêng phần khách ngoài app. Tránh cộng toàn bộ khách lịch sử vào số đơn hiện tại. Đơn trực tiếp đã nhập chỉ được tính một lần.
3. Dùng Min-Heap lưu thời điểm rảnh từng vị trí chế biến. Khởi tạo bằng thời gian còn lại của việc đang làm. Giữ năng lực cho đơn hẹn, xử lý đơn thường theo thứ tự đến. Thử chèn đơn mới trên bản sao lịch để báo giá thời gian. Xem thực đơn không giữ chỗ.
4. Các món cùng dùng một bếp phải chia sẻ lịch bếp. Các món có thể làm song song hoàn thành theo món xong cuối cùng. Cộng thời gian đóng gói một lần. Nếu chưa biết khả năng làm theo mẻ, mặc định xử lý tuần tự tại mỗi vị trí.
5. Tính lại khi có đơn mới, hủy đơn, bếp đổi công suất hoặc chuyển trạng thái. Không cho dự báo mới ghi đè giờ đã hẹn. Khi thiếu dữ liệu, hiện nhãn “Ước tính ban đầu”.

**Công thức cho đơn nhận sớm nhất** — Tất cả thời lượng dưới đây tính bằng phút kể từ hiện tại. Giả sử sinh viên có thể đi ngay và bếp chuẩn bị song song.

- `thời gian đến khi nhận xong = max(thời gian đến lúc món sẵn sàng, thời gian đi bộ) + thời gian giao tại quầy`
- `giờ nên đi = max(giờ hiện tại, giờ món sẵn sàng − thời gian đi bộ − dự phòng)`
- Với đơn hẹn, tính theo lịch bếp đã giữ và giờ quầy có thể giao. Nếu sinh viên chưa thể rời lớp, cộng thời gian chờ xuất phát vào thời gian đến quầy.

**Nghiệm thu F03** — Lúc 11:30, món cần 12 phút để sẵn sàng, đi bộ 5 phút, giao 1 phút và dự phòng 0 phút. Kết quả phải là đi lúc 11:37, món sẵn sàng lúc 11:42 và nhận xong lúc 11:43.

### F04. Đặt trước, hẹn giờ và nhận tại quầy

- Chọn số lượng, tùy chọn, ghi chú, giờ nhận sớm nhất hoặc khung hẹn. Nếu thêm món khác quán, hỏi trước khi đổi giỏ.
- Hiển thị tổng tiền, quầy nhận, thời gian và trạng thái từng khung. Khóa khung không đủ công suất, gợi ý khung gần nhất còn chỗ.
- Khi xác nhận, máy chủ kiểm tra lại giá, tồn, giờ bán và lịch bếp trong cùng giao dịch. Nếu giá đổi, yêu cầu xác nhận lại. Nếu hết suất, giữ giỏ và đề xuất phương án khác.
- Hỗ trợ trả tại quầy và chuyển khoản giả lập. Phân biệt đã thanh toán, chưa thanh toán, lỗi và hoàn tiền mô phỏng. Không tạo giao dịch ngân hàng thật.
- Theo dõi đơn, nhận thông báo trong web, xem lịch sử và đặt lại theo giá hiện tại. Sinh viên được hủy trước khi bếp bắt đầu làm. Hủy hợp lệ trả lại tồn và công suất.
- Khi món sẵn sàng, hiển thị QR dùng một lần và mã dự phòng. Người bán đúng quán xác nhận giao sau khi kiểm tra thanh toán. Mã sai, hết hạn hoặc đã dùng phải bị từ chối. Có quy trình đối chiếu thủ công khi camera lỗi.

**Nghiệm thu F04** — Hai người cùng đặt suất cuối chỉ một người thành công. Bấm xác nhận hai lần không tạo hai đơn. Quét lại QR đã dùng không thể giao lần hai.

### F05. Quản lý quán và điều tiết công suất

- Quản lý món, giá, ảnh, tồn, tùy chọn, thời gian làm, giờ mở cửa và trạng thái hết món.
- Bảng ba cột “Đơn mới”, “Đang chuẩn bị”, “Sẵn sàng”. Cột đầu chứa cả đơn đã nhận nhưng chưa bắt đầu, có nhãn phân biệt. Hiển thị mã, giờ hẹn, số suất, ghi chú, kênh đặt, thanh toán và cảnh báo trễ.
- Nhập nhanh đơn tại quầy, cập nhật số vị trí chế biến độc lập, giới hạn khung giờ và tạm dừng nhận đơn. Giữ nguyên đơn đã cam kết khi tạm dừng.
- Xác nhận, từ chối có lý do, bắt đầu làm, báo sẵn sàng, quét QR hoặc nhập mã giao. Khi khách đến muộn, hiển thị thời gian chờ và cho phép liên hệ theo quy trình quán.
- Tổng hợp đơn theo giờ, doanh thu từ đơn đã giao và đã thanh toán, món bán chạy, tỷ lệ hủy và sai số dự báo. Tách riêng giao dịch mô phỏng.

**Nghiệm thu F05** — Người bán thêm đơn trực tiếp, sinh viên thấy dự báo mới. Khi người bán báo hết món, hệ thống chặn cả yêu cầu đặt từ giỏ đã mở trước đó.

## 3. Luồng trạng thái và đồng bộ

| Trạng thái | Chuyển tiếp hợp lệ | Tác động |
|---|---|---|
| PLACED | ACCEPTED, REJECTED, CANCELLED | Giữ tồn và công suất khi đặt thành công |
| ACCEPTED | PREPARING, CANCELLED | Người bán đã nhận đơn |
| PREPARING | READY | Ghi thời điểm bắt đầu thực tế |
| READY | COLLECTED | Ghi giờ sẵn sàng, thông báo nhận món |
| COLLECTED | Kết thúc | Ghi giờ giao và vô hiệu hóa mã |
| REJECTED, CANCELLED | Kết thúc | Nhả phần đã giữ, ghi lý do, xử lý thanh toán giả lập |

Máy chủ kiểm tra quyền, phiên bản đơn và trạng thái trước mọi thay đổi. Ghi nhật ký gồm người thao tác, trạng thái cũ, trạng thái mới và giờ máy chủ. Gửi cập nhật sau khi giao dịch thành công. Khi mất kết nối, hiển thị giờ đồng bộ cuối và tải lại dữ liệu khi kết nối trở lại.

## 4. Kiến trúc và dữ liệu đề xuất

- **Web** dùng React, TypeScript, Tailwind CSS và Leaflet. Thiết kế ưu tiên điện thoại của sinh viên và màn hình rộng tại quầy. Dùng được từ chiều rộng 360 px, có nhãn chữ cho trạng thái, hỗ trợ bàn phím và thông báo lỗi rõ ràng.
- **Máy chủ** dùng FastAPI, WebSocket và PostgreSQL. Có thể dùng SQLite cho demo một máy, cần kiểm tra riêng tình huống đặt đồng thời. SimPy chạy độc lập để tạo kịch bản.
- **Quyền riêng tư** chỉ dùng vị trí khi được đồng ý. Cho phép chọn điểm thủ công, mặc định không lưu lịch sử GPS. Máy chủ giới hạn quyền theo tài khoản và quán. QR không chứa thông tin cá nhân.
- **Thời gian** lưu mốc UTC, hiển thị theo Asia/Ho_Chi_Minh. Dùng đồng hồ mô phỏng riêng khi tăng tốc demo.

| Bảng | Dữ liệu tối thiểu |
|---|---|
| users, store_members | Tài khoản, vai trò, quán được quản lý |
| stores, stations | Vị trí quầy, giờ mở, trạng thái, công suất từng khu |
| locations, paths | Điểm đầu, điểm cuối, hình học, độ dài, điều kiện đi bộ |
| menu_items, item_options | Giá, tồn, thời gian mặc định, EWMA, khu chế biến |
| time_slots | Khung giờ, năng lực, phần đã giữ |
| orders, order_items | Người đặt, kênh, quán, giờ hẹn, giá khi mua, số lượng, ghi chú, trạng thái |
| order_events, payments, pickup_codes | Mốc thao tác, thanh toán, mã nhận, hạn và thời điểm sử dụng |
| predictions | Giờ dự đoán, giờ sẵn sàng dự kiến, giờ nhận dự kiến, phiên bản thuật toán, dữ liệu đầu vào lúc dự đoán |
| demand_history, simulation_runs | Lượng khách theo kênh, nguồn dữ liệu, kịch bản, seed, cấu hình và kết quả |

Dữ liệu vận hành và mô phỏng cần tách riêng theo môi trường hoặc mã lần chạy. Gắn nguồn cho dữ liệu nhập từ bản đồ, khảo sát và dữ liệu tự sinh. Không dùng đơn giả làm minh chứng người dùng thật.

### API tối thiểu

| Phương thức và đường dẫn | Chức năng |
|---|---|
| GET /stores, GET /stores/{id}/menu | Danh sách quán, mức tải, thực đơn |
| GET /routes, GET /search | Tuyến đi bộ và tìm món đa tiêu chí |
| POST /quotes | Tính giá, giờ nhận, giờ xuất phát và khung khả dụng cho cả giỏ |
| POST /orders, GET /orders/{id} | Tạo đơn với khóa chống trùng và xem trạng thái |
| PATCH /orders/{id}/status | Chuyển bước, hủy hoặc từ chối kèm lý do |
| POST /pickup/confirm | Xác minh mã và hoàn tất giao trong cùng giao dịch |
| PATCH /stores/{id}/capacity, PATCH /menu-items/{id} | Cập nhật khả năng phục vụ, giá và tồn |
| POST /simulations, GET /simulations/{id}/metrics | Chạy thử và đọc kết quả theo từng thuật toán |

## 5. Mô phỏng và kiểm thử dự đoán

**Dữ liệu đề xuất** — Bắt đầu với 3 quán, 12 món và 2 điểm xuất phát để kiểm tra bằng tay. Sau đó tăng lên 15–20 quán, 150–250 món, 90 ngày và 50.000–100.000 lượt mua giả lập. Có thể thay thế dần bằng dữ liệu vận hành có nguồn gốc rõ ràng.

**Bảng điều khiển demo** — Chọn ngày, giờ, tốc độ ×1/×5/×10/×60, lượng khách, tỷ lệ đặt online, số vị trí làm việc, thời gian chế biến, đóng quán và hết món. Cho tạm dừng, chạy lại cùng seed và xuất CSV.

**Nguyên tắc đánh giá**

1. Môi trường mô phỏng sinh khách, thời gian làm và sự cố độc lập với thuật toán dự đoán. Mô hình chỉ được đọc dữ liệu đã có tại lúc đưa ra dự báo.
2. So sánh trung bình cố định, EWMA và EWMA kết hợp hàng đợi trên cùng đơn, cùng lịch phục vụ. Thử thêm Random Forest và LightGBM khi đã đủ dữ liệu. Nếu mô hình dự đoán trực tiếp từ đặt đến sẵn sàng thì không cộng hàng đợi lần nữa.
3. Chia ngày 1–54 để khởi tạo, 55–72 để chọn tham số, 73–90 để kiểm thử cuối. Trong giai đoạn kiểm thử chỉ cập nhật từ sự kiện đã xảy ra. Lặp lại với nhiều seed và báo cáo độ biến động.
4. Đánh giá dự báo ban đầu cho đơn nhận sớm bằng chênh lệch giữa giờ READY thực tế và giờ READY dự kiến. Đo riêng thời gian giao tại quầy và độ đúng hẹn. Phân tích đơn hẹn, đơn hủy, khách đến muộn và đơn thiếu mốc riêng.
5. Theo dõi MAE, RMSE, sai lệch có dấu, P90 sai số tuyệt đối và tỷ lệ dự đoán trong ±3 phút theo quán và giờ cao điểm. Mục tiêu thử nghiệm ban đầu là MAE ≤ 3 phút và ít nhất 85% đơn sai không quá 3 phút. Chưa có kết quả thực nghiệm.
6. Kiểm tra khả năng thích nghi khi lượng khách tăng 50%, một bếp ngừng hoạt động hoặc tỷ lệ đặt qua app tăng từ 10% lên 80%. Đo số đơn cần để sai số trở lại ngưỡng mục tiêu.
7. Chạy riêng bài toán trước và sau khi có app với cùng nhu cầu ban đầu. So sánh thời gian chờ tại quầy, thời gian di chuyển, số đơn hoàn thành và tỷ lệ bỏ hàng. Cho phép hành vi chọn quán thay đổi theo dự báo. Báo cáo cả trường hợp kết quả kém đi.

**Mở rộng sau bản đầu** — Thử LightGBM dự đoán P10, P50, P90 và đo tỷ lệ thời gian thực tế nằm trong khoảng P10–P90. Thử chính sách ưu tiên món ngắn có tăng ưu tiên theo thời gian đã chờ (WSPT + Aging) trong thí nghiệm riêng, có ràng buộc giờ hẹn.

## 6. Kịch bản demo xuyên suốt

| Bước | Thao tác | Kết quả cần quan sát |
|---|---|---|
| 1 | Sinh viên chọn D3, tìm “com ga”, ngân sách 35.000 đồng | Hiện các món hợp lệ, tuyến đi và thời gian nhận |
| 2 | Người bán thêm 10 đơn tại quầy gần nhất | Bếp tính lại tải, bản đồ và giờ nhận cập nhật, thứ tự có thể đổi |
| 3 | Sinh viên thử khung đầy rồi chọn khung còn chỗ | Khung đầy bị khóa, đơn mới đến đúng quán |
| 4 | Người bán xác nhận, bắt đầu làm và báo sẵn sàng | Hai màn hình đồng bộ, ghi đủ các mốc |
| 5 | Quét QR rồi thử lại cùng mã | Lần đầu giao thành công, lần hai bị từ chối |
| 6 | Mở bảng kiểm thử và giảm công suất bếp | Xem dự báo so với kết quả mô phỏng và sai số theo thời gian |

**Kiểm thử người dùng dự kiến** — Mời 4 sinh viên và 2 người bán thử giao diện. Ghi thời gian hoàn thành nhiệm vụ, số lỗi, điểm khó hiểu và phản hồi từng người. Để trống kết quả cho đến khi thử thật. Tách đánh giá khả năng sử dụng khỏi kiểm thử độ chính xác trên nhiều đơn.

**Điều kiện hoàn thành bản demo** — Chạy được trên hai phiên trình duyệt, hoàn tất F01–F05, không bán vượt tồn hoặc công suất khi đặt đồng thời, không giao trùng, có dữ liệu khởi tạo và hướng dẫn chạy lại. Lưu kết quả kiểm thử kèm cấu hình và nêu rõ giới hạn của dữ liệu mô phỏng.

## 7. Dự án tham khảo

- [HustNav](https://github.com/VietInnotech/HustNav) và [OSMnx](https://github.com/gboeing/osmnx) cho bản đồ, đồ thị và tuyến đi bộ.
- [CampusEats](https://github.com/Ravindu-Dev/CampusEats) cho luồng đặt trước và nhận tại quầy.
- [QueueSense](https://github.com/Hack-Teamer/Canteen-queue-predictor) cho mô phỏng, dự báo khoảng chờ và lịch sinh viên.
- [ZeroWait](https://github.com/SamriddhaDas/ZeroWait) cho mô hình thời gian chuẩn bị món.
- [Campus Bites](https://github.com/Pleasurethe/campus-bites-College-Canteen-Queue-Optimizer) cho chính sách xếp hàng.

Các đường dẫn phục vụ nghiên cứu thiết kế. Kiểm tra giấy phép mã nguồn và dữ liệu từng kho trước khi tích hợp.
