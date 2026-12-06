# Kiểm tra ba chế độ Vanzo Muse Pro 1.4.29

## Khảo sát bổ sung trên Dự án 10

| Điều khiển | Thao tác và kết quả nhìn thấy |
| --- | --- |
| Thêm nhân vật vào thư viện | Mở biểu mẫu mới. Có tên, 1–3 ảnh mặt, giới tính, tuổi, vùng, giọng, biểu cảm mặc định, trang phục và trường mô tả để tạo ảnh AI. Đổi Nữ sang Nam chuyển giọng mặc định từ Nữ Hà Nội (Chuẩn) sang Nam Hà Nội (Chuẩn). Hủy biểu mẫu để không tạo mục thư viện mới. |
| Dùng nhân vật đã lưu | Bấm Dùng trên một thẻ thư viện, thấy ảnh vào ô nhân vật chính. Vanzo báo áp dụng giọng, vùng và biểu cảm theo hồ sơ. Vùng chính chuyển sang Miền Nam (Sài Gòn), giọng Nữ Sài Gòn (Trẻ trung) và biểu cảm Vui tươi, năng lượng. |
| Nhân vật thứ hai | Bấm ô Nhân vật 2 mở hộp chọn tệp. Nạp ảnh và thấy ô thứ hai có ảnh riêng. Phần Lời thoại thêm bộ chọn Giọng nhân vật 2. |
| Sản phẩm | Nạp ba ảnh cùng lúc. Giao diện xếp ảnh thành SP1 đến SP3, tách riêng hai ô nhân vật. Nút + Sản phẩm vẫn hiện sau khi nạp. |
| Phong cách và biểu cảm | Đổi Vlog thực tế sang Điện ảnh. Sau đó đổi Vui tươi, năng lượng thành Chuyên gia, điềm tĩnh. Cả hai giá trị được giữ riêng. |
| Hai giọng độc lập | Đổi vùng chính từ Sài Gòn sang Miền Tây. Vanzo chuyển giọng chính sang Nữ Miền Tây (Ngọt ngào). Giọng nhân vật 2 vẫn là Nữ Hà Nội (Chuẩn) cho đến khi đổi riêng sang Nam Hà Nội (Tâm sự). |
| Lập kịch bản với cấu hình đã đổi | Muse trả 4 cảnh. Phong cách chung ghi điện ảnh, vai A là nữ Miền Tây và vai B là nam Hà Nội. |
| Tạo ảnh với tư liệu đã thêm | Ảnh cảnh 1 trả về có nhân vật chính, nhân vật người que và cốc xanh. Đã tạo và tải clip cảnh 1. FFprobe xác nhận MP4 dài 10 giây, H.264 704 × 1248 và có luồng AAC. Chưa xác nhận chất giọng theo vùng trong âm thanh đầu ra. |

Đối chiếu mã Nexus: trường vùng trước đây chỉ đổi vùng, nên giọng cũ vẫn có thể được giữ trong danh sách. Luồng Chi tiết đã được chỉnh để giọng vùng có sẵn chuyển sang giọng cùng giới tính của vùng mới khi có, và đồng bộ mã giọng với bộ đọc. Ca gán hồ sơ nhân vật chính để tự áp ba trường giọng, vùng và biểu cảm cần được đối chiếu riêng với cơ chế dàn nhân vật của Nexus.

Ngày 05/12/2026. Mỗi chế độ có một dự án thử riêng. Sản phẩm giả lập là cốc gốm xanh ngọc. Ba ảnh tham chiếu và video mẫu 9 giây được tạo riêng cho lượt này.

| Chế độ | Thao tác đã thực hiện trực tiếp | Điều kiện nghiệm thu |
| --- | --- | --- |
| Làm nhanh | Tạo dự án, nhập tay một sản phẩm, nạp ba ảnh cùng lúc, chọn POV và bắt đầu tạo một video. Nút tạo khả dụng sau khi có tên và ảnh được chọn. Video xuất hiện trong hàng đợi, bước đầu là viết kịch bản. | Mở đúng video từ hàng đợi, xác nhận từng cảnh và tệp MP4 do Vanzo lưu. |
| Chi tiết | Tạo cảnh thủ công, thêm cảnh, nhập ba mô tả và gửi ba tác vụ ảnh. Quan sát lần lượt chờ tài khoản, chờ lượt, Muse đang tạo và ảnh xong. Đủ 3/3 ảnh thì nút tạo video đổi thành bước tiếp theo. Đã gửi tạo ba clip từ ảnh. | Kiểm tra clip của từng cảnh, ghép theo thứ tự, phát và xác minh tệp MP4 xuất ra. |
| Sao chép ý tưởng | Nạp MP4 mẫu, thêm một sản phẩm và ba ảnh, giữ lựa chọn giống video mẫu và không thêm bối cảnh riêng. Bấm phân tích, thấy chuyển từ chờ tài khoản sang Muse đang xem video. | Duyệt kịch bản của đúng sản phẩm, tạo clip, ghép và xác minh MP4 xuất ra. |

## Điều khiển đã đối chiếu trực tiếp

- **Làm nhanh.** Nguồn link hoặc nhập tay, ảnh đánh số theo lựa chọn, chế độ người review hoặc POV, bối cảnh chung và danh sách bối cảnh, kịch bản, giọng, số cảnh, tỷ lệ và số phiên bản. Đã mở nhóm tùy chỉnh có mẫu cài đặt, phong cách hình, biểu cảm, cách nói, tốc độ, hook, phụ đề TikTok, cảnh kết và logo. Hàng đợi có Chạy tiếp, Buộc dừng tất cả, Mở và Xoá.
- **Chi tiết.** Nút vào cảnh thủ công từ dự án trống, thêm cảnh, các ô ảnh và video, nút tạo riêng và theo lô, điều khiển thứ tự, có sản phẩm và tắt tiếng khi ghép. Hai ảnh có người mặc dù mô tả yêu cầu không có người trong khi chế độ Lộ mặt đang bật. Đây là kết quả quan sát của ca thử, chưa đủ để kết luận quy tắc ưu tiên khi hai thiết lập mâu thuẫn.
- **Sao chép ý tưởng.** Tải và đổi video mẫu, nhập sản phẩm từ link hoặc nhập tay, vùng thông tin sản phẩm có thể sửa, ba chế độ nhân vật và ba cách thêm bối cảnh. Giao diện ghi tối đa 40 MB cho video mẫu và một video cho từng cặp sản phẩm–bối cảnh.

## Phân tích và triển khai Nexus

- LeanREA đọc manifest từ gói cài và xác nhận Vanzo 1.4.29, điểm vào Electron và hai preload riêng.
- REA CLI phân tích bản sao ASAR mới lấy từ bản cài. Bản phân tích tĩnh xác định ranh giới Electron, preload và renderer. Trạng thái thao tác trong bảng đến từ giao diện đang chạy.
- Nexus đã có đường tạo cảnh thủ công từ dự án Chi tiết trống và thêm cảnh trong lưới. Chỉ báo Tiếp theo dựa vào số cảnh, số ảnh đã duyệt và số clip. Luồng dùng thiết kế và cơ chế duyệt ảnh của Nexus.

## Kết quả chạy

- **Chi tiết.** Cảnh 2 báo mất kết nối mạng. Thử lại riêng cảnh 2 đưa cảnh này về hàng đợi và giữ clip đã xong. Khi đủ ba clip, Vanzo báo ghép xong và tự lưu `Video-20261205-2255.mp4`. FFprobe đọc được 29,302 giây, 720 × 1280, H.264 và AAC. FFmpeg giải mã hết tệp thành công.
- **Ghép thử khi thiếu clip.** Vanzo cho ghép từ 1/3 clip. Khi đổi phụ đề, bản xem trước được đánh dấu là bản cũ và giao diện hiện nút ghép lại.
- **Làm nhanh.** Sau khi bấm Chạy tiếp, hàng đợi lên 100% trong khi vẫn ghi cảnh 1 lỗi. Mở dự án con xác nhận bản ghép lúc đó chỉ có hai clip. Dùng Thử lại riêng cảnh 1, xác nhận 3/3 clip, rồi ghép lại. Tệp `Coc-gom-xanh-ngoc-tron-20261205-2313.mp4` có H.264, AAC, 720 × 1280 và dài 27,133 giây. FFmpeg giải mã hết tệp thành công.
- **Sao chép ý tưởng.** Phân tích đã trả kịch bản sáu cảnh. Khi mở phần phân tích chi tiết, Vanzo mô tả video chăn đệm 57 giây, trong khi tệp đã chọn dài 9 giây và chỉ có đồ họa cốc gốm. Lượt tạo được khởi chạy trước khi sai lệch lộ ra. Bất kỳ bản xuất nào của lượt này cũng cần ghi là ca lỗi phân tích mẫu, ngay cả khi có đủ clip. Màn duyệt cho sửa nội dung theo sản phẩm, viết lại, chọn mẫu, số cảnh, tỷ lệ, tốc độ nói, vùng, giọng, kiểu nhân vật và phụ đề. Bấm tạo một video chuyển sang bước chuẩn bị ảnh nhân vật dùng chung.
- **Nexus chạy trực tiếp.** Trên một dự án Chi tiết thử, nút Tạo cảnh thủ công đã tạo Cảnh 1 và đánh dấu Tạo ảnh tất cả cảnh là Tiếp theo. Build và 167 bài kiểm thử đạt.

## Kiểm tra lại Nexus ngày 06/12/2026

- Bản `7876b7f` đạt kiểm tra TypeScript, build và 168 bài kiểm thử. Để mở Electron từ phiên lệnh, em bỏ `ELECTRON_RUN_AS_NODE` trong phiên khởi chạy và dùng renderer đã build. REA xác nhận Electron đã tải đúng tệp renderer.
- Trong Dự án 7 ở chế độ Chi tiết, Nexus hiển thị Ngọc Anh (Trúc Ly) và Minh Khang (Hải Đăng), nhận ba ảnh cốc, lưu lựa chọn Điện ảnh và Chuyên gia, điềm tĩnh. Chọn Miền Tây đổi giọng hiển thị sang Nữ Miền Tây (Ngọt ngào). Với cấu hình đang thử, giao diện báo VieNeu thiếu preset Miền Tây và chọn Nữ Hà Nội làm giọng dự phòng. Cần xác minh bản thu và nguồn giọng thực tế trước khi nghiệm thu giọng theo vùng.
- Nạp clip cốc 9 giây vào Cảnh 1 rồi dùng Ghép lại & Xuất MP4. Nexus lưu `nexus-9x16-1796550251299-373c6a54.mp4`. FFmpeg giải mã hết 270 khung hình. Tệp dài 9 giây, H.264 1080 × 1920 ở 30 fps, kèm luồng AAC. Ca này kiểm chứng ghép và xuất bằng clip nạp tay.
- Còn chờ lượt Muse thật để lập kịch bản, tạo ảnh, tạo clip và xuất video từ chính lượt tạo đó. Chỉ đối chiếu giọng theo vùng sau khi nghe bản thu của từng vai.
- **Cảnh TVC bổ sung.** Màn duyệt chọn 6 cảnh, còn dự án con có 7 thẻ. Thẻ thứ bảy mang tên TVC sản phẩm, có mô tả hình riêng, không có lời thoại trong ca thử này, và chạy qua bước tạo ảnh cùng các cảnh còn lại.
- **Nexus và video tham chiếu.** Luồng viết lại chuyển thời lượng và các mốc cắt đã đo từ tệp. Kết quả AI đến muộn bị loại nếu người dùng đã đổi video mẫu hoặc sửa thông tin, ghi chú hay kịch bản trong lúc chờ.
- **Chênh lệch điều phối còn mở.** Với mỗi cặp sản phẩm và bối cảnh, Nexus hiện gửi một tác vụ video dựa trên toàn bộ kịch bản. Vanzo mở một dự án con, tạo ảnh và video theo từng cảnh, rồi ghép. Tiêu chí nghiệm thu cho Nexus là từng cảnh có trạng thái độc lập, thử lại một cảnh giữ các clip đã lấy, và đầu ra chỉ đánh dấu đủ khi kiểm đủ các cảnh đã chọn.
