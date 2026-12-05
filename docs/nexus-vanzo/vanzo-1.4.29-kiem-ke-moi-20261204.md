# Kiểm kê mới Vanzo Muse Pro 1.4.29

Ngày 04/12/2026. Hồ sơ này bắt đầu từ bằng chứng thu được khi phối hợp REA, LeanREA và Self-Learning Loop. Nguồn là bộ cài có trong dự án, gói đã cài trên máy và thao tác trực tiếp trên Vanzo. Các báo cáo khảo sát cũ không được dùng làm căn cứ. Danh mục hiện bao phủ các màn đã tiếp cận và ghi rõ các nhánh còn mở.

## Hiện vật và phương pháp

- **LeanREA.** Kiểm tra bộ cài `VanzoMusePro-Setup-1.4.29.exe`, 100.217.592 byte, SHA-256 `C87B51317AFBCFB913FAB939B639B2913F58EEDAC93D7456A899E908AF745753`. 7-Zip nhận ra tải trọng 7z và giải nén 42 tệp, 12 thư mục. Công cụ báo có dữ liệu sau phần archive. Việc trích xuất trả về nội dung và gói ASAR đối chiếu được.
- **REA.** Gói ASAR lấy từ bộ cài có SHA-256 `4AD9F7E79DC53B68B03D38213714654770912447034204E568442BAC38E4F623`, trùng gói đã cài. Sau khi mở ASAR, chỉ mục có 200 mục kể cả thư mục. Manifest khai báo phiên bản 1.4.29, điểm vào `build/main.js` và phụ thuộc `ffmpeg-static`. Phần `build` chứa điểm vào, một tệp driver, hai preload riêng và renderer. Renderer chứa HTML, bundle, worker và tài nguyên. Giá trị của kiểm kê là xác định ranh giới gói và điểm vào. Chưa suy ra hành vi của nút từ tên tệp.
- REA CLI 7.0.0 chạy phân tích tĩnh trên ASAR vừa trích và hoàn tất dựng đồ thị ranh giới Electron. Bản tóm tắt `rea.json` và lượt tập trung vào hai preload `rea-shell.json` nằm trong thư mục phân tích tạm. Chúng được dùng như bằng chứng về cấu trúc kỹ thuật. Danh mục dưới đây dùng trạng thái nhìn thấy trên giao diện để mô tả hành vi.
- **Self-Learning Loop.** Với mỗi nhóm điều khiển, ghi điều kiện đầu vào, trạng thái nhìn thấy, bước đã thử và ca nghiệm thu Nexus. Khi hành động có khả năng dùng dịch vụ, đánh dấu riêng kết quả hiển thị và kết quả thực thi. Các ca tái thiết kế dùng dữ liệu mẫu do Nexus tạo.

Bản giải nén nằm trong thư mục tạm `vanzo-clean-room-8b480b7b-f71e-41fd-bf84-ef51c8f3e340`. Gói và tệp giải nén được giữ ngoài cây mã Nexus. Đặc tả Nexus chỉ nhận tên vai trò, dữ liệu vào/ra và quy tắc hành vi cần kiểm chứng.

## Danh mục màn, nút và lựa chọn

**Đã thử** nghĩa là đã kích hoạt điều khiển và thấy trạng thái sau thao tác. **Đã thấy** nghĩa là điều khiển hoặc giá trị xuất hiện trong ứng dụng. **Chưa thử** nghĩa là chưa thực hiện thao tác ghi, xóa, tạo media, đăng nhập hoặc dùng dịch vụ.

| Màn / cụm | Nút, lựa chọn và trạng thái nhìn thấy | Kết quả hoặc ca còn mở |
| --- | --- | --- |
| Thanh dự án | Các tab, số cảnh/thành phẩm, Mới, Trợ giúp, Báo lỗi, Thống kê, Video đã làm, Tài khoản Muse | Đã đổi tab và mở các bảng. Chưa thao tác xóa dự án hay đăng xuất. |
| Mới | Làm nhanh, Chi tiết, Sao chép ý tưởng | Đã mở menu và vào Sao chép ý tưởng trống. Mô tả từng chế độ là bằng chứng tài liệu trong ứng dụng. |
| Trợ giúp | Năm màn gồm chào mừng, kết nối Muse, chọn cách làm, lưu mẫu/nhân vật và lấy video. Tiếp, Quay lại, Bỏ qua, Bắt đầu dùng | Đã bấm Tiếp xuyên qua năm màn và về Studio. Nội dung giới thiệu tự lưu và thông báo khi làm xong. |
| Báo lỗi | Trường mô tả thao tác/lỗi, Hủy, Đồng ý | Đã mở và hủy. Chưa xác minh định dạng tệp báo lỗi hoặc bước sau Đồng ý. |
| Làm nhanh · nguồn sản phẩm | Đăng nhập Shopee/TikTok, Mở trang sàn, ô nhiều link, Đọc link, Nhập tay | Đọc link tắt khi ô trống. Chưa gửi link mới trong lượt này. |
| Làm nhanh · từng sản phẩm | Tên, giá, Đọc lại, Xem, gỡ, thêm ảnh, chọn/thứ tự ảnh, ghi chú, mở mô tả đọc được | Đã quan sát một sản phẩm có ảnh được chọn và một sản phẩm báo chưa tải được ảnh. Chưa xem phản hồi khi đọc lại hoặc gỡ. |
| Làm nhanh · cấu hình | Có người review/POV, thư viện nhân vật, bối cảnh chung, danh sách bối cảnh riêng, mẫu kịch bản, ngôn ngữ, vùng, giọng, số cảnh, tỷ lệ, số phiên bản, không nhắc giá, tùy chỉnh thêm | Quan sát các điều khiển. Với Nexus, cần xác minh độ ưu tiên giữa cấu hình chung và ghi đè theo từng video. |
| Làm nhanh · hàng đợi | Tạo lô, tiến độ theo video và cảnh, Mở, Xóa | Đã mở video hoàn tất vào Studio con và trở về đúng lô. Chưa thử tạo lô, hủy giữa chừng hoặc chạy lại sau lỗi. |
| Chi tiết · điều hướng | Về Làm nhanh khi mở từ lô, dự án mới, làm mới trang, chọn và lưu mẫu, chọn Muse, kiểm tra, xem Muse | Đã quay về đúng danh sách. Chưa ấn làm mới, lưu mẫu hay kiểm tra tài khoản. |
| Chi tiết · tư liệu | Chọn/tạo nhân vật, thư viện, nhân vật thứ hai, bối cảnh và năm ô ảnh sản phẩm | Đã thấy trạng thái có ảnh. Quy tắc ghi đè, khôi phục và xử lý ảnh thiếu còn cần mẫu thử. |
| Chi tiết · sáng tạo | Mẫu kịch bản, lộ mặt/POV, động vật biết nói, phong cách hình, thần thái, ý tưởng, phong cách chung | Đã thấy cấu hình chung cùng các mô tả riêng từng cảnh. Chưa vét hết lựa chọn trong từng menu. |
| Chi tiết · thoại và kỹ thuật | Có/không thoại, ngôn ngữ, vùng, giọng, nhóm nâng cao, số cảnh, tỷ lệ | Đã thấy nhóm nâng cao hiển thị tốc độ, hook và phong cách lời. Chưa vét danh sách đầy đủ theo từng vùng/ngôn ngữ hay nghe giọng. |
| Chi tiết · điều phối | Tự động tạo, lập kịch bản, tạo toàn bộ ảnh, tạo toàn bộ video, ghép phim | Đã thấy mỗi bước có trạng thái hoặc số hoàn tất. Đường tự chạy từ đầu, dừng và tiếp tục chưa thử. |
| Chi tiết · thẻ cảnh | Tiêu đề, thời lượng, ảnh, trình phát video, mô tả hình, ý chính thoại, có sản phẩm, tắt tiếng khi ghép, tạo lại ảnh, tải lên/tải xuống và ẩn ảnh | Đã thấy ảnh/clip và tiến độ riêng. Chưa thử các nhánh tạo lại, thay tệp hoặc tải xuống. |
| Sao chép ý tưởng · đầu vào | Tải video mẫu, nhập link hoặc nhập tay, chọn giống mẫu/lộ mặt/POV, thư viện và ảnh nhân vật | Đã thấy giới hạn ghi trên màn là video mẫu 40 MB, tối đa 10 sản phẩm. Chưa thử phản hồi quá giới hạn. |
| Sao chép ý tưởng · bối cảnh và phân tích | Thêm ảnh bối cảnh, thêm mô tả bối cảnh, chọn thư viện, Phân tích video và viết kịch bản | Đã thấy nút phân tích tắt khi đầu vào trống. Màn hình mô tả mỗi sản phẩm × mỗi bối cảnh có một video. Tích số và cách giới hạn toàn lô chưa chạy. |
| Ghép · xử lý | Tự cắt khoảng lặng từng cảnh, phụ đề theo thoại, cỡ nhỏ/vừa/lớn, vị trí trên/giữa/dưới, kiểu TikTok/cổ điển/nền đen, trắng/vàng | Đã thấy thành phẩm phát và chữ được chèn sẵn. Chưa đo chính xác mốc cắt, vị trí hoặc hành vi thay đổi độ dài khi dựng lại. |
| Ghép · bố cục ảnh bìa | Poster sản phẩm/người mẫu/đơn giản, hook, AI viết, nhãn phụ, Tạo ảnh bìa | Đã mở danh sách bố cục và thấy năm lựa chọn gồm tự chọn, nổi bật, đối lập, trước–sau và nhân quả. Chưa tạo ảnh. |
| Ghép · đầu ra | Logo/vị trí, chữ kết, tốc độ 1×/1,15×/1,25×, nhạc nền, ghép lại, tự lưu, phát/tải video | Đã thấy preview MP4 của dự án có sẵn. Chưa bấm ghép lại, tạo caption hoặc tải video trong lượt này. |
| Muse · bảng tài khoản | Giới hạn tổng, giới hạn mỗi tài khoản, bật nhận việc, kiểm tra/xem, proxy, lưu/kiểm tra, thêm hồ sơ | Đã mở bảng. Chưa thay thiết lập hoặc giả lập hết lượt. Hướng dẫn nói chuyển việc khi hết lượt. |
| Video đã làm / cài đặt | Đổi/mở thư mục, tự lưu mỗi dự án một thư mục, lưu thêm clip từng cảnh, tắt tăng tốc đồ họa, xóa lịch sử | Đã mở bảng, đọc các tùy chọn. Chưa đổi cài đặt hoặc xóa dữ liệu. Không thấy kho link trong các màn đã mở. |
| Thống kê | Hôm nay, 7 ngày, tổng video, tổng thời lượng, đồ thị 14 ngày, số việc theo tài khoản, thời gian trung bình | Đã mở bảng. Màn hình cho biết số liệu đến từ lịch sử video. Chưa đối chiếu tay từng bản ghi với số tổng. |

## Quy ước dựng lại trong Nexus

| Ưu tiên | Mô hình Nexus và ca nghiệm thu |
| --- | --- |
| Mở đúng video từ lô | Dùng khóa dự án, sản phẩm, biến thể và danh sách cảnh đã chốt. Mở video B, quay lại lô A, kiểm tra vị trí và bộ lọc còn nguyên. |
| Sao chép ý tưởng nhiều bối cảnh | Dùng khóa sản phẩm × bối cảnh, bối cảnh rỗng nhận mặc định theo mẫu. Kiểm tra ma trận 2 × 2, thử lại một cặp, kết quả muộn của cặp khác không bị thay thế. |
| Ghép phim và lưu tự động | Tách phát hiện khoảng lặng nguồn, lắp timeline, xem trước, viết MP4 và ghi lịch sử. Khi đầu ra đã tồn tại, kiểm tra định danh trước khi thử lại. Dùng fixture có khoảng lặng đầu/cuối, phụ đề và hai tỷ lệ khung hình. |
| Ảnh bìa | Lưu kiểu bố cục, hook, nhãn phụ và nguồn ảnh bằng ID media Nexus. Kiểm tra preview/PNG bằng ảnh do người dùng cung cấp hoặc ảnh mẫu Nexus. |
| Tài khoản và lịch sử | Tách phiên Muse khỏi dự án và ghi nhận số việc đã xác nhận. Kho link cục bộ/Drive là khả năng riêng của Nexus trong phạm vi bằng chứng hiện có. |

Thứ tự kiểm thử mỗi vòng gồm kiểm tra kiểu, bộ test, build, thao tác giao diện và nghiệm thu đầu-cuối với dữ liệu mẫu. Các menu động, nhánh khi lỗi, chính sách hạn mức và định dạng tệp đầu ra cần được điền bằng bằng chứng mới trước khi kết luận đạt đủ tính năng.

## Điểm nối của module Video trong Nexus

| Khả năng | Chủ sở hữu và giao diện đang dùng | Dữ liệu giữ ổn định khi mở rộng |
| --- | --- | --- |
| Studio và dự án | `ProductionWorkspace` điều hướng. `AppContext` và `projectState` quản lý trạng thái, lưu dự án và định tuyến phản hồi. | Mã dự án, chế độ, mã sản phẩm/biến thể/cảnh. Trạng thái chạy thuộc dự án phát lệnh. |
| Đọc sản phẩm | `ShopScraperModule` qua các thao tác đọc và dừng hiện có của preload. | Link nguồn, tên, mô tả, ảnh và lỗi của từng link. Kết quả đọc độc lập với bước tạo media. |
| AI và AI Agent | `AiHubModule` qua `ai.generateScript`; `MuseAgentModule` phục vụ phiên agent. Lệnh AI đi qua xem trước trước khi áp vào dự án. | Mã yêu cầu, mã dự án, loại lệnh và dữ liệu có thể kiểm tra. Thay nhà cung cấp ở module sở hữu thao tác AI. |
| Muse và tạo media | `MuseLaneModule` nhận `BatchJobInput` qua `museEnqueueBatch`, main cấp mã lần chạy và phát sự kiện trạng thái/clip. | UI cấp mã tác vụ, metadata và tham chiếu; main điều phối tài khoản, dịch vụ và lần chạy. Mỗi cặp sản phẩm × bối cảnh có mã vị trí riêng. |
| Kho media | `MediaStore` qua `media.save` và `media.resolve`. | Ảnh bối cảnh lưu bằng mã media. Hàng đợi nhận mã tham chiếu; dự án và tác vụ giữ bối cảnh để thử lại. |
| Giọng và phụ đề | `TtsModule`, bộ chọn giọng và cấu hình phụ đề của dự án. | Provider, voice ID, ngôn ngữ, người nói và thời điểm thoại. |
| Kết xuất | `Step4MergeExportTab`, pipeline FFmpeg và `FfmpegModule`. | Đầu vào theo mã clip. Bản ghi xuất lưu mã dự án, mã tác vụ Sao chép ý tưởng hoặc lô/biến thể của Làm nhanh, cùng MP4 và tệp phụ nếu có. |
| Kho link, lịch sử, đăng bài | Kho cục bộ/`GoogleDriveModule`, `ArchiveStatsTab` và `AutoPublishModule`. | Kho link nhận trạng thái dựa trên kết quả đã lưu. Công bố là thao tác riêng, sử dụng video và thông tin đầu ra. |

Vòng triển khai hiện tại nối cấu hình bối cảnh bằng ảnh hoặc chữ, lập việc độc lập cho từng cặp, thử lại một cặp với bối cảnh đã dùng và mở đúng clip đã nhận để ghép/xuất riêng. Bước tự xuất sau ghép và nghiệm thu bốn video từ Muse thật vẫn còn mở.
