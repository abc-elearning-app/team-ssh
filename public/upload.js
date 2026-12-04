// Upload và download có tiến trình, dùng chung cho panel file và kéo-thả vào terminal.
import { joinPath } from '/files-util.js';

const api = (p) => `/api/files${p}`;
const q = encodeURIComponent;

export const EXPIRED = 'Phiên đăng nhập đã hết hạn. Tải lại trang để đăng nhập lại (các terminal đang mở sẽ bị tắt).';
// Lớn hơn mức này thì để trình duyệt tự tải: tải qua fetch giữ cả file trong RAM (gấp đôi lúc ghép),
// file quá lớn có thể làm sập tab và tắt mọi terminal.
const STREAM_DOWNLOAD_MAX = 200 * 1024 ** 2;

class TransferError extends Error {
  constructor(message, status, cancelled = false) { super(message); this.status = status; this.cancelled = cancelled; }
}

function putFile(file, dir, overwrite, onProgress, setAbort) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', api(`/upload?path=${q(joinPath(dir, file.name))}${overwrite ? '&overwrite=1' : ''}`));
    xhr.upload.onprogress = (ev) => onProgress(ev.loaded, ev.lengthComputable ? ev.total : file.size);
    xhr.onload = () => {
      if (xhr.status === 201) {
        try { return resolve(JSON.parse(xhr.responseText).path); } catch { return resolve(joinPath(dir, file.name)); }
      }
      let msg = `HTTP ${xhr.status}`;
      try { msg = JSON.parse(xhr.responseText).error || msg; } catch {}
      if (xhr.status === 413) msg = 'file quá lớn';
      if (xhr.status === 401) msg = EXPIRED;
      reject(new TransferError(msg, xhr.status));
    };
    xhr.onerror = () => reject(new TransferError('mất kết nối'));
    xhr.onabort = () => reject(new TransferError('Đã huỷ', 0, true));
    setAbort(() => xhr.abort());
    xhr.send(file);
  });
}

// Upload lần lượt từng file vào `dir` (tương đối với folder riêng). Trả về các đường dẫn đã lưu.
export async function uploadFiles(files, dir, transfers) {
  const saved = [];
  for (const file of files) {
    let abort = () => {};
    const t = transfers.start(file.name, 'upload', () => abort());
    const progress = (loaded, total) => t.update(loaded, total);
    try {
      let p;
      try {
        p = await putFile(file, dir, false, progress, (fn) => { abort = fn; });
      } catch (err) {
        if (err.status !== 409) throw err;
        if (!confirm(`"${file.name}" đã tồn tại. Ghi đè?`)) { t.remove(); continue; }
        p = await putFile(file, dir, true, progress, (fn) => { abort = fn; });
      }
      saved.push(p);
      t.done();
    } catch (err) {
      t.fail(err.cancelled ? 'Đã huỷ' : `Lỗi: ${err.message}`);
      if (err.status === 401) break;
    }
  }
  return saved;
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Tải file về máy, hiện tiến trình. Ném TransferError khi lỗi (status 404 = file đã mất).
export async function downloadFile(relPath, name, transfers) {
  const url = api(`/download?path=${q(relPath)}`);
  const ctrl = new AbortController();
  const t = transfers.start(name, 'download', () => ctrl.abort());
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) {
      const msg = res.status === 404 ? 'file không còn tồn tại' : res.status === 401 ? EXPIRED : `HTTP ${res.status}`;
      throw new TransferError(msg, res.status);
    }
    const total = Number(res.headers.get('content-length')) || 0;
    // File lớn (hoặc không biết trước kích thước mà vượt ngưỡng): nhường cho trình duyệt tự tải.
    const native = () => {
      ctrl.abort();
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      t.done('Trình duyệt đang tải (xem thanh download)');
    };
    if (total > STREAM_DOWNLOAD_MAX || !res.body) return native();
    const reader = res.body.getReader();
    const chunks = [];
    let loaded = 0;
    t.update(0, total);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      if (loaded > STREAM_DOWNLOAD_MAX) { chunks.length = 0; return native(); }
      t.update(loaded, total);
    }
    saveBlob(new Blob(chunks), name);
    t.done();
  } catch (err) {
    const cancelled = err.name === 'AbortError';
    t.fail(cancelled ? 'Đã huỷ' : `Lỗi: ${err.message}`);
    if (!cancelled) throw err instanceof TransferError ? err : new TransferError(err.message);
  }
}
