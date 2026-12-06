# Đối chiếu MINA STUDIO 1.1 và Nexus Video AI Pro

Ngày 06/12/2026. Bộ cài khảo sát là `MINA_STUDIO_Setup.rar` trong workspace Nexus, chứa `MINA_STUDIO_Setup.exe` 262.193.105 byte. Metadata Windows ghi sản phẩm MINA STUDIO 1.1, hãng HOÀNG AI. SHA-256 của EXE là `4CB53755B58AA36CD37631BA067CC55F9FB6FB5347C32FD2697146AE1468A560`. Windows báo bộ cài chưa ký Authenticode.

Em đã giải nén RAR, cài vào thư mục tạm ở phạm vi người dùng và mở MINA. Lần mở đầu hiển thị màn kích hoạt. Lượt sau đã vào được Studio và thử trực tiếp các ca ở phần **Kết quả sau khi kích hoạt**. Các hành vi chưa có ca chạy vẫn dựa trên giao diện đóng gói hoặc mã nguồn Nexus.

## Bảng phân tích

| Hạng mục | MINA STUDIO 1.1 · Bằng chứng từ gói cài | Nexus · Hiện trạng | Điểm cần kiểm tra hoặc bổ sung |
| --- | --- | --- | --- |
| Điểm bắt đầu sản xuất | Nhập prompt để tạo ảnh/video, chọn chạy ngay hoặc chỉ thêm vào hàng đợi. | Làm nhanh từ sản phẩm, Chi tiết theo cảnh và Sao chép ý tưởng từ video mẫu. | Xác minh quy trình nhập prompt của MINA xử lý thế nào khi người dùng đã có sẵn kịch bản và nhiều cảnh. |
| Nhập prompt theo lô | Đã nhập TXT và tách hai prompt dài bằng `===`; đã thử nhập mỗi dòng một prompt. | Làm nhanh có mục lô prompt với chế độ từng dòng hoặc nhiều dòng. Ca dùng `===` được đếm là một việc. Mã hiện tại tách nhóm bằng dòng trống. | Khác biệt về định dạng dùng chung, nhập TXT trực tiếp và nút chỉ xếp hàng. |
| Ảnh tham chiếu | Đã thử hai ảnh đảo thứ tự chọn. MINA xếp lại theo tên, hai việc ở chế độ 1–1 có một ảnh mỗi việc. Việc ở chế độ dùng chung hiển thị hai ảnh tham chiếu. | Có thư viện nhân vật, bối cảnh, ảnh sản phẩm và ảnh riêng từng cảnh. Đã nạp và duyệt cùng hai ảnh bằng hai thẻ cảnh. | Nexus có đường gán thủ công từng cảnh. Chưa có điều khiển ghép ảnh 1–1 ngay trong mục nhập prompt theo lô. |
| Tạo ảnh và video | Các nhãn tạo ảnh/video và tài khoản Muse AI, Google Flow, Dola AI có trong gói. | Đã triển khai điều phối Muse, tạo ảnh, duyệt ảnh, tạo clip và xử lý kết quả theo dự án. | Thử mỗi nhà cung cấp trên tài khoản được cấp. Kiểm tra một provider lỗi có ảnh hưởng hàng đợi của provider khác hay không. |
| Nối cảnh | Có nhãn chuyển ảnh sang tạo video và lấy khung hình cuối trong gói UI. Thư viện thử chưa có đầu ra để bấm lấy khung. | Bản `9fb329c` đã có Khung cuối → Cảnh sau. Đã nạp MP4 vào Cảnh 1 và thấy ảnh JPEG 704 × 1248 hiển thị tại Cảnh 2. | Nexus thay ảnh đã duyệt của Cảnh 2 và đánh dấu ảnh mới đã duyệt ngay. Cần thử cùng tình huống trong MINA để đối chiếu hành vi thay ảnh. |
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

## Kết quả sau khi kích hoạt

- **MINA Studio.** Tạo dự án thử `Đối chiếu Nexus 06-12`, nhập TXT có hai đoạn hai dòng phân cách bằng `===`, rồi chọn ảnh theo thứ tự 2 → 1. MINA hiện ảnh theo tên 1 → 2. Bấm **Chỉ thêm vào hàng đợi**, nhận hai việc Muse 16:9 ở trạng thái **Chờ chạy**. Chi tiết giữ xuống dòng và hiển thị một ảnh tham chiếu. Danh sách hiển thị việc B trên việc A, vì vậy thứ tự hiển thị chưa chứng minh thứ tự thực thi.
- **MINA dùng ảnh chung.** Bật chế độ mỗi dòng một prompt và ảnh dùng chung, chọn tỷ lệ 1:1 rồi xếp thêm hai việc. Hai việc mới đều ghi 1:1 và tác vụ đang xem hiện hai ảnh tham chiếu. Tổng cộng có bốn việc chờ, chưa gửi yêu cầu tạo đến nhà cung cấp.
- **Nexus Chi tiết, bản `9fb329c`.** Tạo hai cảnh thủ công từ cùng hai đoạn trong TXT. Cả hai giữ xuống dòng. Nạp và duyệt cùng hai PNG cho hai cảnh. Đã chọn được 1:1. Cùng nhóm thiết lập có năm tỷ lệ như MINA: 9:16, 16:9, 1:1, 4:3 và 3:4. Khi nạp MP4 vào Cảnh 1 và bấm **Khung cuối → Cảnh sau**, ảnh đầu Cảnh 2 đổi thành JPEG 704 × 1248 được trích từ clip.
- **Nexus Làm nhanh.** Dán nguyên nội dung TXT vào chế độ Nhiều dòng / 1 prompt. Nút hiển thị **Tạo & chạy ngay (1 task)** vì mã tách theo dòng trống. Mục này hiện chỉ có chạy ngay, với Muse AI và Google Flow. Nhánh Google Flow mở cửa sổ Flow để gửi thủ công, theo mã hiện tại. Không bấm gửi tác vụ trong ca này.

Các khác biệt đã xác nhận tập trung ở khâu chuẩn bị lô. Chưa đủ hiện vật MINA để đo MP4 hoặc so chức năng lấy khung hình cuối trên hai app. Thư viện MINA của hồ sơ thử vẫn báo chưa có ảnh hay video hoàn thành.

## Kiểm tra lại Nexus bản bb33dc4

- Đã build và mở bản `bb33dc4` bằng hồ sơ thử mới. Trong ô tạo lô từ prompt, cùng nội dung mẫu đếm 1 tác vụ khi tách bằng `===` và 2 tác vụ khi tách bằng dòng trống. Ô này chưa có nhập tệp TXT, gán ảnh chung hoặc 1–1, và nút chỉ xếp hàng.
- Đã nạp cùng MP4 vào Cảnh 1 và bấm **Khung cuối → Cảnh sau**. Trình xem hiển thị ảnh trích 704 × 1248. Bộ chọn tỷ lệ có đủ 9:16, 16:9, 1:1, 4:3 và 3:4.
- Đã mở bảng Muse và thấy **Mạng & Proxy Pool**, **Nhập hàng loạt**, thời gian nghỉ tối thiểu/tối đa, tự thử lại và xoay vòng tài khoản. Bài kiểm thử mô phỏng xác minh chờ hết thời gian nghỉ, gửi lại và giới hạn thử lại. Chưa dùng tài khoản thật trong ca này.
- Build và 169/169 bài kiểm thử đạt.

## Nexus sau khi bổ sung lô prompt

- Trong **Làm nhanh → Tạo hàng loạt từ danh sách Prompt**, đã nhập lại cùng tệp TXT. Nexus tách đúng hai việc bằng dòng `===` và giữ hai dòng nội dung của từng prompt. Kiểm thử tự động cũng xác nhận cách tách theo dòng trống và mỗi dòng một prompt.
- Đã chọn hai ảnh đảo thứ tự và thử cả hai chế độ. Tác vụ ghép 1–1 lưu đúng một ảnh theo thứ tự tên tệp. Tác vụ dùng chung lưu cả hai ảnh.
- **Chỉ xếp hàng** lưu tác vụ ở trạng thái **Chờ chạy**. Cả bốn tác vụ thử đều chưa có mã lượt chạy Muse. Hai tác vụ ghép 1–1 vẫn hiện sau khi tải lại ứng dụng.
- TypeScript, build và 171/171 bài kiểm thử đạt. Ca thử trên giao diện dừng trước khi gửi tạo video trên tài khoản thật. Google Flow dùng cửa sổ riêng để gửi prompt và ảnh thủ công.
