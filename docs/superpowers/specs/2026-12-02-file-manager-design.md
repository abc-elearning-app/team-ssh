# Thiết kế: Quản lý file (upload, download, folder)

Ngày: 2026-12-02 · Trạng thái: đã duyệt

## Mục đích

Thêm một panel quản lý file đơn giản cạnh terminal, để upload và download file mà không cần `scp`. Gốc của panel là folder riêng của người dùng, `WORKSPACE_ROOT/{username}`, cũng chính là nơi terminal mở ra.

## Phạm vi

**Có:**
- Liệt kê và đi vào các folder, với thanh đường dẫn (breadcrumb) để quay lại.
- Tải file về.
- Upload nhiều file một lần, bằng nút hoặc kéo-thả, có hiện tiến độ.
- Tạo folder, đổi tên, xoá (xoá folder thì xoá cả bên trong).
- Ẩn hoặc hiện file bắt đầu bằng `.`.

**Không có:**
- Tải folder dưới dạng zip.
- Xem trước hay sửa nội dung file.
- Di chuyển file giữa các folder.
- Phân quyền giữa các người dùng. Vẫn theo hướng A: chỉ phân folder, không cô lập.

**Không được để xảy ra:**
- API đọc, ghi hay xoá được thứ gì nằm ngoài gốc của người dùng, dù bằng `..`, đường dẫn tuyệt đối hay symlink.
- Xoá được chính folder gốc của người dùng.

## Các hướng đã cân nhắc

| Hướng | Đánh đổi |
|---|---|
| **Upload bằng `PUT` với body là file thô (đã chọn)** | Không cần thư viện mới. Stream thẳng xuống đĩa. Mỗi file một request. |
| Upload bằng multipart (`busboy` hoặc `multer`) | Gửi nhiều file trong một request, nhưng phải thêm thư viện. |
| Dùng một file manager có sẵn (filebrowser) | Đầy đủ tính năng, nhưng thêm một service riêng với đăng nhập riêng, không dùng SSO được. |

## API

Tất cả nằm dưới `/api/files`.
- **Xác thực:** cần cookie `ts_session` hợp lệ, nếu không thì trả 401. Email không tạo được username thì trả 403.
- **Chống CSRF:** request không phải `GET` mà có `Origin` khác `Host` thì trả 403.
- **Đường dẫn:** `path` là đường dẫn tương đối tính từ gốc của người dùng, phân cách bằng `/`. Chuỗi rỗng nghĩa là chính folder gốc.

| Method | Route | Body / query | Kết quả |
|---|---|---|---|
| GET | `/list?path=` | | `{ path, entries: [{ name, type: 'dir'\|'file'\|'other', size, mtime, link }] }`, folder xếp trước rồi tới tên |
| GET | `/download?path=` | | Trả file dạng attachment. Folder thì trả 400. |
| PUT | `/upload?path=<dir>/<name>&overwrite=1` | file thô | 201. Trùng tên mà không có `overwrite` thì 409. Vượt giới hạn thì 413. |
| POST | `/mkdir` | `{ path }` | 201. Đã tồn tại thì 409. |
| POST | `/rename` | `{ path, name }` | 200. `name` chỉ là một tên, không chứa `/`, và đổi tên trong cùng folder. Trùng tên thì 409. |
| POST | `/delete` | `{ path }` | 200. Folder gốc thì 400. |

**Lỗi:**
- Trả về dạng `{ error }`.
- `ENOENT` thành 404, `EEXIST` thành 409, `EACCES` hoặc `EPERM` thành 403.
- Đường dẫn hay tên không hợp lệ thành 400.

**Chặn đường dẫn:**
- Ghép `path` vào gốc rồi kiểm tra kết quả còn nằm trong gốc.
- Với đối tượng đã tồn tại thì so `realpath` của nó với `realpath` của gốc. Với đối tượng tạo mới thì so `realpath` của folder cha.
- Tên mới không được rỗng, không được là `.` hay `..`, không chứa `/`, `\` hay byte null.

**Upload:**
- Ghi vào file tạm cùng folder, đủ dữ liệu mới rename sang tên thật. Lỗi, vượt giới hạn hay client huỷ giữa chừng thì xoá file tạm.
- `Content-Length` lớn hơn giới hạn thì trả 413 ngay, chưa đọc body.
- Giới hạn là `UPLOAD_MAX_MB`, mặc định 1024.

Folder gốc của người dùng được tạo tự động nếu chưa có.

## Giao diện

- Nút 📁 trên thanh tab mở hoặc đóng một panel rộng 300px bên trái. Terminal đang chọn tự `fit()` lại khi panel mở hay đóng.
- Panel gồm:
  - thanh đường dẫn và nút ↻;
  - nút Upload và nút "+ Folder";
  - ô tick "Hiện file ẩn";
  - danh sách file. Bấm folder để đi vào, bấm file để tải về. Menu ⋯ có Đổi tên và Xoá.
- Kéo-thả file vào panel để upload vào folder đang xem. Mỗi file có thanh tiến độ riêng.
- Trùng tên thì `confirm` hỏi có ghi đè không. Xoá thì `confirm` trước khi xoá.

## Phần mình tự quyết

- Upload bằng `PUT` file thô, mỗi file một request.
- Chỉ đổi tên trong cùng folder.
- Symlink trỏ ra ngoài gốc vẫn hiện trong danh sách, nhưng mọi thao tác với nó đều trả 403.
