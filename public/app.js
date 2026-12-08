import { TabList } from '/tabs.js';
import { createFilePanel, PATH_TYPE } from '/files.js';
import { createTransfers } from '/transfers.js';
import { uploadFiles } from '/upload.js';
import { shellQuote } from '/files-util.js';

const $ = (id) => document.getElementById(id);
const loginEl = $('login');
const errorEl = $('error');
const appEl = $('app');
const tabsEl = $('tabs');
const panesEl = $('terminals');

const ERRORS = {
  no_access: 'Tài khoản chưa được cấp quyền vào team-ssh',
  login_failed: 'Đăng nhập thất bại, thử lại',
  expired: 'Phiên đã hết hạn, đăng nhập lại',
};

const filesEl = $('files');
const filesToggle = $('files-toggle');
let filePanel = null;
const transfers = createTransfers();

const tabs = new TabList();
const sessions = new Map(); // tab id -> { term, fit, ws, pane, opened }

function showLogin(errorCode) {
  for (const t of tabs.list()) {
    destroySession(t.id);
    tabs.close(t.id);
  }
  appEl.hidden = true;
  loginEl.hidden = false;
  errorEl.textContent = (errorCode && ERRORS[errorCode]) || '';
}

function showApp(user) {
  loginEl.hidden = true;
  appEl.hidden = false;
  document.title = `team-ssh · ${user.username}`;
  $('user').textContent = user.username;
  if (!filePanel) filePanel = createFilePanel(filesEl, transfers, { onOpenTerminal: (dir) => newTab(dir) });
  setFilesVisible(true);
  newTab();
}

function send(s, msg) {
  if (s.ws.readyState === WebSocket.OPEN) s.ws.send(JSON.stringify(msg));
}

function fitActive() {
  const s = sessions.get(tabs.activeId);
  if (!s) return;
  s.fit.fit();
  send(s, { type: 'resize', cols: s.term.cols, rows: s.term.rows });
}

// Mở tab mới; `cwd` (tương đối trong folder riêng) là folder shell đứng lúc mở.
function newTab(cwd = '') {
  const tab = tabs.add();
  const pane = document.createElement('div');
  pane.className = 'pane';
  panesEl.append(pane);

  const term = new Terminal({ cursorBlink: true, fontSize: 14, fontFamily: 'Menlo, Consolas, monospace' });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(pane);

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ''}`);
  ws.binaryType = 'arraybuffer';
  const s = { term, fit, ws, pane, opened: false, id: null, lastCwd: null };
  sessions.set(tab.id, s);

  ws.onopen = () => {
    s.opened = true;
    if (tabs.activeId === tab.id) fitActive();
  };
  // Output của shell là frame binary; frame text là message điều khiển (JSON).
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') return term.write(new Uint8Array(e.data));
    try {
      const msg = JSON.parse(e.data);
      if (msg.type === 'hello') {
        s.id = msg.id;
        if (tabs.activeId === tab.id) syncCwd(s, true);
      }
    } catch { /* bỏ qua */ }
  };
  ws.onclose = () => {
    s.id = null; // shell đã tắt: không còn folder để kéo-thả vào
    if (!sessions.has(tab.id)) return; // tab đã bị đóng chủ động
    tabs.markEnded(tab.id);
    if (!s.opened) {
      // Upgrade bị từ chối: thường là token hết hạn.
      const othersAlive = tabs.list().some((t) => t.id !== tab.id && !t.ended);
      if (!othersAlive) return showLogin('expired');
      term.write('\x1b[33mKhông mở được shell: phiên đăng nhập có thể đã hết hạn. Đóng các tab khác rồi tải lại trang để đăng nhập lại.\x1b[0m\r\n');
    } else {
      term.write('\r\n\x1b[33m[Session ended]\x1b[0m\r\n');
    }
    render();
  };
  term.onData((data) => {
    send(s, { type: 'input', data });
    // Nhấn Enter: có thể vừa `cd`, hỏi lại folder của shell (lệnh có thể chạy chưa xong nên hỏi 2 lần).
    if (data.includes('\r')) for (const ms of [300, 1500]) setTimeout(() => syncCwd(s), ms);
  });
  term.onTitleChange((title) => { tabs.setTitle(tab.id, title); render(); });

  activate(tab.id);
}

function destroySession(id) {
  const s = sessions.get(id);
  if (!s) return;
  sessions.delete(id);
  s.ws.close();
  s.term.dispose();
  s.pane.remove();
}

function closeTab(id) {
  destroySession(id);
  const next = tabs.close(id);
  if (next) activate(next);
  else newTab();
}

function activate(id) {
  tabs.activate(id);
  render();
  fitActive();
  const s = sessions.get(id);
  s?.term.focus();
  if (s) syncCwd(s, true);
}

// ---- Panel file đi theo folder shell của tab đang mở ----
// Chỉ chuyển panel khi folder của shell đổi (hoặc `force`: đổi tab, mở panel), để người dùng
// tự bấm xem folder khác trên panel thì không bị kéo về liên tục.
async function syncCwd(s, force = false) {
  if (!filePanel || filesEl.hidden || !s.id || sessions.get(tabs.activeId) !== s) return;
  if (s.syncing) return void (s.syncAgain ||= force || 'soft');
  s.syncing = true;
  try {
    const c = await terminalCwd(s);
    if (sessions.get(tabs.activeId) !== s || filesEl.hidden) return;
    const changed = c.path !== s.lastCwd;
    s.lastCwd = c.path;
    if ((force || changed) && filePanel.cwd !== c.path) await filePanel.refresh(c.path);
  } catch { /* shell đã tắt hoặc hết phiên: giữ nguyên panel */ } finally {
    s.syncing = false;
    const again = s.syncAgain;
    s.syncAgain = false;
    if (again) syncCwd(s, again === true);
  }
}
setInterval(() => {
  const s = sessions.get(tabs.activeId);
  if (s && document.visibilityState === 'visible') syncCwd(s);
}, 3000);

function setFilesVisible(visible) {
  filesEl.hidden = !visible;
  filesToggle.setAttribute('aria-pressed', String(visible));
  const s = sessions.get(tabs.activeId);
  if (visible) {
    if (s?.id) syncCwd(s, true);
    else filePanel?.refresh();
  }
  requestAnimationFrame(fitActive);
}

function render() {
  tabsEl.replaceChildren(...tabs.list().map((t) => {
    const el = document.createElement('div');
    el.className = `tab${t.id === tabs.activeId ? ' active' : ''}${t.ended ? ' ended' : ''}`;
    el.setAttribute('role', 'tab');
    el.dataset.id = t.id;
    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = t.title;
    el.title = t.title;
    const close = document.createElement('span');
    close.className = 'tab-close';
    close.dataset.close = t.id;
    close.textContent = '×';
    close.title = 'Đóng tab';
    el.append(title, close);
    return el;
  }));
  for (const [id, s] of sessions) s.pane.hidden = id !== tabs.activeId;
}

tabsEl.addEventListener('click', (e) => {
  const closeId = e.target.closest('[data-close]')?.dataset.close;
  if (closeId) return closeTab(closeId);
  const id = e.target.closest('.tab')?.dataset.id;
  if (id && id !== tabs.activeId) activate(id);
});
$('new-tab').addEventListener('click', () => newTab());
filesToggle.addEventListener('click', () => setFilesVisible(filesEl.hidden));
window.addEventListener('resize', fitActive);

// ---- Kéo-thả file vào terminal: upload vào folder shell đang đứng, rồi điền đường dẫn vào terminal ----
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
// Thả file ra ngoài vùng nhận thì trình duyệt sẽ mở file và rời trang (tắt mọi terminal): chặn lại.
for (const type of ['dragover', 'drop']) window.addEventListener(type, (e) => { if (hasFiles(e)) e.preventDefault(); });

const dropEl = document.createElement('div');
dropEl.className = 'drop-overlay';
dropEl.hidden = true;
panesEl.append(dropEl);
let dragDepth = 0;
let dropTarget = null; // { s, cwd: Promise<{ path, root }> } của tab đang mở lúc bắt đầu kéo

async function terminalCwd(s) {
  if (!s?.id) throw new Error('terminal này đã tắt, mở tab mới (+) rồi thả lại');
  const res = await fetch(`/api/files/cwd?term=${encodeURIComponent(s.id)}`);
  if (res.status === 401) throw new Error('phiên đăng nhập đã hết hạn, tải lại trang');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

panesEl.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  if (dragDepth++ > 0) return;
  dropEl.hidden = false;
  dropEl.textContent = 'Thả để upload…';
  const s = sessions.get(tabs.activeId);
  dropTarget = { s, cwd: terminalCwd(s) };
  dropTarget.cwd.then(
    (c) => { dropEl.textContent = `Thả để upload vào ~/${c.path}`.replace(/\/$/, ''); },
    (err) => { dropEl.textContent = `Không upload được: ${err.message}`; },
  );
  dropTarget.cwd.catch(() => {});
});
panesEl.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  if (--dragDepth <= 0) { dragDepth = 0; dropEl.hidden = true; }
});
panesEl.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  dropEl.hidden = true;
  const files = [...e.dataTransfer.files];
  // Folder và chỗ dán đường dẫn đều theo tab đang mở lúc bắt đầu kéo.
  const target = dropTarget ?? { s: sessions.get(tabs.activeId), cwd: terminalCwd(sessions.get(tabs.activeId)) };
  dropTarget = null;
  const s = target.s;
  if (!files.length || !s) return;
  let dir;
  try {
    dir = await target.cwd;
  } catch (err) {
    transfers.start(files[0].name, 'upload').fail(`Lỗi: ${err.message}`);
    return;
  }
  const saved = await uploadFiles(files, dir.path, transfers);
  filePanel?.changed(dir.path);
  if (![...sessions.values()].includes(s) || s.ws.readyState !== WebSocket.OPEN) return;
  // Tên có ký tự điều khiển thì không dán (có thể tự chạy lệnh); file vẫn đã được upload.
  const quoted = saved.map((p) => shellQuote(`${dir.root}/${p}`)).filter(Boolean);
  if (!quoted.length) return;
  // Điền đường dẫn (không nhấn Enter) qua paste để chương trình như Claude nhận đúng là dán.
  s.term.paste(quoted.join(' ') + ' ');
  if (sessions.get(tabs.activeId) === s) s.term.focus();
});

// ---- Kéo folder/file từ panel vào terminal: dán đường dẫn (không upload) ----
const hasPath = (e) => [...(e.dataTransfer?.types ?? [])].includes(PATH_TYPE);
let pathDepth = 0;
panesEl.addEventListener('dragenter', (e) => {
  if (!hasPath(e)) return;
  e.preventDefault();
  if (pathDepth++ > 0) return;
  dropEl.hidden = false;
  dropEl.textContent = 'Thả để dán đường dẫn vào terminal';
});
panesEl.addEventListener('dragover', (e) => {
  if (!hasPath(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
panesEl.addEventListener('dragleave', (e) => {
  if (!hasPath(e)) return;
  if (--pathDepth <= 0) { pathDepth = 0; dropEl.hidden = true; }
});
panesEl.addEventListener('drop', (e) => {
  if (!hasPath(e)) return;
  e.preventDefault();
  pathDepth = 0;
  dropEl.hidden = true;
  const s = sessions.get(tabs.activeId);
  const quoted = shellQuote(e.dataTransfer.getData(PATH_TYPE));
  if (!s || !quoted || s.ws.readyState !== WebSocket.OPEN) return;
  s.term.paste(quoted + ' ');
  s.term.focus();
});

window.addEventListener('beforeunload', (e) => {
  if (!appEl.hidden && tabs.hasLiveTabs()) {
    e.preventDefault();
    e.returnValue = '';
  }
});

const params = new URLSearchParams(location.search);
const errorCode = params.get('error');
if (errorCode) history.replaceState(null, '', '/');

fetch('/api/session')
  .then((r) => r.json())
  .then(({ authenticated, user }) => (authenticated ? showApp(user) : showLogin(errorCode)))
  .catch(() => showLogin('login_failed'));
