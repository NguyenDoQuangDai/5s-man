# Fashion Backend

Backend Spring Boot xử lý tài khoản, catalog, giỏ hàng, đơn hàng, tồn kho, review, thanh toán, vận chuyển, chatbot và tích hợp AI.

## Chạy với PostgreSQL đã khôi phục

Khôi phục backup sau V23 và thiết lập `.env` theo [README tổng](../README.md). Từ thư mục `fashion-backend`, khởi động JAR với `--spring.flyway.enabled=false --spring.jpa.hibernate.ddl-auto=validate`. Chạy hai dịch vụ MODA/CIR theo README AI trước khi thử các chức năng liên quan. Giữ `uploads/reviews` đi cùng backup để ảnh review hiện có hiển thị được.

Dùng Java 17 trở lên và Maven Wrapper. Trước khi package hoặc thay JAR, dừng JVM đang dùng chính JAR đó. Có thể build trong một bản sao nguồn riêng để giữ tiến trình hiện tại.

## Cài đặt mới và khôi phục catalog

- Các migration Flyway được giữ để dựng schema mới và chạy kiểm thử tích hợp. Dùng cấu hình khởi động ở trên cho DB demo đã khôi phục đủ schema và dữ liệu.
- Với môi trường demo, khôi phục bản dump catalog đã phân loại và thư mục uploads. Giữ cấu hình, bundle AI và cache tương ứng với bản khôi phục. Kiểm tra số sản phẩm, biến thể và các endpoint catalog trước khi dùng bản restore.
- Thay đổi catalog xuất hiện trên website sau khi lưu. Để cập nhật các chỉ mục AI, gửi `POST /api/admin/products/{id}/ai-sync` bằng tài khoản Admin cho một sản phẩm đã phát hành, rồi xem trạng thái hoặc độ phủ tại `GET .../ai-sync` và `GET .../ai-sync/check`.

## Cấp hoặc thu hồi vai trò ADMIN qua PostgreSQL

Thao tác này dành cho người vận hành có quyền quản trị PostgreSQL. Tài khoản đăng ký mới nhận vai trò `USER`. Trang quản trị người dùng hiển thị vai trò ở chế độ chỉ đọc.

Trong `psql`, xác nhận database đúng với môi trường cần thao tác. Điền UUID tài khoản cần xử lý và mở giao dịch để đối chiếu tài khoản cùng vai trò hiện tại.

```sql
\set account_id '00000000-0000-0000-0000-000000000000'
BEGIN;
SELECT current_database();
SELECT u.id, u.email, u.enabled, r.name AS role
FROM public.users u
LEFT JOIN public.user_roles ur ON ur.user_id = u.id
LEFT JOIN public.roles r ON r.id = ur.role_id
WHERE u.id = :'account_id'::uuid;
```

Để cấp `ADMIN`, thêm liên kết tới vai trò đã có. Các vai trò khác của tài khoản được giữ nguyên.

```sql
INSERT INTO public.user_roles (user_id, role_id)
SELECT u.id, r.id
FROM public.users u
CROSS JOIN public.roles r
WHERE u.id = :'account_id'::uuid AND r.name = 'ADMIN'
ON CONFLICT (user_id, role_id) DO NOTHING;
```

Để thu hồi `ADMIN`, xác nhận trước rằng còn ít nhất một Admin hoạt động khác. Nếu tài khoản chỉ có `ADMIN` và cần tiếp tục sử dụng như khách hàng, chạy câu lệnh cấp vai trò ở trên với `r.name = 'USER'` trong cùng giao dịch. Câu lệnh sau xóa riêng liên kết `ADMIN`.

```sql
DELETE FROM public.user_roles ur
USING public.roles r
WHERE ur.user_id = :'account_id'::uuid
  AND ur.role_id = r.id AND r.name = 'ADMIN';
```

Chạy lại truy vấn kiểm tra vai trò trước khi `COMMIT`. Nếu nhầm tài khoản hoặc vai trò, dùng `ROLLBACK`. Backend đọc quyền hiện hành ở lần gọi API kế tiếp. Tài khoản nên đăng nhập lại để giao diện nhận quyền mới.

## Cấu hình và phụ thuộc

.env chứa cấu hình thật trên máy. Các nhóm cấu hình phục vụ PostgreSQL, JWT, SMTP, Google đăng nhập, URL frontend/backend, upload review, nhà cung cấp địa chỉ/vận chuyển, Gemini và thanh toán. Đối chiếu tên biến tại application.properties, @Value và các lớp @ConfigurationProperties. Tên biến trong .env cần khớp ánh xạ mà Spring đọc.

Maven giữ Spring Web, JPA, Security, Validation, Mail, Actuator, PostgreSQL, JWT, Jackson, WebP ImageIO và Google API client. ImageIO được dùng để xác minh ảnh WebP, Google client phục vụ đăng nhập Google. Các thư viện runtime và auto-configuration có thể được dùng mà không có import trực tiếp. Flyway và test migration được giữ đến đợt chuẩn bị database bàn giao.

## Chatbot

Chatbot dùng Gemini để hiểu yêu cầu và viết lời tư vấn. Dashboard đọc `APP_GEMINI_API_KEY` và `APP_GEMINI_MODEL` từ `.env`. Spring ánh xạ hai biến này sang `app.chat.gemini.*`.

1. `ChatCriteriaParser` xác thực các thay đổi Gemini trích xuất từ câu hiện tại. Mỗi thay đổi cần có trích dẫn nguyên văn. Backend kiểm tra mã taxonomy, dữ liệu có cấu trúc và số tiền, rồi ghép các thay đổi với tiêu chí đã xác thực từ lượt trước.
2. `ChatProductSearchService` lọc sản phẩm đang bán theo taxonomy, tiêu chí, giá và tồn kho của cùng biến thể. Backend xếp hạng toàn bộ kết quả hợp lệ rồi chốt số thẻ theo số mẫu yêu cầu và số mẫu hiện có. Mặc định 5 thẻ, tối đa 10. Số chiếc cần mua là tiêu chí tồn kho riêng. Ngân sách tổng áp dụng khi khách đặt nhiều chiếc cùng biến thể. Chất liệu và dịp sử dụng được đối chiếu với mô tả hoặc tag catalog.
3. `ChatReplyService` gửi dữ kiện của các thẻ đã chốt cho Gemini viết lời tư vấn. JSON trả về chỉ chứa `reply`. Backend xác thực các tham chiếu giá, màu, size hoặc chất liệu được nhắc. Số lượng và thứ tự thẻ do Backend quyết định. Khi Gemini viết lời tư vấn lỗi, Backend dùng một câu ngắn kèm danh sách đã chốt. Lượt hỏi lại và lượt không có mẫu kết thúc sau bước đọc yêu cầu, giữ tiêu chí người dùng.

`POST /api/chat` nhận `message`, tối đa sáu tin nhắn `history` và `context` tùy chọn. Gửi lại `context` đã nhận để tiếp tục tinh chỉnh. Token chỉ mang tiêu chí tìm kiếm đã xác thực, được ký bằng khóa dẫn xuất từ `app.jwt.secret`, hết hạn sau 30 phút và được widget giữ trong `sessionStorage`. Nút Reset xóa token và lịch sử.

Hai bước Gemini dùng chung ngân sách thời gian mặc định 15 giây (`app.chat.timeout-seconds`). Bước trích xuất có thể thử lại một lần khi gặp lỗi tạm thời. Khi trích xuất thất bại do cấu hình, kết nối, quota hoặc timeout, chatbot báo tạm thời không khả dụng và các API khác tiếp tục hoạt động. Khi JSON hoặc tiêu chí bị từ chối, chatbot hỏi lại. Log ghi thời gian và token từng bước từ Gemini, cùng thời gian tra cứu và tổng thời gian xử lý.

Chạy test chatbot bằng `mvnw.cmd "-Dtest=Chat*Test,GeminiChatClientTest" test` trên Windows. Test tự động dùng phản hồi Gemini giả và catalog fixture.

## AI catalog

MODA phục vụ trên 8092, CIR trên 8093. Backend có thể cấu hình app.image-search.ai-url và app.image-search.cir-url. Đồng bộ sản phẩm qua Admin dựng ứng viên và chuyển phiên bản cho tìm ảnh, ma trận gợi ý tương tự/cá nhân hóa, CP và CIR. Giữ snapshot, artifact và cache được manifest tham chiếu. Hướng dẫn model và release ở [README của AI](../fashion-ai/README.md).

Mặc định ma trận chung nằm tại ../fashion-ai/artifacts/recommendations/catalog-1682-product-detail và CP tại ../fashion-ai/artifacts/outfit-compatibility/catalog-1682-cp khi chạy từ thư mục backend. Sau đồng bộ, configs/admin-serving.json của AI xác định bộ đã xác nhận. Số sản phẩm thay đổi theo catalog.

## Tồn kho và bảo trì dữ liệu

InventoryService kiểm soát khóa sản phẩm/biến thể, inventoryRevision và lịch sử stock_movements. Admin sửa tồn kho theo revision để phát hiện cập nhật đồng thời. Đặt hàng, hủy đơn và xử lý thanh toán dùng nghiệp vụ tồn kho hiện hành. initializeUnknown vẫn cần cho Admin nhập số dư ban đầu của biến thể chưa xác định tồn kho.

Giữ schema và dữ liệu lịch sử `inventory_campaigns` cùng `stock_movements` để đối soát. `CatalogExpansionTest` nằm cùng fixture phát triển trong workspace lưu trữ.

## Địa chỉ và vận chuyển

| Biến | Giá trị mặc định | Ý nghĩa |
| --- | --- | --- |
| `GEOAPIFY_API_KEY` | rỗng | Key backend; bắt buộc khi cần Geoapify |
| `GEOAPIFY_BASE_URL` | `https://api.geoapify.com` | Endpoint cấu hình server, không do client chọn |
| `GEOAPIFY_TIMEOUT_SECONDS` | `4` | Timeout mỗi request, giới hạn bởi deadline checkout |
| `GEOAPIFY_ROUTING_MODE` | `scooter` | Chấp nhận scooter hoặc motorcycle |
| `ADDRESS_PROVIDER_MODE` | `geoapify-first` | Chế độ tìm địa chỉ |
| `SHIPPING_PROVIDER_MODE` | `geoapify-first` | Chế độ tìm tuyến |
| `GOGODUK_TIMEOUT_SECONDS` | `2` | Timeout GoGoDuk, giảm chờ khi primary hỏng |

Hai mode độc lập nhận `geoapify-first` (Geoapify → GoGoDuk), `auto` (GoGoDuk → Geoapify, giữ tương thích), `gogoduk-only`, `geoapify-only`. `.env` local đặt `geoapify-first` cho cả hai. Khởi động lại backend sau khi đổi mode; biến môi trường của tiến trình có thể ghi đè .env. Để tắt fallback tạm thời, dùng mode only của provider đang hoạt động.



- `/api/addresses/suggest`: mặc định Geoapify trước, chuyển GoGoDuk khi timeout/lỗi kết nối/429/5xx/schema hỏng hoặc lỗi cấu hình. Không tự chuyển khi provider trả kết quả rỗng hợp lệ hoặc input bị backend xác định sai.
- `/api/addresses/resolve`: phân giải theo source của lựa chọn, không đổi ID giữa provider. GoGoDuk resolve thành công cấp selectionToken trong result; frontend gửi token này ở quote/checkout. HTTP 4xx chưa phân loại từ upstream không bị mặc định coi là địa chỉ sai.
- Snapshot cả hai nguồn gắn session, source và placeId, có hạn 15 phút, không gia hạn khi đọc. Giữ tương thích token Geoapify đang tồn tại. Quote/checkout dùng snapshot server còn hạn mà không resolve bên ngoài lại; dữ liệu client không quyết định vị trí tính phí. Snapshot vẫn dùng được khi mode hoặc circuit thay đổi.
- Token thiếu/sai/hết hạn hoặc không khớp source/session/placeId trả `ADDRESS_RESELECT_REQUIRED`. Lỗi provider tạm thời giữ lựa chọn để thử lại. Request GoGoDuk cũ không có token vẫn resolve server; nếu provider lỗi thì trả lỗi tạm thời, không đổi sang Geoapify bằng cùng ID.
- Geoapify dùng `scooter` mặc định và thử `motorcycle` trong cùng yêu cầu nếu Geoapify báo vượt giới hạn khoảng cách của `scooter`. Báo giá dùng khoảng cách theo mét của tuyến thành công và lưu đúng phương tiện trả về.
- Công thức phí giữ nguyên: 5 km đầu miễn phí; mỗi km vượt ngưỡng làm tròn lên tính 3.000 đ; trần 50.000 đ.
- Giá thay đổi giữa báo giá và tạo đơn trả 409 với quote mới để khách xác nhận. Không có tuyến/lỗi cả hai provider không mặc định phí 0.
- Frontend loại response trả trễ, hủy quote khi sửa/chọn lại địa chỉ, gửi source/token và hiển thị attribution Geoapify/OSM.


## VNPay sandbox

Spring đọc `VNPAY_ENABLED` và `VNPAY_HASH_SECRET` từ môi trường hoặc `.env` và ánh xạ vào `app.vnpay.*`. Dashboard dùng cấu hình đó khi chạy backend. `VNPAY_ENABLED` mặc định là `false`. Khi bật sandbox, cung cấp HashSecret của merchant trong cấu hình local.

`start-vnpay.ps1` là cách chạy riêng bằng Maven với cờ VNPay bật. Khi `.env` đã bật sandbox, có thể chạy backend trực tiếp từ Dashboard.

Hệ thống dùng endpoint sandbox https://sandbox.vnpayment.vn/paymentv2/vpcpay.html. Return URL đưa người dùng về /payment-result trên frontend. IPN cần URL công khai truy cập được từ nhà cung cấp. Đối chiếu returnUrl/ipnUrl và mã merchant trong VnpayConfig cùng cấu hình local khi tự nghiệm thu. Giữ kiểm tra chữ ký, số tiền, thời hạn, xử lý callback lặp và trạng thái đơn trong các test VNPay/PaymentIntegrationTest. Tính năng QueryDR và hoàn tiền tự động chưa được triển khai.

## Thống kê Dashboard Admin

`GET /api/admin/dashboard` là API chỉ đọc dành cho admin. Ba tổng sản phẩm, đơn hàng và người dùng tính trên toàn hệ thống. Doanh thu và số đơn đã thanh toán dùng 30 ngày lịch Việt Nam gần nhất, gồm hôm nay. Biểu đồ lấy 7 ngày cuối của cùng kỳ. Hôm nay chỉ tính đến thời điểm Backend xử lý yêu cầu.

COD và VNPay dùng chung điều kiện. Mỗi đơn `PAID` chưa bị hủy, không cần đối soát, có `paidAt` trong kỳ và có tổng tiền hữu hạn, từ 0 trở lên, được đếm một lần. Doanh thu cộng `orders.total` gồm phí giao hàng. Đơn COD cũ được migration V16 gán `PAID` nhưng thiếu `paidAt` vẫn nằm trong tổng số đơn hàng và được loại khỏi cả hai thống kê theo kỳ. Ngày đặt đơn và ngày cập nhật đơn giữ nguyên ý nghĩa riêng.

## Kiểm thử

Chạy test bị ảnh hưởng bằng Maven Wrapper với -Dtest và pha test. Các test tích hợp PostgreSQL có cờ môi trường cùng URL allowlist riêng trong mã test. Kiểm tra đúng cluster thử trước khi bật các test đó. Test chatbot dùng HTTP server giả để kiểm tra response, timeout, lỗi và giới hạn nội dung.

Xem các lệnh chạy bộ kiểm thử bàn giao trong [README tổng](../README.md#kiểm-thử-phục-vụ-khóa-luận).
