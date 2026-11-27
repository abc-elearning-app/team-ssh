#!/usr/bin/env bash
# Chạy trên MAC MINI TEAM, bởi admin.
# Xoá public key của 1 user khỏi authorized_keys (ví dụ nhân viên nghỉ việc).

set -euo pipefail

if [ $# -lt 2 ]; then
  cat <<'EOF'
Cách dùng:
  ./remove-ssh-key.sh <username> <match_string>

match_string có thể là email comment hoặc đoạn fingerprint để tìm.
Ví dụ:
  ./remove-ssh-key.sh vannguyen van@gmail.com
  ./remove-ssh-key.sh abcelearningapps dovinhhp102
EOF
  exit 1
fi

TARGET_USER="$1"
MATCH="$2"

HOME_DIR=$(dscl . -read /Users/"$TARGET_USER" NFSHomeDirectory 2>/dev/null | awk '{print $2}')
AUTH_FILE="$HOME_DIR/.ssh/authorized_keys"

if ! sudo test -f "$AUTH_FILE"; then
  echo "❌ $AUTH_FILE không tồn tại."
  exit 1
fi

echo "=== Các key match '$MATCH' ==="
sudo grep -n "$MATCH" "$AUTH_FILE" || { echo "Không có key nào match."; exit 0; }
echo ""
read -rp "Xoá các dòng match trên? [y/N] " CONFIRM
[ "$CONFIRM" = "y" ] || [ "$CONFIRM" = "Y" ] || { echo "Huỷ."; exit 0; }

BACKUP="$AUTH_FILE.bak.$(date +%Y%m%d-%H%M%S)"
sudo cp "$AUTH_FILE" "$BACKUP"

sudo sed -i.tmp "/$MATCH/d" "$AUTH_FILE"
sudo rm -f "$AUTH_FILE.tmp"
sudo chown "$TARGET_USER:staff" "$AUTH_FILE"
sudo chmod 600 "$AUTH_FILE"

echo "✅ Đã xoá. Backup: $BACKUP"
