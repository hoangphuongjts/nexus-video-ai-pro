# Nối Google Drive cho kho link làm nhanh — hướng dẫn tạo credential (02/12/2026)

Mục đích: mỗi link dán ở chế độ Làm nhanh được lưu thêm 1 bản lên Google Sheet
**"Nexus — Kho link làm nhanh"** (tab "Kho link") để anh quản lý từ chính
những link đó: ngày dán, link gốc, link sản phẩm sau resolve, tên, giá,
% hoa hồng, hoa hồng ước tính/đơn, dự án, trạng thái (chưa làm / đã làm video).

## Cần gì từ anh (chỉ 2 giá trị, tự tạo trong 5 phút)

Nexus chưa từng có tích hợp Google nào (chỉ có tài khoản Muse đăng nhập bằng
trình duyệt riêng — không dùng được cho Drive). Để app ghi được lên Sheet của
anh, cần **OAuth client loại "Desktop app"** trong Google Cloud Console:

1. Mở https://console.cloud.google.com/ bằng tài khoản Google của anh → tạo
   **Project mới** (tên VD "Nexus Video AI Pro").
2. Vào **APIs & Services → Library**, bật 2 API:
   - **Google Drive API**
   - **Google Sheets API**
3. Vào **APIs & Services → Credentials → Create Credentials → OAuth client ID**
   → Application type chọn **Desktop app** → Create.
4. Copy 2 giá trị: **Client ID** (dạng `...apps.googleusercontent.com`) và
   **Client secret** → dán vào mục **KHO LINK (GOOGLE DRIVE)** trong tab Làm
   nhanh của Nexus (ô Client ID + Client secret) → bấm **Nối Google Drive** →
   trình duyệt mở trang đăng nhập Google → chọn tài khoản → **Allow**.
5. Sheet "Nexus — Kho link làm nhanh" tự tạo khi link đầu tiên được đồng bộ.
   Bấm **Mở Sheet** trong Nexus để mở đúng Sheet đó.

Không cần bật billing, không cần xác minh ứng dụng (màn hình "unverified app"
hiện lần đầu là bình thường với client tự tạo — bấm Advanced → Go to... để
tiếp tục). Không hardcode key nào trong code Nexus; Client ID/Secret lưu mã
hóa qua SecretStore của app (như API key ElevenLabs/CIT), token đăng nhập
Google cũng lưu mã hóa và tự làm mới.

## Quyền app xin (và vì sao)

- `drive.file` — chỉ tạo/đọc file do chính Nexus tạo (Sheet kho link), không
  đọc file khác trên Drive của anh.
- `spreadsheets` — ghi/đọc các dòng trong Sheet kho link.

## Luồng hoạt động

- Dán link → bấm **Đọc link** → mỗi link (đọc được hay không) ghi 1 dòng:
  local trước (`link-archive.json` trong thư mục app data), rồi đồng bộ lên
  Sheet ngay nếu đã nối. Trùng link gốc thì không ghi trùng (kiểm tra theo
  link gốc, không phân biệt hoa/thường).
- Bấm **Tạo video hàng loạt** cho sản phẩm → cột Trạng thái của link đó đổi
  thành **đã làm video** (cả local và Sheet).
- Chưa nối Drive: link vẫn lưu local đầy đủ, không mất; nối xong bấm
  **Đồng bộ lại** để đẩy các link chờ lên Sheet.
- Ngắt kết nối: token bị xóa, link local giữ nguyên, Sheet cũ vẫn nằm trên
  Drive của anh (nối lại sẽ dùng tiếp Sheet đó).

## Kiểm thử trên Windows (chưa kiểm chứng OAuth thật)

- Typecheck + test + build trên Linux: `tests/link-archive.test.js` (map dòng
  Sheet, khử trùng, store local, API Sheets với fetch giả) và
  `tests/quick-read-fixes.test.js` (nút nối Drive, ghi link sau mỗi lần đọc).
- Còn chờ anh trên Windows: tạo OAuth client theo các bước trên → dán Client
  ID/Secret → **Nối Google Drive** → đăng nhập → dán 1 link affiliate → bấm
  **Đọc link** → bấm **Mở Sheet** → thấy dòng mới với đủ 9 cột → bấm
  **Tạo video hàng loạt** → cột Trạng thái đổi thành "đã làm video".
