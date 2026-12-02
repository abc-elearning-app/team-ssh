// node-pty prebuild trên macOS có lúc giải nén spawn-helper thiếu quyền thực thi,
// làm pty.spawn ném "posix_spawnp failed". Cấp lại quyền sau mỗi lần npm install.
import { chmodSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = join('node_modules', 'node-pty', 'prebuilds');
if (existsSync(dir)) {
  for (const p of readdirSync(dir)) {
    const helper = join(dir, p, 'spawn-helper');
    if (existsSync(helper)) chmodSync(helper, 0o755);
  }
}
