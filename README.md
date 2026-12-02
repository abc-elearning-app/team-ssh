# team-ssh

Mở terminal của máy chủ ngay trên trình duyệt, đăng nhập bằng SSO của công ty. Đăng nhập xong, mỗi người vào thẳng shell trong folder riêng `~/workspace/ssh/{username}`.

> **Không cô lập giữa các người dùng.** Tất cả shell chạy dưới cùng một user hệ điều hành (user đang chạy pm2). Folder riêng chỉ là thư mục mặc định khi mở terminal: ai cũng `cd` được sang folder người khác, và mọi người dùng chung `~/.claude`, `~/.gitconfig`, SSH key, v.v. Chỉ cấp quyền cho người bạn tin tưởng với toàn bộ user đó.

## Cài đặt

Yêu cầu Node.js 20.6 trở lên (để dùng `--env-file`), pm2, và chạy trên Linux hoặc macOS.

```bash
npm install
cp .env.example .env      # rồi điền giá trị
npm i -g pm2
pm2 start ecosystem.config.cjs
pm2 save && pm2 startup   # tự chạy lại khi máy khởi động
```

Xem log bằng `pm2 logs team-ssh`. Sau khi sửa `.env`, chạy `pm2 restart team-ssh`.

## Cấu hình (`.env`)

| Biến | Bắt buộc | Ý nghĩa |
|---|---|---|
| `CV_BASE_URL` | có | Gốc API SSO, production là `https://sso-api.abc-elearning.org` |
| `CV_CLIENT_ID` | có | Slug của service trên SSO, ví dụ `team-ssh` |
| `CV_CLIENT_SECRET` | có | Secret do SSO cấp |
| `PUBLIC_URL` | có | URL người dùng mở, không có `/` cuối. Callback sẽ là `${PUBLIC_URL}/sso/callback` |
| `SESSION_SECRET` | có | Chuỗi ngẫu nhiên dài (`openssl rand -hex 32`) |
| `WORKSPACE_ROOT` | không | Mặc định `~/workspace/ssh` |
| `HOST` | không | Mặc định `0.0.0.0`. Đặt `127.0.0.1` khi chạy sau reverse proxy |
| `PORT` | không | Mặc định `7681` |
| `UPLOAD_MAX_MB` | không | Giới hạn mỗi file upload, mặc định `1024` (1 GB) |

## Việc admin SSO cần làm (một lần)

1. **Tạo service** trong SSO UI (Services → Tạo):
   - slug: `team-ssh`, khớp với `CV_CLIENT_ID`
   - type: `internal`
   - `callback_url`: **đúng từng ký tự** `${PUBLIC_URL}/sso/callback`
   - `login_url`: `${PUBLIC_URL}/`
2. **Thêm host** của `PUBLIC_URL` vào env `CV_ALLOWED_REDIRECT_HOSTS` của SSO, rồi **restart SSO**.
3. **Rotate secret**, rồi copy vào `CV_CLIENT_SECRET`.
4. **Cấp grant** `team-ssh` cho từng người được dùng. Không cần provisioning.

Các lỗi hay gặp như `redirect_uri không khớp` hay `host không được phép` được liệt kê trong tài liệu `sso-service-integration-generic.md`, mục 2.

## Hoạt động thế nào

- **Đăng nhập:** bấm "Đăng nhập với SSO", đi qua luồng PKCE. Sau đó cookie `ts_session` chứa access token (hạn 24h), được verify offline qua JWKS của SSO.
- **Username:** lấy từ phần trước `@` của email, chuyển chữ thường, chỉ giữ `a-z 0-9 . _ -`. Ví dụ `Hiep.NX@…` thành `hiep.nx`.
- **Folder riêng:** folder được tạo tự động ở lần đầu đăng nhập.
- **Quản lý file:** nút 📁 trên thanh tab mở panel file, gốc là folder riêng của bạn (nơi terminal mở ra). Bấm folder để đi vào, bấm file để tải về. Upload bằng nút hoặc kéo-thả, kèm tạo folder, đổi tên và xoá (menu `⋯`). API file không đọc hay ghi được gì ngoài folder của bạn, kể cả qua `..` hay symlink. Terminal thì vẫn `cd` đi đâu cũng được, như đã nói ở trên.
- **Tab:** nút `+` trên thanh tab mở thêm shell, `×` đóng tab và tắt shell đó. Tab chỉ sống trong trình duyệt: reload hoặc đóng trang thì mọi shell bị tắt (trình duyệt sẽ hỏi xác nhận trước).
- **Thu hồi quyền:** grant bị thu hồi trên SSO chỉ có hiệu lực khi token hết hạn, chậm nhất là 24h. Shell đang mở không bị cắt.

## Bảo mật

- **Dùng HTTPS.** Đặt app sau reverse proxy có TLS (Caddy, nginx) hoặc Cloudflare Tunnel, và đặt `HOST=127.0.0.1`. Khi `PUBLIC_URL` là `https://`, cookie tự có cờ `Secure`.
- **Giữ nguyên Host khi qua proxy.** Server chỉ nhận WebSocket có `Origin` trùng với `Host`. Với nginx, cần thêm `proxy_set_header Host $host;`, kèm `Upgrade` và `Connection` cho WebSocket. Caddy giữ Host sẵn.
- **Upload file lớn qua Cloudflare:** gói Free/Pro giới hạn 100 MB mỗi request. Muốn upload file lớn hơn thì truy cập không qua Cloudflare, hoặc dùng `scp`.
- **Timeout của proxy:** Cloudflare cắt WebSocket không có dữ liệu sau khoảng 100 giây, nginx mặc định 60 giây. Server tự gửi ping mỗi 25 giây để giữ kết nối, và ngắt (tắt shell) những client không còn trả lời. Nếu dùng nginx, nên tăng `proxy_read_timeout` lên vài phút.
- **Đừng chạy pm2 bằng `root`.** Mọi người dùng terminal đều có toàn quyền của user chạy pm2.

## Test

```bash
npm test
```

Test dựng một SSO giả, với JWKS và endpoint token, nên không cần kết nối tới SSO thật.
