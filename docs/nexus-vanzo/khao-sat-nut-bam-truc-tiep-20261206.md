# Khảo sát trực tiếp nút bấm và quy trình dựng video

## Đối chiếu ngày 07/12/2026

- Với ca Dự án 2 có cảnh lỗi nút **Gửi**, Graphify và mã Nexus dẫn tới `findMuseComposerSendButton`. Trước bản sửa, bước tìm ô soạn đã duyệt Shadow DOM nhưng bước tìm Gửi chỉ leo theo cây DOM thông thường. Ca kiểm thử mới tái hiện một nút Gửi nằm ngoài nhánh chứa ô soạn, đồng thời xác nhận Nexus không tự chọn khi có hai nút Gửi phù hợp. Chưa đọc được cấu trúc nút trên phiên Muse đã đăng nhập của Anh, nên đây là lỗi đã tái hiện ở cấu trúc thử.
- Kiểm kê LeanREA xác nhận giao diện MINA nối với cầu PyWebView qua `create_tasks_mapped`, `start_queue`, `retry_task` và `merge_task_videos`. Vanzo có preload Muse riêng và màn tiến độ từng cảnh đã quan sát. Tên hàm Vanzo bị làm rối, nên chưa xác nhận được cách Vanzo hoặc MINA chọn nút Gửi Muse nội bộ.
- Nexus ghi **Đã gửi · chờ kết quả** ở mốc 25% và **Chờ đối soát** nếu hết thời gian chờ. Các trạng thái này khác với trường hợp chưa chọn được nút Gửi.

- Với ca báo màn **Muse trực tiếp** trống, bản Nexus mới mở Muse trong cửa sổ riêng, vẫn dùng hồ sơ của từng tài khoản. Đã kiểm tra trên hồ sơ thử: trang Meta tải được, ô email hoặc số điện thoại có hiển thị, kiểm tra tài khoản trả về **Cần đăng nhập**, mở cửa sổ không tạo thêm khung trống trong Nexus và đóng phiên trả về thành công. Chưa kiểm thử đăng nhập trên hồ sơ của người dùng hoặc tạo video thật trong ca này.

- Đã đo lại phiên Muse nền trên Electron/Windows. Trước bản sửa, trang báo khung hiển thị 0×0. Sau bản sửa, cùng đường mở phiên nền báo 1180×780 và vẫn ở trạng thái ẩn. Trong trang thử có giao diện co giãn, cả ô soạn và nút Gửi đều có vùng hiển thị. Khi mở phiên để thao tác, Nexus bỏ kích thước mô phỏng và dùng kích thước panel thực.
- Cách thử gọi mô phỏng kích thước sớm làm Electron thoát và đã được thay bằng lệnh sau khi trang tải xong. Ca trang thử chỉ xác minh bố cục nền. Việc điền và gửi prompt bằng tài khoản Muse thật vẫn cần được xác minh.

- Quan sát trực tiếp màn **Làm nhanh** trên Vanzo. Vanzo đặt nút tạo ngay dưới danh sách sản phẩm và nhóm tiến độ theo từng video, có tỷ lệ hoàn thành, nút mở và trạng thái từng cảnh.
- Đọc danh mục gói `app.asar` theo LeanREA. Gói Vanzo có `build/main.js`, `preload-muse.js` và renderer riêng. Graphify xác định ở Nexus đường đi qua `queueMuseScenes`, `MuseLaneModule` và `StudioAutoRun`. Đồ thị Vanzo chỉ cho thấy các hàm có tên đã bị làm rối quanh preload, nên chưa đủ để xác định điều kiện Muse xác nhận gửi.
- Nexus dùng cùng thứ tự thao tác trên màn **Làm nhanh**. Đã thêm nút **Mở phiên Muse** ngay tại video cần xử lý. Các tác vụ đã bắt đầu gửi nhưng hết thời gian chờ kết quả chuyển sang đối soát. Lỗi cần thao tác với ô soạn hoặc đăng nhập dừng để người dùng kiểm tra phiên.
- **Sao chép ý tưởng** chỉ đếm cặp sản phẩm và bối cảnh chưa có dự án con. Đã nhập kịch bản sai định dạng trong hồ sơ thử trên Nexus và thấy lỗi ngay cạnh nút tạo, chỉ rõ sản phẩm và mẫu cần nhập.
- Bản sửa hàng đợi có ca mô phỏng cho ảnh và video. Lượt này chưa xác nhận Muse tạo ra clip thật. Mốc xuất MP4 đã xác minh dùng clip nạp tay.

## Kiểm thử cuối trên Nexus

| Luồng | Thao tác trực tiếp | Kết quả |
| --- | --- | --- |
| Làm nhanh | Dự án 2, chọn một sản phẩm, mở xác nhận dựng với 6 cảnh rồi đổi sang 7 cảnh. | Nút dùng lại hiện khi đủ 6 cảnh và ẩn khi chỉ còn phương án tạo lại. Đã trả cấu hình về 6 cảnh. Kiểm thử mô phỏng xác nhận hàng đợi dùng bối cảnh riêng của sản phẩm nếu có. |
| Chi tiết | Tạo cảnh thử, nạp clip tổng hợp có âm thanh, ghép và xuất MP4, sau đó lấy khung cuối. | MP4 giải mã được, 1080×1920, H.264, AAC 48 kHz, 2 giây. Khung cuối vào trạng thái **Chờ duyệt**. |
| Sao chép ý tưởng | Thêm bối cảnh chữ, nhập hai dòng ghi chú, đưa bản nháp vào Studio, bấm đưa bản nháp lần nữa rồi giữ cảnh hiện có. | Bối cảnh tăng lên 1/10. Hai cảnh được tạo. Xác nhận thay cảnh hiện ngay trong Studio và có thể hủy. |

Lượt này chưa nghiệm thu tạo ảnh và video bằng tài khoản Muse thật. Các vấn đề còn mở gồm ô soạn nền, tác vụ đã gửi nhưng không trả kết quả và số lượng khi tạo lại cặp sản phẩm–bối cảnh của Sao chép ý tưởng. Những kết quả phát hiện qua mã và mô phỏng được ghi riêng với các ca đã bấm trên ứng dụng.

## Đối chiếu bố cục sau cập nhật

| Phạm vi | Đã đưa vào Nexus | Kiểm tra trên Nexus |
| --- | --- | --- |
| Làm nhanh | Cột thiết lập cuộn riêng, khối dựng video và bốn bước thao tác cố định bên trái. Nguồn, sản phẩm và tiến độ nằm bên phải. | Dự án 2 hiện nhân vật Minh Anh. Đã cuộn thiết lập, chọn một sản phẩm và mở xác nhận dùng lại sáu cảnh. Đã đóng xác nhận trước khi gửi Muse. |
| Chi tiết | Phong cách chung phía trên, hai ô ảnh và video trong mỗi thẻ cảnh, ô **Thêm cảnh** nối tiếp dãy thẻ. | Trong hồ sơ riêng, bấm ô **Thêm cảnh** và thấy số cảnh tăng từ một lên hai, mỗi cảnh có hai ô xem. |
| Công cụ Nexus | Giữ nhập TXT, gán ảnh theo lô, chỉ xếp hàng, clip trực tiếp và tự ghép, lưu video trong **Công cụ Nexus**. Giữ ghép phim và ngăn AI trong Studio. | Đã mở nhóm công cụ, kiểm tra lại nút nhập TXT và **Chỉ xếp hàng** trên Dự án 2. |

Sao chép ý tưởng, các màn quản lý và dựng đến MP4 trên Muse vẫn cần nghiệm thu riêng. Lỗi không tìm thấy ô soạn Muse ở lượt dựng trước còn mở.

Ngày 06/12/2026. Nexus được mở bằng hồ sơ thử riêng. Vanzo đang chạy, nhưng cửa sổ duy nhất Windows liệt kê là **VANZO MUSE PRO - Muse**. Cây điều khiển của cửa sổ là trang đăng nhập Muse. Mở ứng dụng từ tệp thực thi và thử mở với hồ sơ riêng đều quay về phiên đang chạy. Các mục trong cột Vanzo dưới đây lấy từ [kiểm kê giao diện](vanzo-1.4.29-kiem-ke-moi-20261204.md) và [phiên thử ba chế độ](thu-ba-che-do-20261205.md).

| Màn | Nexus quan sát trên ứng dụng | Vanzo đã quan sát ở phiên trước | Việc cần kiểm tra trên Vanzo |
| --- | --- | --- | --- |
| Thanh trên và dự án mới | Mới, Công cụ, Trợ giúp nhanh & Quy trình, Báo lỗi & Nhật ký, Thống kê, Video đã làm, Proxy & Key. Đã mở Mới và vào cả Làm nhanh lẫn Sao chép ý tưởng. | Mới, Trợ giúp, Báo lỗi, Thống kê, Video đã làm, Tài khoản Muse. | Vị trí từng lối vào, trạng thái tab và thao tác khi đóng tab. |
| Làm nhanh · nguồn | Đăng nhập Shopee, Đăng nhập TikTok, Mở trang sàn, Đọc link, Nhập tay 1 sản phẩm, Xóa tất cả. Nút tạo lô tắt ở trạng thái 0 sản phẩm. | Có các nút theo sàn, đọc link, nhập tay. Thẻ có Đọc lại, Xem, xóa, sửa thông tin, chọn và xếp ảnh. | Thử cùng một dữ liệu nhập tay, so lỗi nhập thiếu và thứ tự ảnh. |
| Làm nhanh · tùy chọn | Có người review/POV chỉ tay, chọn nhiều nhân vật, bối cảnh chung, bối cảnh theo video, 10 mẫu kịch bản, 6 phong cách, 3 biểu cảm. Thời lượng theo số cảnh hoặc khoảng 20/30/60 giây, 9:16/16:9, 1–3 biến thể. Có thoại/không thoại, chọn Muse, ngôn ngữ, vùng, bộ đọc và giọng. | Có người review/POV, thư viện, bối cảnh chung và danh sách bối cảnh, mẫu, ngôn ngữ/vùng/giọng, số cảnh, tỷ lệ, số phiên bản, không nhắc giá. | Ghi đầy đủ giá trị của từng danh sách và giới hạn nhập. |
| Làm nhanh · nâng cao | Đã mở Tùy chỉnh thêm. Có chọn/lưu mẫu, Tự nhiên/Lồng tiếng, Chậm rãi/Vừa/Nhanh, 6 kiểu hook, phụ đề TikTok, cảnh kết bằng chữ và logo. | Đã thấy mẫu, phong cách, biểu cảm, cách nói, tốc độ, hook, phụ đề TikTok, cảnh kết và logo. | Thay từng lựa chọn và xem nó truyền sang dự án con như thế nào. |
| Chi tiết · thiết lập | Thêm nhân vật, sắp xếp/gỡ vai, thư viện, bối cảnh AI, tối đa 5 ảnh sản phẩm, mẫu, đọc link. Lộ mặt, POV và động vật biết nói. Lập kịch bản, rà kịch bản & thoại, nghe thử giọng. | Có nhóm tham chiếu và tuỳ chọn gần tương ứng. Đã thử hai nhân vật, ba ảnh cốc, Điện ảnh và giọng riêng theo vai. | Đổi vùng/giọng độc lập, đổi mẫu sau khi đã nhập ý tưởng và xem giá trị nào được giữ. |
| Chi tiết · cảnh | Tạo cảnh thủ công, thêm cảnh, xếp thứ tự, chọn vai, thêm lượt thoại, nghe thoại, Có sản phẩm, Tắt tiếng khi ghép, Tạo lại ảnh, Nạp ảnh, Duyệt, Tạo video, Xem, Nạp clip. | Có ảnh, trình phát clip, mô tả hình, ý chính thoại, cờ có sản phẩm, tắt tiếng, tải lên/tải xuống và ẩn ảnh. Đã thử lại một clip lỗi. | Kiểm tra cách duyệt hoặc thay ảnh, tải từng clip và phản hồi khi bấm lại nút trong lúc chạy. |
| Sao chép ý tưởng | Đã mở màn trống. Nạp video mẫu tối đa 40 MB, Dò điểm cắt, Chép lời thoại trên máy với tự nhận/Việt/Anh, Đưa bản nháp vào Studio, Thêm sản phẩm vào lô, bối cảnh chữ/ảnh tối đa 10, và Tạo 0 video khi chưa có sản phẩm. | Nạp video mẫu tối đa 40 MB, nhập link/nhập tay, giống mẫu/lộ mặt/POV, bối cảnh chữ/ảnh/thư viện, phân tích video và viết kịch bản. | So sánh cùng video mẫu: transcript, điểm cắt, cặp sản phẩm × bối cảnh và bước duyệt trước khi tạo. |
| Ghép & Xuất | Có kiểm tra đầu vào, nguồn thoại, phụ đề/cỡ/vị trí/màu, tốc độ, chuẩn âm thanh, cắt lặng, LUT, chữ kết, logo, nhạc nền, tệp giọng, bìa, caption, lưu theo thư mục con và lưu clip gốc. Đã xuất từ clip nạp tay. | Có preview/tải MP4, cắt lặng, phụ đề, chữ kết, logo, tốc độ, nhạc và tạo bìa theo bố cục. Đã thực hiện ghép khi thiếu cảnh. | So sánh cùng danh sách clip, thứ tự, dấu hiệu bản xem trước cũ và chất lượng bìa. |
| Tài khoản Muse | Đã mở bảng. Giới hạn tổng, tìm hồ sơ, rà tài khoản tạm dừng, thêm tài khoản, giới hạn từng tài khoản, Nhận việc, Kiểm tra, Báo hết lượt, Mở phiên, Lưu Proxy. | Có giới hạn tổng/từng tài khoản, bật nhận việc, kiểm tra/xem, proxy và thêm hồ sơ. Phiên hiện tại đang ở đăng nhập Muse. | Thử chỉ đọc trạng thái hàng đợi và thông báo khi tài khoản hết phiên. |
| Video đã làm và thống kê | Thanh Công cụ có lối vào Video đã làm, Thống kê và Cài đặt. Bản Nexus đang thử đã xuất MP4 thật vào thư mục dự án. | Có đổi/mở thư mục, tự lưu theo dự án, lưu riêng clip, tắt tăng tốc đồ họa, xóa lịch sử và thống kê theo thời gian/tài khoản. | Mở cùng một thành phẩm rồi kiểm tra phát, mở thư mục, thống kê và sự khác nhau giữa lịch sử và tệp vật lý. |

## Trình tự dựng cần đối chiếu

1. **Làm nhanh.** Nhập nguồn → xác nhận sản phẩm và ảnh → chọn thiết lập chung và biến thể → chạy lô → mở dự án con → ghép và xác nhận MP4. Phiên này đã khảo sát đầu vào và tùy chọn Nexus. Lượt tạo trên dịch vụ vẫn còn mở.
2. **Chi tiết.** Nạp ảnh tham chiếu vai và sản phẩm → lập hoặc nhập cảnh → duyệt ảnh → tạo clip → kiểm tra thoại, thứ tự và phụ đề → xuất. Ca cục bộ Nexus bắt đầu từ clip nạp tay. Vanzo từng xuất clip Muse và ghép nhiều cảnh trong phiên trước.
3. **Sao chép ý tưởng.** Nạp video mẫu → kiểm tra phân tích/chép lời → thêm sản phẩm và bối cảnh → duyệt kịch bản → tạo các đầu ra → ghép. Phiên này xác nhận màn đầu vào Nexus. Ca chạy đối chứng đầy đủ vẫn còn mở.

## Phiên Vanzo sau khi khởi động lại

- Mở lại được Studio. Đã bấm dự án mới và đọc ba thẻ chế độ. Làm nhanh ghi tối đa 10 link. Màn sản phẩm hiển thị Đọc lại 1 link lỗi, trạng thái chưa đọc xong sau khi tải lại, nút Đọc lại và Xem, ghi chú và tối đa năm ảnh gửi Muse.
- Đã vào Sao chép ý tưởng trống, xác nhận video tối đa 40 MB, tối đa 10 sản phẩm, các chế độ Giống video mẫu/Lộ mặt/POV và công cụ ảnh nhân vật dùng chung.
- Đã mở Video đã làm. Vanzo ghi rõ lưu clip từng cảnh **khi tạo xong**. Tùy chọn Nexus hiện lưu clip ở bước xuất bản ghép. Hai thời điểm lưu vẫn khác nhau.
- Đã mở dự án đủ 3/3 cảnh và bấm Ghép phim. Màn hiển thị tự cắt phần lặng, bật/tắt phụ đề, ba cỡ, ba vị trí, tự lưu sau ghép, poster sản phẩm/người mẫu/đơn giản, hook, bố cục, nhãn phụ, Tạo ảnh bìa, trình phát và Tải video.
- Đã tạo một dự án Chi tiết mới và bấm tự viết cảnh thủ công. Vanzo sinh một thẻ cảnh trống và đưa Tạo ảnh lên bước tiếp theo. Chưa xác nhận đóng tab Vanzo có giữ dữ liệu dự án để mở lại, nên các tab cũ vẫn còn.
- Craft Anything kiểm kê và giải nén ASAR vào thư mục tạm. REA đối chiếu định dạng và mã SHA-256 của gói. LeanREA kiểm tra manifest 1.4.29 và điểm vào. Vòng nghiệm thu dùng điều khiển đã quan sát làm căn cứ cho Nexus.
- Nexus đã thêm chỉ báo bản ghép cũ. Bản thử xuất thành công, rồi đổi tốc độ lên 1,15× và thấy chỉ báo xuất hiện cạnh đường dẫn bản đã lưu.

## Lượt kiểm tra tùy chọn và quản lý AI

- **Vanzo Làm nhanh:** chuyển Có người review → POV → Có người review. Ở POV, bộ chọn nhân vật lộ mặt ẩn đi. Các điều khiển bối cảnh chung và danh sách bối cảnh theo video vẫn hiện.
- **Vanzo Chi tiết:** chuyển Không thoại → Có thoại. Nhóm ngôn ngữ, vùng và giọng chỉ hiện ở Có thoại. Đã bật Tắt tiếng khi ghép trên Cảnh 1 và thấy trạng thái giữ khi đổi tab.
- **AI Agent Nexus:** mở Chat Trưởng phòng, Cài đặt nhà cung cấp chữ và Tiến độ ở hồ sơ thử. Cài đặt có chọn hồ sơ Muse agent, Kiểm tra phiên, ưu tiên tự động/Muse/OpenAI và cấu hình OpenAI dự phòng. Tiến độ có bộ lọc dự án, nhóm trạng thái việc, bảng trực 10 agent và mục Chức năng chưa nối được. Hồ sơ thử chưa có tài khoản agent đã xác minh.
- **Tài khoản Muse Nexus:** mở bảng và quan sát giới hạn tổng, giới hạn từng tài khoản, Nhận việc, Kiểm tra, Báo hết lượt, Mở phiên, proxy, tìm hồ sơ và rà tài khoản tạm dừng. Phân biệt bảng này với nhà cung cấp việc chữ trong AI Agent.
- **Khoảng cách đã cập nhật trong Làm nhanh:** nút Đọc lại N link lỗi dùng luồng thử lại theo từng URL, bỏ lượt trùng và giữ nguyên các link đã đọc thành công. TypeScript, build và 168 bài kiểm thử đều đạt. Chưa gửi link thật trong lượt kiểm tra này.
- **Khoảng cách đã cập nhật trong Sao chép ý tưởng:** ô nhập nhiều link Shopee/TikTok Shop gọi bộ đọc hiện có, lọc link trùng và tạo thẻ sản phẩm để đọc lại riêng khi lỗi. Mỗi lượt tối đa 10 link mới. Đã thao tác trực tiếp với nội dung không chứa link và lô 11 link mẫu, xác nhận cả hai thông báo. Chức năng nhập tay và đọc từng sản phẩm vẫn có trên cùng màn. Chưa xác minh kết quả đọc thành công từ sàn thật trong lượt này.

## Ca dựng đối chứng từ cùng ba clip cảnh

- **Vanzo trước:** mở Dự án 5 có 3/3 clip. Ghi nhận cắt lặng tắt, tốc độ 1×, phụ đề TikTok màu trắng, cỡ lớn và vị trí trên. Bấm Ghép lại, quan sát tiến độ phân tích cảnh 3/3 và xác nhận Vanzo tự lưu `Video-20261206-1736.mp4`. Bấm tải clip riêng trên ba thẻ cảnh, nhận ba MP4 gốc, mỗi clip 10 giây, H.264 704 × 1248 ở 24 fps và AAC mono 24 kHz.
- **Nexus sau:** tạo Dự án 3 ở chế độ Chi tiết, tạo ba cảnh thủ công, nạp đúng ba MP4 theo thứ tự, đặt tắt cắt lặng, 1×, phụ đề TikTok trắng cỡ lớn ở trên và giữ tiếng gốc. Ghép & Xuất tạo `nexus-9x16-1796553550591-c786ecc9.mp4`.
- Cả hai đầu ra dài 30 giây, H.264 30 fps, AAC stereo và giải mã hết tệp. Vanzo xuất 720 × 1280, AAC 44,1 kHz và dung lượng 4.768.237 byte. Nexus xuất 1080 × 1920, AAC 48 kHz và dung lượng 18.204.592 byte.
- Mẫu hình ảnh ở giây 5, 15 và 25 có SSIM tổng lần lượt 0,989, 0,987 và 0,981 sau khi chuẩn hóa về 360 × 640. Kết quả hỗ trợ xác nhận thứ tự hình ảnh ở ba vị trí lấy mẫu. Ca này chưa đo vị trí, cỡ hoặc nội dung phụ đề vì không nhập thoại theo cảnh. Ca cũng không gửi lượt tạo Muse mới.

## Cập nhật từ ca đối chứng

- Nexus bổ sung mức xuất MP4 Gọn nhẹ 720p. Bản dọc đối chứng dùng H.264 720 × 1280 ở 30 fps và AAC stereo 44,1 kHz. Cùng ba clip cho đầu ra 30 giây, 4.863.749 byte, so với 4.768.237 byte ở Vanzo trong ca này. FFmpeg giải mã hết cả hai tệp. Cấu hình Full HD vẫn có trong danh sách.
- Thẻ cảnh Nexus có Tải ảnh và Tải clip cho media đã lưu. Đã thử hộp lưu tệp trên Windows với một PNG và một MP4, rồi so SHA-256 với hai tệp nạp gốc.

## Ca kiểm thử nhân vật và thiết lập bên trái Nexus

- Trong Dự án 4 của hồ sơ thử, tạo Chấm và Nét từ hai tệp tham chiếu riêng. Chấm dùng Nữ Hà Nội (Chuẩn), Nét dùng Nam Hà Nội (Tâm sự). Đã mở lại dự án, thấy hai nhân vật và một ảnh tham chiếu trong mỗi hồ sơ. Đã thêm cả hai vào Cảnh 1.
- Đã đổi bối cảnh sang Phòng Khách Ấm Cúng, mẫu Làm phim, phong cách Điện ảnh và biểu cảm Chuyên gia, điềm tĩnh. Đã đổi qua lại Lộ mặt và POV, Anh và Việt, chọn vùng Sài Gòn, bộ đọc Windows, Muse Tài khoản 1, 16:9, bốn cảnh và các tùy chọn nâng cao chậm rãi, hook câu hỏi, CTA ở dưới, lồng tiếng.
- Sau khi trở lại dự án, xác nhận dàn nhân vật, bối cảnh, mẫu, phong cách, biểu cảm, ngôn ngữ, vùng, bộ đọc, tài khoản, giọng và tỷ lệ vẫn hiển thị đúng. Khi chọn Không thoại, Nexus nay ẩn nhóm giọng và vẫn hiện tài khoản Muse, số cảnh và tỷ lệ. Bật Có thoại phục hồi lựa chọn giọng trước đó.
- Nút Nghe thử giọng với bộ đọc Windows trả đoạn âm thanh 6,69 giây và trình phát đọc được dữ liệu. Ca này chưa nghiệm thu chất giọng vùng miền hoặc video tạo từ hai ảnh nhân vật qua Muse.
