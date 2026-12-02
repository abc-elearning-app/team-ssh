// Audit log: mỗi sự kiện là một dòng JSON in ra stdout (pm2 gom vào `pm2 logs team-ssh`).
// Dùng JSON nên dữ liệu người dùng (tên file có xuống dòng...) không giả được dòng log khác.

// App chạy sau Cloudflare Tunnel nên IP socket là của tunnel; IP thật nằm ở CF-Connecting-IP.
// Header này chỉ đáng tin khi app nghe 127.0.0.1 (chỉ tunnel gọi tới được).
export function clientIp(req) {
  if (!req) return null;
  const cf = req.headers?.['cf-connecting-ip'];
  if (typeof cf === 'string' && cf) return cf;
  return req.socket?.remoteAddress ?? null;
}

export function createAuditLog(write = (line) => process.stdout.write(`${line}\n`)) {
  return function audit(event, req, detail = {}) {
    try {
      write(JSON.stringify({ time: new Date().toISOString(), audit: event, ip: clientIp(req), ...detail }));
    } catch { /* không để lỗi ghi log làm hỏng request */ }
  };
}
