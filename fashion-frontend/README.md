# Fashion Frontend - Giao Diện Thương Mại Điện Tử Thời Trang Hiện Đại

Đây là repository giao diện người dùng (Frontend) của dự án Website Thời trang. Ứng dụng được xây dựng với trải nghiệm người dùng tối ưu, giao diện hiện đại và tích hợp đầy đủ các tính năng của một hệ thống e-commerce thực thụ.

---

## 💻 Công Nghệ Sử Dụng

Dự án sử dụng các công nghệ hiện đại nhất trong hệ sinh thái React:

- **Framework:** [React 18](https://reactjs.org/)
- **Build Tool:** [Vite](https://vitejs.dev/) (Nhanh và tối ưu hơn CRA)
- **Styling:** [Tailwind CSS](https://tailwindcss.com/) (Utility-first CSS framework)
- **Routing:** [React Router DOM v6](https://reactrouter.com/)
- **Form Management:** [React Hook Form](https://react-hook-form.com/)
- **Validation:** [Zod](https://zod.dev/) (Type-safe schema validation)

---

## 🌟 Tính Năng Nổi Bật

### 1. Trải Nghiệm Mua Sắm (Customer Flow)
- **Trang chủ:** Banner nổi bật, danh mục sản phẩm xu hướng.
- **Tìm kiếm & Bộ lọc:** Tìm kiếm sản phẩm thông minh, lọc theo giới tính, loại, khoảng giá.
- **Chi tiết sản phẩm:** Xem thông tin, chọn màu sắc/kích thước với hình ảnh tương ứng.
- **Giỏ hàng:** Quản lý giỏ hàng (thêm/sửa/xóa), hỗ trợ khách vãng lai (Guest Cart).
- **Thanh toán:** Quy trình checkout nhanh chóng, xác nhận đơn hàng qua email.

### 2. Quản Lý Tài Khoản (Auth & Profile)
- Đăng ký/Đăng nhập với validation chặt chẽ.
- Xác thực tài khoản qua Email và khôi phục mật khẩu.
- Quản lý hồ sơ cá nhân: Cập nhật thông tin, sở thích thời trang.
- Lịch sử đơn hàng: Theo dõi trạng thái các đơn hàng đã mua.

### 3. Trợ Lý AI Chatbot
- Tích hợp khung chat thông minh hỗ trợ tư vấn sản phẩm (Kết nối với Gemini API từ Backend).
- Gợi ý sản phẩm trực tiếp trong khung chat.

### 4. Bảng Quản Trị (Admin Dashboard)
- Thống kê tổng quan tình hình kinh doanh.
- Quản lý sản phẩm (CRUD): Thêm mới, cập nhật kho, quản lý màu sắc/size.
- Quản lý đơn hàng: Cập nhật trạng thái xử lý đơn.
- Quản lý người dùng gồm khóa/mở tài khoản và xem vai trò, sở thích mua sắm ở chế độ chỉ đọc.

---

## 🏗️ Cấu Trúc Thư Mục

```text
src/
├── components/   # Các thành phần giao diện dùng chung
├── ui/           # Tệp đầu vào Tailwind CSS
├── pages/        # Các trang chính (Home, Cart, ProductDetail...)
│   ├── auth/     # Luồng xác thực (Login, Register...)
│   └── admin/    # Luồng quản trị (Dashboard, Inventory...)
├── lib/          # Hàm gọi API bằng fetch và các tiện ích
├── styles.css    # CSS dùng chung
└── main.jsx      # Entry point của ứng dụng
```

---

## 🛠️ Cài Đặt & Khởi Chạy

### Yêu cầu:
- [Node.js](https://nodejs.org/) (Phiên bản 18 trở lên)
- [npm](https://www.npmjs.com/)

### Các bước thực hiện:

1. **Cài đặt dependencies từ `package-lock.json`** trong thư mục `fashion-frontend`.
   ```bash
   npm ci
   ```

2. **Khởi động backend** tại `http://127.0.0.1:8080`. Khi phát triển, Vite chuyển tiếp yêu cầu `/api` tới địa chỉ này theo `vite.config.js`. Nếu cần chạy luồng đăng nhập Google, cấu hình `VITE_GOOGLE_CLIENT_ID` trong `.env.local`.

3. **Chạy ứng dụng ở chế độ phát triển.**
   ```bash
   npm run dev
   ```
   Mở trang chủ tại `http://localhost:5173/`.

4. **Build và xem thử.** Chạy build để tạo `dist/` trước khi dùng `npm run preview` hoặc chạy script `scripts/catalog_pipeline/primary_cutover_final_audit.py` của workspace.
   ```bash
   npm run build
   npm run preview
   ```

---

## Chỉnh sửa giao diện

| Muốn chỉnh | Vị trí |
| --- | --- |
| Thẻ sản phẩm, tỷ lệ ảnh và liên kết chi tiết | `src/components/ProductCard.jsx`. Chọn ảnh mặc định trong `src/lib/catalogImages.js`. |
| Slider bán chạy, tương tự, phối cùng | `src/components/ProductSlider.jsx`. Số thẻ theo chiều rộng trong nhóm `.product-slider-*` của `src/styles.css`. |
| Header, điều hướng, Footer và chiều rộng trang | `src/components/Layout.jsx` và nhóm `.store-*` của `src/styles.css`. |
| Màu, font, bo góc, ô nhập và nút phía khách hàng | Biến ở đầu `src/styles.css` và các class `.store-button`, `.store-button-secondary`, `.store-panel`. |
| Bộ lọc sản phẩm và modal tìm ảnh | `src/components/search/SearchFilters.jsx`, `ImageSearchModal.jsx` và quy tắc lọc tại `src/lib/searchProducts.js`. |
| Giỏ hàng và đánh giá sản phẩm | `src/components/CartItems.jsx`, `ProductReviews.jsx`. Điều phối thanh toán tại `src/pages/Cart.jsx`. |
| Điều hướng, bảng, form và modal Admin | `src/components/AdminLayout.jsx`, `src/admin.css` và các trang trong `src/pages/admin/`. Mỗi trang khai báo cột và thao tác của mình. |
| Dashboard và doanh thu | `src/pages/admin/AdminDashboard.jsx` và `dashboardRevenue.js`. |

Dashboard dùng toàn bộ đơn từ `GET /api/admin/orders`. Doanh thu tính theo `paidAt` tại Việt Nam, dựa vào `total` của đơn đã thanh toán, gồm phí giao hàng. Đơn hủy, đơn cần đối soát và đơn thiếu ngày thanh toán nằm ngoài số liệu theo kỳ.

Chạy kiểm thử từ `fashion-frontend` bằng `node --test tests/search-text.test.cjs` và `npm run test:phase4`. Có thể đặt `PLAYWRIGHT_CHANNEL=msedge` để dùng Edge có sẵn trên Windows.

## 👤 Thông tin
- **Tác giả:** Nguyễn Đỗ Quang Đại
- **Project Name:** Website DA - Fashion Project
- **Role:** Backend Developer

---
*Dự án được thực hiện với mục đích học tập và chuẩn bị cho làm đồ án.*
