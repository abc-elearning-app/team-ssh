# Thiết kế: Đăng nhập SSO và folder riêng cho từng người

Ngày: 2026-12-02 · Trạng thái: đã duyệt · Dựa trên: `2026-12-02-web-terminal-design.md`

## Mục đích

Thay ô password bằng đăng nhập SSO của công ty (credential-vault), theo tài liệu `abc-elearning-app/docs/sso-service-integration-generic.md`, chế độ **4b: stateless, không bảng user**. Mỗi người đăng nhập xong sẽ vào thẳng shell trong folder riêng `~/workspace/team-ssh/{username}`. App chạy bằng pm2 ngay trên máy cần dùng terminal, máy đó có thể là Linux hoặc macOS.

## Phạm vi

**Có:**
- Đăng nhập SSO theo luồng PKCE.
- Folder riêng cho từng người, tự tạo ở lần đầu.
- Logout.
- File cấu hình pm2.

**Không có:**
- Cô lập quyền giữa các người dùng. Người dùng chọn **hướng A**: dùng chung một user hệ điều hành, chỉ phân folder. Ai cũng `cd` được sang folder người khác, và mọi người dùng chung `~/.claude` và `~/.gitconfig`.
- Provisioning và deprovisioning (luồng B/C).
- Deploy bằng Docker hay Coolify.
- Giữ ô password song song với SSO.

**Không được để xảy ra:**
- WebSocket mở được shell mà không có JWT hợp lệ.
- Token của service khác, hoặc của user không được cấp quyền vào service này, vẫn vào được.

## Các hướng đã cân nhắc

| Hướng | Đánh đổi |
|---|---|
| **A. Một user hệ điều hành, đặt `cwd` theo user (đã chọn)** | Đơn giản, chạy y hệt trên Linux và macOS. Không cô lập gì. |
| B. Mỗi người một user hệ điều hành (`useradd` / `sysadminctl`) | Cô lập được việc ghi file và tách config claude/git. Đổi lại, server phải chạy root và cần code riêng cho từng hệ điều hành. |
| C. B cộng sandbox `bubblewrap` | Chỉ có trên Linux. Làm hỏng các tool như claude, node, git. |
| D. Mỗi người một container | Cần Docker. Đã bị loại khi bỏ hướng deploy lên Coolify. |

## Cách hoạt động

### Cấu hình

Đọc từ biến môi trường. Chạy bằng `node --env-file=.env` qua pm2.

| Biến | Bắt buộc | Mặc định |
|---|---|---|
| `CV_BASE_URL` | có (production: `https://sso-api.abc-elearning.org`) | |
| `CV_CLIENT_ID` | có | |
| `CV_CLIENT_SECRET` | có | |
| `PUBLIC_URL` | có (gốc public của app, dùng để dựng `redirect_uri`) | |
| `SESSION_SECRET` | có (ký cookie tạm của bước login) | |
| `WORKSPACE_ROOT` | không | `~/workspace/team-ssh` |
| `HOST` | không | `0.0.0.0` |
| `PORT` | không | `7681` |

- Bỏ `TERM_PASSWORD`.
- Issuer cố định là `credential-vault`.
- `PORT` không hợp lệ thì báo lỗi cấu hình gọn, không in stack trace.

### Luồng đăng nhập

**`GET /sso/login?next=<path>`**
- Sinh `code_verifier` (base64url của 32 byte), `code_challenge` (S256) và `state`.
- Lưu cookie `ts_tx` gồm `{ verifier, state, next, exp }`, ký HMAC-SHA256 bằng `SESSION_SECRET`. Cookie có `HttpOnly; SameSite=Lax; Path=/sso; Max-Age=300`, thêm `Secure` khi `PUBLIC_URL` là https.
- Redirect 302 tới `${CV_BASE_URL}/api/sso/authorize` kèm `client_id, redirect_uri, state, code_challenge, code_challenge_method=S256`.

**`GET /sso/callback`**
1. Nếu `ts_tx` thiếu, sai chữ ký, hết hạn, hoặc `state` không khớp thì trả **400** và không set cookie session.
2. Gọi `POST ${CV_BASE_URL}/api/sso/token` (JSON) với đủ 6 trường: `grant_type: "authorization_code", code, code_verifier, client_id, client_secret, redirect_uri`.
3. Verify JWT offline qua JWKS `${CV_BASE_URL}/api/sso/jwks`: RS256, `iss=credential-vault`, `aud=client_id`.
4. Claim `services` phải chứa `client_id`. Nếu không, redirect `/?error=no_access`.
5. Mọi lỗi khác của SSO (status khác 2xx, timeout, JWKS không tới được, token sai) đều redirect `/?error=login_failed`. Log lý do, nhưng **không log** code, verifier, token hay secret.
6. Thành công thì set cookie `ts_session=<access_token>` với `HttpOnly; SameSite=Lax; Path=/; Max-Age=<exp - now>`, thêm `Secure` khi dùng https. Xoá `ts_tx`, rồi redirect về `next`.

**`next` an toàn:** chỉ nhận path bắt đầu bằng `/`, không bắt đầu bằng `//` hay `/\`, và không chứa ký tự điều khiển. Ngược lại dùng `/`.

**`GET /sso/logout`:** xoá `ts_session`, rồi redirect tới `${CV_BASE_URL}/api/sso/logout?client_id=…&post_logout_redirect_uri=${PUBLIC_URL}/`.

**`GET /api/session`:**
- Token hợp lệ: trả `{ authenticated: true, user: { email, name, username } }`.
- Còn lại: trả `{ authenticated: false }`.

**Trang web:**
- Chưa đăng nhập thì hiện nút "Đăng nhập với SSO". Đây là một link full-page tới `/sso/login`, không tự redirect.
- Có `?error=` thì hiện thông báo lỗi tương ứng.
- Đã đăng nhập thì hiện terminal và một nút "Đăng xuất" nhỏ.

### Terminal

- Bước upgrade WebSocket kiểm tra theo thứ tự:
  1. Path phải là `/ws`.
  2. Origin phải trùng Host, giữ nguyên như bản trước. Sai thì trả 403.
  3. Verify JWT trong cookie `ts_session`. Sai hoặc hết hạn thì trả 401.
  4. Username phải hợp lệ. Không có thì trả 403.
- **Username:** lấy phần trước `@` của email, chuyển chữ thường, bỏ mọi ký tự ngoài `[a-z0-9._-]`, và không được bắt đầu bằng `.`. Nếu kết quả rỗng thì coi như không có username.
- **Folder:** `path.join(WORKSPACE_ROOT, username)`, tạo bằng `mkdir -p` rồi mở shell với `cwd` là folder đó. `HOME` giữ nguyên.
- Token hết hạn khi shell đang mở thì **không** cắt shell. Chỉ lần kết nối sau mới bị chặn.

### Chạy bằng pm2

- `ecosystem.config.cjs` với `node_args: '--env-file=.env'`.
- Có `.env.example`, còn `.env` nằm trong `.gitignore`.
- README hướng dẫn:
  - các việc admin SSO cần làm: tạo service, đặt callback `{PUBLIC_URL}/sso/callback`, thêm host vào `CV_ALLOWED_REDIRECT_HOSTS` rồi restart SSO, rotate secret, cấp grant cho từng người;
  - nên đặt app sau HTTPS.

## Test

Dựng một SSO giả trong test, tự sinh khoá RSA và JWKS.

- **Login:** redirect đúng tham số, `code_challenge = S256(verifier)`.
- **Callback:** thành công; `state` sai thì trả 400; user không có quyền vào service; SSO trả 500; gửi đủ 6 trường.
- **Verify token:** sai `aud`, sai `iss`, sai chữ ký, hoặc hết hạn thì bị từ chối.
- **Chống open-redirect:** `next` được lọc đúng.
- **Session và logout:** `/api/session` trả đúng; logout có `client_id`.
- **WebSocket:** không có token hoặc token sai thì trả 401; Origin lạ thì trả 403; shell mở đúng ở `WORKSPACE_ROOT/{username}` và folder được tạo.
- **Hồi quy:** các test terminal và test chống crash của bản trước vẫn phải pass.

## Phần mình tự quyết (người dùng có thể sửa)

- Thay hẳn ô password bằng SSO.
- Giữ nguyên `HOME`.
- Username lấy từ phần trước `@` của email, nên hai người cùng phần đó nhưng khác domain sẽ dùng chung folder.
- Callback ở `/sso/callback`, cookie tên `ts_session`.
