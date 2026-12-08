import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createSso } from '../src/sso.js';
import { startMockSso } from './helpers/mock-sso.js';
import { createAuditLog } from '../src/audit.js';

let mock, sso, server, base, wsRoot;
const events = [];
const audit = createAuditLog((line) => events.push(JSON.parse(line)));
const lastEvent = (name) => events.filter((e) => e.audit === name).at(-1);
before(async () => {
  mock = await startMockSso({ clientId: 'team-ssh' });
  sso = createSso({ cvBaseUrl: mock.url, clientId: 'team-ssh', clientSecret: 'sec', publicUrl: 'http://term.test', sessionSecret: 'sess' });
  wsRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'app-files-')));
  await new Promise((r) => { server = createApp({ sso, workspaceRoot: wsRoot, uploadMaxBytes: 64, audit }).listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await mock.close(); fs.rmSync(wsRoot, { recursive: true, force: true }); });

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

// ---- /api/files ----
const auth = async (email = 'carol@example.com') => `ts_session=${await mock.mint({ email })}`;
const api = async (method, p, { cookie, body, json, headers = {} } = {}) => {
  const h = { ...headers };
  if (cookie) h.cookie = cookie;
  if (json !== undefined) { h['content-type'] = 'application/json'; body = JSON.stringify(json); }
  return fetch(base + '/api/files' + p, { method, headers: h, body, redirect: 'manual' });
};
const q = (p) => encodeURIComponent(p);

test('files: chưa đăng nhập thì 401', async () => {
  assert.equal((await api('GET', '/list?path=')).status, 401);
  assert.equal((await api('POST', '/mkdir', { json: { path: 'x' } })).status, 401);
});
test('files: email không ra username thì 403', async () => {
  assert.equal((await api('GET', '/list?path=', { cookie: await auth('@x.com') })).status, 403);
});
test('files: list tạo folder gốc nếu chưa có', async () => {
  const r = await api('GET', '/list?path=', { cookie: await auth() });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { path: '', entries: [], root: path.join(wsRoot, 'carol') });
  assert.ok(fs.statSync(path.join(wsRoot, 'carol')).isDirectory());
});
test('files: upload, list, download, rename, delete', async () => {
  const cookie = await auth();
  let r = await api('POST', '/mkdir', { cookie, json: { path: 'docs' } });
  assert.equal(r.status, 201);
  r = await api('PUT', `/upload?path=${q('docs/ghi chú.txt')}`, { cookie, body: 'xin chào' });
  assert.equal(r.status, 201);
  r = await api('PUT', `/upload?path=${q('docs/ghi chú.txt')}`, { cookie, body: 'lần 2' });
  assert.equal(r.status, 409);
  r = await api('PUT', `/upload?path=${q('docs/ghi chú.txt')}&overwrite=1`, { cookie, body: 'lần 2' });
  assert.equal(r.status, 201);
  const list = await (await api('GET', `/list?path=docs`, { cookie })).json();
  assert.deepEqual(list.entries.map((e) => [e.name, e.type, e.size]), [['ghi chú.txt', 'file', Buffer.byteLength('lần 2')]]);
  r = await api('GET', `/download?path=${q('docs/ghi chú.txt')}`, { cookie });
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'lần 2');
  assert.match(r.headers.get('content-disposition'), /attachment/);
  assert.match(r.headers.get('content-disposition'), /filename\*=UTF-8''ghi%20ch%C3%BA\.txt/);
  r = await api('POST', '/rename', { cookie, json: { path: 'docs/ghi chú.txt', name: 'note.txt' } });
  assert.equal(r.status, 200);
  assert.ok(fs.existsSync(path.join(wsRoot, 'carol/docs/note.txt')));
  r = await api('POST', '/delete', { cookie, json: { path: 'docs' } });
  assert.equal(r.status, 200);
  assert.ok(!fs.existsSync(path.join(wsRoot, 'carol/docs')));
});
test('files: download file ẩn và folder', async () => {
  const cookie = await auth();
  fs.writeFileSync(path.join(wsRoot, 'carol/.env'), 'A=1');
  assert.equal(await (await api('GET', `/download?path=.env`, { cookie })).text(), 'A=1');
  fs.mkdirSync(path.join(wsRoot, 'carol/d'), { recursive: true });
  assert.equal((await api('GET', `/download?path=d`, { cookie })).status, 400);
});
test('files: upload vượt giới hạn thì 413', async () => {
  const cookie = await auth();
  assert.equal((await api('PUT', `/upload?path=big.bin`, { cookie, body: 'x'.repeat(65) })).status, 413);
  assert.ok(!fs.existsSync(path.join(wsRoot, 'carol/big.bin')));
});
test('files: không đọc được folder của người khác', async () => {
  fs.mkdirSync(path.join(wsRoot, 'dave'), { recursive: true });
  fs.writeFileSync(path.join(wsRoot, 'dave/secret.txt'), 's');
  const cookie = await auth();
  assert.equal((await api('GET', `/list?path=${q('../dave')}`, { cookie })).status, 403);
  assert.equal((await api('GET', `/download?path=${q('../dave/secret.txt')}`, { cookie })).status, 403);
  assert.equal((await api('POST', '/delete', { cookie, json: { path: '../dave' } })).status, 403);
  assert.equal((await api('POST', '/delete', { cookie, json: { path: '' } })).status, 400);
  assert.ok(fs.existsSync(path.join(wsRoot, 'dave/secret.txt')));
});
test('files: Origin lạ với thao tác thay đổi thì 403', async () => {
  const cookie = await auth();
  const headers = { origin: 'http://evil.example' };
  assert.equal((await api('POST', '/mkdir', { cookie, headers, json: { path: 'pwn' } })).status, 403);
  assert.equal((await api('PUT', '/upload?path=pwn.txt', { cookie, headers, body: 'x' })).status, 403);
  assert.ok(!fs.existsSync(path.join(wsRoot, 'carol/pwn')));
  assert.equal((await api('POST', '/mkdir', { cookie, headers: { origin: base }, json: { path: 'ok-dir' } })).status, 201);
});
test('files: body JSON hỏng hoặc thiếu path thì 400', async () => {
  const cookie = await auth();
  assert.equal((await api('POST', '/mkdir', { cookie, body: '{bad', headers: { 'content-type': 'application/json' } })).status, 400);
  assert.equal((await api('POST', '/rename', { cookie, json: { path: 'x' } })).status, 400);
  assert.equal((await api('GET', '/list', { cookie })).status, 200);
});
test('files: HEAD download để trình duyệt kiểm tra trước khi tải', async () => {
  const cookie = await auth();
  fs.writeFileSync(path.join(wsRoot, 'carol/h.txt'), 'abc');
  assert.equal((await api('HEAD', `/download?path=h.txt`)).status, 401);
  const r = await api('HEAD', `/download?path=h.txt`, { cookie });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-length'), '3');
  assert.equal((await api('HEAD', `/download?path=nope.txt`, { cookie })).status, 404);
});

// ---- header bảo mật ----
test('mọi response có header bảo mật', async () => {
  for (const p of ['/', '/style.css', '/api/session', '/api/files/list?path=', '/sso/logout']) {
    const r = await get(p);
    const csp = r.headers.get('content-security-policy');
    assert.ok(csp, `${p} thiếu CSP`);
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY', p);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', p);
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer', p);
  }
  // Trang 404 mặc định của Express dùng CSP còn chặt hơn (default-src 'none').
  const r = await get('/nope');
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

// ---- audit log ----
test('audit: đăng nhập thành công ghi email và IP thật từ Cloudflare', async () => {
  const { txPair, state } = await beginLogin();
  await fetch(`${base}/sso/callback?code=abc&state=${state}`, { redirect: 'manual', headers: { cookie: txPair, 'cf-connecting-ip': '117.7.0.31' } });
  const e = lastEvent('login_ok');
  assert.ok(e.email);
  assert.equal(e.ip, '117.7.0.31');
});
test('audit: đăng nhập thất bại và không có quyền được ghi', async () => {
  const orig = mock.tokenHandler;
  try {
    mock.tokenHandler = async () => ({ status: 200, json: { access_token: await mock.mint({ services: ['hero'] }) } });
    let { txPair, state } = await beginLogin();
    await get(`/sso/callback?code=abc&state=${state}`, txPair);
    assert.equal(lastEvent('login_failed').reason, 'no_access');
    mock.tokenHandler = async () => ({ status: 500, json: {} });
    ({ txPair, state } = await beginLogin());
    await get(`/sso/callback?code=abc&state=${state}`, txPair);
    assert.equal(lastEvent('login_failed').reason, 'login_failed');
  } finally { mock.tokenHandler = orig; }
  const before = events.length;
  await get('/sso/callback?code=abc&state=wrong');
  assert.equal(events.at(-1).audit, 'login_failed');
  assert.equal(events.at(-1).reason, 'bad_state');
  assert.equal(events.length, before + 1);
});
test('audit: đăng xuất ghi email', async () => {
  await get('/sso/logout', await auth('erin@example.com'));
  assert.equal(lastEvent('logout').email, 'erin@example.com');
});
test('audit: thao tác file được ghi kèm đường dẫn', async () => {
  const cookie = await auth('frank@example.com');
  await api('POST', '/mkdir', { cookie, json: { path: 'a' } });
  await api('PUT', `/upload?path=${q('a/f.txt')}`, { cookie, body: 'hello' });
  await api('GET', `/download?path=${q('a/f.txt')}`, { cookie });
  await api('HEAD', `/download?path=${q('a/f.txt')}`, { cookie });
  await api('POST', '/rename', { cookie, json: { path: 'a/f.txt', name: 'g.txt' } });
  await api('POST', '/delete', { cookie, json: { path: 'a' } });
  const mine = events.filter((e) => e.email === 'frank@example.com').map((e) => [e.audit, e.path, e.to ?? e.bytes]);
  assert.deepEqual(mine, [
    ['file_mkdir', 'a', undefined],
    ['file_upload', 'a/f.txt', 5],
    ['file_download', 'a/f.txt', undefined],
    ['file_rename', 'a/f.txt', 'a/g.txt'],
    ['file_delete', 'a', undefined],
  ]);
});
test('audit: thao tác file thất bại không ghi thành công', async () => {
  const cookie = await auth('gina@example.com');
  await api('POST', '/delete', { cookie, json: { path: 'không-có' } });
  await api('PUT', '/upload?path=big.bin', { cookie, body: 'x'.repeat(65) });
  assert.deepEqual(events.filter((e) => e.email === 'gina@example.com'), []);
});

// ---- trang hướng dẫn ----
test('trang hướng dẫn mở được không cần đăng nhập, có header bảo mật', async () => {
  const r = await get('/help.html');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  const html = await r.text();
  for (const id of ['web', 'lenh', 'claude', 'an-toan', 'loi']) assert.match(html, new RegExp(`id="${id}"`), `thiếu mục #${id}`);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, 'không có script inline (CSP chặn)');
  assert.doesNotMatch(html, /\sstyle="/, 'không có style inline');
});
test('trang chủ có link tới hướng dẫn ở màn đăng nhập và trên thanh tab', async () => {
  const html = await (await get('/')).text();
  assert.equal((html.match(/href="\/help\.html"/g) || []).length, 2);
});
