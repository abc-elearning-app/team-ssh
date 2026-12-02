import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'ts_session';

const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest();

export function createAuth(password) {
  const expected = sha256(password);
  const sessions = new Set();

  return {
    checkPassword(input) {
      if (typeof input !== 'string') return false;
      return timingSafeEqual(sha256(input), expected);
    },
    createSession() {
      const token = randomBytes(32).toString('hex');
      sessions.add(token);
      return token;
    },
    isValidSession(token) {
      return typeof token === 'string' && sessions.has(token);
    },
  };
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    const raw = part.slice(i + 1).trim();
    let value = raw;
    try { value = decodeURIComponent(raw); } catch {}
    out[part.slice(0, i).trim()] = value;
  }
  return out;
}
