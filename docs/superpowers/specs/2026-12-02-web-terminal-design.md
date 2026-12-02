# Thiết kế: Web terminal (`team-ssh`)

Ngày: 2026-12-02 · Trạng thái: đã duyệt

## Mục đích

Mở trình duyệt, nhập password, rồi dùng một shell thật trên máy server để gõ lệnh, giống nút "SSH" trên trình duyệt của Google Compute Engine. Chỉ cần đơn giản: không có hệ thống user, chỉ một password chung.

## Phạm vi

**Có:**
- Một password chung.
- Mỗi tab trình duyệt là một shell riêng.
- Hỗ trợ màu, resize, chương trình full-screen (vim, htop), copy/paste.

**Không có:**
- Tài khoản user, phân quyền.
- Quản lý nhiều máy.
- HTTPS (để reverse proxy lo nếu cần).
- Giữ lại session khi reload trang.
- Ghi log lệnh.

**Không được để xảy ra:** WebSocket mở được shell khi chưa đăng nhập.

## Các hướng đã cân nhắc

| Hướng | Ưu điểm | Nhược điểm |
|---|---|---|
| A. Dùng `ttyd` có sẵn | Không cần viết code | Khó tuỳ biến, không phải project của mình |
| **B. Node.js tự viết (đã chọn)** | Khoảng 150 dòng code, pty xử lý tốt, dễ mở rộng sau này | Phải tự bảo trì |
| C. Python (FastAPI + `pty`) | Tương tự B | Chỉ chạy trên Unix, phải tự xử lý resize và tín hiệu nhiều hơn |

Người dùng chọn B.

## Cách hoạt động

- **Stack:** Node.js 20+.
  - `express`: phục vụ trang tĩnh và endpoint login.
  - `ws`: WebSocket.
  - `node-pty`: mở shell.
  - `@xterm/xterm` + `@xterm/addon-fit`: hiển thị terminal phía trình duyệt, phục vụ thẳng từ `node_modules`, không cần bước build.
- **Password:** đặt bằng biến môi trường `TERM_PASSWORD`. Nếu thiếu thì server không khởi động.
- **Login:** `POST /login`, so sánh password theo thời gian không đổi (constant-time). Đúng thì server cấp cookie session (token ngẫu nhiên, `HttpOnly`, `SameSite=Strict`, lưu trong bộ nhớ). Sai thì trả `401` sau khoảng 1 giây.
- **Trang web:** chưa đăng nhập thì hiện ô nhập password. Đăng nhập rồi thì hiện terminal toàn màn hình.
- **WebSocket `/ws`:** kiểm tra cookie khi upgrade, không hợp lệ thì từ chối.
  - Từ client lên server: dữ liệu bàn phím, và message resize gồm `cols` và `rows`.
  - Từ server xuống client: output của pty.
- **Shell:** dùng `$SHELL` (mặc định `/bin/bash`), chạy với quyền của user đang chạy server, bắt đầu ở thư mục `$HOME`. Đóng WebSocket thì kill pty. Shell thoát thì đóng WebSocket.
- **Cấu hình:** `HOST` mặc định `0.0.0.0`, `PORT` mặc định `7681`.
- **Bảo mật:** dùng HTTP thường nên password không được mã hoá. Trong LAN thì chấp nhận được. Muốn mở ra internet thì đặt sau Caddy hoặc nginx có HTTPS, hoặc dùng Cloudflare Tunnel. Ghi rõ điều này trong README.

## Test

- Login sai password thì nhận `401`.
- WebSocket không có cookie hợp lệ thì bị từ chối.
- Login đúng, mở WebSocket, gửi `echo hello`, nhận lại output có chứa `hello`.

## Phần mình tự quyết (người dùng có thể sửa)

- Dùng cookie session thay vì gửi password mỗi lần mở kết nối.
- Port mặc định `7681`.
- Mặc định nghe mọi interface (`0.0.0.0`).
- Shell chạy dưới user đang chạy server.

## Để lại cho người triển khai

- Cấu trúc file, test runner, và chi tiết giao diện ô nhập password.
