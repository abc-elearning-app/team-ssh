#!/usr/bin/env bash
# convert-server.sh — chuyển SSH sang key-only trên SERVER HIỆN TẠI.
#
# Chạy TRÊN server cần chuyển, với user có sudo. Tự động:
#   - Detect OS → chọn lệnh restart sshd phù hợp
#   - Safety: kiểm tra có key trong authorized_keys trước khi khoá
#   - Tạo override /etc/ssh/sshd_config.d/200-disable-password.conf
#   - Fallback sửa thẳng sshd_config nếu Include không có
#   - sshd -t validate trước khi restart
#   - Restart sshd với đúng lệnh cho OS
#
# Usage:
#   ./convert-server.sh              # chuyển (hỏi xác nhận)
#   ./convert-server.sh --check      # chỉ kiểm tra, không đổi gì
#   ./convert-server.sh --rollback   # bật lại password auth
#   ./convert-server.sh --force      # bỏ hỏi xác nhận (dùng cho automation)
#
# Exit codes:
#   0 success | 1 usage error | 2 config error | 3 safety abort | 4 restart failed

set -euo pipefail

OVERRIDE_FILE="/etc/ssh/sshd_config.d/200-disable-password.conf"
SSHD_CONFIG="/etc/ssh/sshd_config"
TS=$(date +%Y%m%d-%H%M%S)

# --- colors ---
if [ -t 1 ]; then
  RED=$'\033[31m'; GREEN=$'\033[32m'; YELLOW=$'\033[33m'; BLUE=$'\033[34m'; BOLD=$'\033[1m'; RESET=$'\033[0m'
else
  RED=''; GREEN=''; YELLOW=''; BLUE=''; BOLD=''; RESET=''
fi
ok()    { echo "${GREEN}✅ $*${RESET}"; }
warn()  { echo "${YELLOW}⚠️  $*${RESET}"; }
err()   { echo "${RED}❌ $*${RESET}" >&2; }
info()  { echo "${BLUE}ℹ️  $*${RESET}"; }

# --- parse args ---
MODE="apply"
FORCE=0
for arg in "$@"; do
  case "$arg" in
    --check) MODE="check" ;;
    --rollback) MODE="rollback" ;;
    --force|-y) FORCE=1 ;;
    -h|--help)
      sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'
      exit 0 ;;
    *) err "Unknown arg: $arg"; exit 1 ;;
  esac
done

# --- detect OS & restart command ---
detect_os() {
  local uname_s
  uname_s=$(uname -s)
  case "$uname_s" in
    Darwin)
      OS_LABEL="macOS"
      RESTART_CMD="sudo launchctl kickstart -k system/com.openssh.sshd"
      ;;
    Linux)
      if [ -r /etc/os-release ]; then
        . /etc/os-release
        case "${ID:-}" in
          ubuntu|debian|raspbian)
            OS_LABEL="${PRETTY_NAME:-Linux}"
            RESTART_CMD="sudo systemctl restart ssh"
            ;;
          rhel|centos|rocky|almalinux|fedora|amzn|ol)
            OS_LABEL="${PRETTY_NAME:-Linux}"
            RESTART_CMD="sudo systemctl restart sshd"
            ;;
          alpine)
            OS_LABEL="Alpine"
            RESTART_CMD="sudo rc-service sshd restart"
            ;;
          *)
            OS_LABEL="${PRETTY_NAME:-Linux} (unknown distro, đoán)"
            if command -v systemctl >/dev/null 2>&1; then
              # Service tên có thể là ssh hoặc sshd — thử cả hai
              RESTART_CMD="sudo systemctl restart ssh 2>/dev/null || sudo systemctl restart sshd"
            else
              RESTART_CMD="sudo service ssh restart 2>/dev/null || sudo service sshd restart"
            fi
            ;;
        esac
      else
        OS_LABEL="Linux (no /etc/os-release)"
        RESTART_CMD="sudo systemctl restart ssh 2>/dev/null || sudo systemctl restart sshd"
      fi
      ;;
    FreeBSD)
      OS_LABEL="FreeBSD"
      RESTART_CMD="sudo service sshd restart"
      ;;
    *)
      err "OS không hỗ trợ: $uname_s"
      exit 1 ;;
  esac
}

# --- check Include directive ---
has_include() {
  grep -qE "^[[:space:]]*Include[[:space:]]+/etc/ssh/sshd_config\.d" "$SSHD_CONFIG" 2>/dev/null
}

# --- check current password auth state ---
current_password_auth() {
  # Dùng `sshd -T` để xem effective config, nếu được
  if sudo /usr/sbin/sshd -T 2>/dev/null | grep -qi "^passwordauthentication yes"; then
    echo "yes"
  else
    echo "no"
  fi
}

# --- safety: has at least 1 user with non-empty authorized_keys ---
any_user_has_keys() {
  local home auth
  while IFS=: read -r user _ uid _ _ home _; do
    [ "$uid" -ge 500 ] || [ "$user" = "root" ] || continue
    auth="$home/.ssh/authorized_keys"
    if sudo test -s "$auth" 2>/dev/null; then
      # Có ít nhất 1 dòng key hợp lệ?
      if sudo grep -qE "^(ssh-rsa|ssh-ed25519|ecdsa-sha2-nistp[0-9]+) " "$auth" 2>/dev/null; then
        echo "$user"
        return 0
      fi
    fi
  done < <(getent passwd 2>/dev/null || dscl . list /Users UniqueID 2>/dev/null | awk '{print $1":_:" $2 ":_::_:/Users/"$1":_"}')
  return 1
}

# --- print current state ---
show_state() {
  echo
  echo "${BOLD}=== Server state ===${RESET}"
  echo "  OS:               $OS_LABEL"
  echo "  Restart cmd:      $RESTART_CMD"
  echo "  sshd_config:      $SSHD_CONFIG"
  if has_include; then
    echo "  Include dir:      ${GREEN}có${RESET} (/etc/ssh/sshd_config.d/*.conf)"
  else
    echo "  Include dir:      ${YELLOW}KHÔNG${RESET} (sẽ sửa thẳng sshd_config)"
  fi
  if sudo test -f "$OVERRIDE_FILE"; then
    echo "  Override file:    ${GREEN}đã có${RESET} ($OVERRIDE_FILE)"
  else
    echo "  Override file:    chưa có"
  fi
  echo "  PasswordAuth:     $(current_password_auth)"
  local user_with_keys
  if user_with_keys=$(any_user_has_keys); then
    echo "  Có key auth:      ${GREEN}có${RESET} (user: $user_with_keys)"
  else
    echo "  Có key auth:      ${RED}KHÔNG${RESET} (⚠️ convert = LOCKOUT!)"
  fi
  echo
}

# --- apply ---
do_apply() {
  local user_with_keys
  if ! user_with_keys=$(any_user_has_keys); then
    err "KHÔNG có user nào có SSH key trong authorized_keys."
    err "Nếu convert bây giờ, bạn sẽ bị khoá tịt khỏi server."
    err "Add key trước (xem README-ADMIN.md hoặc CONVERT-SERVER.md bước 2)."
    exit 3
  fi

  if [ "$(current_password_auth)" = "no" ]; then
    warn "Password auth đã OFF rồi. Không cần làm gì."
    exit 0
  fi

  if [ $FORCE -eq 0 ]; then
    echo "${BOLD}Sẽ tắt password auth cho SSH.${RESET}"
    echo "  - User có key để vào lại: ${GREEN}$user_with_keys${RESET}"
    echo "  - Restart lệnh: $RESTART_CMD"
    echo "  - Rollback: ./convert-server.sh --rollback"
    echo
    read -rp "Xác nhận? [y/N] " ans
    case "$ans" in y|Y|yes|YES) ;; *) echo "Huỷ."; exit 0 ;; esac
  fi

  if has_include; then
    info "Tạo override file..."
    sudo tee "$OVERRIDE_FILE" > /dev/null <<'EOF'
PasswordAuthentication no
ChallengeResponseAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
    ok "Đã ghi $OVERRIDE_FILE"
  else
    info "Không có Include directive — sửa thẳng $SSHD_CONFIG (có backup)..."
    sudo cp "$SSHD_CONFIG" "$SSHD_CONFIG.bak.$TS"
    ok "Backup: $SSHD_CONFIG.bak.$TS"

    sudo sed -i.tmp \
      -e 's/^[[:space:]]*#*[[:space:]]*PasswordAuthentication[[:space:]].*/PasswordAuthentication no/' \
      -e 's/^[[:space:]]*#*[[:space:]]*ChallengeResponseAuthentication[[:space:]].*/ChallengeResponseAuthentication no/' \
      -e 's/^[[:space:]]*#*[[:space:]]*KbdInteractiveAuthentication[[:space:]].*/KbdInteractiveAuthentication no/' \
      "$SSHD_CONFIG"
    sudo rm -f "$SSHD_CONFIG.tmp"

    for opt in "PasswordAuthentication no" "ChallengeResponseAuthentication no" "KbdInteractiveAuthentication no"; do
      key="${opt%% *}"
      if ! sudo grep -qE "^[[:space:]]*$key[[:space:]]+no" "$SSHD_CONFIG"; then
        echo "$opt" | sudo tee -a "$SSHD_CONFIG" > /dev/null
      fi
    done
    ok "Đã sửa $SSHD_CONFIG"
  fi

  info "Validate sshd config..."
  if ! sudo /usr/sbin/sshd -t; then
    err "sshd -t FAILED. Không restart."
    err "Rollback ngay: ./convert-server.sh --rollback"
    exit 2
  fi
  ok "sshd -t pass"

  info "Restart sshd..."
  if eval "$RESTART_CMD"; then
    ok "sshd restart xong"
  else
    err "Restart FAILED. Config đã ghi nhưng sshd chưa reload."
    err "Vào server bằng session khác (còn mở) và chạy: $RESTART_CMD"
    exit 4
  fi

  echo
  ok "DONE. Password auth đã tắt."
  echo
  echo "${BOLD}Việc còn lại:${RESET}"
  echo "  1. ${YELLOW}Mở terminal MỚI${RESET} trên laptop, SSH vào server bằng key."
  echo "  2. Nếu không vào được → session SSH hiện tại vẫn còn → chạy:"
  echo "     ./convert-server.sh --rollback"
  echo "  3. Nếu vào được → OK, có thể exit session SSH cũ."
}

# --- rollback ---
do_rollback() {
  local changed=0

  if sudo test -f "$OVERRIDE_FILE"; then
    info "Xoá $OVERRIDE_FILE..."
    sudo rm -f "$OVERRIDE_FILE"
    changed=1
  fi

  local newest_backup
  newest_backup=$(sudo ls -t "$SSHD_CONFIG".bak.* 2>/dev/null | head -1 || true)
  if [ -n "$newest_backup" ]; then
    warn "Có backup sshd_config: $newest_backup"
    if [ $FORCE -eq 0 ]; then
      read -rp "Restore $newest_backup → $SSHD_CONFIG? [y/N] " ans
    else
      ans=y
    fi
    case "$ans" in
      y|Y|yes|YES)
        sudo cp "$newest_backup" "$SSHD_CONFIG"
        ok "Restored"
        changed=1 ;;
      *) echo "Không restore sshd_config, chỉ xoá override." ;;
    esac
  fi

  if [ $changed -eq 0 ]; then
    warn "Không có gì để rollback."
    exit 0
  fi

  if ! sudo /usr/sbin/sshd -t; then
    err "sshd -t FAILED sau rollback. Server có thể đang ở trạng thái lạ."
    exit 2
  fi

  info "Restart sshd..."
  eval "$RESTART_CMD"
  ok "ROLLBACK done — password auth đã bật lại."
}

# --- main ---
detect_os

case "$MODE" in
  check)
    show_state
    exit 0 ;;
  rollback)
    show_state
    do_rollback ;;
  apply)
    show_state
    do_apply ;;
esac
