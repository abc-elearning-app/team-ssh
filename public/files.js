// Panel quản lý file: liệt kê, đi vào folder, tải về, upload (nút hoặc kéo-thả), tạo folder, đổi tên, xoá.
import { breadcrumbs, formatSize, joinPath, parentPath } from '/files-util.js';

const api = (p) => `/api/files${p}`;
const q = encodeURIComponent;

async function call(method, p, body) {
  const res = await fetch(api(p), {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
  return data;
}

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  e.append(...children);
  return e;
}

export function createFilePanel(root) {
  let cwd = '';
  let showHidden = false;
  let entries = [];

  const crumbsEl = el('div', { class: 'fp-crumbs' });
  const listEl = el('ul', { class: 'fp-list' });
  const statusEl = el('div', { class: 'fp-status', role: 'status' });
  const uploadsEl = el('ul', { class: 'fp-uploads' });
  const fileInput = el('input', { type: 'file', multiple: '', hidden: '' });
  fileInput.addEventListener('change', () => { uploadFiles([...fileInput.files]); fileInput.value = ''; });

  const hiddenToggle = el('input', { type: 'checkbox' });
  hiddenToggle.addEventListener('change', () => { showHidden = hiddenToggle.checked; renderList(); });

  root.append(
    el('div', { class: 'fp-head' }, crumbsEl, el('button', { class: 'fp-icon', title: 'Tải lại', onclick: () => refresh() }, '↻')),
    el('div', { class: 'fp-actions' },
      el('button', { onclick: () => fileInput.click() }, '⬆ Upload'),
      el('button', { onclick: () => newFolder() }, '+ Folder'),
      el('label', { class: 'fp-hidden' }, hiddenToggle, ' File ẩn'),
      fileInput,
    ),
    statusEl,
    listEl,
    uploadsEl,
    el('div', { class: 'fp-drop-hint' }, 'Kéo-thả file vào đây để upload'),
  );

  // Kéo-thả
  let dragDepth = 0;
  root.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; root.classList.add('dragging'); });
  root.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; root.classList.remove('dragging'); } });
  root.addEventListener('dragover', (e) => e.preventDefault());
  root.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    root.classList.remove('dragging');
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) uploadFiles(files);
  });

  function setStatus(msg, isError = false) {
    statusEl.textContent = msg;
    statusEl.classList.toggle('error', isError);
  }

  const EXPIRED = 'Phiên đăng nhập đã hết hạn. Tải lại trang để đăng nhập lại (các terminal đang mở sẽ bị tắt).';
  function handleError(err, action) {
    if (err.status === 401) return setStatus(EXPIRED, true);
    setStatus(`${action} thất bại: ${err.message}`, true);
  }

  async function refresh(path = cwd) {
    try {
      const data = await call('GET', `/list?path=${q(path)}`);
      cwd = data.path;
      entries = data.entries;
      setStatus('');
      renderCrumbs();
      renderList();
    } catch (err) {
      if (err.status === 404 && path !== '') return refresh(parentPath(path));
      handleError(err, 'Mở folder');
    }
  }

  function renderCrumbs() {
    crumbsEl.replaceChildren(...breadcrumbs(cwd).flatMap((c, i, all) => {
      const b = el('button', { class: 'fp-crumb', onclick: () => refresh(c.path) }, c.name);
      return i < all.length - 1 ? [b, el('span', { class: 'fp-sep' }, '/')] : [b];
    }));
  }

  function renderList() {
    const visible = entries.filter((e) => showHidden || !e.name.startsWith('.'));
    const rows = visible.map((e) => {
      const isDir = e.type === 'dir';
      const name = el('span', { class: 'fp-name', title: e.name }, `${isDir ? '📁' : '📄'} ${e.name}${e.link ? ' ↪' : ''}`);
      const size = el('span', { class: 'fp-size' }, e.type === 'file' ? formatSize(e.size) : '');
      const menu = el('button', { class: 'fp-icon fp-menu', title: 'Đổi tên / Xoá', onclick: (ev) => { ev.stopPropagation(); openMenu(ev.currentTarget, e); } }, '⋯');
      return el('li', {
        class: `fp-row ${isDir ? 'dir' : e.type}`,
        onclick: () => (isDir ? refresh(joinPath(cwd, e.name)) : e.type === 'file' && download(e)),
      }, name, size, menu);
    });
    if (cwd) rows.unshift(el('li', { class: 'fp-row dir', onclick: () => refresh(parentPath(cwd)) }, el('span', { class: 'fp-name' }, '📁 ..')));
    if (!visible.length) rows.push(el('li', { class: 'fp-empty' }, 'Folder trống'));
    listEl.replaceChildren(...rows);
  }

  // Kiểm tra trước bằng HEAD: nếu phiên hết hạn hoặc file đã mất, báo lỗi thay vì để trình duyệt
  // lưu nội dung JSON báo lỗi dưới tên file.
  async function download(e) {
    const url = api(`/download?path=${q(joinPath(cwd, e.name))}`);
    try {
      const res = await fetch(url, { method: 'HEAD' });
      if (!res.ok) throw Object.assign(new Error(res.status === 404 ? 'file không còn tồn tại' : `HTTP ${res.status}`), { status: res.status });
    } catch (err) {
      if (err.status === 404) refresh();
      return handleError(err, 'Tải về');
    }
    const a = el('a', { href: url, download: e.name });
    document.body.append(a);
    a.click();
    a.remove();
  }

  let openMenuEl = null;
  function closeMenu() { openMenuEl?.remove(); openMenuEl = null; }
  document.addEventListener('click', closeMenu);
  function openMenu(anchor, e) {
    closeMenu();
    const r = anchor.getBoundingClientRect();
    openMenuEl = el('div', { class: 'fp-popup', style: `top:${r.bottom + 2}px;left:${Math.max(4, r.right - 120)}px` },
      el('button', { onclick: () => { closeMenu(); renameEntry(e); } }, 'Đổi tên'),
      el('button', { class: 'danger', onclick: () => { closeMenu(); deleteEntry(e); } }, 'Xoá'),
    );
    document.body.append(openMenuEl);
  }

  async function newFolder() {
    const name = prompt('Tên folder mới:');
    if (!name) return;
    try { await call('POST', '/mkdir', { path: joinPath(cwd, name.trim()) }); await refresh(); } catch (err) { handleError(err, 'Tạo folder'); }
  }

  async function renameEntry(e) {
    const name = prompt(`Đổi tên "${e.name}" thành:`, e.name);
    if (!name || name === e.name) return;
    try { await call('POST', '/rename', { path: joinPath(cwd, e.name), name: name.trim() }); await refresh(); } catch (err) { handleError(err, 'Đổi tên'); }
  }

  async function deleteEntry(e) {
    const what = e.type === 'dir' ? `folder "${e.name}" và mọi thứ bên trong` : `"${e.name}"`;
    if (!confirm(`Xoá ${what}? Không thể hoàn tác.`)) return;
    try { await call('POST', '/delete', { path: joinPath(cwd, e.name) }); await refresh(); } catch (err) { handleError(err, 'Xoá'); }
  }

  function putFile(file, dir, overwrite, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', api(`/upload?path=${q(joinPath(dir, file.name))}${overwrite ? '&overwrite=1' : ''}`));
      xhr.upload.onprogress = (ev) => ev.lengthComputable && onProgress(ev.loaded / ev.total);
      xhr.onload = () => {
        if (xhr.status === 201) return resolve();
        let msg = `HTTP ${xhr.status}`;
        try { msg = JSON.parse(xhr.responseText).error || msg; } catch {}
        reject(Object.assign(new Error(xhr.status === 413 ? 'file quá lớn' : msg), { status: xhr.status }));
      };
      xhr.onerror = () => reject(new Error('mất kết nối'));
      xhr.send(file);
    });
  }

  async function uploadFiles(files) {
    const dir = cwd;
    for (const file of files) {
      const bar = el('progress', { max: '1', value: '0' });
      const label = el('span', { class: 'fp-up-name', title: file.name }, file.name);
      const item = el('li', {}, label, bar);
      uploadsEl.append(item);
      const progress = (v) => { bar.value = v; };
      try {
        try {
          await putFile(file, dir, false, progress);
        } catch (err) {
          if (err.status !== 409) throw err;
          if (!confirm(`"${file.name}" đã tồn tại. Ghi đè?`)) { item.remove(); continue; }
          await putFile(file, dir, true, progress);
        }
        item.remove();
      } catch (err) {
        if (err.status === 401) { item.remove(); return setStatus(EXPIRED, true); }
        item.classList.add('failed');
        label.textContent = `${file.name}: ${err.message}`;
        setTimeout(() => item.remove(), 8000);
      }
      if (dir === cwd) await refresh();
    }
  }

  return { refresh };
}
