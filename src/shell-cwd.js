// Folder hiện tại của một process (dùng để biết shell của một tab đang đứng ở đâu).
import fsp from 'node:fs/promises';
import { execFile } from 'node:child_process';

export async function shellCwd(pid, platform = process.platform) {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('invalid pid');
  if (platform === 'linux') return fsp.readlink(`/proc/${pid}/cwd`);
  // macOS (và các Unix khác không có /proc): hỏi lsof.
  const stdout = await new Promise((resolve, reject) => {
    execFile('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], { timeout: 3000 }, (err, out) => (err ? reject(err) : resolve(out)));
  });
  const line = stdout.split('\n').find((l) => l.startsWith('n'));
  if (!line) throw new Error(`cwd of ${pid} not found`);
  return line.slice(1);
}
