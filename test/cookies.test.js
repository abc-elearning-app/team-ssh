import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCookies, serializeCookie } from '../src/cookies.js';

test('parseCookies', () => {
  assert.deepEqual(parseCookies('a=1; ts_session=xyz'), { a: '1', ts_session: 'xyz' });
  assert.deepEqual(parseCookies(undefined), {});
});
test('parseCookies không ném lỗi với giá trị encode hỏng', () => {
  assert.deepEqual(parseCookies('ts_session=%E0%A4%A'), { ts_session: '%E0%A4%A' });
});
test('serializeCookie mặc định', () => {
  assert.equal(serializeCookie('a', 'b'), 'a=b; Path=/; HttpOnly; SameSite=Lax');
});
test('serializeCookie đầy đủ tuỳ chọn', () => {
  assert.equal(serializeCookie('t', 'v', { maxAge: 300, path: '/sso', secure: true }), 't=v; Path=/sso; Max-Age=300; HttpOnly; SameSite=Lax; Secure');
  assert.equal(serializeCookie('t', '', { maxAge: 0 }), 't=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
});
