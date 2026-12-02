import express from 'express';
import { fileURLToPath } from 'node:url';
import { SESSION_COOKIE, parseCookies } from './auth.js';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createApp({ auth, loginDelayMs = 1000 }) {
  const app = express();
  app.disable('x-powered-by');

  // Mọi lần login xếp hàng qua một khoá chung; lần sai giữ khoá thêm loginDelayMs.
  // Gửi song song không giúp đoán nhanh hơn 1 lần / loginDelayMs.
  let queue = Promise.resolve();
  const serialized = (fn) => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };

  app.post('/login', express.json({ limit: '4kb' }), async (req, res) => {
    const ok = await serialized(async () => {
      if (auth.checkPassword(req.body?.password)) return true;
      await sleep(loginDelayMs);
      return false;
    });
    if (!ok) return res.status(401).end();
    const token = auth.createSession();
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`);
    res.status(204).end();
  });

  app.get('/api/session', (req, res) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    res.json({ authenticated: auth.isValidSession(token) });
  });

  app.use('/vendor/xterm', express.static(root('node_modules/@xterm/xterm')));
  app.use('/vendor/addon-fit', express.static(root('node_modules/@xterm/addon-fit')));
  app.use(express.static(root('public')));

  // JSON hỏng (và lỗi parse body khác) trả 4xx gọn, không trả trang lỗi HTML.
  app.use((err, req, res, next) => {
    res.status(err.status && err.status < 500 ? err.status : 500).end();
  });

  return app;
}
