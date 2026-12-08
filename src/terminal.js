import { WebSocketServer } from 'ws';
import pty from 'node-pty';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { createAuditLog } from './audit.js';
import { originAllowed } from './origin.js';
import { resolveExisting } from './files.js';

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

export function attachTerminal(httpServer, { sso, shell, workspaceRoot, spawn = pty.spawn, pingIntervalMs = 25_000, audit = createAuditLog(), registry = new Map() }) {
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

  const reject = (req, socket, status) => {
    audit('terminal_denied', req, { status: Number(status.split(' ')[0]) });
    socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  };

  httpServer.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {});
    try {
      if (req.url.split('?')[0] !== '/ws') return socket.destroy();
      if (!originAllowed(req)) return reject(req, socket, '403 Forbidden');
      const user = await sso.authenticate(req.headers.cookie);
      if (socket.destroyed) return;
      if (!user) return reject(req, socket, '401 Unauthorized');
      if (!user.username) return reject(req, socket, '403 Forbidden');
      const dir = path.join(workspaceRoot, user.username);
      fs.mkdirSync(dir, { recursive: true });
      const start = await startDir(dir, new URL(req.url, 'http://x').searchParams.get('cwd'));
      if (socket.destroyed) return;
      wss.handleUpgrade(req, socket, head, (ws) => openTerminal(ws, dir, start, user, req));
    } catch (err) {
      console.error(`[terminal] upgrade failed: ${err.message}`);
      socket.destroy();
    }
  });

  // Folder mở shell ("Mở trong terminal mới"): phải là folder nằm trong folder riêng, không thì dùng gốc.
  async function startDir(root, rel) {
    if (!rel) return root;
    try {
      const abs = await resolveExisting(root, rel);
      return fs.statSync(abs).isDirectory() ? abs : root;
    } catch {
      return root;
    }
  }

  function openTerminal(ws, root, cwd, user, req) {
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
    // id cho trình duyệt hỏi folder hiện tại của shell (kéo-thả file vào terminal).
    const id = crypto.randomUUID();
    registry.set(id, { pid: term.pid, username: user.username, root });
    ws.send(JSON.stringify({ type: 'hello', id }));
    const startedAt = Date.now();
    audit('terminal_open', req, { email: user.email, cwd, pid: term.pid });
    let ended = false;
    const logClose = () => {
      if (ended) return;
      ended = true;
      registry.delete(id);
      audit('terminal_close', req, { email: user.email, pid: term.pid, seconds: Math.round((Date.now() - startedAt) / 1000) });
    };

    term.onData((data) => { if (ws.readyState === ws.OPEN) ws.send(Buffer.from(data, 'utf8')); });
    term.onExit(() => {
      logClose();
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
      logClose();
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
