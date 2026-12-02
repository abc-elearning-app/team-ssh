import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuditLog, clientIp } from '../src/audit.js';

const req = (headers = {}, remoteAddress = '10.0.0.5') => ({ headers, socket: { remoteAddress } });

test('clientIp ưu tiên CF-Connecting-IP, không có thì lấy IP socket', () => {
  assert.equal(clientIp(req({ 'cf-connecting-ip': '117.7.0.31' })), '117.7.0.31');
  assert.equal(clientIp(req()), '10.0.0.5');
  assert.equal(clientIp(undefined), null);
});
test('mỗi sự kiện là một dòng JSON có thời gian, sự kiện, email, ip và chi tiết', () => {
  const lines = [];
  const audit = createAuditLog((l) => lines.push(l));
  audit('file_delete', req({ 'cf-connecting-ip': '1.2.3.4' }), { email: 'a@x.com', path: 'x\ny' });
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes('\n'), 'xuống dòng trong dữ liệu không được tách thành dòng log mới');
  const e = JSON.parse(lines[0]);
  assert.equal(e.audit, 'file_delete');
  assert.equal(e.ip, '1.2.3.4');
  assert.equal(e.email, 'a@x.com');
  assert.equal(e.path, 'x\ny');
  assert.ok(!Number.isNaN(Date.parse(e.time)));
});
test('lỗi khi ghi log không làm hỏng request', () => {
  const audit = createAuditLog(() => { throw new Error('disk full'); });
  assert.doesNotThrow(() => audit('login_ok', req(), { email: 'a@x.com' }));
});
