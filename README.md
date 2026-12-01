# team-ssh

Scripts & hướng dẫn SSH key cho máy chung của team.

Máy chung đã **tắt password auth** để chống brute-force. SSH chỉ bằng **public key**.

## Nếu bạn là thành viên team

Đọc [`README-USER.md`](./README-USER.md). TL;DR:

```bash
# macOS / Linux (Terminal)
bash <(curl -sSL https://raw.githubusercontent.com/abc-elearning-app/team-ssh/main/generate-ssh-key.sh)
```

```powershell
# Windows 10/11 (PowerShell)
irm https://raw.githubusercontent.com/abc-elearning-app/team-ssh/main/generate-ssh-key.ps1 | iex
```

→ paste public key nó in ra cho admin (anh Hiệp) kèm username của bạn trên máy chung.

## Nếu bạn là admin

Đọc [`README-ADMIN.md`](./README-ADMIN.md). Clone repo về máy chung:

```bash
cd ~/workspace
git clone git@github.com:abc-elearning-app/team-ssh.git
cd team-ssh
./add-ssh-key.sh <username> "<public_key>"
```

## Files

| File | Ai dùng | Mô tả |
|---|---|---|
| `generate-ssh-key.sh` | Thành viên | Tạo SSH key trên laptop macOS/Linux (hoặc Git Bash), copy public key vào clipboard |
| `generate-ssh-key.ps1` | Thành viên | Bản PowerShell cho laptop Windows 10/11 |
| `add-ssh-key.sh` | Admin | Add public key của 1 thành viên vào authorized_keys |
| `remove-ssh-key.sh` | Admin | Xoá key (nghỉ việc, rotate) |
| `README-USER.md` | Thành viên | Hướng dẫn chi tiết cho người SSH vào máy |
| `README-ADMIN.md` | Admin | Hướng dẫn quản lý key, onboard/offboard |
| `convert-server.sh` | Admin | Chạy trên server cần convert — tự động tắt password auth (có --check, --rollback) |
| `CONVERT-SERVER.md` | Admin | Hướng dẫn chi tiết chuyển server khác sang key-only (6 bước + rollback) |
