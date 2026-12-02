import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createSso } from '../src/sso.js';
import { startMockSso } from './helpers/mock-sso.js';

let mock, sso, server, base;
before(async () => {
  mock = await startMockSso({ clientId: 'team-ssh' });
  sso = createSso({ cvBaseUrl: mock.url, clientId: 'team-ssh', clientSecret: 'sec', publicUrl: 'http://term.test', sessionSecret: 'sess' });
  await new Promise((r) => { server = createApp({ sso }).listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await mock.close(); });

const get = (path, cookie) => fetch(base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} });
const setCookies = (r) => r.headers.getSetCookie();
const sessionCookie = (r) => setCookies(r).find((c) => c.startsWith('ts_session='));

async function beginLogin(next = '/x') {
  const r = await get(`/sso/login?next=${encodeURIComponent(next)}`);
  const tx = setCookies(r).find((c) => c.startsWith('ts_tx='));
  return { r, tx, txPair: tx.split(';')[0], state: new URL(r.headers.get('location')).searchParams.get('state') };
}

test('/sso/login redirect sang SSO và set ts_tx', async () => {
  const { r, tx } = await beginLogin();
  assert.equal(r.status, 302);
  assert.ok(r.headers.get('location').startsWith(`${mock.url}/api/sso/authorize?`));
  assert.match(tx, /Path=\/sso/);
  assert.match(tx, /Max-Age=300/);
  assert.match(tx, /HttpOnly/);
  assert.match(tx, /SameSite=Lax/);
});
test('callback thành công set ts_session và về next', async () => {
  const { txPair, state } = await beginLogin('/x');
  const r = await get(`/sso/callback?code=abc&state=${state}`, txPair);
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/x');
  const c = sessionCookie(r);
  assert.match(c, /^ts_session=ey/);
  assert.match(c, /HttpOnly/);
  assert.match(c, /SameSite=Lax/);
  assert.match(c, /Max-Age=\d+/);
  assert.ok(setCookies(r).some((x) => x.startsWith('ts_tx=;')), 'phải xoá ts_tx');
});
test('callback state sai thì 400, không có session', async () => {
  const { txPair } = await beginLogin();
  const r = await get('/sso/callback?code=abc&state=wrong', txPair);
  assert.equal(r.status, 400);
  assert.equal(sessionCookie(r), undefined);
});
test('quay lại callback cũ (không còn ts_tx) thì 400', async () => {
  const r = await get('/sso/callback?code=abc&state=whatever');
  assert.equal(r.status, 400);
  assert.equal(sessionCookie(r), undefined);
});
test('callback khi user không có grant thì về /?error=no_access', async () => {
  const orig = mock.tokenHandler;
  mock.tokenHandler = async () => ({ status: 200, json: { access_token: await mock.mint({ services: ['hero'] }) } });
  try {
    const { txPair, state } = await beginLogin();
    const r = await get(`/sso/callback?code=abc&state=${state}`, txPair);
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), '/?error=no_access');
    assert.equal(sessionCookie(r), undefined);
  } finally { mock.tokenHandler = orig; }
});
test('callback khi SSO lỗi thì về /?error=login_failed', async () => {
  const orig = mock.tokenHandler;
  mock.tokenHandler = async () => ({ status: 500, json: {} });
  try {
    const { txPair, state } = await beginLogin();
    const r = await get(`/sso/callback?code=abc&state=${state}`, txPair);
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), '/?error=login_failed');
    assert.equal(sessionCookie(r), undefined);
  } finally { mock.tokenHandler = orig; }
});
test('callback thiếu code (SSO trả error) thì về /?error=login_failed', async () => {
  const { txPair, state } = await beginLogin();
  const r = await get(`/sso/callback?error=access_denied&state=${state}`, txPair);
  assert.equal(r.headers.get('location'), '/?error=login_failed');
});
test('/api/session', async () => {
  const token = await mock.mint({ email: 'bob@example.com', name: 'Bob' });
  assert.deepEqual(await (await get('/api/session', `ts_session=${token}`)).json(),
    { authenticated: true, user: { email: 'bob@example.com', name: 'Bob', username: 'bob' } });
  assert.deepEqual(await (await get('/api/session')).json(), { authenticated: false });
  assert.deepEqual(await (await get('/api/session', 'ts_session=garbage')).json(), { authenticated: false });
});
test('/sso/logout xoá session và về SSO logout', async () => {
  const r = await get('/sso/logout');
  assert.equal(r.status, 302);
  const u = new URL(r.headers.get('location'));
  assert.equal(u.pathname, '/api/sso/logout');
  assert.equal(u.searchParams.get('client_id'), 'team-ssh');
  assert.match(sessionCookie(r), /^ts_session=; .*Max-Age=0/);
});
test('/login cũ không còn', async () => {
  assert.equal((await fetch(`${base}/login`, { method: 'POST' })).status, 404);
});
test('phục vụ module tabs.js đúng kiểu JavaScript', async () => {
  const r = await get('/tabs.js');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /javascript/);
});
test('phục vụ xterm và trang chủ', async () => {
  assert.equal((await get('/vendor/xterm/lib/xterm.js')).status, 200);
  assert.equal((await get('/vendor/addon-fit/lib/addon-fit.js')).status, 200);
  assert.equal((await get('/')).status, 200);
});
