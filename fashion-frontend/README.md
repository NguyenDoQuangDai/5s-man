# Fashion Frontend

Giao diện người dùng của hệ thống thương mại điện tử 5S Man, được xây dựng bằng React, Vite và Tailwind CSS.

## Cài đặt

Yêu cầu Node.js 18 trở lên và npm.

```bash
npm ci
```

Khởi động Backend tại cổng 8080 trước khi sử dụng ứng dụng.

Cấu hình `VITE_GOOGLE_CLIENT_ID` trong `.env.local` nếu sử dụng đăng nhập Google.

## Khởi động

```bash
npm run dev
```

Truy cập http://localhost:5173.

## Build

```bash
npm run build
```

## Kiểm thử

```bash
npx playwright test
```
