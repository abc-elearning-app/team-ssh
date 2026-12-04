import http from 'node:http';
import { createApp } from './app.js';
import { createSso } from './sso.js';
import { attachTerminal } from './terminal.js';

export async function startServer({
  host,
  port,
  workspaceRoot,
  shell = process.env.SHELL || '/bin/bash',
  spawn,
  pingIntervalMs,
  uploadMaxBytes = 1024 * 1024 * 1024,
  sso,
  audit,
  ...ssoConfig
}) {
  sso ??= createSso(ssoConfig);
  const registry = new Map(); // id terminal -> { pid, username, root }
  const server = http.createServer(createApp({ sso, workspaceRoot, uploadMaxBytes, audit, registry }));
  const terminal = attachTerminal(server, { sso, shell, workspaceRoot, spawn, pingIntervalMs, audit, registry });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });

  const addr = server.address();
  const shownHost = addr.family === 'IPv6' ? `[${addr.address}]` : addr.address;
  return {
    url: `http://${shownHost}:${addr.port}`,
    close() {
      terminal.close();
      server.closeAllConnections?.();
      return new Promise((r) => server.close(() => r()));
    },
  };
}
