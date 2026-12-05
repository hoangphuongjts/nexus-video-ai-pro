# Ba ứng dụng tham chiếu cho module Video của Nexus

Ngày 04/12/2026. Phạm vi là ba thư mục Hoàng Phương thêm vào dự án. Các ghi nhận dựa trên bản phân phối tại máy, nội dung giải nén đọc được và mã Nexus hiện tại. Chức năng được ghi trong giao diện, đường xử lý tìm thấy trong tệp và hành vi chạy thực tế có mức chứng cứ khác nhau. Phiên này phân tích tĩnh và không chạy ứng dụng, cài runtime hoặc đăng nhập.

## Gói đã kiểm tra

| Ứng dụng | Nội dung đã giải nén hoặc kiểm tra | Bằng chứng định danh |
| --- | --- | --- |
| Auto WorkFlow Mr. Huỳnh | Trích payload 7z từ EXE và mở ASAR. Có renderer cho trang mở ứng dụng, hướng dẫn, thư viện và các thao tác cập nhật. | EXE 122.006.762 byte, manifest phiên bản 1.0.7. SHA-256 EXE `A48793A3F56840061A05888FD41739B6EC674AF463DE0C062D04403D4F1CC6C3`. |
| Muse Studio | Mở ASAR của bản portable Electron. Tách được giao diện desktop, cầu nối preload và các tệp engine, lưu trạng thái. | Manifest `1.2.0-standard.44`. SHA-256 ASAR `2EB4BA5E9755DF3B31A8D991FAD93BD034F3BD8B6D32B14CCAB4FF08BB1D4E90`. |
| NovaVideo Studio | EXE có một gói ZIP nhỏ chứa entry launcher. Bản portable đã có tài liệu, cấu hình preset và thư mục dự án. Lõi thương mại đóng trong `core_vault.dat`; phần đó chưa được mở. | Manifest `3.3.2-novavideo-commercial`. SHA-256 launcher `21AAD18D98ECB6E0303DCE74871B569C5D50165C43009724B2F0E9032CCC27F3`. SHA-256 kho lõi khớp giá trị ghi trong manifest. |

Bản trích nằm ngoài mã Nexus, trong [thư mục phân tích tạm](<C:/Users/hoang/AppData/Local/Temp/nexus-three-apps-ed0a25ee-e942-4dbc-8d21-f946b22b0ca1>). LeanREA dùng để nhận diện gói và kiểm kê. REA CLI 7.0.0 hoàn tất phân tích tĩnh hai gói Electron và trả bản tóm tắt `auto-rea.json` và `muse-rea.json`. Self-Learning Loop chuyển các khác biệt thành đầu việc có điều kiện nghiệm thu.

## Auto WorkFlow 1.0.7

- **Phần đã thấy.** Trang chính có lối mở ứng dụng, hướng dẫn video, thư viện mẫu, mẫu miễn phí, trạng thái cấp phép và cập nhật. Handler mở ứng dụng qua cầu nối sang một đích được cấu hình. Bản gói đã đọc chưa đủ để kiểm chứng bộ soạn workflow phía đích hoặc cơ chế chạy đồ thị.
- **Điểm có thể học.** Một chỗ để chọn mẫu, thấy cần chuẩn bị gì và mở hướng dẫn phù hợp. Nexus đã có wizard, trợ giúp và bộ mẫu kịch bản. Phần đáng thêm là **thư viện quy trình sản xuất** gắn cấu hình với chế độ dự án, yêu cầu đầu vào và đề xuất luồng phù hợp.
- **Điểm nối Nexus.** `ProductionWorkspace`, bộ tạo dự án và cấu hình preset. Khi áp mẫu, hiện bản xem trước các thiết lập sẽ đổi. Nghiệm thu bằng cách áp mẫu vào một dự án đã có cảnh trong ứng dụng thử rồi kiểm tra cảnh, tham chiếu media và giọng riêng của dự án.

## Muse Studio 1.2.0-standard.44

- **Một dòng theo từng sản phẩm.** Giao diện có thêm ảnh lô, nhân vật dùng chung và cấu hình tỷ lệ, thời lượng, độ phân giải, tài khoản. Renderer có nhánh áp cấu hình lô cho các dòng chưa chạy, và giữ riêng trạng thái của dòng đang chạy hoặc xong. Nexus đã có sản phẩm, biến thể, cảnh và mã lần chạy, nên có thể đưa các thực thể này vào một bảng chọn lô tại Làm nhanh và Sao chép ý tưởng.
- **Chạy và tải theo vùng chọn.** Có nút chạy mục được chọn, tải mục được chọn, mở thư mục media và xóa mục được chọn. Handler tải lọc các dòng đã chọn có thông tin tệp media. Nexus đã có xuất lô theo biến thể và mã lần chạy. Điểm thiếu đáng bổ sung là chọn rõ video nào được chạy/xuất ngay trên danh sách và xem lỗi từng mục.
- **Thời lượng đích và trạng thái thật.** Menu có thời lượng clip ngắn và các mốc 15–60 giây có tính năng ghép. Phần engine có nhánh yêu cầu Muse ghép các đoạn qua FFmpeg ở phía dịch vụ. Giao diện có đường tải đầu ra, nhưng chưa chứng minh các lựa chọn độ phân giải hay thời lượng luôn khớp tệp thực. Với Nexus, dùng thời lượng đích để lập số cảnh và dùng FFmpeg cục bộ để đo, kiểm tra và ghép đúng thứ tự trước khi ghi đã xong.
- **Tách viết kịch bản khỏi tạo media.** Màn viết kịch bản có chọn Gemini hoặc Muse-Spark và có ảnh tham chiếu. Nexus đã tách AI Hub/Agent với Muse tạo clip. Có thể bổ sung chỉ báo rõ nhà cung cấp nào xử lý chữ ở màn sản xuất, dùng adapter hiện có cho việc đổi nguồn.
- **Quản lý tác vụ và tài khoản.** Các màn lô, tài khoản, chat, media và tác vụ tách theo mục đích. Nexus nên học cách hiện ảnh/clip, lỗi và tiến độ theo dòng. Tiếp tục dùng phân vùng tài khoản và luồng đăng nhập của Nexus.

## NovaVideo Studio 3.3.2

- **Preset kết hợp kể chuyện và hậu kỳ.** Tệp `config/ai_formulas.json` có 10 mục. Các nhóm trải từ review, hài, trinh thám, tóm tắt nhanh, kiến thức, ẩm thực, công nghệ, chữa lành đến vlog kể ngôi thứ nhất. Mỗi mục có tên/mô tả, công thức và cấu hình gồm tỷ lệ giữ âm gốc, âm lượng gốc, LUT và kiểu phụ đề. Đây là bằng chứng về cấu trúc cấu hình, chưa xác nhận mỗi trường được áp đúng khi chạy.
- **Điểm có thể học.** Giữ mẫu kịch bản để quyết định nhịp kể và thêm preset hậu kỳ để quyết định hình/tiếng. Một preset hậu kỳ không cần bắt buộc dùng với duy nhất một kịch bản. Ví dụ, người dùng có thể chọn review công nghệ nhưng dùng phụ đề cổ điển và giữ âm thanh gốc nhẹ.
- **Tách thư mục đầu vào/đầu ra.** Dự án mẫu có `inputs` và `outputs`. Hướng dẫn mô tả giữ lại cấu hình/dự án khi nâng cấp. Nexus đã có MediaStore và thư mục xuất; có thể bổ sung lệnh mở riêng nguồn và kết quả theo dự án, đồng thời kiểm tra các tệp còn tồn tại trước khi báo đã xuất.
- **Giọng, cắt và ghép.** Tài liệu mô tả clone giọng là thành phần cài thêm và danh sách yêu cầu có TTS, Whisper, OpenCV và FFmpeg. Thông tin này xác nhận dấu vết phụ thuộc và phạm vi quảng bá. Luồng thực thi, hiệu năng và chất lượng clone chưa xác minh từ phần lõi đã đóng gói.

## Đề xuất và ca nghiệm thu Nexus

| Thứ tự | Thay đổi xét đưa vào | Nơi nối | Ca kiểm chứng |
| --- | --- | --- | --- |
| 1 | Bảng lô theo video, chọn dòng chạy/xuất, thử lại riêng | `QuickModeTab`, luồng Sao chép ý tưởng, `studioAutoCreate`, `MuseLaneModule`, `Step4MergeExportTab` | Lô bốn video có hai mục được chọn. Chỉ hai mục đó chạy; một mục lỗi vẫn cho xuất mục còn lại; thao tác áp cấu hình không sửa mục đang chạy. |
| 2 | Thời lượng đích và tự ghép theo biến thể, có bản ghi phục hồi | Bộ điều phối Studio, bộ chọn clip, `FfmpegModule` | Hai video 30 giây có cảnh độc lập. Mỗi video chỉ lấy clip của mình; FFmpeg kiểm tra thời lượng; mở lại không xuất trùng mục đã lưu. |
| 3 | Preset hậu kỳ tách khỏi mẫu kịch bản | `scriptTemplates`, cấu hình ghép, preset dự án và FFmpeg | Áp preset lên dự án có sẵn. Xem trước phạm vi thay đổi, kiểm tra lưu/mở lại. Một preset điều chỉnh âm gốc và phụ đề; chỉ công bố LUT khi pipeline và bài test đã hỗ trợ. |
| 4 | Thư viện quy trình có hướng dẫn và cấu hình xem trước | `ProductionWorkspace`, wizard và bộ tạo dự án | Chọn mẫu review hàng loạt, xem điều kiện ảnh/giọng/tài khoản rồi mới áp vào dự án. Giữ các thiết lập người dùng chưa chọn thay đổi. |

Ưu tiên 1 và 2 phục vụ trực tiếp luồng đang phát triển. Giai đoạn nghiệm thu cần hai tầng: fixture cục bộ để xác minh định tuyến, ghép, xuất, phục hồi và phiên dịch vụ được cấp để xác minh tạo media thật.

## Áp dụng vào Nexus

- Mốc trước thay đổi là [NEXUS-1.0.0-BACKUP-PRE-VIDEO-20261204-232504](<F:/AI HUB/Nexus Backups/NEXUS-1.0.0-BACKUP-PRE-VIDEO-20261204-232504/BACKUP-VERSION.md>).
- Làm nhanh có chạy các sản phẩm đã chọn và mốc thời lượng dự kiến 20/30/60 giây. Bước ghép có chọn biến thể xuất, điều kiện chặn/cảnh báo, lựa chọn nguồn lời, âm lượng gốc và thiết lập chung hoặc riêng. Có thêm hai mẫu hậu kỳ và tệp màu LUT .cube tùy chọn. Thư viện quy trình áp cấu hình vào dự án mới.
- Tự xuất Làm nhanh được bật theo dự án, dùng cấu hình ghép đã chốt khi bắt đầu lô. Có thể lưu từng biến thể đủ clip. Có tùy chọn riêng để gọi bộ đọc cục bộ khi tự xuất. Dịch vụ giọng từ xa dùng đường xuất thủ công. Khi người dùng mở module Video với dự án này, bộ điều phối có thể tiếp tục phần chưa có bản ghi. Xuất tự động dùng nội dung caption và ảnh bìa đã có, chưa tự phát sinh nội dung.
- Hai mốc của fixture Electron: clip hợp lệ được tự lưu trong khi clip còn lại trỏ tới tệp thiếu; sau khi sửa tệp và mở lại, chỉ xuất phần còn lại. FFprobe xác nhận MP4 đầu có kích thước 1080×1920. Thời điểm ghi tệp đầu không thay đổi sau lần phục hồi.
- Một lượt Electron khác đã tự xuất clip 4 giây với LUT .cube và tệp giọng CIT nạp tay. FFprobe đọc được H.264 1080×1920 và âm thanh AAC.
- CIT Voice trả WAV 48 kHz dài 2,4 giây khi kiểm tra qua adapter. VieNeu có thêm giao thức API cục bộ V3 qua endpoint riêng ([tài liệu VieNeu](https://docs.vieneu.io/docs/sdk/remote-mode/)); đã kiểm tra bằng fixture HTTP, máy thử chưa phản hồi tại 8000. ElevenLabs hiển thị trạng thái cấu hình, chưa kiểm thử tổng hợp từ xa.
