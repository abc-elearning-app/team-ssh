# Chuyển 1 server sang SSH key-only (tắt password auth)

Hướng dẫn cho **admin**. Áp dụng cho macOS / Ubuntu / Debian / CentOS / Rocky / Alpine.

> ⚠️ **Quan trọng**: nếu làm sai thứ tự, bạn sẽ **tự khóa chính mình** khỏi server. Luôn làm theo đúng 6 bước dưới, KHÔNG tắt password trước khi test key.

---

## Checklist trước khi bắt đầu

Cần có đủ 4 thứ:

- [ ] **Cách vào server bằng password** hiện tại (SSH hoặc console).
- [ ] **Public key** sẽ add vào server. Ví dụ `~/.ssh/id_abc_dev.pub` trên laptop admin. Chưa có → chạy `generate-ssh-key.sh` (hoặc `generate-ssh-key.ps1` trên Windows) trước.
  - Laptop admin là **Windows**: các lệnh `ssh` chạy trên laptop trong doc này dùng y nguyên trong PowerShell, chỉ thay `~/.ssh/id_abc_dev` bằng `"$env:USERPROFILE\.ssh\id_abc_dev"`. Lệnh chạy **trên server** không đổi.
- [ ] **Biết OS của server** (ảnh hưởng lệnh restart sshd ở bước 4).
- [ ] **Có "lối thoát hiểm"** nếu khóa nhầm:
  - Cloud VPS (DigitalOcean / AWS / GCP / Vultr / Linode...) → web console của provider.
  - Server vật lý → bàn phím + màn hình, hoặc KVM / IPMI.
  - Mac mini / Mac Studio → bàn phím + màn hình.

---

## Bước 1 — SSH vào server bằng password (lần cuối!)

Trên laptop admin:

```bash
ssh <user>@<server-ip>
```

Nhập password như bình thường. Khi đã vào được shell, qua bước 2.

> **Mẹo**: giữ session này mở xuyên suốt. Nếu chẳng may bước sau có lỗi, bạn vẫn còn 1 session vào được để sửa.

---

## Bước 2 — Add public key vào `~/.ssh/authorized_keys` trên server

Trong session SSH vừa mở, chạy (thay `ssh-ed25519 AAAA... email` bằng **nội dung public key** của bạn):

```bash
mkdir -p ~/.ssh
chmod 700 ~/.ssh
echo 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA... email@example.com' >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys

# Verify
cat ~/.ssh/authorized_keys
```

Output phải thấy dòng key vừa thêm.

> Nếu add key cho user khác trên server (không phải user mình đang SSH), dùng `sudo` và chú ý `chown <user>:<group>` cho đúng.

---

## Bước 3 — TEST key auth TRƯỚC KHI tắt password

**Mở Terminal MỚI** trên laptop (giữ session cũ ở bước 1 vẫn đang mở ở cửa sổ kia). Trên terminal mới:

```bash
ssh -i ~/.ssh/id_abc_dev -o PreferredAuthentications=publickey -o PasswordAuthentication=no <user>@<server-ip>
```

Kết quả mong muốn: **vào được shell, KHÔNG hỏi password**.

- ✅ Vào được → key hoạt động, qua bước 4.
- ❌ Báo `Permission denied (publickey)` → key chưa đúng. FIX trước khi đi tiếp:
  - Public key paste vào `authorized_keys` có bị thiếu ký tự / xuống dòng giữa key không?
  - Private key ở laptop (`~/.ssh/id_abc_dev`) có đúng không? So `ssh-keygen -lf ~/.ssh/id_abc_dev` với `ssh-keygen -lf ~/.ssh/id_abc_dev.pub` → 2 fingerprint phải giống nhau.
  - Quyền đúng không? `~/.ssh` = 700, `authorized_keys` = 600, `~/` = 755 hoặc 700.

> **KHÔNG bỏ qua bước 3**. Nhiều người lỡ tắt password trước khi test key → khóa tịt → phải vào console provider.

---

## Bước 4+5 — Tự động hoá bằng script `convert-server.sh`

Thay vì gõ thủ công bước 4 và 5 ở dưới, bạn có thể dùng script tự động. Trên server (vẫn trong session SSH bước 1):

```bash
# Tải script (1 lần cho mỗi server):
curl -sSL https://raw.githubusercontent.com/abc-elearning-app/team-ssh/main/convert-server.sh -o /tmp/convert-server.sh
chmod +x /tmp/convert-server.sh

# Xem state (safe, không đổi gì):
/tmp/convert-server.sh --check

# Apply (hỏi xác nhận):
/tmp/convert-server.sh

# Rollback nếu lỡ khóa:
/tmp/convert-server.sh --rollback
```

Script tự động làm:
- Detect OS → pick lệnh restart sshd đúng.
- **Safety check**: nếu không có user nào có key trong `authorized_keys` → **abort, không convert** (tránh lockout).
- Tạo override `/etc/ssh/sshd_config.d/200-disable-password.conf` (hoặc sửa `sshd_config` nếu không có Include directive).
- `sshd -t` validate trước khi restart.
- Restart sshd.

**Nếu bạn muốn làm thủ công** (để hiểu rõ từng bước), tiếp tục đọc bước 4 dưới.

---

## Bước 4 (thủ công) — Tắt password auth trên server

Trong session SSH (bước 1), tạo file override (không đụng `sshd_config` gốc để dễ rollback):

```bash
sudo tee /etc/ssh/sshd_config.d/200-disable-password.conf > /dev/null <<'EOF'
PasswordAuthentication no
ChallengeResponseAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF

# Validate config — PHẢI không có lỗi
sudo /usr/sbin/sshd -t && echo "✅ config OK"
```

Nếu `sshd -t` báo lỗi, FIX trước khi restart. Không restart nếu config lỗi.

### 4.1. Nếu OS không có thư mục `/etc/ssh/sshd_config.d/`

Một số distro cũ không `Include` thư mục đó. Check:

```bash
grep -i "^Include" /etc/ssh/sshd_config
```

- Nếu có `Include /etc/ssh/sshd_config.d/*.conf` → OK, file override hoạt động.
- Nếu KHÔNG có → sửa thẳng `sshd_config` (backup trước):
  ```bash
  sudo cp /etc/ssh/sshd_config /etc/ssh/sshd_config.bak.$(date +%Y%m%d-%H%M%S)
  sudo sed -i.tmp \
    -e 's/^#*PasswordAuthentication.*/PasswordAuthentication no/' \
    -e 's/^#*ChallengeResponseAuthentication.*/ChallengeResponseAuthentication no/' \
    -e 's/^#*KbdInteractiveAuthentication.*/KbdInteractiveAuthentication no/' \
    /etc/ssh/sshd_config
  sudo /usr/sbin/sshd -t && echo "✅ config OK"
  ```

---

## Bước 5 (thủ công) — Restart sshd

**Lệnh theo OS**:

| OS | Lệnh restart |
|---|---|
| macOS | `sudo launchctl kickstart -k system/com.openssh.sshd` |
| Ubuntu / Debian | `sudo systemctl restart ssh` |
| CentOS / RHEL / Rocky / Alma | `sudo systemctl restart sshd` |
| Alpine | `sudo rc-service sshd restart` |
| FreeBSD | `sudo service sshd restart` |

> Session hiện tại của bạn **không bị cắt** khi restart sshd — nó đã auth rồi. Chỉ connection MỚI dùng config mới.

---

## Bước 6 — Verify từ terminal MỚI

Kiểm tra 2 điều:

**6.1. Key vẫn vào được:**
```bash
ssh -i ~/.ssh/id_abc_dev <user>@<server-ip> echo OK
```
Phải in ra `OK`.

**6.2. Password đã bị khóa:**
```bash
ssh -o PubkeyAuthentication=no -o PreferredAuthentications=password <user>@<server-ip>
```
Phải báo ngay: `Permission denied (publickey).` (không hỏi password nữa).

Cả 2 pass → **xong**. Bước 1 session SSH cũ giờ có thể exit an toàn.

---

## Rollback nếu lỡ khóa nhầm

### Trường hợp A — Vẫn còn 1 session SSH đang mở (session bước 1)

Trong session đó:

```bash
sudo rm /etc/ssh/sshd_config.d/200-disable-password.conf
# nếu bước 4.1 đã sửa thẳng sshd_config:
sudo cp /etc/ssh/sshd_config.bak.* /etc/ssh/sshd_config   # dùng file backup mới nhất

sudo /usr/sbin/sshd -t && \
  (sudo launchctl kickstart -k system/com.openssh.sshd || sudo systemctl restart ssh || sudo systemctl restart sshd)
```

Password auth bật lại trong vài giây.

### Trường hợp B — Không còn session nào, không SSH được

- **Cloud VPS**: Login web console của provider → mở terminal console (không qua SSH) → chạy lệnh ở case A.
  - DigitalOcean: Droplet → Access → **Launch Droplet Console**.
  - AWS Lightsail: Instance → **Connect using SSH** (browser console).
  - AWS EC2: Instance → **Connect** → **EC2 Instance Connect** hoặc **Session Manager**.
  - GCP: VM → **SSH** button (browser).
  - Vultr: Server → **View Console**.
  - Linode: Linode → **Launch LISH Console**.
- **Mac mini / Mac Studio physical**: Cắm bàn phím + màn hình, login bằng tài khoản + password, mở Terminal, chạy lệnh case A.
- **Server vật lý có IPMI / iDRAC / iLO**: Dùng remote console của IPMI.

---

## (Khuyến nghị) Cài fail2ban nếu server có public IP

Dù đã tắt password, botnet vẫn bombardment port 22 tạo noise & tốn tài nguyên. `fail2ban` auto ban IP cố auth quá nhiều lần.

```bash
# Ubuntu / Debian
sudo apt update && sudo apt install -y fail2ban
sudo systemctl enable --now fail2ban

# CentOS / RHEL / Rocky
sudo dnf install -y fail2ban
sudo systemctl enable --now fail2ban

# Alpine
sudo apk add fail2ban
sudo rc-update add fail2ban && sudo rc-service fail2ban start
```

Default config đủ dùng cho SSH. Kiểm tra:
```bash
sudo fail2ban-client status sshd
```

macOS không có fail2ban chính thức — dùng `pf` hoặc giới hạn kết nối qua `ssh_config` option `MaxStartups`.

---

## (Optional) Đổi port SSH mặc định 22 → port cao

Giảm được 99% noise từ bot (vì chúng chỉ quét port 22):

```bash
sudo tee /etc/ssh/sshd_config.d/201-port.conf > /dev/null <<'EOF'
Port 2222
EOF

# macOS: cần cả cập nhật firewall nếu đang chạy
# Linux: mở port mới trong firewall trước, close port 22 sau
# Ubuntu + ufw:
sudo ufw allow 2222/tcp
sudo ufw delete allow 22/tcp     # chỉ chạy sau khi test port 2222 OK

sudo /usr/sbin/sshd -t && sudo systemctl restart ssh   # (hoặc lệnh restart tương ứng)
```

Sau đó client dùng `-p 2222`:
```bash
ssh -i ~/.ssh/id_abc_dev -p 2222 user@server-ip
```

> **Chú ý**: SELinux trên RHEL/CentOS block port lạ. Chạy:
> `sudo semanage port -a -t ssh_port_t -p tcp 2222` trước khi restart sshd.

---

## Checklist tổng cho mỗi server bạn chuyển

- [ ] Có plan rollback (lối thoát hiểm — bước 0).
- [ ] Giữ 1 session SSH mở (bước 1).
- [ ] Add key xong, `cat` kiểm tra đúng (bước 2).
- [ ] **TEST key vào được trước khi tắt password** (bước 3).
- [ ] Tạo file override, `sshd -t` pass (bước 4).
- [ ] Restart sshd đúng lệnh theo OS (bước 5).
- [ ] Verify key vào được + password bị từ chối từ terminal mới (bước 6).
- [ ] (Optional) Cài fail2ban + đổi port.

## Tài liệu liên quan

- `README-USER.md` — Hướng dẫn thành viên tạo key.
- `README-ADMIN.md` — Quản lý authorized_keys trên máy chung team (đã setup rồi).
- `add-ssh-key.sh` — Script add key tiện cho máy chung, có thể adapt cho server khác.
