import { TabList } from '/tabs.js';
import { createFilePanel } from '/files.js';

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
  if (!filePanel) filePanel = createFilePanel(filesEl);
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

function newTab() {
  const tab = tabs.add();
  const pane = document.createElement('div');
  pane.className = 'pane';
  panesEl.append(pane);

  const term = new Terminal({ cursorBlink: true, fontSize: 14, fontFamily: 'Menlo, Consolas, monospace' });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(pane);

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws`);
  const s = { term, fit, ws, pane, opened: false };
  sessions.set(tab.id, s);

  ws.onopen = () => {
    s.opened = true;
    if (tabs.activeId === tab.id) fitActive();
  };
  ws.onmessage = (e) => term.write(e.data);
  ws.onclose = () => {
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
  term.onData((data) => send(s, { type: 'input', data }));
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
  sessions.get(id)?.term.focus();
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
filesToggle.addEventListener('click', () => {
  filesEl.hidden = !filesEl.hidden;
  filesToggle.setAttribute('aria-pressed', String(!filesEl.hidden));
  if (!filesEl.hidden) filePanel?.refresh();
  requestAnimationFrame(fitActive);
});
window.addEventListener('resize', fitActive);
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
