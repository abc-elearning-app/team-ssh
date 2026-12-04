import { test, beforeEach, afterEach, mock } from 'node:test';
import fsp from 'node:fs/promises';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { listDir, resolveExisting, resolveNew, writeUpload, makeDir, renameEntry, removeEntry, FileError } from '../src/files.js';

let base, root, outside;
beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'files-test-')));
  root = path.join(base, 'alice');
  outside = path.join(base, 'bob');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(root, 'a.txt'), 'hello');
  fs.writeFileSync(path.join(root, '.hidden'), 'x');
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  fs.symlinkSync(outside, path.join(root, 'link-out'));
  fs.symlinkSync(path.join(root, 'src'), path.join(root, 'link-in'));
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

const status = async (p) => { try { await p; return 'ok'; } catch (e) { assert.ok(e instanceof FileError, e.message); return e.status; } };
const body = (s) => Readable.from([Buffer.from(s)]);

test('listDir: folder trước, có size, đánh dấu link', async () => {
  const r = await listDir(root, '');
  assert.equal(r.path, '');
  assert.deepEqual(r.entries.map((e) => [e.name, e.type]), [
    ['link-in', 'dir'], ['src', 'dir'], ['.hidden', 'file'], ['a.txt', 'file'], ['link-out', 'dir'],
  ].sort((a, b) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] === 'dir' ? -1 : 1)));
  const a = r.entries.find((e) => e.name === 'a.txt');
  assert.equal(a.size, 5);
  assert.equal(typeof a.mtime, 'number');
  assert.equal(r.entries.find((e) => e.name === 'link-out').link, true);
});
test('chặn thoát khỏi gốc bằng .., symlink; byte null thì 400', async () => {
  for (const p of ['..', '../bob', 'src/../../bob/secret.txt', 'link-out', 'link-out/secret.txt', 'link-out/nope.txt']) {
    assert.equal(await status(resolveExisting(root, p)), 403, p);
  }
  assert.equal(await status(resolveExisting(root, 'a\0b')), 400);
  assert.equal(await status(resolveExisting(root, '/etc/passwd')), 404);
  assert.equal(await status(listDir(root, 'link-out')), 403);
});
test('đường dẫn tuyệt đối được hiểu là tương đối với gốc', async () => {
  assert.equal(await resolveExisting(root, '/a.txt'), path.join(root, 'a.txt'));
});
test('symlink trỏ vào trong gốc thì dùng được', async () => {
  assert.equal(await status(listDir(root, 'link-in')), 'ok');
});
test('path không phải string thì 400', async () => {
  assert.equal(await status(resolveExisting(root, ['a'])), 400);
});
test('resolveNew kiểm tra tên và folder cha', async () => {
  assert.equal(await resolveNew(root, 'src/new.txt'), path.join(root, 'src', 'new.txt'));
  for (const [p, s] of [['', 400], ['src/..', 400], ['.', 400], ['nope/x.txt', 404], ['a.txt/x', 400], ['link-out/x.txt', 403], ['../x', 403]]) {
    assert.equal(await status(resolveNew(root, p)), s, p);
  }
});
test('writeUpload ghi file, không để lại file tạm', async () => {
  await writeUpload(root, 'src/up.txt', body('data'), { maxBytes: 100 });
  assert.equal(fs.readFileSync(path.join(root, 'src/up.txt'), 'utf8'), 'data');
  assert.deepEqual(fs.readdirSync(path.join(root, 'src')), ['up.txt']);
});
test('writeUpload trùng tên thì 409, overwrite thì ghi đè', async () => {
  assert.equal(await status(writeUpload(root, 'a.txt', body('new'), { maxBytes: 100 })), 409);
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'hello');
  await writeUpload(root, 'a.txt', body('new'), { maxBytes: 100, overwrite: true });
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'new');
});
test('writeUpload không ghi đè folder', async () => {
  assert.equal(await status(writeUpload(root, 'src', body('x'), { maxBytes: 100, overwrite: true })), 409);
});
test('writeUpload vượt giới hạn thì 413 và dọn file tạm', async () => {
  assert.equal(await status(writeUpload(root, 'big.bin', body('x'.repeat(50)), { maxBytes: 10 })), 413);
  assert.ok(!fs.existsSync(path.join(root, 'big.bin')));
  assert.deepEqual(fs.readdirSync(root).filter((n) => n.includes('upload')), []);
});
test('writeUpload stream lỗi giữa chừng thì dọn file tạm', async () => {
  const broken = new Readable({ read() { this.destroy(new Error('aborted')); } });
  assert.equal(await status(writeUpload(root, 'x.bin', broken, { maxBytes: 100 })), 400);
  assert.deepEqual(fs.readdirSync(root).filter((n) => n.includes('upload') || n === 'x.bin'), []);
});
test('writeUpload qua symlink ra ngoài thì 403', async () => {
  assert.equal(await status(writeUpload(root, 'link-out/pwn.txt', body('x'), { maxBytes: 100 })), 403);
  assert.ok(!fs.existsSync(path.join(outside, 'pwn.txt')));
});
test('makeDir', async () => {
  await makeDir(root, 'src/new');
  assert.ok(fs.statSync(path.join(root, 'src/new')).isDirectory());
  assert.equal(await status(makeDir(root, 'src')), 409);
});
test('renameEntry trong cùng folder', async () => {
  await renameEntry(root, 'a.txt', 'b.txt');
  assert.ok(fs.existsSync(path.join(root, 'b.txt')));
  assert.equal(await status(renameEntry(root, 'b.txt', 'src')), 409);
  for (const bad of ['', '.', '..', 'x/y', 'x\\y']) assert.equal(await status(renameEntry(root, 'b.txt', bad)), 400, bad);
  assert.equal(await status(renameEntry(root, '', 'x')), 400);
  assert.equal(await status(renameEntry(root, 'nope', 'x')), 404);
});
test('removeEntry xoá file và folder, không xoá gốc', async () => {
  fs.writeFileSync(path.join(root, 'src/f.txt'), 'x');
  await removeEntry(root, 'src');
  assert.ok(!fs.existsSync(path.join(root, 'src')));
  await removeEntry(root, 'a.txt');
  assert.ok(!fs.existsSync(path.join(root, 'a.txt')));
  for (const p of ['', '/', '.', 'src/..']) assert.equal(await status(removeEntry(root, p)), 400, p);
  assert.ok(fs.existsSync(root));
});
test('removeEntry symlink thì chỉ xoá link, không đụng tới đích', async () => {
  await removeEntry(root, 'link-in');
  assert.ok(!fs.existsSync(path.join(root, 'link-in')));
  assert.ok(fs.existsSync(path.join(root, 'src')));
});
test('removeEntry symlink ra ngoài vẫn bị chặn', async () => {
  assert.equal(await status(removeEntry(root, 'link-out')), 403);
  assert.ok(fs.existsSync(path.join(outside, 'secret.txt')));
});

test('root là đường dẫn tương đối vẫn dùng được', async () => {
  const rel = path.relative(process.cwd(), root);
  const r = await listDir(rel, '');
  assert.ok(r.entries.some((e) => e.name === 'a.txt'));
  assert.equal(await status(resolveExisting(rel, '../bob')), 403);
  assert.equal(await status(removeEntry(rel, '')), 400);
  assert.ok(fs.existsSync(root));
});
test('entry biến mất giữa lúc liệt kê thì bị bỏ qua, không làm hỏng cả danh sách', async () => {
  const real = fsp.lstat;
  const m = mock.method(fsp, 'lstat', async (p, ...rest) => {
    if (path.basename(p) === 'a.txt') throw Object.assign(new Error('gone'), { code: 'ENOENT' });
    return real(p, ...rest);
  });
  try {
    const r = await listDir(root, '');
    assert.ok(!r.entries.some((e) => e.name === 'a.txt'));
    assert.ok(r.entries.some((e) => e.name === 'src'));
  } finally {
    m.mock.restore();
  }
});

test('validName từ chối tên có ký tự điều khiển (xuống dòng, ESC…)', async () => {
  const { validName } = await import('../src/files.js');
  for (const n of ['a\nb', 'a\rb', 'a\x1b[201~b', 'a\x7fb', 'a\x9bb', 'a\tb']) assert.equal(validName(n), false, JSON.stringify(n));
  assert.equal(validName('ảnh đẹp (1).png'), true);
});
