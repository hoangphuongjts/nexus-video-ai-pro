# Đối chiếu Vanzo 1.4.29 và cấu trúc sản xuất Nexus

Ngày 04/12/2026

## Phạm vi chứng cứ

- **REA.** Phân loại hiện vật, đối chiếu hành vi theo màn hình và đánh dấu mức xác minh. Phiên này dùng ảnh, video thao tác đã lưu và bộ cài để định danh. Không có REA MCP hay lệnh `rea` được phát hiện trong phiên.
- **LeanREA.** Kiểm tra tên, kích thước và SHA-256 của bộ cài Windows `VanzoMusePro-Setup-1.4.29.exe` (100.217.592 byte, `C87B51317AFBCFB913FAB939B639B2913F58EEDAC93D7456A899E908AF745753`). Hiện vật được đọc để định danh, không chạy hay bung bộ cài. Hành vi lấy từ [28 ảnh](khao-sat-vanzo-1.4.29.md#12-danh-mục-ảnh-chụp-kèm-theo) và [ba video đã khảo sát](kiem-tra-nut-bam-20261130.md#7-video-thao-tác-vanzo--đã-xem-bổ-sung-3011).
- **Self-Learning Loop.** Chuyển quan sát thành điều kiện nghiệm thu, viết lại logic trong mã Nexus và dùng bộ test để kiểm tra từng vòng. Chứng cứ quan sát Vanzo và kiểm thử Nexus được ghi rõ từng chỗ.


Đối chiếu trực tiếp ba khung hình đã lưu. Video `YEpd0htvBN` tại 04:22 hiển thị nút Tạo video và hàng đợi trên cùng màn Làm nhanh. Hai video `GZsKsuWW5v` tại 00:50 và `keWCIeV257` tại 02:35 cho thấy Sao chép ý tưởng có bước phân tích và kiểm tra kịch bản riêng. Nexus giữ nút Lập kịch bản để xem trước. Nút Tạo video có thể lập kịch bản rồi tự chạy trên các nhóm mới. Nếu có nguy cơ thay cảnh đã lưu hoặc cấu hình đã đổi, Nexus lưu bản nháp để xác nhận.

## Đối chiếu các phân hệ

| Phân hệ | Quan sát Vanzo | Nơi sở hữu trong Nexus | Điều kiện nghiệm thu còn lại |
| --- | --- | --- | --- |
| Điều hướng dự án | Chọn Làm nhanh, Chi tiết hoặc Sao chép ý tưởng khi tạo dự án | `App.tsx`, `AppContext.tsx` | Mở lại dự án giữ đúng chế độ, bước và dữ liệu. Chuyển dự án trong lúc chạy vẫn nhận kết quả đúng nơi. |
| Làm nhanh và kho sản phẩm | Dán link, đọc sản phẩm, xem ảnh, cấu hình số cảnh và theo dõi từng video | `QuickModeTab.tsx`, `ShopScraperModule.ts` | Xác minh Shopee/TikTok thật, lỗi từng link, ảnh theo sản phẩm, có thể đọc lại và giữ dữ liệu đã duyệt. |
| Chi tiết | Cấu hình nhân vật, bối cảnh, thoại và từng cảnh | `DetailStudioView.tsx`, `studioDialogueVoice.ts` | Cảnh giữ tham chiếu đúng nhân vật và giọng, sửa một cảnh không thay đổi cảnh khác. |
| Sao chép ý tưởng | Đưa video mẫu, đọc sản phẩm mới, phân tích, kiểm tra kịch bản, chạy lô | `CloneIdeaTab.tsx`, `cloneMuseJobs.ts` | Chạy video mẫu được phép từ nhập đến kịch bản, kiểm tra các sản phẩm dùng riêng bối cảnh và tham chiếu. |
| Kịch bản và số cảnh | Số cảnh là cấu hình của mỗi video. Clip thao tác cho thấy có thể kiểm tra kịch bản và tiến độ | `AiHubModule.ts`, `quickScriptScenes.ts` | 2 sản phẩm × 6 cảnh có 2 video và 12 cảnh chính xác, với từng cảnh thuộc một video duy nhất. |
| Hàng đợi Muse | Giao diện theo dõi từng việc và hiển thị bước hiện tại. Cách điều phối nội bộ Vanzo chưa được xác minh | `studioAutoCreate.ts`, `museSceneJobs.ts`, `MuseLaneModule.ts`, preload Muse | Chạy trên phiên thật, xác nhận gửi, nhận ảnh/clip đúng tác vụ, kiểm tra hàng đợi sau gián đoạn, nhận kết quả muộn và thử lại đúng cảnh. |
| Giọng, phụ đề, ghép và xuất | Ghép từng cảnh, chỉnh phụ đề, nhạc, logo và xem đầu ra | `Step4MergeExportTab.tsx`, `mergeClipSelection.ts`, `FfmpegModule.ts`, `TtsModule.ts` | Xuất hai MP4 từ hai video mẫu, đủ cảnh và đúng thứ tự, kiểm tra âm lượng, phụ đề và caption. Bước xuất hiện vẫn cần thao tác của người dùng. |
| Thư viện, tài khoản, thống kê | Thư viện nhân vật, video đã làm và trạng thái Muse | `MuseAccountDrawer.tsx`, `ArchiveStatsTab.tsx`, `AppContext.tsx` | Kiểm tra tài khoản hết phiên, video xuất còn trong thư viện sau khi mở lại, thống kê lấy từ kết quả xác nhận. |
| Đăng video, kho Drive, agent | Bằng chứng hiện có không đủ để đối chiếu đầy đủ với Vanzo | `AutoPublishModule.ts`, `GoogleDriveModule.ts`, các màn agent | Kiểm tra theo hành vi đã có của Nexus và quyền tài khoản được cấp. |

## Cấu trúc mục tiêu

Luồng sản xuất lấy **dự án → sản phẩm và biến thể → cảnh → tác vụ Muse → tệp đầu ra** làm quan hệ dữ liệu. Mỗi video gom cảnh theo khóa sản phẩm và biến thể dùng chung với bộ ghép. Muse xử lý yêu cầu theo mã tác vụ và lần chạy. Giao diện đọc tiến độ từ trạng thái thực. Phần xuất chỉ dùng clip của video đã chọn.

| Vòng | Thay đổi | Dấu hiệu hoàn thành |
| --- | --- | --- |
| 1 · Điều phối Làm nhanh | Mỗi video tiến qua ảnh, duyệt và clip theo trạng thái riêng trong cùng lô. Dùng nhóm sản phẩm–biến thể của bộ ghép. Lỗi một video được xử lý sau khi các nhóm còn có thể tiến triển đã được phục vụ. | Test có hai video, mỗi video sáu cảnh. A có thể gửi clip khi B chưa có ảnh. B vẫn đi đến clip khi A lỗi. |
| 2 · Cổng Muse và lưu trạng thái | Đối chiếu thao tác gửi với tín hiệu nhận, kiểm tra thay đổi phiên, ảnh/clip muộn và tiếp tục sau khởi động lại. | Chứng cứ thực nghiệm cho lần gửi hợp lệ, lỗi, mở lại và thử lại từng tác vụ. |
| 3 · Hội tụ các chế độ sản xuất | Dùng chung định danh cảnh, tham chiếu, điều phối và xuất. Cấu hình riêng ở từng chế độ. | Làm nhanh, Chi tiết và Sao chép ý tưởng đều đi qua một quy ước dữ liệu, mỗi chế độ có một hành trình kiểm tra đầu-cuối. |
| 4 · Ghép, thư viện và giao diện | Đầu ra gắn với từng video, màn mặc định ưu tiên tác vụ chính, chi tiết kỹ thuật mở khi cần. | Kiểm tra cảnh cũ, dự án mới, tác vụ đồng thời, tệp xuất và bản ghi thư viện. |

## Giới hạn xác minh

Logic điều phối theo sản phẩm và biến thể là thiết kế của Nexus dựa trên hành vi quan sát. Hồ sơ hiện có chưa chứng minh Vanzo dùng cùng thuật toán. Các ca có tài khoản thật, chạy đồng thời dài, chi phí tạo media và đóng/mở ứng dụng thật vẫn cần bằng chứng chạy thực tế.

## Kiểm tra lại lõi Nexus ngày 04/12/2026

- REA CLI 7.0.0 đọc được một mẫu JavaScript cục bộ và trả kết quả phân tích tĩnh. LeanREA được kiểm tra qua truy vết mẫu bằng `rg` và đối chiếu SHA-256 của bộ cài Vanzo. Self-Learning Loop được áp dụng bằng ca hồi quy lô hai sản phẩm, mỗi sản phẩm sáu cảnh. Bằng chứng Vanzo lấy từ hồ sơ khảo sát và các hiện vật đã ghi trong tài liệu.
- Khi một cảnh thuộc lô bị xóa, Nexus từng có thể báo sẵn sàng nếu tất cả cảnh còn lại có clip. Bộ điều phối nay đối chiếu danh sách cảnh đã chốt trước khi chọn bước tiếp theo. Tiêu chí nghiệm thu gồm đủ cảnh thì sẵn sàng, xóa một cảnh thì tạm dừng, khôi phục cảnh thì có thể tiếp tục.
- Mã hiện tại đã có xuất theo biến thể, xuất lô thủ công, và tạo chân dung Muse có bước duyệt. Các dòng cũ về những mục này trong bản đối chiếu 1.4.29 mô tả thời điểm khảo sát ban đầu.

| Luồng | Bằng chứng Nexus hiện tại | Điều kiện còn lại để nghiệm thu tương đương |
| --- | --- | --- |
| Làm nhanh | Lập kịch bản, nhóm riêng theo sản phẩm và biến thể, điều phối ảnh và clip, xuất lô thủ công | Chạy một lô 2 × 6 cảnh từ liên kết sản phẩm thật tới hai MP4 độc lập, kèm caption và ảnh bìa. |
| Chi tiết | Xếp tác vụ ảnh và clip theo cảnh, duyệt ảnh, chân dung chờ duyệt, giọng và phụ đề | Xác minh tư liệu đính kèm xuyên suốt và kết quả trả về đúng cảnh qua phiên Muse thật. |
| Sao chép ý tưởng | Có luồng video mẫu và dựng kịch bản trong Studio | Xác minh từ video mẫu được phép sử dụng đến biến thể của sản phẩm mới, dùng kịch bản và hình ảnh riêng. |
| Muse và phục hồi | Kiểm thử cục bộ bao phủ phân lane, tác vụ gián đoạn, kết quả đến muộn và định tuyến dự án | Chạy lại sau khi mở ứng dụng, kiểm tra phiên hết hạn và thử lại từng cảnh trên tài khoản được cấp. |
| Ghép và lưu | FFmpeg kiểm thử kết xuất thật ở 9:16 và 16:9, có phụ đề, logo và đoạn kết | Xác minh đầu ra từng biến thể, caption, ảnh bìa và bản ghi thư viện sau khi mở lại. |
| Hoàn tất tệp xuất | Trong bước Ghép phim, **Xuất tiếp lô Làm nhanh** dùng phạm vi cảnh của lần chạy đã chốt. Bản ghi xuất lưu mã lần chạy cùng khóa biến thể. Lần bấm tiếp bỏ qua bản đã ghi nhận và chỉ chạy phần còn lại. | Kiểm tra đầu-cuối khi biến thể đầu lưu thành công và biến thể sau lỗi, rồi mở lại ứng dụng và xuất tiếp. Tự xuất ngay khi đủ clip vẫn là bước riêng cần nối. |
