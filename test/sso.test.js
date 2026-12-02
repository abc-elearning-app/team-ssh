import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { generateKeyPair } from 'jose';
import { createSso, NoAccessError, safeNext, usernameFromEmail } from '../src/sso.js';
import { startMockSso } from './helpers/mock-sso.js';

let mock, sso;
before(async () => {
  mock = await startMockSso({ clientId: 'team-ssh' });
  sso = createSso({ cvBaseUrl: mock.url, clientId: 'team-ssh', clientSecret: 'sec', publicUrl: 'https://term.example', sessionSecret: 'sess' });
});
after(() => mock.close());

test('startLogin dựng authorize URL đúng PKCE S256', () => {
  const { authorizeUrl, txCookie } = sso.startLogin('/x');
  const u = new URL(authorizeUrl);
  assert.equal(u.origin + u.pathname, `${mock.url}/api/sso/authorize`);
  assert.equal(u.searchParams.get('client_id'), 'team-ssh');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://term.example/sso/callback');
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  const tx = sso.readTx(txCookie);
  assert.equal(tx.state, u.searchParams.get('state'));
  assert.equal(tx.next, '/x');
  assert.match(tx.verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(u.searchParams.get('code_challenge'), createHash('sha256').update(tx.verifier).digest('base64url'));
  assert.equal(sso.secureCookies, true);
});
test('startLogin lọc next không an toàn', () => {
  assert.equal(sso.readTx(sso.startLogin('//evil.com').txCookie).next, '/');
});
test('readTx từ chối cookie bị sửa, hết hạn hoặc rác', () => {
  const { txCookie } = sso.startLogin('/');
  const [data, sig] = txCookie.split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(data, 'base64url')), next: '/evil' })).toString('base64url');
  assert.equal(sso.readTx(`${forged}.${sig}`), null);
  assert.equal(sso.readTx(txCookie, Date.now() + 301_000), null);
  for (const v of [undefined, '', 'garbage', 'a.b.c', '.']) assert.equal(sso.readTx(v), null);
});
test('verifyToken chấp nhận token đúng', async () => {
  const claims = await sso.verifyToken(await mock.mint());
  assert.equal(claims.email, 'alice@example.com');
});
test('verifyToken từ chối sai aud, iss, khoá hoặc hết hạn', async () => {
  const { privateKey } = await generateKeyPair('RS256');
  for (const token of [
    await mock.mint({}, { aud: 'other-service' }),
    await mock.mint({}, { iss: 'someone-else' }),
    await mock.mint({}, { key: privateKey }),
    await mock.mint({}, { exp: Math.floor(Date.now() / 1000) - 10 }),
  ]) await assert.rejects(sso.verifyToken(token));
});
test('verifyToken ném NoAccessError khi services thiếu client_id', async () => {
  await assert.rejects(sso.verifyToken(await mock.mint({ services: ['hero'] })), NoAccessError);
  await assert.rejects(sso.verifyToken(await mock.mint({ services: undefined })), NoAccessError);
});
test('exchangeCode gửi đủ 6 trường', async () => {
  mock.tokenRequests.length = 0;
  const token = await sso.exchangeCode('c0de', 'verif');
  assert.equal(typeof token, 'string');
  assert.deepEqual(mock.tokenRequests[0], {
    grant_type: 'authorization_code', code: 'c0de', code_verifier: 'verif',
    client_id: 'team-ssh', client_secret: 'sec', redirect_uri: 'https://term.example/sso/callback',
  });
});
test('exchangeCode ném lỗi khi SSO trả lỗi', async () => {
  const orig = mock.tokenHandler;
  mock.tokenHandler = async () => ({ status: 400, json: { error: 'invalid_grant' } });
  try { await assert.rejects(sso.exchangeCode('c', 'v'), /token endpoint 400/); } finally { mock.tokenHandler = orig; }
});
test('authenticate', async () => {
  assert.equal(await sso.authenticate(undefined), null);
  assert.equal(await sso.authenticate('ts_session=bad'), null);
  assert.equal(await sso.authenticate(`ts_session=${await mock.mint({ services: [] })}`), null);
  assert.deepEqual(await sso.authenticate(`a=1; ts_session=${await mock.mint()}`), { sub: 'u1', email: 'alice@example.com', name: 'Alice', username: 'alice' });
});
test('logoutUrl có client_id và post_logout_redirect_uri', () => {
  const u = new URL(sso.logoutUrl());
  assert.equal(u.pathname, '/api/sso/logout');
  assert.equal(u.searchParams.get('client_id'), 'team-ssh');
  assert.equal(u.searchParams.get('post_logout_redirect_uri'), 'https://term.example/');
});
test('usernameFromEmail', () => {
  assert.equal(usernameFromEmail('Hiep.NX@x.com'), 'hiep.nx');
  assert.equal(usernameFromEmail('../x@y'), 'x');
  assert.equal(usernameFromEmail('.hidden@y'), 'hidden');
  assert.equal(usernameFromEmail('a+b@y'), 'ab');
  assert.equal(usernameFromEmail('@y'), null);
  assert.equal(usernameFromEmail('..@y'), null);
  assert.equal(usernameFromEmail(undefined), null);
  assert.equal(usernameFromEmail(42), null);
});
test('safeNext', () => {
  assert.equal(safeNext('/a?b=1'), '/a?b=1');
  for (const v of ['//evil.com', '/\\evil', 'http://x', '/a\nb', 'x', undefined, ['/a']]) assert.equal(safeNext(v), '/');
});
