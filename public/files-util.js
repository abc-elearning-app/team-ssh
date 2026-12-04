// Hàm thuần cho panel file (test được bằng node:test).
export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(1)} ${units[i]}`;
}

export const joinPath = (dir, name) => (dir ? `${dir}/${name}` : name);

export const parentPath = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

export function breadcrumbs(p) {
  const crumbs = [{ name: '~', path: '' }];
  let acc = '';
  for (const part of p.split('/').filter(Boolean)) {
    acc = joinPath(acc, part);
    crumbs.push({ name: part, path: acc });
  }
  return crumbs;
}

// Bọc đường dẫn để dán vào shell an toàn (chỉ ký tự "lành" thì giữ nguyên).
export function shellQuote(s) {
  if (/^[A-Za-z0-9_\-.,/@%+=:]+$/.test(s)) return s;
  return `'${s.replace(/'/g, "'\\''")}'`;
}

export function formatProgress(loaded, total) {
  if (!total) return formatSize(loaded);
  const pct = Math.min(100, Math.floor((loaded / total) * 100));
  return `${formatSize(loaded)} / ${formatSize(total)} · ${pct}%`;
}
