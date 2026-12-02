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
