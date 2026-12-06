# Hồ sơ bàn giao Nexus Video AI Pro

Bộ tài liệu này là điểm vào chung cho Muse, Antigravity và Codex. Mốc mã nguồn dùng để đối chiếu là [fcd8891](https://github.com/hoangphuongjts/nexus-video-ai-pro/commit/fcd88918d807bff5d0f534dcf58e3c2d6438bca4).

| Tài liệu | Dùng khi |
| --- | --- |
| [Đối chiếu tính năng ngày 06/12](doi-chieu-tinh-nang-20261206.md) | Tra các cụm tính năng đã rà, cập nhật Nexus và ca thử còn mở |
| [Kiểm kê mới Vanzo 1.4.29](vanzo-1.4.29-kiem-ke-moi-20261204.md) | Hồ sơ hiện hành dựa trên bản giải nén và khảo sát bằng REA, LeanREA và Self-Learning Loop |
| [Đối chiếu ba ứng dụng tham chiếu cho Nexus](doi-chieu-ba-app-video-20261204.md) | Kết quả phân tích Auto WorkFlow, Muse Studio và NovaVideo Studio, kèm ưu tiên và ca nghiệm thu |
| [Đối chiếu Nexus và Vanzo 1.4.29](doi-chieu-nexus-vanzo-1.4.29.md) | Tra khác biệt từng tính năng và luồng thao tác |
| [Báo cáo đánh giá Nexus 1.0.0](danh-gia-nexus-1.0.0.md) | Tra các phát hiện lịch sử, mốc kiểm thử và điều kiện nghiệm thu |
| [Khảo sát giao diện Vanzo 1.4.29](khao-sat-vanzo-1.4.29.md) · [28 ảnh chụp](khao-sat-vanzo-1.4.29.md#12-danh-mục-ảnh-chụp-kèm-theo) | Tra cách bố trí, nút bấm và quy trình tham chiếu |
| [Prompt AI Agent và module dựng video](prompt-ai-agent-va-dung-video.md) | Đọc mục tiêu, cầu nối cần kiểm thử và tiêu chí bàn giao |
| [Kiểm tra nút bấm Nexus so với Vanzo 1.4.29](kiem-tra-nut-bam-20261130.md) | Tra kết quả audit 66 nút bấm (30/11/2026), kèm 3 video thao tác Vanzo |
| [Biên bản rà soát P0](sua-loi-p0-20261130.md) | Tra phần đã sửa và giới hạn nhận ảnh Muse |
| [Hướng dẫn nối Google Drive cho kho link](huong-dan-noi-google-drive-20261202.md) | Tạo OAuth client Desktop app, nối Drive và kiểm thử Sheet kho link |

| [Cấu trúc sản xuất Nexus và đối chiếu Vanzo](cau-truc-san-xuat-20261204.md) | Tra ma trận phân hệ, nguồn chứng cứ và tiêu chí tái cấu trúc |
| [Ma trận tái thiết kế theo hành vi Vanzo](ma-tran-clean-room-20261204.md) | Tra bảy nhóm tính năng, hợp đồng dữ liệu và điều kiện nghiệm thu từng vòng |

## Mốc hiện tại

- **02/12/2026 · Sửa vòng đối chiếu v2 chế độ Làm nhanh (P0-2, P0-3, P1-1–P1-8, P2-1–P2-4, P2-8, P2-9).** Nút "Dừng đọc link" dừng thật cả lượt; bản nháp Studio dùng tên/giá/mô tả thật từ sản phẩm đã đọc, không đưa URL vào lời thoại; giá chọn theo thứ tự JSON-LD → meta → selector → regex; chờ render SPA tối đa 10s + thử lại 1 lần; lỗi link hiện ngay trên tab; mô tả vào prompt đủ 1500 ký tự; mẫu kịch bản + số cảnh nối vào payload; trang lỗi/404 không tạo sản phẩm; captcha/đăng nhập tự đọc lại sau xác minh tay; ảnh ưu tiên gallery chính. Thêm nút "Nghe thử giọng" trong khung LỜI THOẠI & KỸ THUẬT (đọc thử đúng giọng + provider đang chọn), nút × xóa từng link/sản phẩm, nút "Xóa tất cả" riêng cho ô dán link và cho sản phẩm, Ctrl+A chọn hết trong ô dán link, và kho link Google Drive (xem dưới). Kiểm chứng: `tests/quick-read-fixes.test.js` + `tests/shop-scrape.test.js`.

- **02/12/2026 · Kho link làm nhanh lên Google Drive.** Link dán/đọc xong lưu thêm 1 bản lên Sheet "Nexus — Kho link làm nhanh" (ngày/link gốc/link resolve/tên/giá/% hoa hồng/hoa hồng ước tính/dự án/trạng thái), trùng link không ghi trùng; chưa nối Drive thì lưu local (`link-archive.json`) làm dự phòng. Cần anh tạo OAuth client loại "Desktop app" trong Google Cloud Console (Client ID + Client secret) rồi dán vào mục KHO LINK trong tab Làm nhanh — xem [hướng dẫn nối Google Drive](huong-dan-noi-google-drive-20261202.md). OAuth thật chưa kiểm chứng trên Windows (chỉ test với fetch giả).

- **02/12/2026 · Làm nhanh đầy đủ giống Vanzo 1.4.29.** Dự án quick mở lại tab dán link/đọc link/tạo video (không giới hạn số link theo quyết định của anh), thêm "Đọc lại"/"Xem" từng sản phẩm, ô "Mô tả đọc được", chọn bối cảnh và nút "Mở trang sản"/"Ẩn trang sản". Đọc được link affiliate Shopee (tách URL khỏi dòng có tên/giá/hoa hồng, chờ JS render). Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Dùng lại clip cảnh theo mã media.** Tự động tạo mở Ghép phim khi cảnh đã có clip lưu. Đã xuất MP4 từ dữ liệu chỉ còn mã media. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Tách phản hồi kịch bản theo dự án.** Đã thử hai yêu cầu song song, mỗi dự án một đề xuất, kết quả muộn giữ cảnh đang sửa. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Kiểm tra kết nối CIT từ Nexus.** Thư viện giọng và Ghép phim báo trạng thái theo dịch vụ đang chạy. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Ảnh bìa lưu theo dự án.** Đã thử mở lại, xem trước và xuất PNG cùng MP4 từ giao diện Ghép phim. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Lưu tệp Ghép phim theo dự án.** Đã kiểm chứng mở lại và xuất MP4 có logo, nhạc nền và giọng nạp tay. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Kiểm thử lại Clip chờ gán trên Electron dev.** Đã xem trước, từ chối lần chạy sai, gán vào đúng cảnh và xuất MP4. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md#kiểm-thử-lại-khay-clip-chờ-gán-trên-electron-dev--02122026).

- **02/12/2026 · Tải lại dự án từ Studio.** Lưu dữ liệu, đọc lại đúng dự án và mở lại vùng xem media. Đã thử khi dự án khác đang chạy Muse. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Chuyển từng việc Muse sang Tự động.** Tác vụ đang ghim có thể chuyển sang điều phối tự động ngay trong hàng đợi. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Lý do chờ của từng việc Muse.** Studio và Làm nhanh hiển thị lý do theo trạng thái hàng đợi hiện tại. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Phân việc Muse tự động.** Ưu tiên việc cũ nhất có tài khoản phù hợp và luân phiên giữa các tài khoản cùng rảnh. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Ảnh bối cảnh trong gói Muse.** Đã kiểm tra trên Electron dev rằng mẫu có ảnh gửi tệp đính kèm, còn mẫu chỉ có mô tả không giữ ảnh cũ. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Đồng bộ xóa cảnh với hàng đợi Muse.** Tác vụ mất cảnh hoặc dự án đích được hủy trong Nexus. Kết quả đến muộn vào khay chờ gán. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Nạp kết quả Muse sau gián đoạn.** Dùng ảnh hoặc MP4 đã tải từ lần chạy cũ để tiếp tục đúng cảnh. Đã kiểm tra trên Electron dev. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Khôi phục việc Muse chưa gửi.** Mở lại app tiếp tục việc còn chờ và giữ việc đã gửi ở trạng thái gián đoạn. Đã thử trên Electron dev. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Duyệt media thay thế trong Studio.** Giữ ảnh đã duyệt và clip đang dùng khi nhận bản mới. Đã thử lưu, mở lại và duyệt từ Electron dev. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Mở lại khay Ảnh chờ gán.** Đã thử xem lại ảnh sau khởi động và gán đúng cảnh, đúng lần chạy Muse trên Electron dev. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Đếm từ thoại từng cảnh, rà kịch bản Bước 2 trong tab & caption AI thật.** `DetailStudioView` thêm chỉ báo số từ thoại theo thời lượng cảnh (`evaluateSceneDialogueWordCount`) và đồng bộ pipeline lập kịch bản trong tab; `Step2ScriptConfigTab` chuyển rà kịch bản sang `generateScript` trong tab; `Step4MergeExportTab` nối tạo caption AI thật (`generateSocialCaption`) kèm `tests/caption-ai.test.js`. Typecheck PASS, 61/61 test PASS, build PASS trên Windows; vẫn chờ phiên Muse A/B & Muse Agent thật, CIT Voice Studio 9 preset / Kokoro thật và 4 quyết định mở của anh. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Mở lại khay Clip chờ gán.** Đã kiểm chứng đóng mở Electron dev, gán clip lưu vào lần chạy mới và xuất MP4 từ Ghép phim. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Wizard hướng dẫn lần đầu 5 bước kiểu Vanzo.** Mở app lần đầu hiện wizard: 1. Giới thiệu → 2. Mở/kiểm tra server giọng (VieNeu 8000 / CIT 8001 / SAPI) → 3. Đăng nhập Muse làm video → 4. Đăng nhập Muse cho agent (tài khoản riêng) → 5. Xong, vào app. Bỏ qua được từng bước; đã hoàn thành thì lần sau không hiện lại; mở lại bằng nút "Hướng dẫn" trên thanh công cụ. Nối vào luồng có sẵn (không làm lại): kiểm tra giọng qua `tts:checkServers`, đăng nhập video qua `museAccounts` + `museEnsure`, đăng nhập agent qua `museAgent.ensure`. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Tự kiểm tra cập nhật (mức tối thiểu).** App hỏi GitHub Releases của repo rồi báo có bản mới hay không, kèm link tải file `.exe` (nếu release có) hoặc trang release — KHÔNG tự tải, không tự cài, không tự khởi động lại (chưa nối electron-updater). Nút "Cập nhật" cạnh số phiên bản trên thanh công cụ + mục kiểm tra ở bước 5 của wizard. Lưu ý: gọi API GitHub ngày 02/12 trả 404 — repo chưa có release nào, hoặc repo riêng tư nên gọi không kèm token không thấy được; tới khi có release công khai đầu tiên thì chức năng này mới báo được bản mới. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Rà kịch bản Bước 2 trong tab, không mở cửa sổ riêng.** Nút "Rà kịch bản bằng AI" ở Bước 2 chạy qua đường việc chữ đã nối (Muse agent trước, OpenAI dự phòng), kết quả JSON được kiểm tra rồi nạp thẳng vào Bước 3 — JSON chưa đạt thì kịch bản cũ giữ nguyên, lỗi hiện ngay trong tab. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Lập kịch bản trong tab, không mở cửa sổ riêng.** Bước 1 Lập kịch bản có ô KỊCH BẢN ngay dưới ô Ý TƯỞNG VIDEO; bấm "Lập kịch bản bằng AI" chạy qua đường việc chữ đã nối (Muse agent trước, OpenAI dự phòng), kết quả JSON hiện ngay trong ô và mở khung xem trước — không mở cửa sổ AI riêng, không mở trang đăng nhập riêng (nguyên tắc "1 tab = 1 chỗ làm việc"). Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Panel Chat Trưởng phòng gọn lại.** Panel chat chỉ giữ hội thoại + ô nhập; form giao chiến dịch chuyển sang hộp thoại mở từ bảng Tiến độ bên trái, cài đặt nhà cung cấp chữ chuyển sang hộp thoại Cài đặt (nút ⚙), trong khung chat chỉ còn chấm trạng thái nhỏ. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Đăng nhập Muse agent tự ẩn như Vanzo.** Cửa sổ đăng nhập tự ẩn ngay khi đăng nhập xong; bước chọn tên lần đầu (Arlo/Pepper/Muse) được tự qua — kể cả trường hợp đã chọn tên mà màn hình vẫn kẹt. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Việc chữ của agent chạy song song tài khoản Muse riêng + khóa OpenAI.** Tài khoản Muse RIÊNG cho agent (tách khỏi tài khoản Muse làm video), thử trước rồi tự động chuyển sang OpenAI khi không dùng được; người dùng chọn ưu tiên Tự động / Chỉ Muse agent / Chỉ OpenAI; banner chỉ chặn khi cả hai đều thiếu. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Clip chờ gán trong Studio.** Đã kiểm tra trình phát và gán clip cho đúng cảnh, đúng lần chạy trên Electron dev với clip mẫu. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Tự rà soát kết nối Muse.** Hồ sơ lỗi được rà lại khi có việc phù hợp đang chờ. Ngăn Muse hiện giờ kiểm tra kế tiếp. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Mở phiên Muse đồng thời.** Hàng đợi và nút Mở phiên dùng chung lượt khởi tạo của từng cửa sổ. Lỗi muộn của cửa sổ cũ không ảnh hưởng cửa sổ mới. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Rà soát tài khoản Muse.** Kiểm tra trang và ô soạn trước khi trả tài khoản vào hàng đợi. Tài khoản hết lượt cần xác nhận đã có lượt. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Điều phối Muse khi chờ đối soát.** Tác vụ đang chờ xác minh giải phóng suất chung và giữ mã lần chạy. Bảng tài khoản hiển thị riêng số việc đối soát. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Nghe toàn cảnh theo lượt.** Studio phát từng người đúng thứ tự và dừng khi đổi dự án. Đã kiểm tra hai giọng SAPI trên Electron dev. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Khóa giọng nhân vật.** Chọn nhà cung cấp và mã giọng từ thư viện. Nghe thử và ghép dùng cùng khóa. Đã kiểm chứng hai giọng Windows SAPI và MP4 thật trên Electron. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Thống kê Kho video.** Biểu đồ 14 ngày, việc theo tài khoản và trung bình theo công đoạn. Đã kiểm tra giao diện và xác nhận số đo tăng sau lượt xuất thật. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Khung hình theo đoạn video mẫu.** Dò điểm cắt lưu ảnh đại diện. Bấm ảnh để nhảy đúng đoạn trong trình phát. Đã kiểm tra trên Electron dev. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Chép lời video mẫu trên máy.** Whisper chép lời và lưu mốc riêng theo dự án. Đã thử từ giao diện với hai câu mẫu tiếng Anh và đưa kết quả vào cảnh Studio. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Nghiệm thu video mẫu trên Electron.** Nạp video qua hộp tệp Windows, dò mốc, tạo bản nháp và mở lại. Hai mẫu cho kết quả mốc khác nhau. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Xuất lô Làm nhanh.** Một nút xuất nhiều MP4 riêng trong dự án. Trên Electron dev, hai tệp xuất đúng, một việc lỗi được báo và một việc thiếu clip được bỏ qua. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · MP4 theo biến thể Làm nhanh.** Ghép phim xuất riêng theo sản phẩm và biến thể. Hai MP4 cùng caption riêng đã được kiểm tra trên Electron dev. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Làm nhanh trong Studio.** Đầu vào theo dự án, ảnh tham chiếu theo sản phẩm và xác nhận hàng đợi theo mã. Đã bấm tạo bản nháp ở hai dự án trên Electron dev. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Video mẫu trong Sao chép ý tưởng.** Studio lưu tệp mẫu, ghi chú và mốc cắt ước tính riêng theo dự án. Kiểm thử FFmpeg với hai MP4 cho kết quả khác nhau và dữ liệu còn sau nạp lại. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Rà lời thoại và kiểm tra kịch bản AI.** Tùy chọn rà thoại đi vào prompt. Kịch bản sai cấu hình hoặc chứa dữ liệu cảnh lỗi không thay thế cảnh và clip đang có. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Hàng đợi Làm nhanh.** Xác nhận theo mã việc, báo thiếu để thử lại và hiển thị đúng việc Làm nhanh. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Hàng duyệt AI theo dự án.** Phản hồi đối chiếu mã yêu cầu gốc, đề xuất được lưu riêng theo dự án và có chỉ báo trên tab. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Kiểm tra Ghép phim trên Electron dev.** Đã xuất MP4 bằng nút trên giao diện với hai clip đã chọn, caption và PNG. Kho video hiển thị đúng bản không có tiếng. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Timeline lời thoại và phụ đề.** Ghép phim tính mốc theo giọng đã xử lý, dừng nếu thoại vượt cảnh và dùng cùng ranh giới khung hình ở mọi bước. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Ghép phim kiểm tra tệp đầu vào.** Tệp mất, không đọc được hoặc sai loại báo đúng cảnh và dừng trước khi ghép. Tiến độ FFmpeg được lọc theo từng lần xuất. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Ghép phim và tệp xuất.** Hiển thị đúng thứ tự clip, cảnh thiếu và clip bổ sung. Lưu tùy chọn thư mục con, có thể chọn ảnh bìa và mở MP4, caption, ảnh bìa từ Kho video. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Tự động tạo trong Studio.** Tiếp tục theo từng dự án từ kịch bản qua hàng đợi ảnh, cổng duyệt và hàng đợi clip. Khi đủ clip, dự án mở Ghép phim để người dùng xuất. Có tạm dừng và tiếp tục. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **02/12/2026 · Kiểm chứng bổ sung log Muse.** Đã che cookie có dấu ngoặc vuông, dữ liệu nhiều dòng và URL tương đối. Console Muse chỉ giữ thông tin chẩn đoán cần thiết. Typecheck, 38/38 test và build đạt trên Windows. Ca A/B trên Muse thật vẫn cần đăng nhập. Xem [biên bản kiểm chứng](sua-loi-p0-20261130.md).

- **01/12/2026 (chiều) · Nghiệm thu MP4 2 giọng Việt qua CIT thật & che log Muse.** Đã kiểm thử **CIT Voice Studio** (`127.0.0.1:8001`, 26 giọng) với 2 preset `Trúc Ly` & `Hải Đăng`, bấm **GHÉP LẠI & XUẤT MP4** từ giao diện Nexus dev xuất thành công MP4 `1080x1920` dài `6s` (`C:\Users\hoang\Videos\NexusVideoAIPro\Sản phẩm Test CIT\nexus-9x16-1796108597684.mp4`). `redactUrl`/`redactText` che dứt điểm Cookie/Set-Cookie nhiều cặp và đường dẫn URL (`38/38` test pass, `typecheck` & `build` đạt). Ca A/B trên phiên Muse thật chờ anh đăng nhập Muse trong UI. Xem [biên bản cập nhật](sua-loi-p0-20261130.md#cập-nhật-sửa-dứt-điểm-che-log-muse--01122026-chiều-muộn).

- **01/12/2026 (tiếp) · Chẩn đoán Muse, DOM guard & xuất MP4 2 giọng SAPI.** Bổ sung log chẩn đoán tải trang/blank-screen trong `MuseLaneModule.ts`, khóa an toàn `matchRunForImage` không leo qua `BODY`/`MAIN`/cha bọc `form` (`museImageAttribution.ts`, `preload-muse.ts`). Xác minh SAPI thật (`David` & `Zira`) và xuất MP4 2 giọng `1080x1920` dài `6s` qua `ffmpegPipeline`. Nhận ảnh tự động Muse thật, `CIT Voice Studio` (`8001`), `VieNeu` (`8000`) và `agentChat` OpenAI còn chờ anh mở dịch vụ/đăng nhập trong giao diện dev. Xem [biên bản kiểm chứng Windows](sua-loi-p0-20261130.md#cập-nhật-kiểm-chứng-windows-dev--01122026-tiếp-theo).

- **01/12/2026 · Kiểm chứng Windows dev trên nhánh nghiệm thu.** Typecheck, 37/37 test và build đạt sau khi sửa vòng canh job ảnh. Đã mở được Phòng Marketing ba vùng. Nhận ảnh Muse tự động, agentChat thật và giọng CIT thật còn chờ nghiệm thu. Xem [biên bản kiểm chứng Windows](sua-loi-p0-20261130.md#kiểm-chứng-windows-dev--01122026).

- **30/11/2026 · Rà soát P0 sau đợt Muse.** Đọc [biên bản sửa và kiểm chứng](sua-loi-p0-20261130.md). Đã nối hàng đợi vào Sao chép ý tưởng đang chạy. Khi Muse chưa cung cấp định danh ảnh tin cậy, dùng **Nạp ảnh kết quả Muse** theo mã tác vụ.

- **30/11/2026 (tối) · Kiểm chứng nhận ảnh Muse.** Nhánh `kiem-tra-nhan-anh-muse-20261130` (từ 5508e6e): test 15 gán ảnh A/B muộn + test 16 cầu nối CloneIdea, prompt clip nhắc dùng ảnh đã duyệt; chưa có ca Muse thật (không có tài khoản trên máy Linux) — xem [biên bản sửa và kiểm chứng](sua-loi-p0-20261130.md).

- Tab AI Agent có ba vùng Tiến độ, Phòng làm việc và Chat. Có cầu nối OpenAI, lưu hội thoại theo dự án và chia sẻ chức năng xếp hàng Muse với Studio.
- Muse có cấu hình số việc toàn hệ thống và từng tài khoản. Trường hợp thử có 10 tác vụ cùng hồ sơ mô phỏng và kiểm tra kết quả sai luồng. Luồng đang có thể mở Muse, điền prompt và nạp tệp kết quả theo đúng mã tác vụ/lần chạy. Thao tác đính kèm và gửi trên Muse hiện còn làm thủ công.
- Đã chạy TypeScript, 21 test, build và kiểm tra mở tab Agent trong Electron. Phiên Muse thật, gọi thoại bằng mic/loa và ca từ Chat đến MP4 có hai giọng thật còn cần xác minh.
- Khi nhận việc, đối chiếu prompt và báo cáo với mã của nhánh đang dùng. Ghi commit và tình trạng từng ca. Video thử, bộ cài và nhật ký lưu cục bộ chỉ được nhắc làm tham chiếu lịch sử.

## Phân công và bàn giao

1. Mở repo, đọc [AGENTS.md](../../AGENTS.md) và trang này trước khi sửa.
2. Tạo nhánh riêng từ mốc chung. Mỗi Agent phụ trách một phạm vi. Ví dụ Muse kiểm tra cầu nối tài khoản và ảnh/clip, Antigravity sửa giao diện và Codex tích hợp các thay đổi. Thống nhất trước nếu hai nhánh chạm cùng handler.
3. Khi bàn giao, ghi nhánh/commit, tệp đã sửa, lệnh test, những gì đã thử trên dịch vụ thật và các bước cần xác thực. Có thể tìm trực tiếp theo từ khóa trong thư mục này bằng git grep. Bỏ qua đóng gói bộ cài trong vòng dev.

## Ảnh minh họa

Ảnh dưới đây lấy từ ca khảo sát Electron dev trước mốc AI Agent. Chúng minh họa bố cục Studio và thư viện, với hồ sơ và video mẫu.

### Studio hợp nhất

![Studio Nexus với dàn nhân vật, cảnh, clip mẫu và thanh bước](images/nexus_studio_1380.png)

### Quản lý Muse

![Ngăn quản lý nhiều hồ sơ Muse thử nghiệm](images/nexus_muse_drawer.png)

### Thư viện nhân vật

![Thư viện nhân vật và hồ sơ tham chiếu](images/nexus_char_lib.png)

### Thư viện giọng

![Thư viện giọng với bộ lọc và nút nghe thử](images/nexus_voice_lib.png)
