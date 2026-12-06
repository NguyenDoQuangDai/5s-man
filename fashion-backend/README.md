# Fashion Backend

Máy chủ nghiệp vụ của hệ thống 5S Man, được xây dựng bằng Spring Boot và PostgreSQL.

## Cài đặt và cấu hình

- Java 17 trở lên.
- PostgreSQL.
- Maven Wrapper.

Khôi phục cơ sở dữ liệu từ file backup được cung cấp và sao chép thư mục `uploads` tương ứng.

Tạo file `.env` dựa trên `.env.example`, sau đó thiết lập kết nối cơ sở dữ liệu và cấu hình các dịch vụ cần sử dụng.

## Khởi động

```powershell
.\mvnw.cmd -DskipTests package
java -jar target/fashion-backend-0.0.1-SNAPSHOT.jar --spring.flyway.enabled=false --spring.jpa.hibernate.ddl-auto=validate
```

Có thể khởi động ứng dụng thông qua Spring Boot Dashboard sau khi thiết lập cấu hình local.

Máy chủ mặc định hoạt động tại http://localhost:8080.

## Kiểm thử

```powershell
.\mvnw.cmd test
```

Để chạy một lớp kiểm thử cụ thể:

```powershell
.\mvnw.cmd "-Dtest=PaymentIntegrationTest" test
```
