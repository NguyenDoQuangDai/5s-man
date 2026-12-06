# 5S Man

5S Man là hệ thống thương mại điện tử thời trang tích hợp các chức năng mua sắm, quản trị, tìm kiếm sản phẩm bằng hình ảnh, gợi ý phối đồ, gợi ý cá nhân hóa và tư vấn thông qua hội thoại.
Dự án được thực hiện trong khuôn khổ khóa luận tốt nghiệp, kế thừa và phát triển từ hai repository [fashion-backend](https://github.com/NguyenDoQuangDai/fashion-backend) và [fashion-frontend](https://github.com/NguyenDoQuangDai/fashion-frontend) của học phần Dự án công nghệ.

## Công nghệ sử dụng

| Thành phần | Công nghệ |
|---|---|
| [Backend](fashion-backend/) | Java, Spring Boot, PostgreSQL |
| [Frontend](fashion-frontend/) | React, Vite, Tailwind CSS |
| [AI](fashion-ai/) | Python, FastAPI, PyTorch |

## Cài đặt và khởi động

1. Khôi phục cơ sở dữ liệu PostgreSQL từ file backup được cung cấp.
2. Thiết lập các biến môi trường cần thiết.
3. Chuẩn bị dữ liệu AI và khởi động các dịch vụ theo hướng dẫn:

- [Fashion AI](fashion-ai/README.md)
- [Fashion Backend](fashion-backend/README.md)
- [Fashion Frontend](fashion-frontend/README.md)

Truy cập ứng dụng tại http://localhost:5173.
