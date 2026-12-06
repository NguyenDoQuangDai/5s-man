# Fashion AI

Dịch vụ xử lý hình ảnh sử dụng MODA và OutfitTransformer để hỗ trợ tìm kiếm sản phẩm tương tự, tìm kiếm sản phẩm phối cùng và gợi ý phối đồ.

## Cài đặt

Yêu cầu Python 3.12 và các thư viện cần thiết cho mô hình.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-service.txt
```

Cài đặt PyTorch, torchvision, OpenCLIP, Transformers và các thư viện mô hình phù hợp với môi trường thực thi.

Khôi phục dữ liệu AI được cung cấp, giữ nguyên cấu trúc thư mục, bao gồm:

- `configs/admin-serving.json` và dữ liệu được cấu hình tham chiếu.
- `artifacts/serving/catalog-1682-20261120`.
- `artifacts/outfit-cir/catalog-1682`.
- Các chỉ mục, ma trận độ tương tự, dữ liệu phối đồ và ảnh tương ứng.
- Trọng số MODA và OutfitTransformer.

## Khởi động

```powershell
.\start-moda.ps1 -WithCir
```

| Dịch vụ | Địa chỉ mặc định |
|---|---|
| MODA | http://localhost:8092 |
| CIR | http://localhost:8093 |

## Kiểm thử

```powershell
$env:PYTHONPATH=(Resolve-Path src).Path
.\.venv\Scripts\python.exe -B -m unittest discover -s tests
```
