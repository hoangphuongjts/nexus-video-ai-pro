# Đối chiếu Nexus với Vanzo Muse Pro 1.4.29

Ngày 06/12/2026. Phạm vi bao gồm các cụm tính năng ghi trong [kiểm kê Vanzo](vanzo-1.4.29-kiem-ke-moi-20261204.md) và [phiên thử ba chế độ](thu-ba-che-do-20261205.md). Đã đối chiếu lại SHA-256 bộ cài với hồ sơ LeanREA. Kết luận về thao tác Vanzo dựa trên giao diện đã quan sát. Mã Nexus và kiểm thử xác định mức hỗ trợ của Nexus.

| Cụm tính năng | Đối chiếu hiện tại | Ca còn mở |
| --- | --- | --- |
| Dự án, điều hướng, trợ giúp, báo lỗi | Cả hai có tab dự án, menu ba chế độ và hướng dẫn. Nexus có tải lại dự án và lưu báo cáo từ Nhật ký. | Đối chiếu định dạng báo cáo và xác nhận hành vi đóng dự án khi đang chạy. |
| Làm nhanh · nguồn | Nexus có nhập link hàng loạt, nhập tay, thông tin sản phẩm, đọc lại, sửa mô tả, ảnh và ghi chú. Vanzo hiển thị giới hạn 10 link ở menu chế độ. | Thử hai link thật có kết quả khác nhau, gồm một link yêu cầu xác minh. |
| Làm nhanh · cấu hình và hàng đợi | Cả hai có người review/POV, bối cảnh, mẫu, vùng, giọng, tỷ lệ, số cảnh, số biến thể và mở Studio theo kết quả. Nexus có điều phối và xuất tự động theo dự án. | Kiểm tra đủ clip của từng biến thể trước khi tính lô hoàn tất và xuất lại riêng biến thể lỗi. |
| Chi tiết · tư liệu | Nexus đã thử hai nhân vật, hai lựa chọn giọng, ba ảnh sản phẩm và đổi phong cách/biểu cảm. Cả hai có mẫu, thư viện nhân vật và bối cảnh. | Kiểm tra ảnh tham chiếu thực sự xuất hiện trong kết quả ở chế độ Lộ mặt và POV. |
| Chi tiết · thoại và kịch bản | Nexus có thoại theo người nói, vùng, provider, ý tưởng, mẫu, rà thoại và sửa cảnh. Vanzo đã trả kịch bản bốn cảnh trong ca hai nhân vật. | Chạy kịch bản Nexus từ dịch vụ và nghe giọng từng vai. VieNeu đã báo dùng giọng dự phòng khi chọn Miền Tây trong ca thử. |
| Chi tiết · sản xuất cảnh | Cả hai có tạo cảnh thủ công, ảnh/video từng cảnh hoặc theo lô và cờ có sản phẩm/tắt tiếng. Nexus giữ bước duyệt ảnh, cho nạp lại clip và phục hồi kết quả theo lần chạy. | Thử ảnh lỗi, tạo lại một cảnh, rồi tạo clip từ ảnh đã duyệt và kiểm tra tệp trả về. |
| Sao chép ý tưởng | Nexus đã có điều phối theo cặp sản phẩm × bối cảnh và dùng dữ liệu nhịp của tệp mẫu. Phiên Vanzo trả phân tích nội dung chăn đệm sai so với clip cốc đã chọn. | Thử hai sản phẩm × hai bối cảnh, kiểm tra từng kịch bản bám đúng video mẫu và nhận bốn đầu ra độc lập. |
| Ghép · hình và âm thanh | Nexus có thứ tự clip, tốc độ, phụ đề, cắt lặng, logo, nhạc nền, chữ kết, nguồn thoại và kiểm tra trước khi xuất. Đã xuất MP4 dọc từ clip nạp tay. | Đối chiếu cảnh thiếu clip, độ dài sau cắt và dấu hiệu cần ghép lại sau khi đổi cấu hình. |
| Ghép · bìa và đầu ra | Nexus có nạp ảnh bìa, caption và xuất MP4. Vanzo hiển thị tạo poster theo bố cục và hook. Bản cập nhật này thêm lưu clip gốc theo thứ tự ghép cạnh MP4. | So sánh quy trình tạo bìa theo bố cục và kiểm tra đầu ra theo lô với Muse thật. |
| Tài khoản Muse | Cả hai có nhiều hồ sơ, bật nhận việc, giới hạn đồng thời, proxy và kiểm tra phiên. Nexus có kiểm thử hàng đợi với hồ sơ bị giữ và kết quả muộn. | Kiểm tra đổi hồ sơ khi mất phiên hoặc hết quota thật. |
| Video đã làm và hiệu năng | Nexus có lịch sử, thư mục đích và thư mục con. Bản cập nhật này thêm tắt tăng tốc đồ họa khi mở lại. | Thử trên máy gặp lỗi đồ họa. Đối chiếu cách xóa lịch sử và giữ tệp xuất. |
| Thống kê và kho link | Cả hai có lịch sử và thống kê video. Nexus có kho link cục bộ và kết nối Drive. Khảo sát chưa xác nhận kho link tương ứng trong Vanzo. | Kiểm tra số liệu từ cùng tập video xuất và xác minh kết nối Drive khi được cấp quyền. |

Lưu clip cảnh là tùy chọn theo dự án và mặc định tắt. Tên clip dựa trên tên bản xuất và thứ tự ghép. Nếu một clip phụ không sao chép được, Nhật ký ghi vị trí thiếu và MP4 vẫn được ghi vào lịch sử. Tùy chọn đồ họa nằm trong Cài đặt hiệu năng và có hiệu lực ở lần mở ứng dụng sau.

## Kiểm chứng bản cập nhật

- TypeScript, build và 168 bài kiểm thử đều đạt. Bài kiểm thử xuất kiểm tra cả clip trong kho media, clip trong thư mục làm việc và trường hợp thiếu một clip phụ giữa danh sách.
- Mở bản build bằng hồ sơ thử độc lập. Craft Anything và REA cùng quan sát renderer Nexus. Electron báo `gpu_compositing: disabled_software` và `video_decode: disabled_software` khi hồ sơ bật tùy chọn tắt tăng tốc.
- Nạp clip cốc 9 giây, bật lưu clip gốc và xuất từ giao diện Ghép. MP4 chính và clip `-canh-1.mp4` xuất hiện cạnh nhau. SHA-256 của clip cảnh trùng tệp nạp.

## Hoàn thiện hai mục của vòng khảo sát

- Ghép & Xuất có phần thiết kế ảnh bìa bằng tư liệu dự án. Ba kiểu bìa và năm lựa chọn bố cục được lưu theo cấu hình ghép. Tiêu đề và nhãn phụ có thể nhập trực tiếp. Nút AI viết tiêu đề dùng cùng cấu hình nhà cung cấp chữ với caption và dùng tên sản phẩm dự phòng. Đã tạo và xuất bìa Đơn giản, rồi tạo Poster sản phẩm bố cục Đối lập từ hai ảnh cốc. PNG dọc 720 × 1280 xuất cạnh MP4 và đã mở kiểm tra trên đĩa. Phần dựng PNG chạy cục bộ. Chưa gửi yêu cầu viết tiêu đề tới nhà cung cấp thật.
- Trong Cài đặt, bật Lưu bản sao clip cảnh ngay khi Muse trả clip để sao lưu vào thư mục `Clip cảnh` bên dưới thư mục lưu video. Ca kiểm thử đưa kết quả đúng lần chạy vào đúng dự án và so nội dung bản sao với tệp nguồn. Clip đến muộn của lần đã hủy vào khay chờ gán. Tùy chọn lưu clip gốc theo thứ tự ghép vẫn dùng được trong màn Ghép & Xuất.
- TypeScript, build và 168 bài kiểm thử đạt. Còn chờ ca Muse thật từ kịch bản, tạo ảnh và tạo clip đến MP4 ở cả ba chế độ.
