import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../src/server.js';

let srv, wsUrl, cookie;
before(async () => {
  srv = await startServer({ password: 'pw', host: '127.0.0.1', port: 0, loginDelayMs: 0, shell: '/bin/sh' });
  wsUrl = srv.url.replace('http', 'ws') + '/ws';
  const r = await fetch(`${srv.url}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(() => srv.close());

const rejectedStatus = (headers) => new Promise((resolve) => {
  const ws = new WebSocket(wsUrl, { headers });
  ws.on('unexpected-response', (_req, res) => resolve(res.statusCode));
  ws.on('open', () => { ws.close(); resolve('opened'); });
  ws.on('error', () => {});
});

function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl, { headers: { cookie } });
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
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`timeout waiting for ${re}; got: ${JSON.stringify(ws.output)}`);
}

test('không có cookie thì upgrade bị từ chối với 401', async () => {
  assert.equal(await rejectedStatus({}), 401);
});
test('cookie lạ (giả lập server restart) thì 401', async () => {
  assert.equal(await rejectedStatus({ cookie: 'ts_session=deadbeef' }), 401);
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
  await new Promise((r) => setTimeout(r, 500));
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
test('shell không tồn tại thì WS đóng chứ không treo', async () => {
  await expectClosed({ shell: '/nonexistent/shell' });
});
test('spawn ném lỗi thì WS đóng với 1011, server không crash', async () => {
  const code = await expectClosed({ spawn: () => { throw new Error('posix_spawnp failed.'); } });
  assert.equal(code, 1011);
});
async function expectClosed(opts) {
  const bad = await startServer({ password: 'pw', host: '127.0.0.1', port: 0, loginDelayMs: 0, shell: '/bin/sh', ...opts });
  try {
    const r = await fetch(`${bad.url}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' });
    const c = r.headers.get('set-cookie').split(';')[0];
    const code = await new Promise((resolve, reject) => {
      const ws = new WebSocket(bad.url.replace('http', 'ws') + '/ws', { headers: { cookie: c } });
      ws.on('close', (code) => resolve(code));
      ws.on('error', () => {});
      setTimeout(() => reject(new Error('WS không đóng sau 5s')), 5000);
    });
    assert.ok(code >= 1000);
    return code;
  } finally {
    await bad.close();
  }
}

import net from 'node:net';
import { spawn as spawnProcess } from 'node:child_process';

// Server chạy trong process con: crash thật sẽ làm process con thoát.
async function startChild() {
  const child = spawnProcess(process.execPath, ['src/index.js'], {
    env: { ...process.env, TERM_PASSWORD: 'pw', HOST: '127.0.0.1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const url = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => { out += d; const m = out.match(/on (http:\S+)/); if (m) resolve(m[1]); });
    child.on('exit', () => reject(new Error('child exited early')));
  });
  const r = await fetch(`${url}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' });
  return { child, url, port: Number(new URL(url).port), cookie: r.headers.get('set-cookie').split(';')[0] };
}
const handshake = (path, extra = '') =>
  `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
  `Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n${extra}\r\n`;
async function survives(c, act) {
  const s = net.connect(c.port, '127.0.0.1');
  s.on('error', () => {});
  await act(s);
  await new Promise((r) => setTimeout(r, 300));
  s.destroy();
  const alive = c.child.exitCode === null && (await fetch(`${c.url}/api/session`)).status === 200;
  c.child.kill();
  return alive;
}

test('URL upgrade dị dạng không làm crash server', async () => {
  const c = await startChild();
  assert.equal(await survives(c, async (s) => s.write(handshake('http://['))), true);
});
test('frame không mask từ client không làm crash server', async () => {
  const c = await startChild();
  assert.equal(await survives(c, async (s) => {
    s.write(handshake('/ws', `Cookie: ${c.cookie}\r\n`));
    await new Promise((r) => s.once('data', r));
    s.write(Buffer.from([0x81, 0x01, 0x61]));
  }), true);
});
test('Origin khác host thì upgrade bị từ chối 403', async () => {
  assert.equal(await rejectedStatus({ cookie, origin: 'http://evil.example' }), 403);
  const port = new URL(srv.url).port;
  assert.equal(await rejectedStatus({ cookie, origin: `http://127.0.0.1:8080` }), 403);
  assert.equal(await rejectedStatus({ cookie, origin: `http://127.0.0.1:${port}` }), 'opened');
});
