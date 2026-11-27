#!/usr/bin/env bash
# Chạy trên LAPTOP CÁ NHÂN của bạn (không phải trên Mac mini team).
# Tạo SSH key để SSH vào Mac mini team.

set -euo pipefail

KEY_NAME="id_abc_dev"
KEY_PATH="$HOME/.ssh/$KEY_NAME"

mkdir -p "$HOME/.ssh"
chmod 700 "$HOME/.ssh"

if [ -f "$KEY_PATH" ]; then
  echo "ℹ️  Key đã tồn tại tại: $KEY_PATH"
  echo "   Dùng key cũ. Nếu muốn tạo mới, xoá file trước:"
  echo "     rm $KEY_PATH $KEY_PATH.pub"
else
  EMAIL="${1:-}"
  if [ -z "$EMAIL" ]; then
    read -rp "Email của bạn (sẽ làm nhãn key): " EMAIL
  fi
  echo "Đang tạo SSH key ed25519..."
  ssh-keygen -t ed25519 -C "$EMAIL" -f "$KEY_PATH" -N ""
  echo "✅ Tạo key xong."
fi

PUBKEY=$(cat "$KEY_PATH.pub")

echo ""
echo "══════════════════════════════════════════════════════════════════"
echo "📋 PUBLIC KEY — copy dòng dưới và gửi cho ADMIN qua team chat:"
echo "══════════════════════════════════════════════════════════════════"
echo ""
echo "$PUBKEY"
echo ""
echo "══════════════════════════════════════════════════════════════════"

# Auto-copy to clipboard (macOS / Linux / Windows)
if command -v pbcopy >/dev/null 2>&1; then
  printf "%s" "$PUBKEY" | pbcopy
  echo "✅ Đã copy public key vào clipboard. Dán vào chat gửi admin."
elif command -v xclip >/dev/null 2>&1; then
  printf "%s" "$PUBKEY" | xclip -selection clipboard
  echo "✅ Đã copy public key vào clipboard (xclip)."
elif command -v clip.exe >/dev/null 2>&1; then
  printf "%s" "$PUBKEY" | clip.exe
  echo "✅ Đã copy public key vào clipboard (Windows)."
fi

echo ""
echo "▶ Bước tiếp theo:"
echo "  1. Gửi PUBLIC key ở trên cho ADMIN (anh Hiệp), kèm username trên máy chung"
echo "     (ví dụ: vannguyen, hnx, huylinh, ngoctram, ...)"
echo ""
echo "  2. Khi admin xác nhận đã add key, SSH vào máy chung bằng lệnh sau"
echo "     (thay <username> bằng username của bạn):"
echo ""
echo "     ssh -t -i $KEY_PATH <username>@117.7.0.31 -p 5935 \"cd workspace && zsh\""
echo ""
echo "⚠️  KHÔNG BAO GIỜ gửi file PRIVATE key ($KEY_PATH) cho bất kỳ ai."
