const loginEl = document.getElementById('login');
const errorEl = document.getElementById('error');
const ssoLink = document.getElementById('sso');
const logoutEl = document.getElementById('logout');
const container = document.getElementById('terminal');

const ERRORS = {
  no_access: 'Tài khoản chưa được cấp quyền vào team-ssh',
  login_failed: 'Đăng nhập thất bại, thử lại',
  expired: 'Phiên đã hết hạn, đăng nhập lại',
};

function showLogin(errorCode) {
  container.hidden = true;
  logoutEl.hidden = true;
  loginEl.hidden = false;
  errorEl.textContent = (errorCode && ERRORS[errorCode]) || '';
  ssoLink.href = `/sso/login?next=${encodeURIComponent('/')}`;
}

function openTerminal(user) {
  loginEl.hidden = true;
  container.hidden = false;
  logoutEl.hidden = false;
  container.innerHTML = '';
  document.title = `team-ssh · ${user.username}`;

  const term = new Terminal({ cursorBlink: true, fontSize: 14, fontFamily: 'Menlo, Consolas, monospace' });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(container);
  fit.fit();
  term.focus();

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws`);
  let opened = false;
  const send = (msg) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); };
  const sendSize = () => { fit.fit(); send({ type: 'resize', cols: term.cols, rows: term.rows }); };

  ws.onopen = () => { opened = true; sendSize(); };
  ws.onmessage = (e) => term.write(e.data);
  ws.onclose = () => {
    window.removeEventListener('resize', sendSize);
    if (!opened) {
      // Upgrade bị từ chối: token hết hạn hoặc không hợp lệ.
      term.dispose();
      showLogin('expired');
    } else {
      term.write('\r\n\x1b[33m[Session ended]\x1b[0m\r\n');
    }
  };
  term.onData((data) => send({ type: 'input', data }));
  window.addEventListener('resize', sendSize);
}

const params = new URLSearchParams(location.search);
const errorCode = params.get('error');
if (errorCode) history.replaceState(null, '', '/');

fetch('/api/session')
  .then((r) => r.json())
  .then(({ authenticated, user }) => (authenticated ? openTerminal(user) : showLogin(errorCode)))
  .catch(() => showLogin('login_failed'));
