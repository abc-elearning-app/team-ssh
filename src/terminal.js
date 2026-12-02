import { WebSocketServer } from 'ws';
import pty from 'node-pty';
import fs from 'node:fs';
import path from 'node:path';

const MAX_DIM = 1000;

// Biến cấu hình của app (đọc từ .env) không được truyền xuống shell của người dùng,
// để `env` hay log của tool trong shell không làm lộ secret.
const PRIVATE_ENV = /^(CV_.*|SESSION_SECRET)$/;
const shellEnv = (extra) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !PRIVATE_ENV.test(k))),
  ...extra,
});
const isDim = (n) => Number.isInteger(n) && n > 0 && n <= MAX_DIM;

function parseMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw.toString()); } catch { return null; }
  if (!msg || typeof msg !== 'object') return null;
  if (msg.type === 'input' && typeof msg.data === 'string') return msg;
  if (msg.type === 'resize' && isDim(msg.cols) && isDim(msg.rows)) return msg;
  return null;
}

export function attachTerminal(httpServer, { sso, shell, workspaceRoot, spawn = pty.spawn, pingIntervalMs = 25_000 }) {
  const wss = new WebSocketServer({ noServer: true });
  const terms = new Set();

  // Ping định kỳ: giữ kết nối qua proxy hay cắt WebSocket rảnh (Cloudflare ~100s, nginx 60s),
  // và ngắt client đã chết (không trả pong) để shell của nó được tắt.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, pingIntervalMs);
  heartbeat.unref();

  const reject = (socket, status) => {
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  };

  // Trình duyệt luôn gửi Origin khi mở WebSocket. Chỉ nhận Origin trùng Host,
  // để trang web khác (kể cả cùng máy, khác port) không dùng được cookie của người dùng.
  function originAllowed(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try { return new URL(origin).host === req.headers.host; } catch { return false; }
  }

  httpServer.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {});
    try {
      if (req.url.split('?')[0] !== '/ws') return socket.destroy();
      if (!originAllowed(req)) return reject(socket, '403 Forbidden');
      const user = await sso.authenticate(req.headers.cookie);
      if (socket.destroyed) return;
      if (!user) return reject(socket, '401 Unauthorized');
      if (!user.username) return reject(socket, '403 Forbidden');
      const dir = path.join(workspaceRoot, user.username);
      fs.mkdirSync(dir, { recursive: true });
      wss.handleUpgrade(req, socket, head, (ws) => openTerminal(ws, dir, user));
    } catch (err) {
      console.error(`[terminal] upgrade failed: ${err.message}`);
      socket.destroy();
    }
  });

  function openTerminal(ws, cwd, user) {
    ws.on('error', () => {}); // frame lỗi: ws tự đóng, handler 'close' sẽ kill pty
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    let term;
    try {
      term = spawn(shell, [], {
        name: 'xterm-256color',
        cols: 80,
        rows: 24,
        cwd,
        env: shellEnv({ TERM: 'xterm-256color', PWD: cwd, TEAM_SSH_USER: user.email }),
      });
    } catch (err) {
      console.error(`Không mở được shell ${shell}: ${err.message}`);
      ws.close(1011, 'failed to start shell');
      return;
    }
    terms.add(term);

    term.onData((data) => { if (ws.readyState === ws.OPEN) ws.send(data); });
    term.onExit(() => {
      terms.delete(term);
      if (ws.readyState === ws.OPEN) ws.close(1000);
    });

    ws.on('message', (raw) => {
      const msg = parseMessage(raw);
      if (!msg) return;
      try {
        if (msg.type === 'input') term.write(msg.data);
        else term.resize(msg.cols, msg.rows);
      } catch { /* pty đã thoát */ }
    });
    ws.on('close', () => {
      if (terms.delete(term)) term.kill();
    });
  }

  return {
    close() {
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      for (const term of terms) term.kill();
      terms.clear();
      wss.close();
    },
  };
}
