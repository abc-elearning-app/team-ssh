import os from 'node:os';
import path from 'node:path';

const REQUIRED = ['CV_BASE_URL', 'CV_CLIENT_ID', 'CV_CLIENT_SECRET', 'PUBLIC_URL', 'SESSION_SECRET'];

const stripSlash = (s) => s.replace(/\/+$/, '');
const expandHome = (p) => (p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p);

export function loadConfig(env) {
  const missing = REQUIRED.filter((k) => !env[k]);
  if (missing.length) throw new Error(`Missing env: ${missing.join(', ')}`);

  let port = 7681;
  if (env.PORT !== undefined && env.PORT !== '') {
    port = Number(env.PORT);
    if (!/^\d+$/.test(env.PORT) || port > 65535) throw new Error('PORT must be an integer 0-65535');
  }

  let uploadMaxMb = 1024;
  if (env.UPLOAD_MAX_MB !== undefined && env.UPLOAD_MAX_MB !== '') {
    uploadMaxMb = Number(env.UPLOAD_MAX_MB);
    if (!/^\d+$/.test(env.UPLOAD_MAX_MB) || uploadMaxMb < 1) throw new Error('UPLOAD_MAX_MB must be a positive integer');
  }

  return {
    cvBaseUrl: stripSlash(env.CV_BASE_URL),
    clientId: env.CV_CLIENT_ID,
    clientSecret: env.CV_CLIENT_SECRET,
    publicUrl: stripSlash(env.PUBLIC_URL),
    sessionSecret: env.SESSION_SECRET,
    workspaceRoot: path.resolve(expandHome(env.WORKSPACE_ROOT || '~/workspace/ssh')),
    host: env.HOST || '127.0.0.1',
    port,
    uploadMaxBytes: uploadMaxMb * 1024 * 1024,
  };
}
