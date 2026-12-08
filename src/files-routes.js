import express from 'express';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { originAllowed } from './origin.js';
import { createAuditLog } from './audit.js';
import { shellCwd } from './shell-cwd.js';
import { FileError, listDir, makeDir, removeEntry, renameEntry, resolveFile, writeUpload } from './files.js';

export function filesRouter({ sso, workspaceRoot, uploadMaxBytes, audit = createAuditLog(), registry = new Map() }) {
  const router = express.Router();
  const log = (event, req, detail) => audit(event, req, { email: req.user.email, ...detail });

  router.use(async (req, res, next) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD' && !originAllowed(req)) throw new FileError(403, 'origin not allowed');
      const user = await sso.authenticate(req.headers.cookie);
      if (!user) throw new FileError(401, 'not authenticated');
      if (!user.username) throw new FileError(403, 'no username for this account');
      req.user = user;
      req.userRoot = path.join(workspaceRoot, user.username);
      await fsp.mkdir(req.userRoot, { recursive: true });
      next();
    } catch (err) {
      next(err);
    }
  });

  router.get('/list', async (req, res) => {
    res.json({ ...(await listDir(req.userRoot, req.query.path ?? '')), root: req.userRoot });
  });

  // Folder shell của một tab đang đứng, tính từ folder riêng. Shell ở ngoài folder riêng thì trả về gốc.
  router.get('/cwd', async (req, res) => {
    const term = registry.get(String(req.query.term ?? ''));
    if (!term || term.username !== req.user.username) throw new FileError(404, 'terminal not found');
    let rel = '';
    try {
      const [cwd, root] = await Promise.all([shellCwd(term.pid).then((p) => fsp.realpath(p)), fsp.realpath(req.userRoot)]);
      if (cwd.startsWith(root + path.sep)) rel = path.relative(root, cwd).split(path.sep).join('/');
    } catch { /* không đọc được cwd: dùng gốc */ }
    res.json({ path: rel, root: req.userRoot });
  });

  router.get('/download', async (req, res, next) => {
    const abs = await resolveFile(req.userRoot, req.query.path);
    if (req.method === 'GET') log('file_download', req, { path: req.query.path });
    res.download(abs, path.basename(abs), { dotfiles: 'allow' }, (err) => {
      if (err && !res.headersSent) next(err);
    });
  });

  router.put('/upload', async (req, res) => {
    const length = Number(req.headers['content-length']);
    if (Number.isFinite(length) && length > uploadMaxBytes) {
      res.setHeader('Connection', 'close');
      throw new FileError(413, 'file too large');
    }
    const overwrite = req.query.overwrite === '1';
    const saved = await writeUpload(req.userRoot, req.query.path, req, { maxBytes: uploadMaxBytes, overwrite });
    const { size } = await fsp.stat(path.join(req.userRoot, saved)).catch(() => ({ size: null }));
    log('file_upload', req, { path: saved, bytes: size, overwrite });
    res.status(201).json({ path: saved });
  });

  const json = express.json({ limit: '16kb' });
  router.post('/mkdir', json, async (req, res) => {
    const made = await makeDir(req.userRoot, req.body?.path);
    log('file_mkdir', req, { path: made });
    res.status(201).json({ path: made });
  });
  router.post('/rename', json, async (req, res) => {
    const to = await renameEntry(req.userRoot, req.body?.path, req.body?.name);
    log('file_rename', req, { path: req.body.path, to });
    res.json({ path: to });
  });
  router.post('/delete', json, async (req, res) => {
    await removeEntry(req.userRoot, req.body?.path);
    log('file_delete', req, { path: req.body.path });
    res.json({});
  });

  router.use((err, req, res, next) => {
    let status = err instanceof FileError ? err.status : err.type === 'entity.parse.failed' ? 400 : err.status && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(`[files] ${req.method} ${req.path}: ${err.message}`);
    if (res.headersSent) return res.destroy();
    if (status === 413) res.setHeader('Connection', 'close');
    res.status(status).json({ error: status === 500 ? 'internal error' : err.message });
  });

  return router;
}
