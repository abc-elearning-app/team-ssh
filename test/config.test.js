import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';

test('thiếu password thì ném lỗi', () => {
  assert.throws(() => loadConfig({}), /TERM_PASSWORD is required/);
  assert.throws(() => loadConfig({ TERM_PASSWORD: '' }), /TERM_PASSWORD is required/);
});
test('dùng giá trị mặc định', () => {
  assert.deepEqual(loadConfig({ TERM_PASSWORD: 'x' }), { password: 'x', host: '0.0.0.0', port: 7681 });
});
test('đọc HOST/PORT từ env', () => {
  const c = loadConfig({ TERM_PASSWORD: 'x', HOST: '127.0.0.1', PORT: '9000' });
  assert.equal(c.host, '127.0.0.1');
  assert.equal(c.port, 9000);
});
