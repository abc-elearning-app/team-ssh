# Hướng dẫn SSH vào máy chung team (dành cho THÀNH VIÊN)

Máy chung team đã **tắt đăng nhập bằng mật khẩu** để chống brute-force từ internet. Giờ bạn SSH vào bằng **SSH key**. Setup 1 lần, dùng mãi.

## Bước 1 — Tạo key trên LAPTOP của bạn

Chạy trên **laptop cá nhân** (không phải máy chung), chọn theo hệ điều hành:

### macOS / Linux — mở Terminal

```bash
bash <(curl -sSL https://raw.githubusercontent.com/abc-elearning-app/team-ssh/main/generate-ssh-key.sh)
```

### Windows 10/11 — mở PowerShell (không cần Run as Administrator)

```powershell
irm https://raw.githubusercontent.com/abc-elearning-app/team-ssh/main/generate-ssh-key.ps1 | iex
```

> Nếu báo thiếu `ssh-keygen`: vào **Settings → System → Optional features → Add a feature → OpenSSH Client**, cài xong mở lại PowerShell rồi chạy lại.
>
> Dùng **Git Bash**? Chạy lệnh macOS/Linux ở trên cũng được.

Script sẽ:
1. Hỏi email của bạn
2. Tạo key tại `~/.ssh/id_abc_dev` (private) và `.pub` (public)
   — trên Windows là `C:\Users\<bạn>\.ssh\id_abc_dev`
3. **Tự copy public key vào clipboard**
4. In public key ra màn hình để bạn có thể copy thủ công

## Bước 2 — Gửi public key cho ADMIN

Paste public key vào team chat (Slack/Telegram/Zalo), **nói rõ**:

> Hi admin, đây là SSH public key của em. Username em trên máy chung là `<username>`.
> `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5... email@example.com`

> ⚠️ **KHÔNG BAO GIỜ gửi file private key** (`id_abc_dev` không có `.pub`). Private key là của riêng bạn, lộ ra là ai cũng SSH được với tên bạn.

## Bước 3 — Chờ admin xác nhận đã add key

Admin sẽ chạy 1 lệnh thêm key của bạn vào tài khoản. Khi admin báo xong, qua bước 4.

## Bước 4 — SSH vào máy chung

Thay `<username>` bằng username của bạn trên máy chung:

### macOS / Linux / Git Bash

```bash
ssh -t -i ~/.ssh/id_abc_dev <username>@117.7.0.31 -p 5935 "cd workspace && zsh"
```

### Windows — PowerShell

```powershell
ssh -t -i "$env:USERPROFILE\.ssh\id_abc_dev" <username>@117.7.0.31 -p 5935 "cd workspace && zsh"
```

### Windows — Command Prompt (cmd)

```bat
ssh -t -i "%USERPROFILE%\.ssh\id_abc_dev" <username>@117.7.0.31 -p 5935 "cd workspace && zsh"
```

Ví dụ với Trâm (`ngoctram`):

```bash
# macOS / Linux
ssh -t -i ~/.ssh/id_abc_dev ngoctram@117.7.0.31 -p 5935 "cd workspace && zsh"
```

```powershell
# Windows PowerShell
ssh -t -i "$env:USERPROFILE\.ssh\id_abc_dev" ngoctram@117.7.0.31 -p 5935 "cd workspace && zsh"
```

Lần đầu máy hỏi fingerprint → gõ `yes` → Enter. Nếu vào được terminal của máy chung (và đã ở trong folder `workspace`) → setup xong!

## FAQ

**Q: Máy chung ở LAN văn phòng nhưng tôi WFH?**
A: Máy chung đã mở public qua `117.7.0.31:5935` — dùng SSH key là vào được từ bất kỳ đâu có internet.

**Q: Windows báo `Permissions for '...id_abc_dev' are too open`?**
A: Private key đang bị user khác đọc được. Chạy trong PowerShell để chỉ mình bạn có quyền:
```powershell
icacls "$env:USERPROFILE\.ssh\id_abc_dev" /inheritance:r /grant:r "$($env:USERNAME):F"
```

**Q: Windows báo `'ssh' is not recognized`?**
A: Chưa cài OpenSSH Client — xem ghi chú ở Bước 1.

**Q: Lỡ làm mất private key?**
A: Chạy lại bước 1 → tạo cặp key mới → gửi public key mới cho admin add lại.

**Q: Đổi laptop thì sao?**
A: Trên laptop mới chạy lại bước 1 → gửi public key cho admin add thêm. 1 user có thể có nhiều key.

**Q: Nghỉ việc?**
A: Báo admin xoá key của bạn khỏi account bằng `remove-ssh-key`.
