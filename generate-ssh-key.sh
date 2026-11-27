#!/usr/bin/env bash
# Chạy trên LAPTOP CÁ NHÂN của bạn (không phải trên Mac mini team).
# Tạo SSH key để SSH vào Mac mini team.

set -euo pipefail

KEY_NAME="id_ed25519_abc_team"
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

# Auto-copy to clipboard (macOS)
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
echo "  1. Gửi public key ở trên cho ADMIN, kèm tên account của bạn trên Mac mini"
echo "     (ví dụ: vannguyen, hnx, huylinh, ...)"
echo "  2. Chờ admin xác nhận đã add key"
echo "  3. Thêm host shortcut vào ~/.ssh/config của bạn:"
echo ""
cat <<EOF
Host abc-mini
    HostName 117.7.0.31
    Port 5935
    User <tên_account_của_bạn_trên_Mac_mini>
    IdentityFile $KEY_PATH
    IdentitiesOnly yes
EOF
echo ""
echo "  4. Test: ssh abc-mini"
echo ""
echo "⚠️  KHÔNG BAO GIỜ gửi file PRIVATE key ($KEY_PATH) cho bất kỳ ai."
