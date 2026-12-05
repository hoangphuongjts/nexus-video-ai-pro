# Ma trận tái thiết kế Nexus theo hành vi Vanzo Muse Pro 1.4.29

Ngày 04/12/2026. Báo cáo dựa trên phiên mở trực tiếp Vanzo 1.4.29 trên máy và kiểm kê chỉ mục gói cài đặt. Phạm vi là bảy nhóm luồng người dùng dưới đây. Các trường dữ liệu là mô hình Nexus đề xuất từ dữ liệu thấy trên màn hình. Cấu trúc bản ghi nội bộ, thuật toán điều phối và giao thức dịch vụ của Vanzo vẫn chưa được xác minh.

## Bằng chứng và biên giới triển khai

- REA phân loại chứng cứ theo ba mức trong tài liệu này. **Quan sát** là thao tác hoặc trạng thái thấy trên ảnh/video. **Suy ra** là quy tắc Nexus cần có để tái hiện kết quả. **Chưa xác minh** là hành vi cần chạy trực tiếp hoặc tài liệu công khai.
- LeanREA đối chiếu phiên bản bộ cài trong dự án và bản Windows đã cài. Bằng chứng hành vi lấy từ phiên thao tác trực tiếp. Phiên này mở Studio một video đã hoàn tất, quay về Làm nhanh, đọc bảng chọn ba chế độ, mở dự án Sao chép ý tưởng trống và mở các bảng Muse, Video đã làm, Thống kê.
- Self-Learning Loop dùng bảng nghiệm thu làm chuẩn. Mỗi vòng xác định đầu vào, kết quả mong đợi và bằng chứng trước khi sửa. Chạy typecheck, test, build và thử thao tác qua giao diện. Tách kết quả trên mẫu cục bộ và kết quả có tài khoản thật.
- Nexus sử dụng mã, giao diện, tên, giọng và tài nguyên có quyền sử dụng của dự án. Với định dạng, ưu tiên hợp đồng I/O công khai và mẫu do người vận hành cung cấp. Việc thiết kế dựa trên hành vi nhìn thấy được và không yêu cầu truy cập vùng được bảo vệ.

## Cấu trúc gói Windows và ranh giới tiến trình

| Lớp | Bằng chứng trực tiếp | Ý nghĩa khi đối chiếu Nexus |
| --- | --- | --- |
| Bộ cài trong dự án | `VanzoMusePro-Setup-1.4.29.exe`, phiên bản 1.4.29, 100.217.592 byte. | Cố định bản tham chiếu cho phiên khảo sát. |
| Chương trình đã cài | Windows đăng ký bản 1.4.29. Thư mục chương trình có giấy phép Electron/Chromium, DLL trình dựng và `resources/app.asar`. Gói ASAR có 6.243.915 byte, SHA-256 `4AD9F7E79DC53B68B03D38213714654770912447034204E568442BAC38E4F623`. | Cả hai là ứng dụng Electron. Tiến trình chính của Nexus đã có ranh giới module cho media, trình duyệt và lưu trữ. |
| Gói ứng dụng | Manifest đặt điểm vào `build/main.js`, khai báo `ffmpeg-static`. Chỉ mục liệt kê `driver.js`, hai preload riêng cho ứng dụng và Muse, và thư mục renderer. Bên ngoài gói có `ffmpeg.exe`. | Tên tệp, manifest và binary là bằng chứng cấu trúc đóng gói. Vai trò chính xác của driver và các lệnh IPC cần bằng chứng khác. |
| Giao diện đang chạy | Cây giao diện có tài liệu Studio và tài liệu Muse riêng. Studio giữ thanh dự án, khối thiết lập và vùng cảnh. Tài khoản Muse có điều khiển theo hồ sơ. | Tách Studio và phiên dịch vụ trong Nexus. Thu nhận kết quả qua định danh dự án, công việc và lần chạy. |

## Phát hiện mới từ phiên chạy

- **Làm nhanh và Chi tiết có đường nối hai chiều.** Từ Studio của một video có nút quay về danh sách Làm nhanh. Danh sách giữ hàng nhập link, tên/giá, ảnh, mô tả, ghi chú, số cảnh và số phiên bản trên mỗi sản phẩm. Vanzo hiển thị tối đa 10 link trong lựa chọn chế độ. Đây là giới hạn giao diện tham chiếu; giới hạn của Nexus vẫn theo yêu cầu riêng của dự án.
- **Sao chép ý tưởng có thêm chiều bối cảnh.** Giao diện ghi video mẫu tối đa 40 MB, tối đa 10 sản phẩm và tối đa 10 bối cảnh. Bối cảnh nhập được bằng ảnh hoặc chữ. Giao diện mô tả mỗi cặp sản phẩm × bối cảnh tạo một video và mặc định một video mỗi sản phẩm khi bỏ trống bối cảnh. Nexus hiện xếp một việc mỗi sản phẩm, dùng bối cảnh chung. Tích số thực tế và cách Vanzo giới hạn toàn lô chưa được thử vì phiên khảo sát dừng trước bước gửi tạo.
- **Video đã làm kiêm cài đặt đầu ra.** Cửa sổ cho đổi/mở thư mục, đặt tự lưu theo thư mục con mỗi dự án, lưu thêm từng clip cảnh và tùy chọn tắt tăng tốc đồ họa khi khởi động lại. Nexus đã có tùy chọn thư mục con và ghi bản xuất; các điều khiển tự lưu clip cảnh và chế độ đồ họa cần đối chiếu riêng.
- **Thống kê quy chiếu lịch sử Video đã làm.** Giao diện có số hôm nay, bảy ngày, tổng số, tổng thời lượng, biểu đồ 14 ngày và số việc từng tài khoản trong ngày. Màn hình ghi rõ số liệu lấy từ lịch sử video. Kho link và đồng bộ chưa xuất hiện ở các màn đã mở.

## Tính năng, màn hình và dữ liệu

| Nhóm | Quan sát từ Vanzo | Đường đi và dữ liệu trong Nexus | Khoảng cách và nghiệm thu |
| --- | --- | --- | --- |
| Làm nhanh | Danh sách sản phẩm, số cảnh/tỷ lệ, số phiên bản mỗi sản phẩm, tạo video và vùng kết quả ở cùng màn. Có thể quay lại từ Studio của video. | `QuickModeTab` → `ShopScraperModule` / `AiHubModule` → bộ điều phối Studio → Muse → ghép. Dữ liệu gồm link, sản phẩm, ảnh đã chọn, mã biến thể, cảnh, tác vụ và tệp xuất. | Từ hai link độc lập tạo hai video sáu cảnh. Đổi dự án khi chạy, lỗi sản phẩm A không giữ B, ảnh không gán lẫn. Thử link lỗi, đọc lại, hủy và mở lại. Tự xuất sau khi đủ clip còn thiếu. |
| Chi tiết | Chọn nhân vật, ảnh sản phẩm, bối cảnh, mẫu kịch bản, lộ mặt/POV, phong cách, biểu cảm, hook/CTA, tỷ lệ và số cảnh. Thẻ cảnh có ảnh, clip, prompt, thoại và cờ có sản phẩm/tắt tiếng. | `DetailStudioView` → dữ liệu dự án, thư viện nhân vật, cảnh và tệp media → `museSceneJobs`. Phân biệt ảnh chờ duyệt, ảnh đã duyệt và clip. | Tạo dự án có ba ảnh sạch của cùng một sản phẩm. Thử lộ mặt và POV, đổi bối cảnh, sửa một cảnh, tạo lại và nhận lại đúng cảnh. Xác minh hình ảnh thực tế và âm thanh trên phiên Muse được cấp. |
| Sao chép ý tưởng | Nhập video mẫu, các sản phẩm, chế độ nhân vật và nhiều bối cảnh. Bước phân tích bị khóa khi thiếu đầu vào. Giao diện mô tả một video cho mỗi cặp sản phẩm × bối cảnh. | Studio nhập clip vào kho media, FFmpeg đo điểm cắt và công cụ cục bộ chép lời. `cloneMuseJobs` hiện lập một việc mỗi sản phẩm, lấy bối cảnh ở dự án. | Kiểm tra nhịp, kịch bản nguyên bản, cảnh và kết quả muộn. Ca bổ sung là hai sản phẩm × hai bối cảnh cho bốn đầu ra độc lập. |
| Ghép phim | Studio trực tiếp hiển thị bước ghép đã hoàn tất, cảnh có nút tắt tiếng khi ghép. Bảng Video đã làm có các tùy chọn đầu ra và tự lưu. Các bộ điều khiển chi tiết của màn ghép chưa được duyệt trực tiếp trong phiên. | `Step4MergeExportTab` → `ffmpegPipeline` / `FfmpegModule` → MP4, caption, ảnh bìa và thư viện. Lô Làm nhanh có bản ghi theo lần chạy và biến thể. | Xuất 9:16 và 16:9, đo thời lượng, nghe thoại/nhạc, kiểm tra phụ đề và thứ tự cảnh. Thử biến thể thứ hai lỗi rồi mở lại và xuất tiếp. Bằng chứng đầu-cuối cho tự ghép và tự lưu theo lô vẫn còn mở. |
| Tài khoản Muse | Danh sách tài khoản, nhận việc, kiểm tra, xem, proxy, giới hạn đồng thời tổng và giới hạn mỗi tài khoản. Ảnh có mô tả chuyển việc khi hết lượt; thời gian phục hồi thật chưa được kiểm tra. | `MuseAccountDrawer` → `MuseLaneModule`. Hồ sơ dùng phân vùng phiên riêng. Tác vụ có mã dự án/cảnh, mã lần chạy, hồ sơ được chọn và trạng thái. | Thử hai hồ sơ, một hồ sơ hết phiên, một tác vụ có kết quả muộn sau hủy. Đối chiếu giới hạn và trạng thái chờ. Xác minh tín hiệu hết lượt quan sát được trước khi thiết kế khoảng nghỉ tự động. |
| Giọng nói | Có/không thoại, ngôn ngữ, vùng, lựa chọn giọng, tốc độ/cách nói và rà độ tự nhiên. Nhãn giọng trên màn hình là bằng chứng lựa chọn. | `VoiceLibraryModal`, `studioDialogueVoice`, `TtsModule`. Dự án dùng provider, voice ID, ngôn ngữ, vùng và thoại theo người nói. | Nghe cùng văn bản với giọng Việt và Anh đã cấu hình. Kiểm tra đổi dự án giữ đúng giọng, POV phân biệt với lộ mặt, tệp xuất có đúng ngôn ngữ. Kiểm tra tài khoản dịch vụ khi có phạm vi sử dụng được cấp. |
| Cài đặt / Kho link | Quan sát Video đã làm, thống kê và báo lỗi. Tài liệu hiện có chưa xác minh cấu trúc kho link, xuất/nhập hoặc đồng bộ của Vanzo. | `ArchiveStatsTab`, cài đặt Nexus, cấu hình lưu trữ, kho link cục bộ và `GoogleDriveModule`. Bản ghi link chứa nguồn, URL đã chuẩn hóa, dự án, sản phẩm và trạng thái. | Tạo link lặp, chuyển trạng thái, mở lại và kiểm tra thống kê từ đầu ra thật. Test đồng bộ Drive trên tài khoản được cấp. Xác minh thêm màn hình Vanzo nếu kho link thuộc bản tham chiếu. |

## Phiên khảo sát tiếp theo

Em mở một kết quả đã hoàn tất từ Làm nhanh rồi cuộn đến vùng Ghép phim trong Studio. Thẻ kết quả Làm nhanh hiển thị tiến độ tổng và trạng thái từng cảnh. Mở thẻ đưa vào đúng Studio con. Màn ghép có trình phát và tải video, cắt khoảng lặng đầu/cuối mỗi cảnh, phụ đề theo lời thoại với ba cỡ và ba vị trí, tự lưu sau khi ghép, các lựa chọn ảnh bìa sản phẩm/người mẫu/đơn giản, nội dung hook, bố cục, màu chữ, kiểu phụ đề, chữ kết, logo, tốc độ và nhạc nền. Đây là kiểm kê điều khiển và kết quả đã hiện sẵn từ dự án. Phiên khảo sát chưa tạo ảnh bìa, chưa ghép lại và chưa đo thời điểm cắt của tệp Vanzo.

Nexus bổ sung cỡ và vị trí phụ đề vào cấu hình dự án, truyền trực tiếp vào FFmpeg. Dự án cũ dùng mặc định cỡ vừa, vị trí dưới. Bộ kiểm thử FFmpeg chạy hai tỷ lệ và kiểm tra lệnh kết xuất có đúng cỡ/vị trí. Các mục cần triển khai hoặc kiểm chứng riêng gồm cắt ở cấp clip nguồn, ảnh bìa theo bố cục, tự lưu ngay sau khi lô đủ clip và lưu bản clip từng cảnh vào đầu ra.

## Hợp đồng dữ liệu Nexus

| Đối tượng | Khóa và liên kết | Quy tắc nghiệm thu |
| --- | --- | --- |
| Dự án | Mã dự án, chế độ, cấu hình sản xuất, thư viện tham chiếu | Mở lại giữ chế độ, cấu hình và đúng media. Phản hồi đến muộn lưu vào dự án phát yêu cầu. |
| Sản phẩm và biến thể | Mã sản phẩm, số biến thể, nguồn, ảnh, danh sách cảnh | Hai sản phẩm trùng tên vẫn tách biệt. Một biến thể chỉ lấy cảnh của mình. |
| Cảnh | Mã cảnh, thứ tự, thời lượng, mô tả hình, thoại, cờ có sản phẩm và tắt tiếng, mã ảnh/clip | Mỗi thao tác đổi đúng cảnh. Không duyệt ảnh trống. Cảnh rời khỏi lô không được tính như đã hoàn tất. |
| Video mẫu | Mã media, thời lượng quét, danh sách điểm cắt tính bằng giây, cờ có thoại theo đoạn | Điểm cắt hữu hạn, duy nhất, tăng dần, nằm trong đoạn quét. Dữ liệu nhịp truyền sang bước viết chỉ chứa thời gian và vị trí thoại. |
| Tác vụ | Mã tác vụ, dự án, cảnh, mã lần chạy, hồ sơ Muse, trạng thái | Thử lại không gửi trùng việc đang chạy. Kết quả thiếu định danh cần quy trình gán rõ ràng. |
| Tệp xuất và kho link | Mã dự án và biến thể, mã lần chạy khi xuất lô, đường dẫn MP4/caption/ảnh bìa. Kho link liên kết nguồn và trạng thái. | Chỉ đánh dấu đã xuất sau khi ghi MP4 thành công. Tách tệp của các biến thể và giữ bản ghi qua mở lại. |

## Các vòng triển khai

1. **Mẫu và nhịp sản xuất.** Chuẩn hóa điểm cắt cho bản nháp và bước viết lại. Kiểm tra các mốc trùng, đảo thứ tự, bằng điểm đầu/cuối và thời lượng lỗi. Bản nháp giữ đúng nhịp và lời viết mới.
2. **Điều phối ba chế độ.** Kiểm tra kịch bản, ảnh duyệt, clip và phục hồi trên cùng quy ước về dự án/cảnh/lần chạy. Phát lại mẫu lỗi và kết quả muộn cho từng chế độ.
3. **Ghép, giọng và lưu.** Nối điều kiện xuất tự động và phục hồi. Kiểm tra hai biến thể, hai tỷ lệ, phụ đề, logo, nhạc, caption và ảnh bìa.
4. **Tài khoản, cài đặt và kho link.** Kiểm tra tài khoản mất phiên, tài khoản hết lượt, lưu cục bộ, đồng bộ được cấp quyền và đối soát thống kê.
