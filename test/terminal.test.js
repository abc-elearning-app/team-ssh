import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn as spawnProcess } from 'node:child_process';
import WebSocket from 'ws';
import { startServer } from '../src/server.js';
import { startMockSso } from './helpers/mock-sso.js';
import { createAuditLog } from '../src/audit.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let mock, srv, root, cookie;
const events = [];
const audit = createAuditLog((line) => events.push(JSON.parse(line)));
const ssoConfig = () => ({ cvBaseUrl: mock.url, clientId: 'team-ssh', clientSecret: 'sec', publicUrl: 'http://term.test', sessionSecret: 'sess' });

before(async () => {
  mock = await startMockSso({ clientId: 'team-ssh' });
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'team-ssh-test-')));
  srv = await startServer({ ...ssoConfig(), host: '127.0.0.1', port: 0, shell: '/bin/sh', workspaceRoot: root, audit });
  cookie = `ts_session=${await mock.mint()}`;
});
after(async () => {
  await srv.close();
  await mock.close();
  fs.rmSync(root, { recursive: true, force: true });
});

const wsUrl = (s = srv) => s.url.replace('http', 'ws') + '/ws';
const upgradeResult = (headers, s = srv) => new Promise((resolve) => {
  const ws = new WebSocket(wsUrl(s), { headers });
  ws.on('unexpected-response', (_req, res) => resolve(res.statusCode));
  ws.on('open', () => { ws.close(); resolve('opened'); });
  ws.on('error', () => resolve('error'));
});
function connect(c = cookie) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl(), { headers: { cookie: c } });
    ws.output = '';
    ws.on('message', (d) => { ws.output += d.toString(); });
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}
const send = (ws, data) => ws.send(JSON.stringify({ type: 'input', data }));
async function waitFor(ws, re, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const m = ws.output.match(re);
    if (m) return m;
    await sleep(20);
  }
  throw new Error(`timeout waiting for ${re}; got: ${JSON.stringify(ws.output)}`);
}

test('không có token thì 401', async () => assert.equal(await upgradeResult({}), 401));
test('token sai thì 401', async () => assert.equal(await upgradeResult({ cookie: 'ts_session=garbage' }), 401));
test('token của user không có grant thì 401', async () => {
  assert.equal(await upgradeResult({ cookie: `ts_session=${await mock.mint({ services: ['hero'] })}` }), 401);
});
test('Origin khác host thì 403', async () => {
  assert.equal(await upgradeResult({ cookie, origin: 'http://evil.example' }), 403);
  assert.equal(await upgradeResult({ cookie, origin: 'http://127.0.0.1:8080' }), 403);
  assert.equal(await upgradeResult({ cookie, origin: new URL(srv.url).origin }), 'opened');
});
test('email không ra được username thì 403', async () => {
  assert.equal(await upgradeResult({ cookie: `ts_session=${await mock.mint({ email: '@x.com' })}` }), 403);
});
test('shell mở trong folder riêng của user, folder được tạo', async () => {
  const ws = await connect();
  send(ws, 'pwd\n');
  await waitFor(ws, new RegExp(`${path.join(root, 'alice').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n`));
  assert.ok(fs.statSync(path.join(root, 'alice')).isDirectory());
  ws.close();
});
test('email chứa ../ vẫn nằm trong WORKSPACE_ROOT', async () => {
  const ws = await connect(`ts_session=${await mock.mint({ email: '../evil@x.com' })}`);
  send(ws, 'pwd\n');
  await waitFor(ws, new RegExp(`${path.join(root, 'evil').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n`));
  assert.ok(!fs.existsSync(path.join(path.dirname(root), 'evil')));
  ws.close();
});
test('echo hello trả lại hello', async () => {
  const ws = await connect();
  send(ws, 'echo hel""lo\n');
  await waitFor(ws, /hello/);
  ws.close();
});
test('message rác không làm chết shell', async () => {
  const ws = await connect();
  ws.send('not json');
  ws.send(JSON.stringify({ type: 'resize', cols: -1, rows: 'x' }));
  ws.send(JSON.stringify({ type: 'resize', cols: 1e9, rows: 1e9 }));
  ws.send(JSON.stringify({ type: 'input', data: 42 }));
  ws.send(JSON.stringify(null));
  send(ws, 'echo o""k\n');
  await waitFor(ws, /ok/);
  ws.close();
});
test('resize hợp lệ được áp dụng', async () => {
  const ws = await connect();
  ws.send(JSON.stringify({ type: 'resize', cols: 100, rows: 40 }));
  send(ws, 'stty size\n');
  await waitFor(ws, /40 100/);
  ws.close();
});
test('gõ exit thì WS đóng với code 1000', async () => {
  const ws = await connect();
  const closed = new Promise((r) => ws.on('close', (code) => r(code)));
  send(ws, 'exit\n');
  assert.equal(await closed, 1000);
});
test('đóng WS thì pty bị kill', async () => {
  const ws = await connect();
  send(ws, 'echo PID=$$\n');
  const pid = Number((await waitFor(ws, /PID=(\d+)/))[1]);
  ws.close();
  await sleep(500);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
});
test('path khác /ws bị từ chối', async () => {
  const status = await new Promise((resolve) => {
    const ws = new WebSocket(srv.url.replace('http', 'ws') + '/other', { headers: { cookie } });
    ws.on('open', () => { ws.close(); resolve('opened'); });
    ws.on('error', () => resolve('rejected'));
  });
  assert.equal(status, 'rejected');
});

async function withServer(opts, fn) {
  const s = await startServer({ ...ssoConfig(), host: '127.0.0.1', port: 0, shell: '/bin/sh', workspaceRoot: root, ...opts });
  try { return await fn(s); } finally { await s.close(); }
}
const closeCode = (s, c) => new Promise((resolve, reject) => {
  const ws = new WebSocket(wsUrl(s), { headers: { cookie: c } });
  ws.on('close', (code) => resolve(code));
  ws.on('error', () => {});
  setTimeout(() => reject(new Error('WS không đóng sau 5s')), 5000);
});
test('shell không tồn tại thì WS đóng chứ không treo', async () => {
  await withServer({ shell: '/nonexistent/shell' }, async (s) => assert.ok((await closeCode(s, cookie)) >= 1000));
});
test('spawn ném lỗi thì WS đóng với 1011', async () => {
  await withServer({ spawn: () => { throw new Error('posix_spawnp failed.'); } }, async (s) => assert.equal(await closeCode(s, cookie), 1011));
});
test('JWKS không tới được thì 401 trong 5s', async () => {
  const dead = await startMockSso({ clientId: 'team-ssh' });
  const token = await dead.mint();
  await dead.close();
  await withServer({ cvBaseUrl: dead.url }, async (s) => {
    const t0 = Date.now();
    assert.equal(await upgradeResult({ cookie: `ts_session=${token}` }, s), 401);
    assert.ok(Date.now() - t0 < 5000);
  });
});

// Server chạy trong process con: crash thật sẽ làm process con thoát.
async function startChild() {
  const child = spawnProcess(process.execPath, ['src/index.js'], {
    env: {
      ...process.env, CV_BASE_URL: mock.url, CV_CLIENT_ID: 'team-ssh', CV_CLIENT_SECRET: 'sec',
      PUBLIC_URL: 'http://term.test', SESSION_SECRET: 'sess', WORKSPACE_ROOT: root, HOST: '127.0.0.1', PORT: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const url = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => { out += d; const m = out.match(/on (http:\S+)/); if (m) resolve(m[1]); });
    child.on('exit', () => reject(new Error('child exited early')));
  });
  return { child, url, port: Number(new URL(url).port) };
}
const handshake = (p, extra = '') =>
  `GET ${p} HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
  `Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n${extra}\r\n`;
async function survives(act) {
  const c = await startChild();
  const s = net.connect(c.port, '127.0.0.1');
  s.on('error', () => {});
  await act(s);
  await sleep(500);
  s.destroy();
  const alive = c.child.exitCode === null && (await fetch(`${c.url}/api/session`)).status === 200;
  c.child.kill();
  return alive;
}
test('URL upgrade dị dạng không làm crash server', async () => {
  assert.equal(await survives(async (s) => s.write(handshake('http://['))), true);
});
test('frame không mask từ client không làm crash server', async () => {
  assert.equal(await survives(async (s) => {
    s.write(handshake('/ws', `Cookie: ${cookie}\r\n`));
    await new Promise((r) => s.once('data', r));
    s.write(Buffer.from([0x81, 0x01, 0x61]));
  }), true);
});
test('đóng socket trong lúc đang verify token không làm crash server', async () => {
  assert.equal(await survives(async (s) => {
    s.write(handshake('/ws', `Cookie: ${cookie}\r\n`));
    s.destroy();
  }), true);
});
test('secret của app không lọt vào env của shell', async () => {
  const c = await startChild();
  try {
    const ws = new WebSocket(c.url.replace('http', 'ws') + '/ws', { headers: { cookie } });
    ws.output = '';
    ws.on('message', (d) => { ws.output += d.toString(); });
    await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
    send(ws, 'echo "S=${CV_CLIENT_SECRET:-none}|${SESSION_SECRET:-none}|${CV_CLIENT_ID:-none}"\n');
    const m = await waitFor(ws, /S=([^$|\r\n"]+)\|([^$|\r\n"]+)\|([^$|\r\n"]+)\r?\n/);
    assert.deepEqual([m[1], m[2], m[3]], ['none', 'none', 'none']);
    ws.close();
  } finally {
    c.child.kill();
  }
});

test('server gửi ping định kỳ để proxy không cắt kết nối rảnh', async () => {
  await withServer({ pingIntervalMs: 100 }, async (s) => {
    const ws = new WebSocket(wsUrl(s), { headers: { cookie } });
    let pings = 0;
    ws.on('ping', () => { pings++; });
    await new Promise((r) => ws.on('open', r));
    await sleep(450);
    assert.ok(pings >= 3, `chỉ nhận ${pings} ping`);
    assert.equal(ws.readyState, WebSocket.OPEN, 'client trả pong thì phải giữ kết nối');
    ws.close();
  });
});
test('client không trả pong thì bị ngắt và shell bị tắt', async () => {
  await withServer({ pingIntervalMs: 100 }, async (s) => {
    const ws = new WebSocket(wsUrl(s), { headers: { cookie }, autoPong: false });
    ws.output = '';
    ws.on('message', (d) => { ws.output += d.toString(); });
    const closed = new Promise((r) => ws.on('close', r));
    await new Promise((r) => ws.on('open', r));
    send(ws, 'echo PID=$$\n');
    const pid = Number((await waitFor(ws, /PID=(\d+)/))[1]);
    await Promise.race([closed, sleep(2000).then(() => { throw new Error('không bị ngắt sau 2s'); })]);
    await sleep(300);
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  });
});

test('audit: mở và đóng terminal được ghi kèm thư mục và IP', async () => {
  const await_token = await mock.mint({ email: 'tess@example.com' });
  const ws = await new Promise((resolve, reject) => {
    const w = new WebSocket(wsUrl(), { headers: { cookie: `ts_session=${await_token}`, 'cf-connecting-ip': '117.7.0.31' } });
    w.on('open', () => resolve(w));
    w.on('error', reject);
  });
  await sleep(100);
  const open = events.filter((e) => e.audit === 'terminal_open' && e.email === 'tess@example.com');
  assert.equal(open.length, 1);
  assert.equal(open[0].ip, '117.7.0.31');
  assert.equal(open[0].cwd, path.join(root, 'tess'));
  ws.close();
  await sleep(300);
  const close = events.filter((e) => e.audit === 'terminal_close' && e.email === 'tess@example.com');
  assert.equal(close.length, 1);
  assert.equal(typeof close[0].seconds, 'number');
});
test('audit: bị từ chối mở terminal được ghi', async () => {
  await upgradeResult({ cookie: 'ts_session=garbage' });
  assert.equal(events.filter((e) => e.audit === 'terminal_denied').at(-1).status, 401);
});

// ---- id terminal + folder hiện tại của shell ----
async function openWithId(c = cookie) {
  const ws = new WebSocket(wsUrl(), { headers: { cookie: c } });
  ws.output = '';
  ws.frames = [];
  ws.on('message', (d, isBinary) => { ws.frames.push({ text: d.toString(), isBinary }); ws.output += d.toString(); });
  await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  const m = await waitFor(ws, /"type":"hello","id":"([^"]+)"/);
  return { ws, id: m[1] };
}
const cwdOf = (id, c = cookie) => fetch(`${srv.url}/api/files/cwd?term=${encodeURIComponent(id)}`, { headers: c ? { cookie: c } : {} });

test('server gửi hello (text) có id, output của shell là frame binary', async () => {
  const { ws } = await openWithId();
  send(ws, 'echo H""I\n');
  await waitFor(ws, /HI/);
  assert.equal(ws.frames[0].isBinary, false);
  assert.equal(JSON.parse(ws.frames[0].text).type, 'hello');
  assert.ok(ws.frames.length > 1 && ws.frames.slice(1).every((f) => f.isBinary));
  ws.close();
});
test('cwd: trả về folder shell đang đứng, ngoài folder riêng thì về gốc', async () => {
  const userRoot = path.join(root, 'alice');
  fs.mkdirSync(path.join(userRoot, 'du an/con'), { recursive: true });
  const { ws, id } = await openWithId();
  let r = await cwdOf(id);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { path: '', root: userRoot });
  send(ws, 'cd "du an/con" && echo D""1\n');
  await waitFor(ws, /D1/);
  assert.deepEqual(await (await cwdOf(id)).json(), { path: 'du an/con', root: userRoot });
  send(ws, 'cd / && echo D""2\n');
  await waitFor(ws, /D2/);
  assert.deepEqual(await (await cwdOf(id)).json(), { path: '', root: userRoot });
  ws.close();
});
test('cwd: terminal của người khác, id lạ hoặc chưa đăng nhập thì bị từ chối', async () => {
  const { ws, id } = await openWithId();
  const bob = `ts_session=${await mock.mint({ email: 'bob@example.com' })}`;
  assert.equal((await cwdOf(id, bob)).status, 404);
  assert.equal((await cwdOf('khong-co')).status, 404);
  assert.equal((await cwdOf(id, null)).status, 401);
  ws.close();
  await sleep(300);
  assert.equal((await cwdOf(id)).status, 404, 'terminal đã đóng thì id hết hiệu lực');
});

function connectAt(cwd) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsUrl()}?cwd=${encodeURIComponent(cwd)}`, { headers: { cookie } });
    ws.output = '';
    ws.on('message', (d) => { ws.output += d.toString(); });
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
async function pwdAt(cwd) {
  const ws = await connectAt(cwd);
  send(ws, 'echo "P=$(pwd)"\n');
  const out = (await waitFor(ws, /P=(\/[^\r\n]*)\r?\n/))[1];
  ws.close();
  return out;
}
test('?cwd= mở shell trong folder con của folder riêng', async () => {
  fs.mkdirSync(path.join(root, 'alice', 'proj', 'sub dir'), { recursive: true });
  assert.equal(await pwdAt('proj/sub dir'), path.join(root, 'alice', 'proj', 'sub dir'));
});
test('?cwd= ra ngoài folder riêng, symlink ra ngoài, file hay không tồn tại thì mở ở gốc', async () => {
  const home = path.join(root, 'alice');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'f.txt'), 'x');
  fs.rmSync(path.join(home, 'out'), { force: true });
  fs.symlinkSync(os.tmpdir(), path.join(home, 'out'));
  for (const bad of ['../', '../bob', '/etc', 'out', 'f.txt', 'nope']) {
    assert.equal(await pwdAt(bad), home, bad);
  }
});
