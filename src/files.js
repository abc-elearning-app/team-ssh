// Thao tác file trong folder gốc của một người dùng.
// Mọi đường dẫn đều bị chặn trong `root`: cả `..`, đường dẫn tuyệt đối lẫn symlink trỏ ra ngoài.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export class FileError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const ERRNO_STATUS = { ENOENT: 404, EEXIST: 409, ENOTEMPTY: 409, EACCES: 403, EPERM: 403, ENOTDIR: 400, EISDIR: 400, ENAMETOOLONG: 400, EINVAL: 400 };

function toFileError(err) {
  if (err instanceof FileError) return err;
  const status = ERRNO_STATUS[err.code];
  if (status) return new FileError(status, err.code);
  return err;
}

const inside = (root, p) => p === root || p.startsWith(root + path.sep);

function lexical(root, rel) {
  if (typeof rel !== 'string') throw new FileError(400, 'path must be a string');
  if (rel.includes('\0')) throw new FileError(400, 'invalid path');
  const abs = path.resolve(root, `.${path.sep}${rel}`);
  if (!inside(root, abs)) throw new FileError(403, 'path outside workspace');
  return abs;
}

// Kiểm tra realpath (đi qua symlink) của `abs`, hoặc của tổ tiên gần nhất còn tồn tại, nằm trong gốc.
// Trả về true nếu chính `abs` tồn tại.
async function checkReal(root, abs) {
  const realRoot = await fsp.realpath(root);
  let p = abs;
  for (;;) {
    try {
      const real = await fsp.realpath(p);
      if (!inside(realRoot, real)) throw new FileError(403, 'path outside workspace');
      return p === abs;
    } catch (err) {
      if (err.code !== 'ENOENT' || p === root) throw toFileError(err);
      p = path.dirname(p);
    }
  }
}

export function validName(name) {
  return typeof name === 'string' && name !== '' && name !== '.' && name !== '..' && !/[/\\\x00-\x1f\x7f-\x9f]/.test(name) && Buffer.byteLength(name) <= 255;
}

export async function resolveExisting(root, rel) {
  root = path.resolve(root);
  const abs = lexical(root, rel);
  if (!(await checkReal(root, abs))) throw new FileError(404, 'not found');
  return abs;
}

export async function resolveNew(root, rel) {
  root = path.resolve(root);
  const abs = lexical(root, rel);
  const last = rel.split(/[/\\]/).filter(Boolean).pop();
  if (abs === root || !validName(last) || path.basename(abs) !== last) throw new FileError(400, 'invalid name');
  const parent = path.dirname(abs);
  if (!(await checkReal(root, parent))) throw new FileError(404, 'folder not found');
  const st = await fsp.stat(parent);
  if (!st.isDirectory()) throw new FileError(400, 'parent is not a folder');
  return abs;
}

const relOf = (root, abs) => path.relative(root, abs).split(path.sep).join('/');

export async function listDir(root, rel) {
  root = path.resolve(root);
  try {
    const dir = await resolveExisting(root, rel);
    if (!(await fsp.stat(dir)).isDirectory()) throw new FileError(400, 'not a folder');
    const dirents = await fsp.readdir(dir, { withFileTypes: true });
    const entries = await Promise.all(dirents.map(async (d) => {
      const full = path.join(dir, d.name);
      let st;
      try { st = await fsp.lstat(full); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
      const link = st.isSymbolicLink();
      if (link) {
        try { st = await fsp.stat(full); } catch { return { name: d.name, type: 'other', size: 0, mtime: 0, link }; }
      }
      const type = st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'other';
      return { name: d.name, type, size: type === 'file' ? st.size : 0, mtime: st.mtimeMs, link };
    }));
    const present = entries.filter(Boolean);
    present.sort((a, b) => ((a.type === 'dir') === (b.type === 'dir') ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
    return { path: relOf(root, dir), entries: present };
  } catch (err) {
    throw toFileError(err);
  }
}

export async function resolveFile(root, rel) {
  root = path.resolve(root);
  try {
    const abs = await resolveExisting(root, rel);
    if (!(await fsp.stat(abs)).isFile()) throw new FileError(400, 'not a file');
    return abs;
  } catch (err) {
    throw toFileError(err);
  }
}

async function exists(p) {
  try { return await fsp.lstat(p); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}

export async function writeUpload(root, rel, stream, { maxBytes, overwrite = false }) {
  root = path.resolve(root);
  const target = await resolveNew(root, rel);
  const current = await exists(target);
  if (current && (current.isDirectory() || !overwrite)) throw new FileError(409, 'already exists');

  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.upload-${randomBytes(6).toString('hex')}`);
  let total = 0;
  const limit = new Transform({
    transform(chunk, _enc, cb) {
      total += chunk.length;
      if (total > maxBytes) return cb(new FileError(413, 'file too large'));
      cb(null, chunk);
    },
  });
  try {
    await pipeline(stream, limit, fs.createWriteStream(tmp, { flags: 'wx' }));
    if (!overwrite && (await exists(target))) throw new FileError(409, 'already exists');
    await fsp.rename(tmp, target);
  } catch (err) {
    await fsp.rm(tmp, { force: true });
    if (err instanceof FileError) throw err;
    if (ERRNO_STATUS[err.code]) throw toFileError(err);
    throw new FileError(400, 'upload interrupted');
  }
  return relOf(root, target);
}

export async function makeDir(root, rel) {
  root = path.resolve(root);
  try {
    const abs = await resolveNew(root, rel);
    await fsp.mkdir(abs);
    return relOf(root, abs);
  } catch (err) {
    throw toFileError(err);
  }
}

export async function renameEntry(root, rel, newName) {
  root = path.resolve(root);
  try {
    if (!validName(newName)) throw new FileError(400, 'invalid name');
    const src = await resolveExisting(root, rel);
    if (src === root) throw new FileError(400, 'cannot rename workspace root');
    const dest = path.join(path.dirname(src), newName);
    if (await exists(dest)) throw new FileError(409, 'already exists');
    await fsp.rename(src, dest);
    return relOf(root, dest);
  } catch (err) {
    throw toFileError(err);
  }
}

export async function removeEntry(root, rel) {
  root = path.resolve(root);
  try {
    const abs = await resolveExisting(root, rel);
    if (abs === root) throw new FileError(400, 'cannot delete workspace root');
    await fsp.rm(abs, { recursive: true });
  } catch (err) {
    throw toFileError(err);
  }
}
