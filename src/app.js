import express from 'express';
import { fileURLToPath } from 'node:url';
import { createAuditLog } from './audit.js';
import { serializeCookie, parseCookies } from './cookies.js';
import { filesRouter } from './files-routes.js';
import { NoAccessError, SESSION_COOKIE, TX_COOKIE, TX_TTL_SECONDS } from './sso.js';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));

// xterm tự chèn thẻ <style> nên style-src cần 'unsafe-inline'; script thì chỉ cho file của chính app.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function createApp({ sso, workspaceRoot, uploadMaxBytes, audit = createAuditLog(), registry = new Map() }) {
  const app = express();
  app.disable('x-powered-by');
  const secure = sso.secureCookies;

  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/sso/login', (req, res) => {
    const { authorizeUrl, txCookie } = sso.startLogin(req.query.next);
    res.setHeader('Set-Cookie', serializeCookie(TX_COOKIE, txCookie, { path: '/sso', maxAge: TX_TTL_SECONDS, secure }));
    res.redirect(302, authorizeUrl);
  });

  app.get('/sso/callback', async (req, res) => {
    // Kiểm tra state trước mọi thứ khác (chống CSRF).
    const tx = sso.readTx(parseCookies(req.headers.cookie)[TX_COOKIE]);
    if (!tx || typeof req.query.state !== 'string' || req.query.state !== tx.state) {
      audit('login_failed', req, { reason: 'bad_state' });
      return res.status(400).type('text').send('Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Quay lại trang chủ để đăng nhập lại.');
    }
    const clearTx = serializeCookie(TX_COOKIE, '', { path: '/sso', maxAge: 0, secure });

    const fail = (error, reason) => {
      audit('login_failed', req, { reason: error, detail: reason });
      res.setHeader('Set-Cookie', clearTx);
      res.redirect(302, `/?error=${error}`);
    };

    if (typeof req.query.code !== 'string') return fail('login_failed', `no code (error=${req.query.error ?? 'none'})`);

    let token, claims;
    try {
      token = await sso.exchangeCode(req.query.code, tx.verifier);
      claims = await sso.verifyToken(token);
    } catch (err) {
      if (err instanceof NoAccessError) return fail('no_access', 'user has no grant for this service');
      return fail('login_failed', err.code || err.message);
    }

    audit('login_ok', req, { email: claims.email ?? null });
    const maxAge = Math.max(0, Math.floor(claims.exp - Date.now() / 1000));
    res.setHeader('Set-Cookie', [clearTx, serializeCookie(SESSION_COOKIE, token, { maxAge, secure })]);
    res.redirect(302, tx.next);
  });

  app.get('/sso/logout', async (req, res) => {
    const user = await sso.authenticate(req.headers.cookie).catch(() => null);
    audit('logout', req, { email: user?.email ?? null });
    res.setHeader('Set-Cookie', serializeCookie(SESSION_COOKIE, '', { maxAge: 0, secure }));
    res.redirect(302, sso.logoutUrl());
  });

  app.get('/api/session', async (req, res) => {
    const user = await sso.authenticate(req.headers.cookie);
    if (!user) return res.json({ authenticated: false });
    res.json({ authenticated: true, user: { email: user.email, name: user.name, username: user.username } });
  });

  app.use('/api/files', filesRouter({ sso, workspaceRoot, uploadMaxBytes, audit, registry }));

  app.use('/vendor/xterm', express.static(root('node_modules/@xterm/xterm')));
  app.use('/vendor/addon-fit', express.static(root('node_modules/@xterm/addon-fit')));
  app.use(express.static(root('public')));

  app.use((err, req, res, next) => {
    console.error(`[app] ${err.message}`);
    res.status(err.status && err.status < 500 ? err.status : 500).end();
  });

  return app;
}
