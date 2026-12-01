#!/usr/bin/env bash
# Chạy trên MAC MINI TEAM, bởi admin (abcelearningapps).
# Thêm public key của 1 thành viên vào authorized_keys của account tương ứng.

set -euo pipefail

usage() {
  cat <<'EOF'
Cách dùng:
  ./add-ssh-key.sh <username> "<public_key>"
  ./add-ssh-key.sh <username> <path_file.pub>

Ví dụ:
  ./add-ssh-key.sh vannguyen "ssh-ed25519 AAAAC3Nza... van@gmail.com"
  ./add-ssh-key.sh hnx /tmp/hnx.pub

Liệt kê user có thể add key:
  ./add-ssh-key.sh --list
EOF
}

list_users() {
  echo "Users trên Mac này (có thể SSH vào):"
  dscl . list /Users 2>/dev/null | grep -vE "^(_|daemon|nobody|root)" | sort
}

if [ $# -eq 0 ] || [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  usage; exit 0
fi
if [ "${1:-}" = "--list" ]; then
  list_users; exit 0
fi
if [ $# -lt 2 ]; then
  usage; exit 1
fi

TARGET_USER="$1"
KEY_INPUT="$2"

if ! id "$TARGET_USER" >/dev/null 2>&1; then
  echo "❌ User '$TARGET_USER' không tồn tại trên Mac này."
  echo ""
  list_users
  exit 1
fi

if [ -f "$KEY_INPUT" ]; then
  KEY=$(tr -d '\r\n' < "$KEY_INPUT")
else
  KEY=$(echo "$KEY_INPUT" | tr -d '\r\n')
fi

if ! echo "$KEY" | grep -qE "^(ssh-rsa|ssh-ed25519|ecdsa-sha2-nistp[0-9]+|sk-(ssh-ed25519|ecdsa-sha2-nistp256)) [A-Za-z0-9+/=]+( .+)?$"; then
  echo "❌ Public key không hợp lệ."
  echo "Định dạng đúng: ssh-ed25519 AAAAC3NzaC1lZDI1NTE5... email@example.com"
  echo ""
  echo "Bạn đã paste:"
  echo "---"
  echo "$KEY" | head -c 200
  echo ""
  echo "---"
  exit 1
fi

HOME_DIR=$(dscl . -read /Users/"$TARGET_USER" NFSHomeDirectory 2>/dev/null | awk '{print $2}')
if [ -z "$HOME_DIR" ] || [ ! -d "$HOME_DIR" ]; then
  echo "❌ Không tìm thấy home directory của '$TARGET_USER'."
  exit 1
fi

SSH_DIR="$HOME_DIR/.ssh"
AUTH_FILE="$SSH_DIR/authorized_keys"

echo "▶ Sẽ add key vào: $AUTH_FILE (user: $TARGET_USER)"
echo "▶ Key: ${KEY:0:50}... ${KEY##* }"
echo ""
read -rp "Xác nhận? [y/N] " CONFIRM
[ "$CONFIRM" = "y" ] || [ "$CONFIRM" = "Y" ] || { echo "Huỷ."; exit 0; }

sudo mkdir -p "$SSH_DIR"
sudo chown "$TARGET_USER:staff" "$SSH_DIR"
sudo chmod 700 "$SSH_DIR"

if sudo test -f "$AUTH_FILE" && sudo grep -qF "$KEY" "$AUTH_FILE"; then
  echo "ℹ️  Key đã có trong $AUTH_FILE — không add trùng."
  exit 0
fi

if sudo test -f "$AUTH_FILE"; then
  BACKUP="$AUTH_FILE.bak.$(date +%Y%m%d-%H%M%S)"
  sudo cp "$AUTH_FILE" "$BACKUP"
  echo "📦 Backup: $BACKUP"
fi

echo "$KEY" | sudo tee -a "$AUTH_FILE" >/dev/null
sudo chown "$TARGET_USER:staff" "$AUTH_FILE"
sudo chmod 600 "$AUTH_FILE"

echo ""
echo "✅ Đã add key cho '$TARGET_USER'."
echo ""
echo "Bảo họ test từ laptop của họ:"
echo "  macOS / Linux:"
echo "    ssh -t -i ~/.ssh/id_abc_dev $TARGET_USER@117.7.0.31 -p 5935 \"cd workspace && zsh\""
echo "  Windows PowerShell:"
echo "    ssh -t -i \"\$env:USERPROFILE\\.ssh\\id_abc_dev\" $TARGET_USER@117.7.0.31 -p 5935 \"cd workspace && zsh\""
