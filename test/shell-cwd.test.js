import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { shellCwd } from '../src/shell-cwd.js';

test('shellCwd lấy được folder hiện tại của một process', async () => {
  assert.equal(fs.realpathSync(await shellCwd(process.pid)), fs.realpathSync(process.cwd()));
});
test('shellCwd với pid không tồn tại thì báo lỗi', async () => {
  await assert.rejects(shellCwd(999999));
});
