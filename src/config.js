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

  return {
    cvBaseUrl: stripSlash(env.CV_BASE_URL),
    clientId: env.CV_CLIENT_ID,
    clientSecret: env.CV_CLIENT_SECRET,
    publicUrl: stripSlash(env.PUBLIC_URL),
    sessionSecret: env.SESSION_SECRET,
    workspaceRoot: expandHome(env.WORKSPACE_ROOT || '~/workspace/team-ssh'),
    host: env.HOST || '0.0.0.0',
    port,
  };
}
