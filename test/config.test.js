import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';

const base = {
  CV_BASE_URL: 'https://sso.example/',
  CV_CLIENT_ID: 'team-ssh',
  CV_CLIENT_SECRET: 'sec',
  PUBLIC_URL: 'https://term.example/',
  SESSION_SECRET: 'sess',
};

test('thiếu biến bắt buộc thì liệt kê tên', () => {
  assert.throws(() => loadConfig({}), /Missing env: CV_BASE_URL, CV_CLIENT_ID, CV_CLIENT_SECRET, PUBLIC_URL, SESSION_SECRET/);
  assert.throws(() => loadConfig({ ...base, SESSION_SECRET: '' }), /Missing env: SESSION_SECRET$/);
});
test('giá trị mặc định và bỏ / cuối', () => {
  assert.deepEqual(loadConfig(base), {
    cvBaseUrl: 'https://sso.example',
    clientId: 'team-ssh',
    clientSecret: 'sec',
    publicUrl: 'https://term.example',
    sessionSecret: 'sess',
    workspaceRoot: path.join(os.homedir(), 'workspace', 'ssh'),
    host: '127.0.0.1',
    port: 7681,
    uploadMaxBytes: 1024 * 1024 * 1024,
  });
});
test('WORKSPACE_ROOT mở rộng ~', () => {
  assert.equal(loadConfig({ ...base, WORKSPACE_ROOT: '~/ws' }).workspaceRoot, path.join(os.homedir(), 'ws'));
  assert.equal(loadConfig({ ...base, WORKSPACE_ROOT: '/srv/ws' }).workspaceRoot, '/srv/ws');
});
test('PORT không hợp lệ thì báo lỗi gọn', () => {
  for (const PORT of ['abc', '70000', '-1', '1.5']) assert.throws(() => loadConfig({ ...base, PORT }), /PORT must be an integer 0-65535/);
  assert.equal(loadConfig({ ...base, PORT: '0' }).port, 0);
});
test('UPLOAD_MAX_MB', () => {
  assert.equal(loadConfig({ ...base, UPLOAD_MAX_MB: '5' }).uploadMaxBytes, 5 * 1024 * 1024);
  for (const UPLOAD_MAX_MB of ['0', 'abc', '-1']) assert.throws(() => loadConfig({ ...base, UPLOAD_MAX_MB }), /UPLOAD_MAX_MB must be a positive integer/);
});
test('HOST mặc định chỉ nghe localhost, đặt được giá trị khác', () => {
  assert.equal(loadConfig(base).host, '127.0.0.1');
  assert.equal(loadConfig({ ...base, HOST: '0.0.0.0' }).host, '0.0.0.0');
});
test('WORKSPACE_ROOT tương đối được đổi thành tuyệt đối', () => {
  assert.equal(loadConfig({ ...base, WORKSPACE_ROOT: 'ws' }).workspaceRoot, path.resolve('ws'));
});
