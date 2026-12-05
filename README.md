# 5S Man

5S Man là hệ thống thương mại điện tử thời trang với giỏ hàng, COD, VNPAY Sandbox, đánh giá và quản trị. Hệ thống dùng MODA để tìm sản phẩm tương tự, OutfitTransformer để tìm và gợi ý phối đồ, ma trận độ tương tự để cá nhân hóa và Gemini để tư vấn qua hội thoại.

| Thư mục | Thành phần |
|---|---|
| `fashion-backend/` | Java 17+, Spring Boot, PostgreSQL và Flyway |
| `fashion-frontend/` | React, Vite và Playwright |
| `fashion-ai/` | Python 3.12, FastAPI, MODA và OutfitTransformer |

## Khôi phục dữ liệu demo

1. Dùng backup PostgreSQL đầy đủ sau V23 được cung cấp riêng. Xác minh SHA-256 theo hồ sơ bàn giao. Với archive PostgreSQL, dùng `pg_restore --list` để kiểm tra nội dung trước khi khôi phục.
2. Tạo một database đích mới, sau đó khôi phục archive bằng `pg_restore --exit-on-error --single-transaction --no-owner --no-privileges -d <db-demo> <backup.dump>`. Đối chiếu phiên bản thành công mới nhất trong `flyway_schema_history` là `23`. Chép thư mục `uploads` đi kèm vào `fashion-backend/uploads/` để phục vụ ảnh đánh giá.
3. Trong Backend, sao chép `.env.example` thành `.env`, đặt `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` và tạo `JWT_SECRET` riêng. Đặt cấu hình tài khoản demo và các nhà cung cấp cần sử dụng. Trong Frontend, dùng `.env.local` để đặt Google client ID nếu trình diễn OAuth và `VITE_PROTECTED_ADMIN_EMAIL` để giữ khóa nút vô hiệu hóa đối với tài khoản quản trị được bảo vệ. Khôi phục chỉ mục AI theo [README AI](fashion-ai/README.md).

## Khởi động

Sau khi chuẩn bị `.venv` và dữ liệu AI, chạy từ thư mục gốc:

```powershell
.\fashion-ai\start-moda.ps1 -WithCir
```

Trong terminal Backend, từ `fashion-backend/`:

```powershell
.\mvnw.cmd -DskipTests package
java -jar target/fashion-backend-0.0.1-SNAPSHOT.jar --spring.flyway.enabled=false --spring.jpa.hibernate.ddl-auto=validate
```

Trong terminal Frontend, từ `fashion-frontend/`:

```powershell
npm ci
npm run dev
```

Mở `http://localhost:5173`. Backend dùng cổng `8080`, MODA dùng `8092` và CIR dùng `8093`. `npm run build` tạo bản build Frontend.

## Kiểm thử phục vụ khóa luận

- **Backend nhanh**. Từ `fashion-backend/`, chạy `.\mvnw.cmd "-Dtest=AuthServiceRegistrationTest,CatalogSearchTextTest,CheckoutShippingTest,ImageSearchServiceTest,ProductDetailRecommendationsTest,ChatServiceTest,RecommendationServiceTest,AdminCatalogSyncWorkerTest" test`.
- **Backend tích hợp**. Dùng một PostgreSQL thử có `phase3_test` ở `127.0.0.1:55439`, với tài khoản fixture mà `PaymentIntegrationTest` khai báo. Đặt `$env:PHASE3_TEST_DB_URL='jdbc:postgresql://127.0.0.1:55439/phase3_test'`, rồi chạy `.\mvnw.cmd "-Dtest=PaymentIntegrationTest" test`. Lớp tự dựng schema bằng các migration có sẵn. Dùng `-Dtest=Class#method` để chọn ca và đọc số test bị skip sau lượt chạy.
- **Frontend**. Từ `fashion-frontend/`, cài Microsoft Edge, đặt `$env:PLAYWRIGHT_CHANNEL='msedge'`, rồi chạy `npx playwright test`. Để trình diễn nhanh, chọn `tests/product-reviews.spec.cjs` hoặc `tests/personalization.spec.cjs`.
- **AI**. Từ `fashion-ai/`, đặt `$env:PYTHONPATH=(Resolve-Path src).Path`, rồi chạy `.\.venv\Scripts\python.exe -B -m unittest discover -s tests`. Ca checkpoint thật cần `ADMIN_AI_MODEL_TEST=1` và đủ dữ liệu model.

Danh mục ca, bằng chứng và runner API thật, đo tải, V23, MODA, CIR và cá nhân hóa của Chương 4 được lưu cùng workspace phát triển và bản sao lưu khóa luận. Dùng các fixture đã ghi trong hồ sơ đó để tái lập các phép thử.
