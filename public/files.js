// Panel quản lý file: liệt kê, đi vào folder, tải về, upload (nút hoặc kéo-thả), tạo folder, đổi tên, xoá.
import { breadcrumbs, formatSize, joinPath, parentPath } from '/files-util.js';
import { EXPIRED, downloadFile, uploadFiles as upload } from '/upload.js';

const api = (p) => `/api/files${p}`;
// Kiểu dữ liệu khi kéo một dòng của panel (folder/file) vào terminal: mang đường dẫn tuyệt đối.
export const PATH_TYPE = 'application/x-team-ssh-path';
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

export function createFilePanel(root, transfers, { onOpenTerminal } = {}) {
  let cwd = '';
  let rootAbs = ''; // đường dẫn tuyệt đối của folder riêng (server trả về cùng /list)
  let showHidden = false;
  let entries = [];

  const crumbsEl = el('div', { class: 'fp-crumbs' });
  const listEl = el('ul', { class: 'fp-list' });
  const statusEl = el('div', { class: 'fp-status', role: 'status' });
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
    el('div', { class: 'fp-drop-hint' }, 'Kéo-thả file vào đây để upload'),
  );

  // Kéo-thả file từ máy tính vào panel để upload (kéo dòng của chính panel thì bỏ qua).
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  let dragDepth = 0;
  root.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; root.classList.add('dragging'); });
  root.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; if (--dragDepth <= 0) { dragDepth = 0; root.classList.remove('dragging'); } });
  root.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  root.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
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

  function handleError(err, action) {
    if (err.status === 401) return setStatus(EXPIRED, true);
    setStatus(`${action} thất bại: ${err.message}`, true);
  }

  async function refresh(path = cwd) {
    try {
      const data = await call('GET', `/list?path=${q(path)}`);
      cwd = data.path;
      entries = data.entries;
      if (data.root) rootAbs = data.root;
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
      const menu = el('button', { class: 'fp-icon fp-menu', title: isDir ? 'Mở terminal / Đổi tên / Xoá' : 'Đổi tên / Xoá', onclick: (ev) => { ev.stopPropagation(); openMenu(ev.currentTarget, e); } }, '⋯');
      const row = el('li', {
        class: `fp-row ${isDir ? 'dir' : e.type}`,
        draggable: 'true',
        title: 'Kéo vào terminal để dán đường dẫn',
        onclick: () => (isDir ? refresh(joinPath(cwd, e.name)) : e.type === 'file' && download(e)),
      }, name, size, menu);
      row.addEventListener('dragstart', (ev) => {
        const abs = rootAbs && `${rootAbs}/${joinPath(cwd, e.name)}`;
        if (!abs) return ev.preventDefault();
        ev.dataTransfer.effectAllowed = 'copy';
        ev.dataTransfer.setData(PATH_TYPE, abs);
        ev.dataTransfer.setData('text/plain', abs);
      });
      return row;
    });
    if (cwd) rows.unshift(el('li', { class: 'fp-row dir', onclick: () => refresh(parentPath(cwd)) }, el('span', { class: 'fp-name' }, '📁 ..')));
    if (!visible.length) rows.push(el('li', { class: 'fp-empty' }, 'Folder trống'));
    listEl.replaceChildren(...rows);
  }

  async function download(e) {
    try {
      await downloadFile(joinPath(cwd, e.name), e.name, transfers);
    } catch (err) {
      if (err.status === 404) refresh();
      handleError(err, 'Tải về');
    }
  }

  let openMenuEl = null;
  function closeMenu() { openMenuEl?.remove(); openMenuEl = null; }
  document.addEventListener('click', closeMenu);
  function openMenu(anchor, e) {
    closeMenu();
    const r = anchor.getBoundingClientRect();
    openMenuEl = el('div', { class: 'fp-popup', style: `top:${r.bottom + 2}px;left:${Math.max(4, r.right - 180)}px` },
      ...(e.type === 'dir' && onOpenTerminal
        ? [el('button', { onclick: () => { closeMenu(); onOpenTerminal(joinPath(cwd, e.name)); } }, 'Mở trong terminal mới')]
        : []),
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

  async function uploadFiles(files) {
    const dir = cwd;
    await upload(files, dir, transfers);
    if (dir === cwd) await refresh();
  }

  return {
    refresh,
    get cwd() { return cwd; },
    // Gọi sau khi upload từ chỗ khác (kéo vào terminal): làm mới nếu panel đang mở đúng folder đó.
    changed(dir) { if (!root.hidden && dir === cwd) refresh(); },
  };
}
