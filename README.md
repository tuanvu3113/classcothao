# Lớp Tiền Tiểu Học Cô Thảo – Trang tuyển sinh

Landing page tuyển sinh lớp tiền tiểu học (bé sinh năm 2020 – 2021), có form đăng ký học lưu vào Google Sheet.

Trang tĩnh thuần HTML/CSS/JS, không cần build, không phụ thuộc thư viện.

## Nội dung trang

- Thông tin nhanh: khai giảng, sĩ số, ưu đãi
- Thời gian học, điểm khác biệt, thông tin liên hệ (gọi điện, Zalo, Google Maps)
- Chương trình học, học phí & ưu đãi, quy trình đăng ký 3 bước
- Form đăng ký học + hỏi đáp
- PC: nút nổi góc phải gồm Đăng ký, Zalo, Gọi (luôn hiện) và lên đầu trang (hiện khi cuộn)
- Mobile: thanh cố định dưới đáy (Đăng ký học, Gọi, Zalo) + nút lên đầu trang

## Cấu trúc

```
index.html            Nội dung trang + bộ icon SVG
style.css             Giao diện (responsive, mobile-first breakpoints 992/768/480px)
main.js               Nút lên đầu trang (nút nổi)
register.js           Xử lý form phía trình duyệt
favicon.svg
apps-script/
  Code.gs             Backend Google Apps Script (ghi Google Sheet)
  README.md           Hướng dẫn tạo Sheet, reCAPTCHA và deploy
```

## Xem trước

Mở trực tiếp `index.html` bằng trình duyệt, hoặc chạy một server tĩnh bất kỳ:

```bash
php -S localhost:8000
```

```bash
npx serve .
```

Khi `data-endpoint` để trống, form chạy ở **chế độ xem trước**: vẫn kiểm tra dữ liệu nhưng không gửi đi đâu.

## Trước khi đưa lên public

1. **Thay số liệu tạm.** Các chỗ có class `placeholder` (tô vàng, gạch đứt) là giá trị tạm: ngày khai giảng, sĩ số, lịch học, thời lượng khóa, học phí, mức giảm cho anh/chị/em. Điền số liệu thật rồi xóa class `placeholder`.

   ```bash
   grep -n 'placeholder' index.html
   ```

2. **Kiểm tra lại nội dung** chương trình học, hỏi đáp, ưu đãi với Cô Thảo.
3. **Nối backend:** làm theo [`apps-script/README.md`](apps-script/README.md), rồi điền vào thẻ `<form id="register-form">`:

   ```html
   data-endpoint="https://script.google.com/macros/s/XXXX/exec"
   data-recaptcha-sitekey="SITE_KEY"
   ```

## Form đăng ký & bảo mật

| Lớp | Nơi xử lý | Mục đích |
|---|---|---|
| Validate tên, năm sinh, SĐT di động VN | Trình duyệt + server | Dữ liệu đúng định dạng |
| Chặn trùng SĐT + tên bé (bỏ dấu, không phân biệt hoa thường) | Server (Google Sheet, có khóa) | Mỗi bé chỉ đăng ký 1 lần |
| Honeypot, chặn gửi quá nhanh | Trình duyệt + server | Chặn bot đơn giản |
| 1 SĐT / 60 giây, tối đa 30 đăng ký / 10 phút | Server | Chống spam |
| Google reCAPTCHA v2 | Server xác minh | Chống bot (lớp chính) |
| Vô hiệu hóa giá trị bắt đầu bằng `= + - @` | Server | Chống chèn công thức vào Sheet |

Kiểm tra phía trình duyệt chỉ để trải nghiệm tốt hơn; quyết định cuối cùng luôn ở server.
Secret key reCAPTCHA đặt trong Script Properties của Apps Script, **không commit vào repo**.

## Liên hệ

Cô Thảo – GV Tiểu học · 0397 541 433
6b, khu phố An Hảo, Phường Trấn Biên, Thành phố Đồng Nai
