# team-ssh

Mở terminal của máy server ngay trên trình duyệt. Chỉ có một password chung, không có tài khoản user.

## Chạy

Yêu cầu Node.js 20+.

```bash
npm install
TERM_PASSWORD='đặt-password-mạnh' npm start
# Web terminal on http://0.0.0.0:7681
```

Mở `http://<ip-máy>:7681`, nhập password là có shell. Mỗi tab trình duyệt là một shell riêng, đóng tab thì shell bị tắt.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `TERM_PASSWORD` | (bắt buộc) | Password để vào |
| `HOST` | `0.0.0.0` | Địa chỉ lắng nghe. Đặt `127.0.0.1` để chỉ dùng trên máy này |
| `PORT` | `7681` | Cổng |

Shell lấy từ `$SHELL` (mặc định `/bin/bash`), bắt đầu ở thư mục home.

## Bảo mật: đọc trước khi dùng

- **Ai có password là có toàn quyền shell**, với quyền của user đang chạy `npm start`. Đừng chạy bằng `root`.
- **Server dùng HTTP thường**, nên password và mọi thứ bạn gõ đều đi qua mạng mà không được mã hoá. Trong mạng LAN tin cậy thì chấp nhận được. Nếu mở ra internet, hãy đặt sau reverse proxy có HTTPS (Caddy, nginx) hoặc Cloudflare Tunnel, và đặt `HOST=127.0.0.1`.
- Session nằm trong bộ nhớ, nên restart server thì mọi người phải nhập lại password.

## Test

```bash
npm test
```
