import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuth, parseCookies, SESSION_COOKIE } from '../src/auth.js';

const auth = createAuth('s3cret');

test('password đúng', () => assert.equal(auth.checkPassword('s3cret'), true));
test('password sai, rỗng hoặc không phải string', () => {
  for (const v of ['nope', '', undefined, 123, null, {}]) assert.equal(auth.checkPassword(v), false);
});
test('session hợp lệ sau khi tạo', () => {
  const t = auth.createSession();
  assert.match(t, /^[0-9a-f]{64}$/);
  assert.equal(auth.isValidSession(t), true);
});
test('token lạ hoặc undefined thì không hợp lệ', () => {
  assert.equal(auth.isValidSession('abc'), false);
  assert.equal(auth.isValidSession(undefined), false);
});
test('session của auth khác không dùng chung', () => {
  assert.equal(createAuth('s3cret').isValidSession(auth.createSession()), false);
});
test('parseCookies', () => {
  assert.deepEqual(parseCookies('a=1; ts_session=xyz'), { a: '1', ts_session: 'xyz' });
  assert.deepEqual(parseCookies(undefined), {});
  assert.equal(SESSION_COOKIE, 'ts_session');
});
test('parseCookies không ném lỗi với giá trị encode hỏng', () => {
  assert.deepEqual(parseCookies('ts_session=%E0%A4%A'), { ts_session: '%E0%A4%A' });
});
