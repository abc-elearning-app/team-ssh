# Hướng dẫn quản lý SSH cho ADMIN

Password auth đã bị tắt trên `/etc/ssh/sshd_config.d/200-disable-password.conf`. Cách duy nhất SSH vào Mac mini team từ bây giờ là **public key**. Admin cần add key của mỗi thành viên vào account của họ.

## Thêm key cho 1 thành viên

Khi 1 thành viên gửi public key qua chat kèm tên account, bạn chạy:

```bash
cd ~/workspace/team-ssh
./add-ssh-key.sh <username> "<paste_public_key>"
```

**Ví dụ**:
```bash
./add-ssh-key.sh vannguyen "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKxx... van@gmail.com"
```

Script sẽ:
1. Check user có tồn tại trên Mac không
2. Validate định dạng key
3. Yêu cầu bạn confirm
4. Backup `authorized_keys` cũ (nếu có)
5. Chạy `sudo` để ghi vào `/Users/<user>/.ssh/authorized_keys`
6. Set đúng quyền (dir 700, file 600)
7. Không add trùng nếu key đã có

## Liệt kê user có thể add

```bash
./add-ssh-key.sh --list
```

## Xoá key của thành viên (ví dụ nghỉ việc)

```bash
./remove-ssh-key.sh <username> <chuỗi_match>
```

Chuỗi match có thể là email trong comment hoặc đoạn public key.

**Ví dụ**:
```bash
./remove-ssh-key.sh vannguyen van@gmail.com
./remove-ssh-key.sh abcelearningapps dovinhhp102
```

Script in các dòng sẽ xoá và yêu cầu confirm trước khi xoá. Có backup.

## Xem danh sách key hiện có của 1 user

```bash
sudo cat /Users/<username>/.ssh/authorized_keys
# hoặc đếm số key
sudo wc -l /Users/<username>/.ssh/authorized_keys
```

## Kịch bản điển hình — onboard thành viên mới

1. Admin tạo Mac account cho họ: System Settings → Users & Groups → thêm user (ví dụ `newuser`)
2. Gửi link `README-USER.md` cho họ (có lệnh cho cả macOS/Linux và Windows)
3. Họ chạy script trên laptop họ (`generate-ssh-key.sh` hoặc `generate-ssh-key.ps1` trên Windows), gửi lại public key
4. Admin chạy `./add-ssh-key.sh newuser "<key>"`
5. Họ test SSH:
   - macOS / Linux: `ssh -t -i ~/.ssh/id_abc_dev newuser@117.7.0.31 -p 5935 "cd workspace && zsh"`
   - Windows PowerShell: `ssh -t -i "$env:USERPROFILE\.ssh\id_abc_dev" newuser@117.7.0.31 -p 5935 "cd workspace && zsh"`

## Kịch bản điển hình — offboard thành viên nghỉ việc

1. Admin chạy `./remove-ssh-key.sh <username> <email_của_họ>`
2. (Optional) Disable Mac account: System Settings → Users & Groups → set user to disabled
3. Rotate các secret họ có thể biết (DB password, API keys đã share)

## Kiểm tra định kỳ — ai đang có key vào tài khoản nào

```bash
for user_home in /Users/*/; do
  user=$(basename "$user_home")
  auth="$user_home.ssh/authorized_keys"
  if sudo test -f "$auth"; then
    echo "=== $user ==="
    sudo awk '{print "  "$NF}' "$auth"
  fi
done
```

Lệnh này in ra: với mỗi user, danh sách comment (thường là email) của các key đang cho phép SSH.

## Trường hợp khẩn cấp — nghi ngờ có key lạ

```bash
# Tạm thời chặn SSH cho tất cả:
sudo systemsetup -setremotelogin off

# Hoặc chặn 1 user:
sudo pw-off-user <username>   # macOS: dsenableroot hoặc chmod -x shell

# Review và dọn:
sudo cat /Users/<user>/.ssh/authorized_keys

# Bật lại:
sudo systemsetup -setremotelogin on
```

## Trạng thái bảo mật hiện tại (tham khảo)

Đã làm:
- ✅ Tắt `PasswordAuthentication` và `KbdInteractiveAuthentication` (xem `/etc/ssh/sshd_config.d/200-disable-password.conf`)
- ✅ `PermitRootLogin prohibit-password`
- ✅ Chỉ còn key-based auth

Cần kiểm tra định kỳ:
- 🔁 Chạy đoạn script "Kiểm tra định kỳ" ở trên hàng tháng để review ai đang có quyền SSH
- 🔁 Xoá key của thành viên đã nghỉ việc
- 🔁 Theo dõi `last` và `sudo lsof -i :22` xem có kết nối lạ không
