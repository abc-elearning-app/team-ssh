import { WebSocketServer } from 'ws';
import pty from 'node-pty';
import { SESSION_COOKIE, parseCookies } from './auth.js';

const MAX_DIM = 1000;
const isDim = (n) => Number.isInteger(n) && n > 0 && n <= MAX_DIM;

function parseMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw.toString()); } catch { return null; }
  if (!msg || typeof msg !== 'object') return null;
  if (msg.type === 'input' && typeof msg.data === 'string') return msg;
  if (msg.type === 'resize' && isDim(msg.cols) && isDim(msg.rows)) return msg;
  return null;
}

export function attachTerminal(httpServer, { auth, shell, cwd, spawn = pty.spawn }) {
  const wss = new WebSocketServer({ noServer: true });
  const terms = new Set();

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

  httpServer.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    try {
      if (req.url.split('?')[0] !== '/ws') return socket.destroy();
      const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (!auth.isValidSession(token)) return reject(socket, '401 Unauthorized');
      if (!originAllowed(req)) return reject(socket, '403 Forbidden');
      wss.handleUpgrade(req, socket, head, (ws) => openTerminal(ws));
    } catch {
      socket.destroy();
    }
  });

  function openTerminal(ws) {
    ws.on('error', () => {}); // frame lỗi: ws tự đóng, handler 'close' sẽ kill pty
    let term;
    try {
      term = spawn(shell, [], {
        name: 'xterm-256color',
        cols: 80,
        rows: 24,
        cwd,
        env: { ...process.env, TERM: 'xterm-256color' },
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
      for (const ws of wss.clients) ws.terminate();
      for (const term of terms) term.kill();
      terms.clear();
      wss.close();
    },
  };
}
