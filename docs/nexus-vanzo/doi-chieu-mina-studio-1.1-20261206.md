# Đối chiếu MINA STUDIO 1.1 và Nexus Video AI Pro

Ngày 06/12/2026. Bộ cài khảo sát là `MINA_STUDIO_Setup.rar` trong workspace Nexus, chứa `MINA_STUDIO_Setup.exe` 262.193.105 byte. Metadata Windows ghi sản phẩm MINA STUDIO 1.1, hãng HOÀNG AI. SHA-256 của EXE là `4CB53755B58AA36CD37631BA067CC55F9FB6FB5347C32FD2697146AE1468A560`. Windows báo bộ cài chưa ký Authenticode.

Em đã giải nén RAR, cài vào thư mục tạm ở phạm vi người dùng và mở MINA. **Quan sát trực tiếp:** ứng dụng phản hồi và hiện màn kích hoạt theo mã máy, ô nhập key và nút kích hoạt. Chưa có key để kiểm thử các màn nghiệp vụ. Các tính năng MINA bên dưới lấy từ tệp giao diện và nội dung hướng dẫn đóng gói. Hành vi thực thi, điều kiện dịch vụ và chất lượng đầu ra của chúng vẫn cần kiểm thử. Phía Nexus dựa vào mã hiện tại và các ca chạy đã có đầu ra.

## Bảng phân tích

| Hạng mục | MINA STUDIO 1.1 · Bằng chứng từ gói cài | Nexus · Hiện trạng | Điểm cần kiểm tra hoặc bổ sung |
| --- | --- | --- | --- |
| Điểm bắt đầu sản xuất | Nhập prompt để tạo ảnh/video, chọn chạy ngay hoặc chỉ thêm vào hàng đợi. | Làm nhanh từ sản phẩm, Chi tiết theo cảnh và Sao chép ý tưởng từ video mẫu. | Xác minh quy trình nhập prompt của MINA xử lý thế nào khi người dùng đã có sẵn kịch bản và nhiều cảnh. |
| Nhập prompt theo lô | Có nhập từng dòng, prompt nhiều dòng phân cách bằng một dòng chứa `===` và nhập tệp TXT. | Có nhập ý tưởng, kịch bản và tạo lô từ sản phẩm. Chưa thấy cùng một màn có đủ ba cách nhập prompt của MINA. | Thử cùng một tệp chứa prompt dài và tiếng Việt. Kiểm tra số job, thứ tự, việc bỏ dòng trống và chỉnh từng prompt trước khi chạy. |
| Ảnh tham chiếu | Hướng dẫn ghi dùng chung tối đa 6 ảnh hoặc ghép ảnh 1–1 với prompt theo thứ tự. | Có thư viện nhân vật, bối cảnh, ảnh sản phẩm và ảnh riêng từng cảnh. Đã thử hai vai và ba ảnh sản phẩm. | Điểm cần bổ sung nếu MINA chạy đúng mô tả là nhập một lượt prompt và ảnh, xem trước bảng ghép 1–1 trước khi đưa vào hàng đợi. |
| Tạo ảnh và video | Các nhãn tạo ảnh/video và tài khoản Muse AI, Google Flow, Dola AI có trong gói. | Đã triển khai điều phối Muse, tạo ảnh, duyệt ảnh, tạo clip và xử lý kết quả theo dự án. | Thử mỗi nhà cung cấp trên tài khoản được cấp. Kiểm tra một provider lỗi có ảnh hưởng hàng đợi của provider khác hay không. |
| Nối cảnh | Có hành động chuyển ảnh sang tạo video và lấy khung hình cuối làm ảnh tham chiếu. | Đã có đường từ ảnh đã duyệt sang video. Chưa xác minh đường bấm một lần để chuyển khung hình cuối của cảnh trước sang cảnh kế tiếp. | Ca nghiệm thu là ba cảnh liên tiếp, thay một clip rồi kiểm tra nguồn ảnh tham chiếu của cảnh sau. |
| Hàng đợi và kết quả | Có tìm prompt, tạo lại, chỉ thêm vào hàng đợi, chạy ngay và hướng dẫn chuyển việc khi tài khoản lỗi. | Có tiến độ theo sản phẩm/cảnh, tạm dừng, chạy tiếp, chạy lại nhiều việc lỗi và xử lý kết quả đến muộn. | So ca hai việc đồng thời, một việc lỗi và một việc hoàn tất. Ghi trạng thái, lịch sử thử lại và tệp của từng việc. |
| Ghép và xuất | Nội dung giao diện mô tả ghép video hoàn tất hoặc chọn nhiều clip theo thứ tự đánh số để tạo MP4. | Đã ghép thật ba clip, đổi thứ tự, xuất 720p/Full HD, tải riêng ảnh/clip và có phụ đề, giọng, nhạc, ảnh bìa. | Cần chạy ghép MINA từ cùng ba clip để đo thời lượng, độ phân giải, tiếng và xác nhận các tùy chọn hậu kỳ thực sự có. |
| Dự án và thư viện | Có dự án mặc định, thư mục dự án phim, thư viện ảnh/video và tìm theo prompt. | Có tab dự án, lịch sử MP4, xem theo cảnh và thư mục đầu ra. | Kiểm tra MINA giữ tập phim, prompt, ảnh và đầu ra qua lần khởi động lại. Đối chiếu tìm kiếm tư liệu theo prompt. |
| Tài khoản và mạng | Có màn quản lý tài khoản và proxy, lựa chọn hồ sơ, kiểm tra tài khoản và các mục mạng. | Có hồ sơ Muse, giới hạn đồng thời, proxy, mở phiên và hồ sơ riêng cho AI Agent. | Đối chiếu thao tác kiểm tra phiên và trạng thái công việc. Chưa thao tác đăng nhập hay thêm thông tin tài khoản vào MINA. |

## Bằng chứng kỹ thuật

- Bộ cài dùng Inno Setup 7.0.1-beta. Ứng dụng chính là gói PyInstaller dùng Python 3.13. Bộ cài có pywebview 6.2.1 và giao diện web đóng gói trong `_internal/ui/dist`. Màn kích hoạt chạy trên địa chỉ vòng lặp cục bộ. Nexus là ứng dụng Electron/React.
- Tệp tra cứu chính của MINA là `_internal/ui/dist/assets/index-BeJsIssQ.js`. Các nhóm nhãn định vị gồm **Nhập file TXT**, **Chỉ thêm vào hàng đợi**, **Khớp 1-1 từng prompt**, **Lấy khung hình cuối làm ảnh tham chiếu**, **Ghép clip** và **Thư viện Video & Ảnh**.
- Các ca đầu ra Nexus tham chiếu ở [biên bản thử trực tiếp và xuất MP4](khao-sat-nut-bam-truc-tiep-20261206.md).

## Kiểm tra chéo bằng các công cụ dịch ngược

| Công cụ hoặc phương pháp | Bằng chứng thu được | Phạm vi kết luận |
| --- | --- | --- |
| LeanREA | Đọc bảng mục lục của tệp thực thi. Gói ngoài có mục khởi chạy `main`, kho `PYZ.pyz` và runtime `python313.dll`. | Xác định kiểu đóng gói và lớp khởi chạy. |
| REA của Morluto | `inspect_artifact` nhận dạng PyInstaller, xác nhận SHA-256 của `MINA_STUDIO.exe` là `d72c37dc85aed17496057fda9d1a00efa8a2928834556fadc7c3c27a837f8bfc`. Bằng chứng `ev_9ea848f186379b25468942776476744736a78a9121d6a7090cb02cf53da752a8`. | Kiểm kê tệp chạy đã cài. Phạm vi REA đi vào các mục lồng trong gói, còn số mục LeanREA ở trên là bảng mục lục ngoài. |
| Craft Anything | Phân tích tĩnh thư mục giao diện, nhận dạng web bundle và ghi phạm vi đọc một phần. Bằng chứng `ev_e4ef922ff8e6c0b8328158b7aa4eb5c95d3ef9881004d209dd904c6eb68f377d`. | Xác định lớp giao diện web. Kết quả phân tích giao diện chưa lập được bản đồ đầy đủ giữa giao diện và Python. |
| Graphify và mã Nexus | Tra đồ thị và xác nhận lại bốn chỗ nối trong mã. [Chuẩn bị job Muse](../../src/renderer/modules/workflow/museSceneJobs.ts), [nhận clip vào dự án](../../src/shared/projectState.ts), [chọn clip theo thứ tự](../../src/renderer/modules/workflow/mergeClipSelection.ts), [dựng lệnh FFmpeg](../../src/shared/ffmpegPipeline.ts). | Nexus đã có cấu trúc để nối thêm cách nhập prompt và quản lý ảnh theo cảnh. Ca kiểm thử trước đã đi qua luồng ghép từ thẻ cảnh đến MP4. |
| Reverse Engineering Suite, phương pháp kiểm kê SpeedrunLab và Self-Learning Loop | Ghi nguồn cho từng nhận định và chuyển các chức năng MINA có nhãn trong gói thành ca nghiệm thu cụ thể. | Màn kích hoạt có bằng chứng trực tiếp. Nhập prompt, ghép ảnh, lấy khung hình cuối và điều phối nhà cung cấp vẫn chờ thử trong Studio. |

## Thứ tự nghiệm thu sau khi mở được Studio

1. **Nhập theo lô.** Chuẩn bị một tệp TXT gồm hai prompt dài có xuống dòng, ngăn cách bằng `===`. Chọn chỉ thêm vào hàng đợi và xác nhận đúng hai việc, giữ xuống dòng và thứ tự. Thử lại định dạng mỗi prompt một dòng.
2. **Gán ảnh đối chiếu.** Dùng ba ảnh dễ phân biệt cho ba prompt. Lần đầu chọn ảnh dùng chung, lần hai chọn khớp 1–1. Xác nhận ảnh được gán cho từng việc trước khi gửi tạo.
3. **Nối cảnh.** Chọn một clip có khung cuối dễ nhận biết, trích khung qua nút của MINA và kiểm tra ảnh đó được đưa vào đúng việc kế tiếp. Sau đó thử hành động chuyển ảnh thành video.
4. **Ghép và xử lý lỗi.** Dùng ba clip đã lưu để thử chọn thứ tự 2 → 1 → 3. Ở lượt chạy có tài khoản được cấp, đối chiếu một việc lỗi và một việc thành công. Đo MP4, ghi tệp gốc, phiên làm việc và cách phục hồi.
