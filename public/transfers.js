// Khung tiến trình upload/download nổi ở góc dưới phải, hiện cả khi panel file đang đóng.
import { formatProgress } from '/files-util.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function createTransfers() {
  const box = el('div', 'tr-box');
  box.setAttribute('role', 'status');
  box.hidden = true;
  const list = el('ul', 'tr-list');
  box.append(el('div', 'tr-head', 'Đang truyền file'), list);
  document.body.append(box);

  const refreshBox = () => { box.hidden = list.children.length === 0; };

  // kind: 'upload' | 'download'. onCancel: gọi khi người dùng bấm ✕.
  function start(name, kind, onCancel) {
    const item = el('li', 'tr-item');
    const icon = el('span', 'tr-icon', kind === 'upload' ? '⬆' : '⬇');
    const label = el('span', 'tr-name', name);
    label.title = name;
    const cancel = el('button', 'tr-cancel', '✕');
    cancel.title = 'Huỷ';
    const bar = el('progress', 'tr-bar');
    bar.max = 1;
    const info = el('span', 'tr-info', 'Đang chờ…');
    item.append(el('div', 'tr-row', ''), bar, info);
    item.firstChild.append(icon, label, cancel);
    list.append(item);
    refreshBox();

    let finished = false;
    const remove = (ms) => setTimeout(() => { item.remove(); refreshBox(); }, ms);
    cancel.addEventListener('click', () => { if (!finished) onCancel?.(); });

    return {
      update(loaded, total) {
        if (total) bar.value = Math.min(1, loaded / total); else bar.removeAttribute('value');
        info.textContent = formatProgress(loaded, total);
      },
      done(text = 'Xong') {
        finished = true;
        bar.value = 1;
        info.textContent = text;
        item.classList.add('done');
        cancel.remove();
        remove(1500);
      },
      fail(message) {
        finished = true;
        info.textContent = message;
        item.classList.add('failed');
        cancel.remove();
        remove(8000);
      },
      remove() { finished = true; item.remove(); refreshBox(); },
    };
  }

  return { start };
}
