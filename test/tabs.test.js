import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TabList } from '../public/tabs.js';

const titles = (t) => t.list().map((x) => x.title);

test('add đánh số từ 1 và chọn tab mới', () => {
  const t = new TabList();
  const a = t.add();
  const b = t.add();
  assert.deepEqual(titles(t), ['1', '2']);
  assert.equal(t.activeId, b.id);
  assert.notEqual(a.id, b.id);
});
test('add dùng lại số nhỏ nhất còn trống', () => {
  const t = new TabList();
  const a = t.add(); t.add(); t.add();
  t.close(a.id);
  assert.equal(t.add().num, 1);
});
test('đóng tab đang chọn thì chọn tab bên phải, hết thì bên trái', () => {
  const t = new TabList();
  const a = t.add(), b = t.add(), c = t.add();
  t.activate(b.id);
  assert.equal(t.close(b.id), c.id);
  assert.equal(t.close(c.id), a.id);
  assert.equal(t.close(a.id), null);
  assert.equal(t.activeId, null);
  assert.deepEqual(t.list(), []);
});
test('đóng tab không được chọn thì giữ nguyên tab đang chọn', () => {
  const t = new TabList();
  const a = t.add(), b = t.add();
  assert.equal(t.close(a.id), b.id);
  assert.equal(t.activeId, b.id);
});
test('close/activate với id lạ không làm gì', () => {
  const t = new TabList();
  const a = t.add();
  assert.equal(t.close('nope'), a.id);
  t.activate('nope');
  assert.equal(t.activeId, a.id);
});
test('setTitle cắt gọn, rỗng thì về số', () => {
  const t = new TabList();
  const a = t.add();
  t.setTitle(a.id, '  claude  ');
  assert.equal(t.get(a.id).title, 'claude');
  t.setTitle(a.id, 'x'.repeat(100));
  assert.equal(t.get(a.id).title.length, 30);
  t.setTitle(a.id, '   ');
  assert.equal(t.get(a.id).title, '1');
});
test('hasLiveTabs bỏ qua tab đã kết thúc', () => {
  const t = new TabList();
  assert.equal(t.hasLiveTabs(), false);
  const a = t.add();
  assert.equal(t.hasLiveTabs(), true);
  t.markEnded(a.id);
  assert.equal(t.get(a.id).ended, true);
  assert.equal(t.hasLiveTabs(), false);
});
