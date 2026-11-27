# Hướng dẫn SSH vào Mac mini team (dành cho THÀNH VIÊN)

Mac mini team đã **tắt đăng nhập bằng mật khẩu** để chống brute-force từ internet. Giờ bạn SSH vào bằng **SSH key**. Làm 1 lần, dùng mãi.

## Bước 1 — Tạo key trên LAPTOP của bạn

Mở Terminal trên **laptop cá nhân** (không phải máy chung), chạy:

```bash
bash <(curl -sSL https://raw.githubusercontent.com/abc-elearning-app/team-ssh/main/generate-ssh-key.sh)
```

Script sẽ:
1. Hỏi email của bạn
2. Tạo key tại `~/.ssh/id_ed25519_abc_team` (private) và `.pub` (public)
3. **Tự copy public key vào clipboard**
4. In public key ra màn hình để bạn có thể copy thủ công

## Bước 2 — Gửi public key cho ADMIN

Paste public key vào team chat (Slack/Telegram/Discord/Zalo), **nói rõ**:

> Hi admin, đây là SSH public key của em. Account em trên Mac mini là `<tên_account>`.
> `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5... email@example.com`

> **KHÔNG BAO GIỜ gửi file private key** (`id_ed25519_abc_team` không có `.pub`). Key private là của riêng bạn, lộ ra là ai cũng SSH được với tên bạn.

## Bước 3 — Chờ admin xác nhận đã add key

Admin sẽ chạy 1 lệnh thêm key của bạn vào tài khoản. Khi admin báo xong, qua bước 4.

## Bước 4 — Thêm shortcut vào `~/.ssh/config` trên laptop

```bash
cat >> ~/.ssh/config <<'EOF'

Host abc-mini
    HostName 117.7.0.31
    Port 5935
    User <tên_account_của_bạn>       # ví dụ: vannguyen
    IdentityFile ~/.ssh/id_ed25519_abc_team
    IdentitiesOnly yes
EOF
chmod 600 ~/.ssh/config
```

Thay `<tên_account_của_bạn>` bằng username Mac của bạn (xem bảng trong `huong-dan-dung-may-chung-claude.md`).

## Bước 5 — Test

```bash
ssh abc-mini
```

Lần đầu sẽ hỏi "fingerprint", gõ `yes`. Nếu vào được shell của Mac mini → xong!

## FAQ

**Q: Máy chung ở LAN văn phòng nhưng tôi WFH?**
A: Máy chung đã mở public qua `117.7.0.31:5935` — dùng SSH key như hướng dẫn trên là vào được từ bất kỳ đâu có internet.

**Q: Lỡ làm mất private key?**
A: Chạy lại `generate-ssh-key.sh` để tạo cặp key mới, rồi gửi public key mới cho admin add lại.

**Q: Laptop cũ còn key, bật laptop mới thì sao?**
A: Chạy script trên laptop mới → tạo key mới → gửi public key cho admin add thêm. 1 user có thể có nhiều key.

**Q: Report mất key / nghỉ việc?**
A: Báo admin xoá key của bạn khỏi account bằng `remove-ssh-key.sh`.
