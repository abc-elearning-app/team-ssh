import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createAuth } from '../src/auth.js';

let server, base;
before(async () => {
  const app = createApp({ auth: createAuth('pw'), loginDelayMs: 0 });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const rawPost = (body) => fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
const post = (obj) => rawPost(JSON.stringify(obj));
const cookieOf = (r) => r.headers.get('set-cookie').split(';')[0];

test('login đúng trả 204 và cookie', async () => {
  const r = await post({ password: 'pw' });
  assert.equal(r.status, 204);
  const c = r.headers.get('set-cookie');
  assert.match(c, /^ts_session=[0-9a-f]{64};/);
  assert.match(c, /HttpOnly/);
  assert.match(c, /SameSite=Strict/);
  assert.match(c, /Path=\//);
});
test('login sai trả 401 và không có cookie', async () => {
  const r = await post({ password: 'x' });
  assert.equal(r.status, 401);
  assert.equal(r.headers.get('set-cookie'), null);
});
test('body {} trả 401', async () => assert.equal((await post({})).status, 401));
test('body rỗng trả 401', async () => assert.equal((await fetch(`${base}/login`, { method: 'POST' })).status, 401));
test('JSON hỏng trả 400', async () => assert.equal((await rawPost('{bad')).status, 400));
test('/api/session theo cookie', async () => {
  const cookie = cookieOf(await post({ password: 'pw' }));
  assert.deepEqual(await (await fetch(`${base}/api/session`, { headers: { cookie } })).json(), { authenticated: true });
  assert.deepEqual(await (await fetch(`${base}/api/session`)).json(), { authenticated: false });
});
test('phục vụ xterm từ /vendor', async () => {
  assert.equal((await fetch(`${base}/vendor/xterm/lib/xterm.js`)).status, 200);
  assert.equal((await fetch(`${base}/vendor/xterm/css/xterm.css`)).status, 200);
  assert.equal((await fetch(`${base}/vendor/addon-fit/lib/addon-fit.js`)).status, 200);
});
test('phục vụ trang chủ', async () => assert.equal((await fetch(`${base}/`)).status, 200));

test('login sai gửi song song bị xếp hàng, không đoán song song được', async () => {
  const app = createApp({ auth: createAuth('pw'), loginDelayMs: 150 });
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  const url = `http://127.0.0.1:${s.address().port}/login`;
  const t0 = Date.now();
  const tries = ['a', 'b', 'c', 'pw'].map((password) =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) })
      .then((r) => ({ status: r.status, ms: Date.now() - t0 })));
  const results = await Promise.all(tries);
  s.close();
  assert.equal(results[3].status, 204);
  assert.ok(results[3].ms >= 400, `password đúng trả về sau ${results[3].ms}ms, phải chờ 3 lần sai trước đó`);
});
