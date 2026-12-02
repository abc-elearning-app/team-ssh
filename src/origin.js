// Trình duyệt luôn gửi Origin cho WebSocket và cho request không phải GET.
// Chỉ nhận Origin trùng Host, để trang web khác (kể cả cùng máy, khác port) không mượn được cookie.
export function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
