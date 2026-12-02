const form = document.getElementById('login');
const input = document.getElementById('password');
const errorEl = document.getElementById('error');
const button = form.querySelector('button');
const container = document.getElementById('terminal');

function showLogin(message = '') {
  container.hidden = true;
  form.hidden = false;
  errorEl.textContent = message;
  input.value = '';
  input.focus();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  button.disabled = true;
  errorEl.textContent = '';
  try {
    const r = await fetch('/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: input.value }),
    });
    if (r.status === 204) openTerminal();
    else showLogin(r.status === 401 ? 'Sai password' : `Lỗi ${r.status}`);
  } catch {
    showLogin('Không kết nối được server');
  } finally {
    button.disabled = false;
  }
});

function openTerminal() {
  form.hidden = true;
  container.hidden = false;
  container.innerHTML = '';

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
      // Upgrade bị từ chối: cookie hết hạn (ví dụ server vừa restart).
      term.dispose();
      showLogin('Phiên đã hết hạn, nhập lại password');
    } else {
      term.write('\r\n\x1b[33m[Session ended]\x1b[0m\r\n');
    }
  };
  term.onData((data) => send({ type: 'input', data }));
  window.addEventListener('resize', sendSize);
}

fetch('/api/session')
  .then((r) => r.json())
  .then(({ authenticated }) => (authenticated ? openTerminal() : showLogin()))
  .catch(() => showLogin('Không kết nối được server'));
