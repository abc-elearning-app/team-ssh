import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSize, joinPath, breadcrumbs, parentPath } from '../public/files-util.js';

test('formatSize', () => {
  assert.equal(formatSize(0), '0 B');
  assert.equal(formatSize(340), '340 B');
  assert.equal(formatSize(2150), '2.1 KB');
  assert.equal(formatSize(5 * 1024 * 1024), '5.0 MB');
  assert.equal(formatSize(3.5 * 1024 ** 3), '3.5 GB');
});
test('joinPath', () => {
  assert.equal(joinPath('', 'a.txt'), 'a.txt');
  assert.equal(joinPath('src/lib', 'x'), 'src/lib/x');
});
test('parentPath', () => {
  assert.equal(parentPath('src/lib'), 'src');
  assert.equal(parentPath('src'), '');
  assert.equal(parentPath(''), '');
});
test('breadcrumbs', () => {
  assert.deepEqual(breadcrumbs(''), [{ name: '~', path: '' }]);
  assert.deepEqual(breadcrumbs('src/lib'), [{ name: '~', path: '' }, { name: 'src', path: 'src' }, { name: 'lib', path: 'src/lib' }]);
});
import { shellQuote, formatProgress } from '../public/files-util.js';

test('shellQuote: tên thường giữ nguyên, có dấu cách hoặc ký tự đặc biệt thì bọc nháy đơn', () => {
  assert.equal(shellQuote('/home/u/ws/a/anh-01.png'), '/home/u/ws/a/anh-01.png');
  assert.equal(shellQuote('/w/bao cao.xlsx'), "'/w/bao cao.xlsx'");
  assert.equal(shellQuote("/w/it's.txt"), "'/w/it'\\''s.txt'");
  assert.equal(shellQuote('/w/$(rm -rf ~).txt'), "'/w/$(rm -rf ~).txt'");
  assert.equal(shellQuote('/w/ảnh.png'), "'/w/ảnh.png'");
});
test('formatProgress', () => {
  assert.equal(formatProgress(512, 1024), '512 B / 1.0 KB · 50%');
  assert.equal(formatProgress(0, 0), '0 B');
  assert.equal(formatProgress(2048, undefined), '2.0 KB');
  assert.equal(formatProgress(10, 3), '10 B / 3 B · 100%');
});
test('shellQuote trả về null khi đường dẫn có ký tự điều khiển (không được dán vào terminal)', () => {
  for (const p of ['/w/a\nid', '/w/a\x1b[201~\x15id\r', '/w/a\x9b.txt']) assert.equal(shellQuote(p), null, JSON.stringify(p));
});
