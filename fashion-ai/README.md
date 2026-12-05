# Vận hành AI cho website thời trang

## Chuẩn bị dữ liệu và khởi động

Tạo `.venv` bằng Python 3.12. Môi trường demo dùng PyTorch `2.11.0+cu128`, torchvision `0.26.0+cu128`, OpenCLIP `3.3.0`, Transformers `5.20.2`, NumPy và Pillow. Cài bản PyTorch phù hợp với thiết bị chạy và cài lớp API từ `requirements-service.txt`.

```powershell
Set-Location .\fashion-ai
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-service.txt
```

Khôi phục từ dữ liệu AI đang vận hành trong workspace phát triển hoặc bản sao lưu được cung cấp riêng, giữ nguyên đường dẫn tương đối:

- `configs/admin-serving.json`, catalog và manifest của hai release được chọn. Khôi phục các đường dẫn trong `previousSelection` để có thể rollback.
- `artifacts/serving/admin-816e7d5b-c565-4785-a50f-a79b486febf2` và `artifacts/recommendations/admin-816e7d5b-c565-4785-a50f-a79b486febf2` cho MODA và similarity.
- `artifacts/releases/admin-b0a15371-6d41-4541-91a6-03c34e351f8e/cir` và `cp` trong cùng release cho truy xuất và gợi ý phối đồ.
- Hai file `complementary_clip_best.pth` và `compatibillity_clip_best.pth` trong `models/outfit-transformer/checkpoints/`, dependency CV trong `models/outfit-transformer/deps/` khi dùng gói local và các ảnh được bundle tham chiếu.
- Snapshot Hugging Face `HopitAI/moda-fashion-crossdomain` tại revision trong `configs/models/moda.json`, tải vào cache trước khi chạy offline. Giữ cache embedding và dữ liệu nguồn dùng bởi luồng đồng bộ Admin.

Từ `fashion-ai/`, chạy launcher và đối chiếu `indexVersion` từ readiness với con trỏ đã phục hồi:

```powershell
.\start-moda.ps1 -WithCir
Invoke-RestMethod http://127.0.0.1:8092/health/ready
Invoke-RestMethod http://127.0.0.1:8093/health/ready
```

`src/fashion_ai/` chứa API và bộ nạp model. `tools/build_admin_catalog.py` điều phối dựng chỉ mục. MODA dùng trọng số đã ghim trong cache Hugging Face trên máy. CP và CIR dùng checkpoint, cấu hình, mã nguồn upstream và thư viện tại `models/outfit-transformer/`. Giữ ảnh trong bundle đang phục vụ, snapshot `catalog-nam-nu.json` và hai ảnh trong `recovered-images/` để khởi tạo CIR và đồng bộ CP.

## Đồng bộ chỉ mục từ Admin

Khi sản phẩm đủ điều kiện bán, ngừng bán, bán lại hoặc thay đổi đầu vào AI, Admin gửi tác vụ cập nhật. Giá và tồn kho vẫn lấy từ database. Hệ thống dựng ứng viên cho tìm ảnh MODA, ma trận dùng chung của gợi ý tương tự và cá nhân hóa, CP và CIR. MODA, CIR và backend kiểm tra và nạp ứng viên trước khi chuyển phiên bản. Trạng thái `READY` xác nhận cả năm luồng cùng dùng phiên bản mới. Nếu nạp lỗi, phiên bản trước tiếp tục phục vụ và Admin cho phép thử lại.

- Manifest ứng viên nằm trong `artifacts/releases/<release>/manifest.json`. Backend là tiến trình ghi lựa chọn vào `configs/admin-serving.json`. Giữ toàn bộ đường dẫn mà manifest đang hoạt động tham chiếu.
- Trước khi có phiên bản Admin, backend dùng `app.product-detail.moda-index` làm ma trận chung cho gợi ý tương tự và cá nhân hóa. Khi khởi động lại, manifest Admin đã xác nhận có ưu tiên.
- `artifacts/embedding-cache/` lưu vector theo model và đầu vào. Bundle CP mới lưu thêm điểm từng cặp. Lần đầu nội dung CP thay đổi mà chưa có cache, hệ thống phải tạo vector và điểm cho các đầu vào CP chưa có. Các lần sau chỉ encode đầu vào mới và tính các cặp bị ảnh hưởng. Đọc số liệu từ `coverage.json` của MODA/CIR và `manifest.json` của CP.
- Chạy cả MODA và CIR khi dùng Admin. Với demo local, bật `-UncalibratedLocalPreview` qua launcher CIR hiện tại. Nếu hiệu chuẩn được bật, đặt file đúng phiên bản tại `configs/cir-calibrations/<cirVersion>.json` hoặc cấu hình `CIR_CALIBRATION_FILE`. Việc nạp ứng viên sẽ thất bại nếu chỉ mục chưa có cấu hình hiệu chuẩn tương ứng.

## Contract

Browser gửi multipart một trường `image`. Không gửi bộ lọc, keyword hoặc `top_k`.
API trả `requestId`, `model`, `indexVersion`, `indexedProductCount`,
`returnedProductCount`, `items`.

Mỗi item là `{ product, similarity, rank, matchedImage }`. `matchedImage` có
`imageKey`, `imageId` (nullable), `url`, `colorId` (nullable), hoặc `null` khi mapping
không còn hợp lệ. `product` không bị sửa cover hoặc biến thể màu để phục vụ tìm ảnh.

Python trả item `{ product_id, similarity, rank, matchedImage }`, trong đó ảnh gồm
`imageKey`, `sourceUrl`, `color_id`. Key là SHA-256 của indexVersion và chỉ số hàng;
không phải ID database. Chỉ backend nhận `sourceUrl`; browser chỉ nhận URL đã kiểm tra
thuộc đúng sản phẩm/màu hiện tại. Không gửi đường dẫn local ra API.

Score là cosine của ảnh thắng. Ranking lấy max score trên các ảnh đã có embedding
của từng sản phẩm. Đồng điểm giữ thứ tự gallery trong index. Python gửi toàn bộ
thứ hạng để backend lọc theo trạng thái `catalogEligible`, `published` và `purchasable`,
sau đó áp dụng ngưỡng và giới hạn kết quả.

Khi ảnh thắng không xác thực được: giữ score/rank, `matchedImage = null`, log có
requestId/indexVersion/productId/imageKey/colorId/reason. Browser dùng ảnh mặc định
của ProductCard. Khi URL ảnh thắng tải lỗi: thử ảnh mặc định rồi placeholder.

Lỗi có `code`, `message`; lỗi nghiệp vụ tại controller còn có `requestId`.
413 quá dung lượng, 415 định dạng không hỗ trợ, 400 ảnh hỏng/sai kích thước,
502 response AI sai contract, 503 AI bận/mất kết nối, 504 timeout. Lỗi multipart bị
chặn trước controller được global handler trả thông báo upload phù hợp.

## Tìm sản phẩm phối cùng trên website

Trang Tìm kiếm có hai tab tương tự và phối cùng. Tab phối cùng gửi ảnh tới
`POST /api/search/image/outfit` với một `sourceTypes` (`TOP`, `OUTERWEAR`, `PANTS`
hoặc `SKIRT`) do người dùng chọn. `GET /api/search/image/outfit/options` trả các
loại đích theo taxonomy. `targetTypes` nhận nhiều giá trị trong nhóm phối cùng.
Khi không gửi trường này, Spring dùng tất cả loại đích hợp lệ.

FastAPI trả thứ tự xếp hạng ở cấp biến thể màu. Spring lọc loại đích, khả năng
mua và tồn kho theo màu, sau đó khử trùng theo sản phẩm và giới hạn số kết quả.
Trang chi tiết dùng CP cho
`GET /api/products/{id}/outfit-suggestions?colorId=...`.

## Chạy CIR độc lập

Tiến trình CIR giữ API nội bộ `POST /v1/search/image/outfit` với ảnh, loại đồ và giới
tính. Địa chỉ mặc định là `http://127.0.0.1:8093`. Index và ngưỡng theo hai chiều
phối có phiên bản độc lập.

Từ thư mục gốc, tạo index bằng `fashion-ai/tools/build_outfit_cir_index.py` với
`--catalog` trỏ tới snapshot, `--index` trỏ tới bundle ảnh phục vụ MODA, và
`--output` trỏ tới thư mục mới. Có thể truyền nhiều `--cache` nếu ảnh gốc đã có trong
các cache local. Khởi động bản duyệt local bằng:

```powershell
.\fashion-ai\start-outfit-cir.ps1 -UncalibratedLocalPreview
```

Khi dùng file ngưỡng đã được chuẩn bị cho phiên bản CIR đang chạy, truyền `-CalibrationFile` cho launcher. `/health/ready` trả `calibrated` để phân biệt bản xem thử và bản đã xác lập ngưỡng.

## Phiên bản và kiểm thử

`configs/serving.json` xác định MODA ban đầu. Khi đồng bộ thành công, backend lưu manifest đang phục vụ cùng `previousSelection` trong `configs/admin-serving.json`. Nếu một dịch vụ nạp lỗi, backend phục hồi lựa chọn trước và kiểm tra lại phiên bản MODA, CIR. Bộ thu gom chạy dưới khóa đồng bộ Admin sau khi xác nhận thành công, chỉ xét thư mục do Admin tạo. Nó bảo vệ cả thư mục chứa artifact được dùng lại và bỏ qua việc thu gom khi không đọc được tham chiếu. Cache embedding dùng chung nằm ngoài phạm vi thu gom. Cache điểm cặp CP nằm trong bundle CP được giữ.

Từ thư mục `fashion-ai`, chạy bốn file test với Python hiện tại. Test model dùng catalog nhỏ, kiểm tra lần đầu, tái sử dụng vector và thu gom release.

```powershell
$env:PYTHONPATH=(Resolve-Path src).Path
.\.venv\Scripts\python.exe -B -m unittest discover -s tests
```

Khi chạy ca checkpoint thật, đặt `ADMIN_AI_MODEL_TEST=1` và `HF_HUB_OFFLINE=1` sau khi chuẩn bị model, cache và dependency tương ứng.
