# Backend form đăng ký – Google Sheet + Apps Script

Dữ liệu đăng ký được ghi vào một Google Sheet. Server (Apps Script) chịu trách nhiệm:

| Bảo vệ | Cách làm |
|---|---|
| 1 phụ huynh chỉ đăng ký 1 lần cho 1 bé | Khóa "SĐT + tên bé đã bỏ dấu, chữ thường" (cột ẩn "Khóa trùng"), kiểm tra trong `LockService` nên 2 request đồng thời cũng không lọt |
| Dữ liệu bậy / tấn công | Validate lại mọi trường ở server, giới hạn payload 4 KB, chỉ nhận chuỗi |
| Formula injection khi mở Sheet | Giá trị bắt đầu bằng `= + - @` được thêm `'` phía trước |
| Spam | Honeypot, 1 SĐT / 60 giây, tối đa 30 đăng ký mới / 10 phút toàn site, Google reCAPTCHA v2 |

> Apps Script không cho biết IP người gửi, nên reCAPTCHA là lớp chống bot chính. **Nên bật khi đưa trang lên public.**

## 1. Tạo Sheet và script

1. Tạo Google Sheet mới (VD: "Đăng ký lớp Cô Thảo").
2. **Tiện ích mở rộng → Apps Script**, xóa nội dung mặc định, dán toàn bộ `Code.gs`.
3. (Tùy chọn) sửa `CONFIG.NOTIFY_EMAIL` để nhận email khi có đăng ký mới.
4. Chọn hàm `setup` → **Chạy** → cấp quyền. Sheet `DangKy` sẽ được tạo với tiêu đề cột.

## 2. Tạo khóa Google reCAPTCHA v2

1. Vào <https://www.google.com/recaptcha/admin/create>.
2. Loại: **reCAPTCHA v2 → "Tôi không phải người máy"**.
3. Tên miền: tên miền của trang (VD `classcothao.vn`, thêm `localhost` nếu muốn test).
4. Nhận **Site key** (công khai) và **Secret key** (bí mật).

Trong Apps Script: **Cài đặt dự án (⚙) → Thuộc tính tập lệnh**, thêm:

| Thuộc tính | Giá trị |
|---|---|
| `RECAPTCHA_SECRET` | Secret key |
| `ALLOWED_HOSTNAME` | Tên miền trang, VD `classcothao.vn`; nhiều tên cách nhau dấu phẩy, VD `classcothao.vn,localhost` (không bắt buộc, khuyến nghị) |

> Không ghi Secret key vào code hay commit lên Git.

## 3. Deploy web app

1. **Triển khai → Tùy chọn triển khai mới → Ứng dụng web**.
2. Thực thi với tư cách: **Tôi**. Ai có quyền truy cập: **Bất kỳ ai**.
3. Copy URL dạng `https://script.google.com/macros/s/.../exec`.

Mỗi lần sửa `Code.gs` phải **Quản lý triển khai → Chỉnh sửa → Phiên bản mới** thì thay đổi mới có hiệu lực (URL giữ nguyên).

## 4. Gắn vào trang

Trong `index.html`, thẻ `<form id="register-form">`:

```html
data-endpoint="https://script.google.com/macros/s/XXXX/exec"
data-recaptcha-sitekey="SITE_KEY"
```

Để trống `data-endpoint` = chế độ xem trước (không gửi đi đâu). Để trống `data-recaptcha-sitekey` = tắt captcha (khi đó cũng xóa `RECAPTCHA_SECRET` ở server, nếu không mọi đăng ký sẽ bị từ chối).

## Phản hồi của server

Luôn là HTTP 200, kết quả trong JSON:

| `status` | Ý nghĩa |
|---|---|
| `created` | Đã lưu |
| `duplicate` | SĐT + tên bé đã tồn tại |
| `rate_limited` | Gửi quá nhanh / quá nhiều |
| `invalid` | Dữ liệu hoặc captcha không hợp lệ (`fields` liệt kê trường lỗi) |
| `error` | Lỗi server |

Trình duyệt gửi `Content-Type: text/plain` để tránh CORS preflight (Apps Script không hỗ trợ `OPTIONS`).

## Sửa lỗi "Xác minh chưa thành công"

Thông báo lỗi trên form kèm **mã lỗi** (cũng ghi trong Apps Script → **Lần thực thi**):

| Mã | Nguyên nhân | Cách sửa |
|---|---|---|
| `invalid-input-secret` | Secret key sai hoặc không cùng cặp với site key | Dán lại đúng **Secret key** (không phải site key) vào `RECAPTCHA_SECRET` |
| `hostname-mismatch:<tên>` | Trang đang mở ở tên miền `<tên>` khác `ALLOWED_HOSTNAME` | Thêm `<tên>` vào `ALLOWED_HOSTNAME` (cách nhau dấu phẩy) hoặc xóa thuộc tính này |
| `timeout-or-duplicate` | Token hết hạn (>2 phút) hoặc đã dùng | Tích lại captcha rồi gửi ngay |
| `invalid-input-response` | Token không hợp lệ | Tải lại trang, thử lại |

Sau khi sửa `Code.gs`: **Triển khai → Quản lý triển khai → ✏ → Phiên bản: Phiên bản mới → Triển khai** (URL giữ nguyên).
