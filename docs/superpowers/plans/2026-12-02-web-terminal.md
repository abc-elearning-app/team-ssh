# Web Terminal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mở trình duyệt, nhập một password chung, rồi dùng một shell thật trên máy server qua WebSocket.

**Architecture:** Một process Node. `express` phục vụ trang tĩnh và `POST /login`; login thành công thì cấp cookie session lưu trong bộ nhớ. `ws` gắn vào sự kiện upgrade của HTTP server tại `/ws`, kiểm tra cookie, rồi nối một `node-pty` với socket. Frontend là HTML/JS thuần, dùng `xterm.js` phục vụ thẳng từ `node_modules`.

**Tech Stack:** Node.js 20+ (ESM), express, ws, node-pty, @xterm/xterm, @xterm/addon-fit, `node:test` để test.

**Spec:** `docs/superpowers/specs/2026-12-02-web-terminal-design.md`

## Global Constraints

- Node.js 20+, ESM (`"type": "module"`).
- `TERM_PASSWORD` bắt buộc. Thiếu thì process thoát với lỗi `TERM_PASSWORD is required`.
- `HOST` mặc định `0.0.0.0`, `PORT` mặc định `7681`.
- Cookie tên `ts_session`, có `HttpOnly; SameSite=Strict; Path=/`.
- Login sai trả `401` sau `loginDelayMs`, mặc định `1000` (test truyền `0`). So sánh password bằng `crypto.timingSafeEqual` trên SHA-256 digest.
- Shell dùng `process.env.SHELL || '/bin/bash'`, cwd `os.homedir()`, TERM `xterm-256color`.
- WebSocket chưa xác thực thì không bao giờ được mở pty.
- Git: chạy `git init` trong `team-ssh` trên `main`, commit docs, rồi làm toàn bộ code trong worktree `../team-ssh-web-terminal` trên branch `feat/web-terminal`. Mỗi lần chỉ `git add` đúng các file mình sửa.

## Review Focus

1. Cookie cũ sau khi server restart (session nằm trong bộ nhớ đã mất): WS bị từ chối, frontend quay về ô nhập password chứ không treo. Test ở Task 3, xử lý frontend ở Task 4.
2. Message WS lỗi (không phải JSON, resize với cols/rows không phải số nguyên dương): bỏ qua, server không crash, shell vẫn chạy. Test ở Task 3.
3. Người dùng gõ `exit`: pty thoát thì server đóng WS, frontend hiện "Session ended". Test ở Task 3.
4. Đóng tab đột ngột: pty bị kill, không để lại process mồ côi. Test ở Task 3.
5. `POST /login` có body rỗng, thiếu field `password`, hoặc JSON hỏng: trả `401` hoặc `400`, không crash, không cấp cookie. Test ở Task 2.

---

### Task 1: Khởi tạo project, config và auth

**Files:**
- Create: `package.json`, `.gitignore`, `src/config.js`, `src/auth.js`
- Test: `test/config.test.js`, `test/auth.test.js`

**Interfaces:**
- Produces:
  - `loadConfig(env: object) -> { password: string, host: string, port: number }`. Ném `Error('TERM_PASSWORD is required')` khi password thiếu hoặc rỗng.
  - `createAuth(password: string) -> { checkPassword(input: unknown): boolean, createSession(): string, isValidSession(token: string|undefined): boolean }`. Token sinh bằng `crypto.randomBytes(32).toString('hex')`.
  - `parseCookies(header: string|undefined) -> Record<string,string>`
  - `SESSION_COOKIE = 'ts_session'`

- [ ] **Step 1: Thiết lập repo.** Chạy `git init -b main` trong `team-ssh`, commit `docs/`, rồi chạy `git worktree add ../team-ssh-web-terminal -b feat/web-terminal`. Mọi bước sau làm trong worktree.
- [ ] **Step 2: Tạo `package.json`** với `"type":"module"`, `"engines":{"node":">=20"}`, scripts `"start":"node src/index.js"` và `"test":"node --test"`. Chạy `npm i express ws node-pty @xterm/xterm @xterm/addon-fit`. `.gitignore` chứa `node_modules/`.
- [ ] **Step 3: Viết test chạy fail trước.**

```js
// test/config.test.js
test('thiếu password thì ném lỗi', () => assert.throws(() => loadConfig({}), /TERM_PASSWORD is required/));
test('dùng giá trị mặc định', () => assert.deepEqual(loadConfig({ TERM_PASSWORD: 'x' }), { password: 'x', host: '0.0.0.0', port: 7681 }));
test('đọc HOST/PORT từ env', () => assert.equal(loadConfig({ TERM_PASSWORD: 'x', PORT: '9000' }).port, 9000));

// test/auth.test.js
const auth = createAuth('s3cret');
test('password đúng', () => assert.equal(auth.checkPassword('s3cret'), true));
test('password sai, rỗng hoặc không phải string', () => { for (const v of ['nope', '', undefined, 123, null]) assert.equal(auth.checkPassword(v), false); });
test('session hợp lệ sau khi tạo', () => assert.equal(auth.isValidSession(auth.createSession()), true));
test('token lạ hoặc undefined thì không hợp lệ', () => { assert.equal(auth.isValidSession('abc'), false); assert.equal(auth.isValidSession(undefined), false); });
test('parseCookies', () => assert.deepEqual(parseCookies('a=1; ts_session=xyz'), { a: '1', ts_session: 'xyz' }));
```

- [ ] **Step 4:** Chạy `npm test`, kết quả mong đợi là FAIL vì module chưa tồn tại.
- [ ] **Step 5: Implement `src/config.js` và `src/auth.js`.** `checkPassword` trả `false` với input không phải string. Hash cả hai phía bằng SHA-256 rồi so bằng `timingSafeEqual`. Session lưu trong một `Set`.
- [ ] **Step 6:** Chạy `npm test`, kết quả mong đợi là PASS.
- [ ] **Step 7: Commit** với message `feat: project setup, config and auth`.

### Task 2: HTTP app (login và trang tĩnh)

**Files:**
- Create: `src/app.js`
- Test: `test/app.test.js`

**Interfaces:**
- Consumes: `createAuth`, `parseCookies`, `SESSION_COOKIE` từ Task 1.
- Produces: `createApp({ auth, loginDelayMs = 1000 }) -> express.Application`
  - `POST /login` nhận body JSON `{ password }`. Đúng thì trả `204` kèm `Set-Cookie: ts_session=<token>; HttpOnly; SameSite=Strict; Path=/`. Sai, thiếu field hoặc body rỗng thì trả `401` sau `loginDelayMs`. JSON hỏng thì trả `400`.
  - `GET /api/session` trả `200 { authenticated: boolean }`.
  - Static: `public/` phục vụ ở `/`. `node_modules/@xterm/xterm` phục vụ ở `/vendor/xterm`, `node_modules/@xterm/addon-fit` ở `/vendor/addon-fit`.

- [ ] **Step 1: Viết test chạy fail trước.** Dùng `app.listen(0)` và `fetch`, với `createAuth('pw')` và `loginDelayMs: 0`.

```js
test('login đúng trả 204 và cookie', async () => { const r = await post({ password: 'pw' }); assert.equal(r.status, 204); assert.match(r.headers.get('set-cookie'), /ts_session=\w+; .*HttpOnly/); });
test('login sai trả 401 và không có cookie', async () => { const r = await post({ password: 'x' }); assert.equal(r.status, 401); assert.equal(r.headers.get('set-cookie'), null); });
test('body {} trả 401', async () => assert.equal((await post({})).status, 401));
test('JSON hỏng trả 400', async () => assert.equal((await rawPost('{bad')).status, 400));
test('/api/session có cookie trả true, không cookie trả false', async () => { /* lấy cookie từ login, gọi lại với header Cookie */ });
test('/vendor/xterm/lib/xterm.js trả 200', async () => { /* ... */ });
```

- [ ] **Step 2:** Chạy `npm test`, kết quả mong đợi là FAIL.
- [ ] **Step 3: Implement `createApp`.** Dùng `express.json()` kèm error handler riêng để JSON hỏng trả `400` thay vì trả trang HTML 500. Tạo `public/` với một file `index.html` tạm để static không lỗi.
- [ ] **Step 4:** Chạy `npm test`, kết quả mong đợi là PASS.
- [ ] **Step 5: Commit** với message `feat: login endpoint and static serving`.

### Task 3: WebSocket và pty, cùng entrypoint server

**Files:**
- Create: `src/terminal.js`, `src/server.js`, `src/index.js`
- Test: `test/terminal.test.js`

**Interfaces:**
- Consumes: `createApp`, `createAuth`, `parseCookies`, `SESSION_COOKIE`, `loadConfig`.
- Produces:
  - `attachTerminal(httpServer, { auth, shell, cwd }) -> { close(): void }`. Chỉ xử lý upgrade ở path `/ws`. Path khác thì destroy socket. Cookie không hợp lệ thì ghi `HTTP/1.1 401 Unauthorized\r\n\r\n` rồi destroy, **không spawn pty**.
  - Protocol WS:
    - Client gửi text JSON: `{"type":"input","data":string}` hoặc `{"type":"resize","cols":int,"rows":int}`. Message nào không đúng dạng này thì bỏ qua, kể cả resize có cols/rows không phải số nguyên dương.
    - Server gửi text frame chứa output thô của pty.
    - pty thoát thì server đóng WS với code `1000`. WS đóng thì server `pty.kill()`.
  - `startServer({ password, host, port, loginDelayMs?, shell?, cwd? }) -> Promise<{ url: string, close(): Promise<void> }>`
  - `src/index.js` gọi `loadConfig(process.env)`. Nếu lỗi thì in ra stderr và `process.exit(1)`. Nếu ổn thì `startServer` và log ra `Web terminal on http://HOST:PORT`.

- [ ] **Step 1: Viết test chạy fail trước.** Dùng `startServer({ password: 'pw', host: '127.0.0.1', port: 0, loginDelayMs: 0, shell: '/bin/sh' })`, lấy cookie qua `/login`, rồi mở `new WebSocket(url + '/ws', { headers: { cookie } })` từ package `ws`.

```js
test('không có cookie thì upgrade bị từ chối với 401', /* ws emit 'unexpected-response' với status 401 */);
test('cookie lạ (giả lập server restart) thì 401', /* cookie ts_session=deadbeef */);
test('echo hello trả lại hello', /* gửi {type:'input',data:'echo hello\n'}, gom output đến khi chứa 'hello' (timeout 5s) */);
test('message rác không làm chết shell', /* gửi 'not json', {type:'resize',cols:-1,rows:'x'}, rồi echo ok thì vẫn nhận được 'ok' */);
test('gõ exit thì WS đóng với code 1000', /* gửi 'exit\n', chờ 'close' */);
test('đóng WS thì pty bị kill', /* lấy pid bằng 'echo $$', đóng ws, chờ 300ms, process.kill(pid, 0) phải ném ESRCH */);
```

- [ ] **Step 2:** Chạy `npm test`, kết quả mong đợi là FAIL.
- [ ] **Step 3: Implement `attachTerminal`, `startServer` và `index.js`.** Dùng `new WebSocketServer({ noServer: true })`. Spawn pty với `name: 'xterm-256color', cols: 80, rows: 24, env: process.env`. `close()` đóng mọi WS và kill mọi pty đang chạy.
- [ ] **Step 4:** Chạy `npm test`, kết quả mong đợi là PASS toàn bộ.
- [ ] **Step 5: Commit** với message `feat: websocket terminal backed by node-pty`.

### Task 4: Frontend và README

**Files:**
- Create: `public/index.html`, `public/app.js`, `public/style.css`, `README.md`

**Interfaces:**
- Consumes: `POST /login`, `GET /api/session`, `/ws` và protocol ở Task 3, `/vendor/xterm/lib/xterm.js`, `/vendor/xterm/css/xterm.css`, `/vendor/addon-fit/lib/addon-fit.js`.

- [ ] **Step 1: `index.html`** gồm một form password (một ô `type=password` và nút "Mở terminal") và một div `#terminal` full màn hình, ẩn khi chưa login.
- [ ] **Step 2: `app.js`.**
  - Khi load trang, gọi `/api/session`. Chưa login thì hiện form. Submit thì gọi `POST /login`. Nhận `401` thì hiện "Sai password". Nhận `204` thì mở terminal.
  - Mở terminal: tạo `Terminal` và `FitAddon`, mở WS (`ws:` hoặc `wss:` theo `location.protocol`). `term.onData` gửi message `input`. `fit()` khi mở trang và khi `window` resize, rồi gửi message `resize`.
  - WS bị từ chối (đóng trước `open`) thì quay về form password. WS đóng sau khi đã mở thì ghi `\r\n[Session ended]` vào terminal.
- [ ] **Step 3: `README.md`** ghi cách chạy (`TERM_PASSWORD=... npm start`), các biến `HOST` và `PORT`, và cảnh báo bảo mật: dùng HTTP thường nên password không được mã hoá, ra internet thì đặt sau Caddy/nginx có HTTPS hoặc Cloudflare Tunnel, và shell chạy với quyền của user đang chạy server.
- [ ] **Step 4: Kiểm tra thủ công.** Chạy `TERM_PASSWORD=test PORT=7681 npm start` rồi mở `http://localhost:7681` và kiểm tra lần lượt:
  - Sai password thì báo lỗi.
  - Đúng password thì có prompt.
  - `ls --color` có màu.
  - `vim` và `htop` hiển thị đúng, resize cửa sổ thì vừa khung.
  - `exit` thì hiện "[Session ended]".
  - Restart server rồi F5 thì quay về ô nhập password.
- [ ] **Step 5:** Chạy `npm test`, kết quả mong đợi là vẫn PASS toàn bộ.
- [ ] **Step 6: Commit** với message `feat: browser UI and README`.
