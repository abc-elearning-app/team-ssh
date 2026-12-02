// Tích hợp SSO credential-vault, chế độ stateless (mục 4b tài liệu SSO):
// PKCE S256, đổi token, verify JWT offline qua JWKS, kiểm tra grant theo claim `services`.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { parseCookies } from './cookies.js';

export const SESSION_COOKIE = 'ts_session';
export const TX_COOKIE = 'ts_tx';
export const TX_TTL_SECONDS = 300;
const ISSUER = 'credential-vault';

export class NoAccessError extends Error {}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

export function safeNext(next) {
  if (typeof next !== 'string') return '/';
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  if (/[\x00-\x1f\x7f\\]/.test(next)) return '/';
  return next;
}

export function usernameFromEmail(email) {
  if (typeof email !== 'string') return null;
  const local = email.split('@')[0].toLowerCase();
  const name = local.replace(/[^a-z0-9._-]/g, '').replace(/^\.+/, '');
  return name || null;
}

export function createSso({ cvBaseUrl, clientId, clientSecret, publicUrl, sessionSecret, fetchImpl = fetch }) {
  const redirectUri = `${publicUrl}/sso/callback`;
  const jwks = createRemoteJWKSet(new URL(`${cvBaseUrl}/api/sso/jwks`), { timeoutDuration: 3000 });
  const sign = (data) => createHmac('sha256', sessionSecret).update(data).digest('base64url');

  function startLogin(next) {
    const verifier = b64url(randomBytes(32));
    const state = b64url(randomBytes(16));
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const data = b64url(JSON.stringify({ verifier, state, next: safeNext(next), exp: Date.now() + TX_TTL_SECONDS * 1000 }));
    const url = new URL(`${cvBaseUrl}/api/sso/authorize`);
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString();
    return { authorizeUrl: url.toString(), txCookie: `${data}.${sign(data)}` };
  }

  function readTx(value, now = Date.now()) {
    if (typeof value !== 'string') return null;
    const parts = value.split('.');
    if (parts.length !== 2) return null;
    const [data, sig] = parts;
    const expected = Buffer.from(sign(data));
    const given = Buffer.from(sig);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    try {
      const tx = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
      if (typeof tx.exp !== 'number' || tx.exp < now) return null;
      return { verifier: tx.verifier, state: tx.state, next: safeNext(tx.next) };
    } catch {
      return null;
    }
  }

  async function exchangeCode(code, verifier) {
    const res = await fetchImpl(`${cvBaseUrl}/api/sso/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`token endpoint ${res.status}`);
    const body = await res.json();
    if (typeof body.access_token !== 'string') throw new Error('token endpoint: missing access_token');
    return body.access_token;
  }

  async function verifyToken(token) {
    const { payload } = await jwtVerify(token, jwks, { issuer: ISSUER, audience: clientId, algorithms: ['RS256'] });
    if (!Array.isArray(payload.services) || !payload.services.includes(clientId)) throw new NoAccessError('no grant');
    return payload;
  }

  async function authenticate(cookieHeader) {
    const token = parseCookies(cookieHeader)[SESSION_COOKIE];
    if (!token) return null;
    try {
      const claims = await verifyToken(token);
      return { sub: claims.sub, email: claims.email, name: claims.name ?? null, username: usernameFromEmail(claims.email) };
    } catch {
      return null;
    }
  }

  function logoutUrl() {
    const url = new URL(`${cvBaseUrl}/api/sso/logout`);
    url.search = new URLSearchParams({ client_id: clientId, post_logout_redirect_uri: `${publicUrl}/` }).toString();
    return url.toString();
  }

  return {
    redirectUri,
    secureCookies: publicUrl.startsWith('https:'),
    startLogin,
    readTx,
    exchangeCode,
    verifyToken,
    authenticate,
    logoutUrl,
  };
}
