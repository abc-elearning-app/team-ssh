import { loadConfig } from './config.js';
import { startServer } from './server.js';

let config;
try {
  config = loadConfig(process.env);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const { url } = await startServer(config);
console.log(`Web terminal on ${url} (workspace: ${config.workspaceRoot})`);
