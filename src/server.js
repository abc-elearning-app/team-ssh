import http from 'node:http';
import os from 'node:os';
import { createApp } from './app.js';
import { createAuth } from './auth.js';
import { attachTerminal } from './terminal.js';

export async function startServer({
  password,
  host,
  port,
  loginDelayMs,
  shell = process.env.SHELL || '/bin/bash',
  cwd = os.homedir(),
  spawn,
}) {
  const auth = createAuth(password);
  const server = http.createServer(createApp({ auth, loginDelayMs }));
  const terminal = attachTerminal(server, { auth, shell, cwd, spawn });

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
