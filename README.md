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
| `HOST` | không | Mặc định `127.0.0.1`: chỉ tunnel hoặc reverse proxy trên cùng máy gọi tới được. Chỉ đặt `0.0.0.0` khi cần truy cập thẳng qua LAN |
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

Hướng dẫn cho người dùng (kể cả người không biết code) nằm ở trang `/help.html`, mở bằng nút ❓ trên thanh tab hoặc link dưới nút đăng nhập. Nội dung gồm các chức năng của web, lệnh cơ bản, cách dùng Claude, lưu ý an toàn và cách xử lý lỗi thường gặp.


- **Đăng nhập:** bấm "Đăng nhập với SSO", đi qua luồng PKCE. Sau đó cookie `ts_session` chứa access token (hạn 24h), được verify offline qua JWKS của SSO.
- **Username:** lấy từ phần trước `@` của email, chuyển chữ thường, chỉ giữ `a-z 0-9 . _ -`. Ví dụ `Hiep.NX@…` thành `hiep.nx`.
- **Folder riêng:** folder được tạo tự động ở lần đầu đăng nhập.
- **Quản lý file:** panel file bên trái mở sẵn khi vào app (nút 📁 trên thanh tab để ẩn/hiện), gốc là folder riêng của bạn (nơi terminal mở ra). Bấm folder để đi vào, bấm file để tải về. Upload bằng nút hoặc kéo-thả, kèm tạo folder, đổi tên và xoá (menu `⋯`). API file không đọc hay ghi được gì ngoài folder của bạn, kể cả qua `..` hay symlink. Terminal thì vẫn `cd` đi đâu cũng được, như đã nói ở trên.
- **Kéo file vào terminal:** file được upload vào folder shell của tab đó đang đứng (server hỏi hệ điều hành: Linux đọc `/proc/<pid>/cwd`, macOS dùng `lsof`). Shell ở ngoài folder riêng thì file vào gốc folder riêng. Upload xong, đường dẫn tuyệt đối của file được dán vào terminal, không nhấn Enter.
- **Panel đi theo terminal:** panel hỏi `/api/files/cwd` (cùng cách đọc cwd ở trên) khi người dùng nhấn Enter trong terminal, khi đổi tab và mỗi 3 giây. Panel chỉ chuyển folder khi cwd của shell đổi so với lần hỏi trước, nên tự bấm xem folder khác trên panel thì không bị kéo về.
- **Kéo một dòng của panel vào terminal:** dán đường dẫn tuyệt đối (đã quote cho shell) của folder/file đó, không nhấn Enter, không upload gì.
- **Mở trong terminal mới:** menu `⋯` của folder mở tab mới qua `/ws?cwd=<đường dẫn tương đối>`. Server chỉ nhận folder nằm trong folder riêng (chặn `..`, đường dẫn tuyệt đối, symlink ra ngoài); không hợp lệ thì shell mở ở gốc folder riêng.
- **Tiến trình truyền file:** upload và download đều hiện tiến trình ở góc dưới phải và huỷ được. Download lớn hơn 200 MB thì nhường cho trình duyệt tự tải (tải qua `fetch` giữ cả file trong RAM). Tên file có ký tự điều khiển (xuống dòng, ESC…) bị từ chối khi upload.
- **Tab:** nút `+` trên thanh tab mở thêm shell, `×` đóng tab và tắt shell đó. Tab chỉ sống trong trình duyệt: reload hoặc đóng trang thì mọi shell bị tắt (trình duyệt sẽ hỏi xác nhận trước).
- **Thu hồi quyền:** grant bị thu hồi trên SSO chỉ có hiệu lực khi token hết hạn, chậm nhất là 24h. Shell đang mở không bị cắt.

## Bảo mật

- **Dùng HTTPS.** Đặt app sau reverse proxy có TLS (Caddy, nginx) hoặc Cloudflare Tunnel, để `HOST` ở mặc định `127.0.0.1`. Kiểm tra bằng `ss -ltnp | grep 7681` (Linux) hoặc `lsof -nP -iTCP:7681 -sTCP:LISTEN` (macOS): phải thấy `127.0.0.1:7681`, không phải `*:7681`. Khi `PUBLIC_URL` là `https://`, cookie tự có cờ `Secure`.
- **Giữ nguyên Host khi qua proxy.** Server chỉ nhận WebSocket có `Origin` trùng với `Host`. Với nginx, cần thêm `proxy_set_header Host $host;`, kèm `Upgrade` và `Connection` cho WebSocket. Caddy giữ Host sẵn.
- **Upload file lớn qua Cloudflare:** gói Free/Pro giới hạn 100 MB mỗi request. Muốn upload file lớn hơn thì truy cập không qua Cloudflare, hoặc dùng `scp`.
- **Timeout của proxy:** Cloudflare cắt WebSocket không có dữ liệu sau khoảng 100 giây, nginx mặc định 60 giây. Server tự gửi ping mỗi 25 giây để giữ kết nối, và ngắt (tắt shell) những client không còn trả lời. Nếu dùng nginx, nên tăng `proxy_read_timeout` lên vài phút.
- **Header bảo mật:** mọi response có `Content-Security-Policy` (chỉ chạy script của app, cấm nhúng iframe), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`. HSTS nên bật ở Cloudflare: SSL/TLS → Edge Certificates → HTTP Strict Transport Security.
- **Đừng chạy pm2 bằng `root`.** Mọi người dùng terminal đều có toàn quyền của user chạy pm2.

## Audit log

Mỗi sự kiện được in ra stdout dưới dạng một dòng JSON, nên nằm trong log của pm2:

```json
{"time":"2026-12-02T08:00:00.000Z","audit":"terminal_open","ip":"117.7.0.31","email":"a@company.com","cwd":"/home/u/workspace/ssh/a","pid":1234}
```

| Sự kiện | Khi nào |
|---|---|
| `login_ok`, `login_failed` (`reason`), `logout` | Đăng nhập thành công hoặc thất bại, đăng xuất |
| `terminal_open`, `terminal_close` (`seconds`), `terminal_denied` (`status`) | Mở, đóng terminal, hoặc bị từ chối mở |
| `file_upload`, `file_download`, `file_mkdir`, `file_rename`, `file_delete` | Thao tác file thành công, kèm `path` |

- `ip` lấy từ header `CF-Connecting-IP` (IP thật khi đi qua Cloudflare). Header này chỉ đáng tin khi app nghe `127.0.0.1`.
- Nội dung lệnh gõ trong terminal **không** được ghi, vì có thể chứa password.
- **Log này không chống được người dùng terminal sửa.** Mọi shell chạy cùng OS user với pm2, nên ai có terminal cũng sửa hoặc xoá được `~/.pm2/logs/team-ssh-out.log` (hay `pm2 flush`). Họ cũng gọi thẳng được `http://127.0.0.1:7681` từ shell với `CF-Connecting-IP` giả. Log chỉ đáng tin khi không ai cố tình xoá dấu vết. Muốn chắc chắn thì đẩy log ra máy khác (log collector, syslog từ xa) hoặc chạy shell bằng OS user riêng.

Xem và lọc log:

```bash
pm2 logs team-ssh --lines 200
grep '"audit":"login_' ~/.pm2/logs/team-ssh-out.log
```

Để file log không đầy ổ đĩa:

```bash
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 50M
pm2 set pm2-logrotate:retain 30
```

## Test

```bash
npm test
```

Test dựng một SSO giả, với JWKS và endpoint token, nên không cần kết nối tới SSO thật.
