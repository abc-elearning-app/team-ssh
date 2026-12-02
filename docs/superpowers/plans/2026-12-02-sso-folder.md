# SSO Login và Folder riêng: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thay password bằng SSO credential-vault (chế độ stateless) và mở shell tại `WORKSPACE_ROOT/{username}`.

**Architecture:** Module `src/sso.js` lo phần PKCE, cookie tạm có ký, đổi token và verify JWKS bằng `jose`. Cả `app.js` (các route `/sso/*`) và `terminal.js` (upgrade) đều xác thực qua `sso.authenticate(cookieHeader)`. Test dùng một SSO giả, là một HTTP server có JWKS thật.

**Tech Stack:** Node 20+ ESM, express, ws, node-pty, jose, node:test.

**Spec:** `docs/superpowers/specs/2026-12-02-sso-folder-design.md`

## Global Constraints

- Issuer `credential-vault`. Thuật toán RS256. `aud` bằng `CV_CLIENT_ID`. Claim `services` phải chứa `CV_CLIENT_ID`.
- Request đổi token gửi đủ 6 trường. PKCE chỉ dùng S256. Kiểm tra `state` trước mọi bước khác. `state` sai thì trả 400 và không set cookie session.
- `redirect_uri` luôn là `${PUBLIC_URL}/sso/callback`, dựng từ env, không bao giờ lấy từ Host header.
- Cookie `ts_tx` có `HttpOnly; SameSite=Lax; Path=/sso; Max-Age=300`. Cookie `ts_session` có `HttpOnly; SameSite=Lax; Path=/`. Cả hai thêm `Secure` khi `PUBLIC_URL` là `https:`.
- Không log code, verifier, token hay secret.
- Vẫn giữ các hành vi của bản trước: kiểm tra Origin bằng Host (403), bắt lỗi spawn (1011), bỏ qua message rác, không crash khi URL hoặc frame dị dạng.
- Git: làm trong worktree `../team-ssh-sso`, branch `feat/sso`. Chỉ `git add` đúng các file mình sửa.

## Review Focus

1. Cookie `ts_session` chứa token của service khác (`aud` khác) mà vẫn có `services` đúng: phải bị từ chối. Test ở Task 2.
2. JWKS của SSO không tới được khi WebSocket upgrade: trả 401, không treo, không crash. Test ở Task 4.
3. Email có ký tự lạ, ví dụ `../x@`, `.hidden@` hoặc `@`: username bị lọc, không thoát ra ngoài `WORKSPACE_ROOT`. Test ở Task 2 và Task 4.
4. Người dùng quay lại trang callback cũ (code đã dùng, cookie `ts_tx` đã bị xoá): trả 400, không 500. Test ở Task 3.
5. Socket bị đóng trong lúc đang verify JWT bất đồng bộ: không ném lỗi, không spawn pty. Test ở Task 4.

---

### Task 1: Config và cookie helper

**Files:**
- Modify: `src/config.js`, `test/config.test.js`
- Create: `src/cookies.js`, `test/cookies.test.js`
- Delete: `src/auth.js`, `test/auth.test.js`. Chuyển `parseCookies` sang `src/cookies.js`.

**Interfaces:**
- `loadConfig(env) -> { cvBaseUrl, clientId, clientSecret, publicUrl, sessionSecret, workspaceRoot, host, port }`
  - Thiếu biến bắt buộc thì ném `Error('Missing env: A, B')`.
  - Bỏ `/` ở cuối `cvBaseUrl` và `publicUrl`.
  - `~` ở đầu `WORKSPACE_ROOT` được mở thành `os.homedir()`. Mặc định là `~/workspace/team-ssh`.
  - `PORT` phải là số nguyên trong khoảng 0..65535, sai thì ném `Error('PORT must be an integer 0-65535')`.
- `parseCookies(header) -> Record<string,string>`, giữ nguyên hành vi cũ.
- `serializeCookie(name, value, { maxAge?, path='/', secure=false, sameSite='Lax', httpOnly=true }) -> string`

Các bước: viết test trước, chạy thấy fail, implement, chạy thấy pass. Lúc này test và code của `app`/`terminal` vẫn còn import `auth.js`, nên Task 1 chưa chạy full suite. Phần này sẽ được dựng lại ở Task 3 và Task 4. Commit với message `refactor: SSO config and cookie helpers`.

### Task 2: Module SSO

**Files:**
- Create: `src/sso.js`, `test/helpers/mock-sso.js`, `test/sso.test.js`

**Interfaces:**
- `createSso({ cvBaseUrl, clientId, clientSecret, publicUrl, sessionSecret, fetchImpl = fetch }) -> sso`, gồm:
  - `redirectUri: string`
  - `secureCookies: boolean`
  - `startLogin(next: string) -> { authorizeUrl: string, txCookie: string }`. `txCookie` là giá trị cookie dạng `<base64url(json)>.<hmac>`.
  - `readTx(value) -> { verifier, state, next } | null`. Trả `null` khi sai chữ ký, hết hạn hoặc dữ liệu hỏng.
  - `exchangeCode(code, verifier) -> Promise<string>`, trả về access_token.
  - `verifyToken(token) -> Promise<claims>`. Ném `NoAccessError` khi `services` không chứa `clientId`, ném lỗi khác khi token không hợp lệ.
  - `authenticate(cookieHeader) -> Promise<{ sub, email, name, username } | null>`. Không bao giờ ném lỗi.
  - `logoutUrl() -> string`
- `class NoAccessError extends Error`
- `safeNext(next: unknown) -> string`
- `usernameFromEmail(email: unknown) -> string | null`
- `startMockSso({ clientId }) -> Promise<{ url, mint(claims?, { key?, exp? }?), tokenRequests: object[], tokenHandler: (body) => { status, json }, close() }>`. Hàm `mint` ký bằng khoá RSA có trong JWKS. Truyền `key` khác để giả lập sai chữ ký.

**Test (`test/sso.test.js`):**
- `authorizeUrl` có đủ `client_id`, `redirect_uri=${publicUrl}/sso/callback`, `code_challenge_method=S256`, `state` trùng `readTx(txCookie).state`, và `code_challenge === base64url(sha256(verifier))`.
- `readTx` trả `null` khi cookie bị sửa, hết hạn (dùng mock thời gian qua tham số `now`), hoặc là chuỗi rác.
- `verifyToken` chấp nhận token đúng. Ném lỗi khi sai `aud`, sai `iss`, sai khoá ký hoặc hết hạn. Ném `NoAccessError` khi `services` thiếu `clientId`.
- `exchangeCode` gửi đủ 6 trường và trả về `access_token`. SSO trả 400 thì nó ném lỗi.
- `usernameFromEmail`:
  - `Hiep.NX@x.com` thành `hiep.nx`
  - `../x@y` thành `x`
  - `.hidden@y` thành `hidden`
  - `@y` thành `null`
  - giá trị không phải string thành `null`
- `safeNext`:
  - `/a?b=1` giữ nguyên
  - `//evil.com`, `/\evil`, `http://x` và `/a\nb` đều thành `/`
  - `undefined` thành `/`
- `authenticate` trả `null` khi thiếu cookie hoặc token sai, và trả user khi token đúng.

Commit với message `feat: SSO client (PKCE, token exchange, JWKS verify)`.

### Task 3: Các route HTTP

**Files:**
- Modify: `src/app.js`, `test/app.test.js`

**Interfaces:**
- `createApp({ sso }) -> express.Application`. Bỏ `POST /login` và hàng đợi login.
- Các route: `GET /sso/login`, `GET /sso/callback`, `GET /sso/logout`, `GET /api/session`, cùng phần static như cũ.

**Test:**
- `/sso/login?next=/x` trả 302 tới SSO và set `ts_tx` có `Path=/sso`.
- Callback thành công trả 302 về `/x` và set `ts_session` có `HttpOnly` và `SameSite=Lax`.
- Callback có `state` sai, hoặc không có cookie (quay lại callback cũ), thì trả 400 và không set `ts_session`.
- Callback khi user không có quyền vào service thì trả 302 tới `/?error=no_access`, không có `ts_session`.
- Callback khi SSO trả 500 thì trả 302 tới `/?error=login_failed`.
- `/api/session` trả `user.username` khi có token đúng, trả `authenticated: false` khi không có.
- `/sso/logout` trả 302 với `client_id=` và xoá `ts_session` (`Max-Age=0`).
- `/vendor/xterm/lib/xterm.js` vẫn trả 200.

Commit với message `feat: SSO login routes`.

### Task 4: Terminal theo user, server và index

**Files:**
- Modify: `src/terminal.js`, `src/server.js`, `src/index.js`, `test/terminal.test.js`

**Interfaces:**
- `attachTerminal(httpServer, { sso, shell, workspaceRoot, spawn })`
- `startServer(config & { shell?, spawn?, sso? }) -> Promise<{ url, close() }>`. Nếu không truyền `sso` thì tự tạo từ config.
- `src/index.js` in lỗi config gọn rồi `exit(1)`.

**Test:** viết lại theo SSO giả, đổi cookie thành `ts_session=<token mint>`.
- Không có token, hoặc token sai, thì trả 401. Origin lạ thì trả 403.
- Lệnh `pwd` trả về `${workspaceRoot}/alice` và folder đó được tạo. `workspaceRoot` là thư mục tạm.
- Email `../evil@x.com` vẫn nằm trong `workspaceRoot`, cụ thể là `${workspaceRoot}/evil`.
- JWKS không tới được (SSO giả đã đóng) thì trả 401 trong vòng 5 giây.
- Client đóng socket ngay sau khi gửi handshake thì server không crash.
- Giữ các test cũ: echo, message rác, resize, exit trả 1000, kill pty, path khác, spawn lỗi, URL dị dạng, frame không mask (chạy trong process con, nhận env SSO trỏ tới SSO giả).

Commit với message `feat: per-user workspace folder via SSO identity`.

### Task 5: Frontend, pm2 và README

**Files:**
- Modify: `public/index.html`, `public/app.js`, `public/style.css`, `README.md`, `.gitignore`
- Create: `ecosystem.config.cjs`, `.env.example`

**Nội dung:**
- **Trang login:** nút `<a href="/sso/login">Đăng nhập với SSO</a>`, đọc `?error=` để hiện thông báo:
  - `no_access` → "Tài khoản chưa được cấp quyền vào team-ssh"
  - `login_failed` → "Đăng nhập thất bại, thử lại"
- **Terminal:** nút "Đăng xuất" nhỏ ở góc, trỏ tới `/sso/logout`. Tiêu đề trang là `team-ssh · {username}`.
- **WebSocket bị từ chối trước khi mở:** quay về trang login với thông báo "Phiên đã hết hạn, đăng nhập lại".
- **pm2:** `ecosystem.config.cjs` gồm app `team-ssh`, `script: 'src/index.js'`, `node_args: '--env-file=.env'`. Thêm `.env.example` liệt kê đủ biến. Thêm `.env` vào `.gitignore`.
- **README:**
  - cách cài và chạy bằng pm2 (`pm2 start ecosystem.config.cjs`, `pm2 save`, `pm2 startup`);
  - các bước admin SSO cần làm;
  - ghi rõ rằng các người dùng **không cô lập** với nhau, dùng chung `~/.claude` và `~/.gitconfig`;
  - khuyến nghị dùng HTTPS.
- **Kiểm tra:** `node --check public/app.js`, `npm test` pass. Smoke test với SSO giả: chạy server, đi qua `/sso/login`, vào mock authorize, mock trả về callback, rồi `/api/session` trả về user.

Commit với message `feat: SSO login UI, pm2 config and README`.
