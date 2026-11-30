# Báo cáo đánh giá Nexus Video AI Pro 1.0.0

> Tài liệu này ghi lại các lần đối chiếu trước và việc cần thực hiện. Xem [mốc bàn giao hiện tại](README.md) để biết phần đã cập nhật và tình trạng kiểm thử. Tệp cài, video thử và nhật ký nội bộ được nhắc đến là bằng chứng lưu ở máy thực hiện.


**Ngày đánh giá** 29/11/2026\
**Đối tượng** Bộ cài NSIS Windows có payload x64 và mã nguồn Nexus tương ứng\
**Kết luận** Có thể chạy thử nội bộ với luồng dựng từ clip có sẵn. Chưa nên phát hành rộng hoặc dùng làm dây chuyền tự động nhiều dự án.

Nexus đã có một pipeline dựng video chạy thật, lưu riêng sản phẩm, cảnh và clip theo dự án, hỗ trợ xuất dọc/ngang và có bộ cài mang đúng icon gương đỏ 3D. Bản này đã bỏ ghi token mới dưới dạng Base64 thuần. Hai vấn đề ảnh hưởng trực tiếp đến sử dụng là **clip Muse có thể bị gắn vào sai dự án khi chạy chồng tác vụ** và **đồng bộ số liệu Facebook/YouTube vẫn đọc token ở cấu hình cũ**. Bộ cài và video mẫu đã được kiểm tra trực tiếp. Luồng tạo hai dự án, mở lại và xuất video từ giao diện bản đã cài vẫn cần nghiệm thu đầu cuối.

## 1. Bộ cài và phạm vi kiểm tra

| Thuộc tính | Kết quả |
|---|---|
| Tệp | Nexus Video AI Pro Setup 1.0.0.exe |
| Dung lượng | 105.696.493 byte, khoảng 100,8 MiB |
| SHA-256 | `AAA19649C1457CEF6BCC5C1FA6DE86B559CB16349B4A14C60AD2085D72306717` |
| Cấu trúc | NSIS Unicode. Trình khởi chạy bộ cài là x86, tệp ứng dụng Electron bên trong là x64. |
| Chữ ký Authenticode của bộ cài | `NotSigned`. Mã băm xác định đúng tệp được kiểm tra. |
| Thành phần | `app.asar`, main process, ba preload, renderer React, tài nguyên icon và FFmpeg 6.1.1 dạng executable riêng. |
| Icon gương đỏ 3D | Đọc trực tiếp tài nguyên PE của bộ cài và EXE ứng dụng từ payload. Cả hai đều khớp từng ảnh với ICO được cung cấp ở 7 kích thước 16, 24, 32, 48, 64, 128 và 256 px. PNG trong ASAR cũng khớp tệp gốc. |

SHA-256 khớp báo cáo Antigravity mới nhất. Tôi giải nén bộ cài được chỉ định và đối chiếu SHA-256 từng tệp chính trong ASAR với bản build hiện có, gồm main, preload, HTML, JS và CSS. FFmpeg trích từ bộ cài cũng khớp byte với executable dùng trong bài kiểm thử. [Cấu hình đóng gói](../../electron-builder.json) · Báo cáo Antigravity mới nhất

Antigravity báo đã cài, thấy shortcut trỏ đến EXE, chạy tiến trình với hồ sơ sạch và gỡ thành công. Tôi xác minh độc lập nội dung bộ cài và tệp mẫu. Tôi chưa chạy bộ cài, chưa mở giao diện Electron và chưa dùng tài khoản thật trong lần đánh giá này. Việc tiến trình còn chạy xác nhận bước khởi động ở mức tiến trình. Báo cáo chưa chứng minh đã mở app bằng shortcut và thao tác trọn luồng từ đó.

## 2. Đánh giá theo tính năng

| Nhóm | Năng lực đã có | Giới hạn và mức xác minh |
|---|---|---|
| **Chi tiết** | Nhập sản phẩm, ảnh và nhân vật tham chiếu, tạo/sửa kịch bản, đổi thứ tự cảnh, duyệt ảnh, nạp clip và ghép. Có báo thiếu media. | Kiểm tra từ mã nguồn. Hiện trạng thái “Đã kết nối Muse” được hiển thị cố định. Khóa mặt bổ sung chỉ dẫn và seed vào prompt, nên kết quả còn tùy nhà cung cấp. [Luồng Chi tiết](../../src/renderer/modules/workflow/DetailStudioView.tsx) |
| **Dự án** | Sản phẩm, kịch bản, cảnh, clip và dữ liệu các chế độ được lưu theo dự án. Media nạp có thể lưu trong thư mục dữ liệu ứng dụng. Có khôi phục dự án đang mở. | Test gọi chung hàm production và đọc lại ConfigStore qua hai lần khởi tạo. Chưa kiểm thử giao diện bản đã cài. Tác vụ Muse chồng nhau có lỗi định tuyến. [Trạng thái dự án](../../src/renderer/core/AppContext.tsx) · [MediaStore](../../src/main/core/SysUtils.ts) |
| **Làm nhanh** | Lưu danh sách sản phẩm và tác vụ, gửi nhiều sản phẩm, có thao tác thử lại tác vụ lỗi. | Bấm tạo sẽ gửi các job vào cùng `lane-1`. Tiến độ 10% và ETA ban đầu được điền cố định. Nút hiển thị số video theo số biến thể, trong khi mã hiện tạo một job cho mỗi sản phẩm. Chưa có bằng chứng luồng tự động hoàn tất từng video và phản ánh đúng trạng thái từng job. [Tạo job](../../src/renderer/modules/workflow/QuickModeTab.tsx) · [Số video hiển thị](../../src/renderer/modules/workflow/QuickModeTab.tsx) |
| **Sao chép ý tưởng** | Lưu video mẫu và bản nháp theo dự án, cho sửa kịch bản rồi gửi tác vụ. | Nút “Phân tích” hiện chờ bằng bộ hẹn giờ và sinh kịch bản từ mẫu cố định. Mã trong thao tác này chưa đọc hình, âm thanh hoặc nhịp cảnh của video mẫu. [Phân tích mẫu](../../src/renderer/modules/workflow/CloneIdeaTab.tsx) |
| **TTS và dựng video** | Có Windows SAPI, ElevenLabs, VieNeu và CIT Voice. FFmpeg hỗ trợ MP4 9:16/16:9, ghép cảnh, voiceover, nhạc, phụ đề, logo, chữ cuối, tốc độ và âm lượng theo cấu hình. | FFmpeg đã chạy thật và hai MP4 giải mã được toàn bộ. TTS ngoài và Windows SAPI qua nút thử giọng chưa được xác minh trong đợt này. [TTS](../../src/main/modules/tts/TtsModule.ts) · [Pipeline FFmpeg](../../src/shared/ffmpegPipeline.ts) |
| **AutoVideo** | Nhập tệp/URL, xác nhận quyền sử dụng nguồn, chép lời, sửa bản chuyển thể, xuất nháp. Có kiểm tra `yt-dlp`, Python và `faster-whisper`. | Xác nhận qua mã. Cần kiểm thử trên máy đích có phụ thuộc. Quyền sử dụng nguồn do người dùng khai báo. [AutoVideo](../../src/main/modules/autovideo/AutoVideoModule.ts) |
| **Muse, Flow, AI Hub và nhập sản phẩm** | Có cửa sổ tích hợp, nhập dữ liệu shop, nạp skill Markdown, đưa prompt vào trình soạn và xem trước hành động AI trước khi áp dụng. | Các thao tác phụ thuộc website, phiên đăng nhập và giao diện bên thứ ba. Chưa có ca thật cho Shopee, TikTok Shop, Muse, Veo, ChatGPT hoặc Gemini. [Muse](../../src/preload/preload-muse.ts) · [Kiểm tra hành động AI](../../src/main/modules/ai/AiHubModule.ts) |
| **Đăng bài** | Có lịch, trạng thái tải lên, khóa chống gửi trùng trong tiến trình và khôi phục tác vụ gián đoạn. TikTok chuyển sang trạng thái chuẩn bị để người dùng hoàn thành đăng. | Mock HTTP xác nhận hai lệnh đồng thời chỉ tạo một POST trong ca đã thử. Nếu máy chủ đã nhận video ngay trước khi app bị tắt, cần đối chiếu trạng thái từ nền tảng trước khi thử lại. Chưa đăng thật. [Hàng đợi](../../src/main/modules/publisher/AutoPublishModule.ts) |
| **Kho video, cài đặt và giấy phép** | Kho lưu đường dẫn và metadata, báo tệp bị thiếu. Có proxy, nhật ký và giấy phép Ed25519. | Chủ yếu đánh giá mã. Test chữ ký kiểm tra vòng ký/xác minh mẫu. Mật khẩu proxy đang lưu cùng cấu hình thường. [Kho video](../../src/renderer/modules/archive/ArchiveStatsTab.tsx) · [Proxy](../../src/main/modules/proxy/ProxyModule.ts) |

## 3. Kết quả kiểm thử độc lập

- **TypeScript đạt.** Chạy `tsc --noEmit --pretty false` với TypeScript của dự án.
- **10/10 bài kiểm thử đạt.** Chạy `node --test tests/*.test.js` trên mã nguồn hiện tại và các tệp build sẵn, mất khoảng 52 giây. Các ca có giá trị nhất chạy FFmpeg thật, kiểm tra lưu/đọc lại hai dự án bằng hàm production, chạy máy chủ HTTP giả lập để đếm số POST và kiểm tra SecretStore bằng bộ mã hóa giả lập. Ca thử lại Làm nhanh chỉ lọc một mảng job mẫu. Các ca này chưa bao phủ toàn tuyến renderer → IPC → main → tệp → renderer. [Bộ kiểm thử chấp nhận](../../tests/acceptance.test.js)
- **Cả hai MP4 mẫu giải mã thành công** bằng FFmpeg trích từ chính bộ cài, mã thoát 0. Tôi kiểm tra thêm ba khung hình của mẫu A và thấy hai cảnh khác màu theo thứ tự, logo mẫu, phụ đề và thẻ kết. Hai MP4 là bằng chứng cho kết quả của pipeline FFmpeg. Nguồn gốc theo báo cáo là lệnh chạy bằng FFmpeg trong bản đã cài.

| Tệp mẫu | Video | Âm thanh | Thời lượng |
|---|---|---|---|
| Dự án A - 9x16.mp4 | H.264, 1080 × 1920, 30 fps, 195 khung hình | AAC stereo | 6,50 giây |
| Dự án B - 16x9.mp4 | H.264, 1920 × 1080, 30 fps, 90 khung hình | AAC stereo | 3,00 giây |

Hai mẫu dùng clip tổng hợp ngắn. Chưa có số đo RAM, hiệu năng nhiều luồng, độ bền lúc render dài, chất lượng giọng Việt hoặc mức tương thích trên nhiều máy Windows.

## 4. Phát hiện ưu tiên

### Cao · Kết quả Muse có thể gắn nhầm dự án và cảnh

Mỗi lane giữ một `lastTask`, và lệnh mới ghi đè bộ ba `projectId/jobId/sceneId`. Sự kiện thu clip đến sau được gắn theo mục đang giữ. Tôi chạy mô-đun production với IPC và cửa sổ giả lập, gửi A rồi B vào cùng lane, sau đó phát một sự kiện thu clip không kèm mã tác vụ. Sự kiện được gắn cho B. Nếu clip phát sinh từ A đến muộn, dữ liệu sẽ vào B. AI Hub cũng giữ tác vụ gần nhất theo cửa sổ nhà cung cấp và có nguy cơ tương tự khi chồng yêu cầu. Cần mã kết quả bất biến theo tác vụ hoặc chỉ cho phép một tác vụ đang chạy trên mỗi lane/cửa sổ, cùng test kết quả trả về đảo thứ tự. [Thu clip Muse](../../src/main/modules/automation/MuseLaneModule.ts) · [Ghi tác vụ gần nhất](../../src/main/modules/automation/MuseLaneModule.ts) · [Định tuyến AI Hub](../../src/main/modules/ai/AiHubModule.ts)

### Cao · Đồng bộ thống kê chưa chuyển sang SecretStore

Luồng tải lên đã đọc token qua kho mã hóa. Luồng đồng bộ thống kê YouTube và Facebook vẫn đọc `accessToken` từ cấu hình. Sau khi chuyển đổi và xóa trường cũ, luồng này sẽ báo thiếu token dù người dùng đã lưu token hợp lệ. Đây là lỗi đọc mã có đường đi rõ ràng. Cần dùng cùng nguồn token cho tải lên và analytics, rồi kiểm thử mock từ hồ sơ sạch và từ hồ sơ đã chuyển đổi. [Đồng bộ thống kê](../../src/main/modules/publisher/AutoPublishModule.ts)

### Cao · Electron hết hỗ trợ và các cầu IPC còn rộng

Dự án dùng Electron 33.4.11. Nhánh 33 đã hết hỗ trợ từ 28/04/2025. App có `contextIsolation` và tắt `nodeIntegration`, nhưng các cửa sổ tích hợp tải nội dung web và app chính có IPC mạnh cho lưu tệp, lưu cấu hình và FFmpeg. Tôi chưa thấy CSP trong trang chính hay cơ chế xác thực nguồn đồng nhất cho các IPC nhạy cảm. Trước khi phát hành rộng, nâng Electron lên nhánh còn hỗ trợ, giới hạn điều hướng/quyền của cửa sổ web và xác thực nguồn cùng schema của các lời gọi IPC đặc quyền. Đây là đánh giá phòng thủ từ mã nguồn. [Main process](../../src/main/main.ts) · [IPC FFmpeg](../../src/main/modules/media/FfmpegModule.ts) · [Lịch hỗ trợ Electron](https://releases.electronjs.org/schedule) · [Hướng dẫn bảo mật Electron](https://www.electronjs.org/docs/latest/tutorial/security)

### Trung bình · Token mới đã được bảo vệ, cần xử lý lỗi ghi và di chuyển an toàn

`setSecret` chỉ ghi bản mã `enc:` và từ chối khi mã hóa lỗi. Base64 trong `enc:` là cách biểu diễn bản mã. Nút đồng bộ còn đọc nguồn cũ như trên. Ngoài ra, tôi tái hiện lỗi ghi đĩa bằng hồ sơ giả lập trong thư mục tạm. App báo lưu thất bại, token trên đĩa giữ giá trị cũ nhưng giá trị mới đã thay đổi trong bộ nhớ. Khi chuyển token từ `config.json`, mã cũng xóa trường cũ trước khi ghi xong kho bí mật. Cần chỉ cập nhật bộ nhớ sau khi commit thành công, ghi kho mới trước khi dọn cấu hình cũ và kiểm thử lỗi I/O. Mật khẩu proxy cần được xem xét cùng luồng bảo vệ thông tin xác thực. [Chuyển đổi và cập nhật token](../../src/main/core/SecretStore.ts) · [Tài liệu safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)

### Trung bình · Lưu dự án và media cần phản hồi lỗi rõ hơn

Renderer gửi toàn bộ danh sách dự án qua IPC mỗi lần sửa. Việc lưu danh sách và dự án đang mở dùng hai lần ghi, không chờ kết quả trong luồng cập nhật. Đổi tên tệp tạm giúp ghi từng lần an toàn hơn, nhưng cấu hình lỗi sẽ rơi về mặc định mà chưa có phục hồi được xác minh. Luồng xuất đọc cả MP4 rồi truyền qua IPC dưới dạng Base64, làm tăng bộ nhớ khi video dài hoặc nhiều job. Nên lưu một snapshot nhất quán, hiện trạng thái lỗi lưu và truyền tệp theo đường dẫn trong main process. [Lưu dự án](../../src/renderer/core/AppContext.tsx) · [ConfigStore](../../src/main/core/ConfigStore.ts) · [Ghi MP4](../../src/renderer/modules/workflow/Step4MergeExportTab.tsx)

## 5. Điều kiện phát hành đề xuất

| Mốc | Tiêu chí đạt |
|---|---|
| **Thử nghiệm nội bộ** | Dùng hồ sơ tách riêng, nhập clip thủ công và chạy từng dự án. Xác nhận đóng/mở lại dữ liệu thực tế trước khi dùng cho công việc dài. |
| **Mở thử nghiệm tự động hóa** | Sửa định tuyến Muse/AI Hub và đồng bộ token, bổ sung test tác vụ trả về đảo thứ tự. Chạy ca tối thiểu hai sản phẩm để xác nhận tiến độ, đầu ra và thử lại đúng job. Gắn nhãn chính xác cho luồng phân tích video mẫu. |
| **Phát hành rộng** | Nâng Electron và thu hẹp quyền IPC. Build lại trên môi trường Windows sạch, ký bộ cài và kiểm tra chính tệp được phát hành. Mở qua shortcut, tạo A/B có clip riêng, đóng mở lại, xuất 9:16 và 16:9 từ giao diện. Xác nhận nâng cấp giữ dữ liệu, báo lỗi khi lưu thất bại và các tích hợp thương mại chạy với tài khoản thử nghiệm. |

**Quyết định đề xuất:** giữ SHA-256 nêu trên làm mốc thử nghiệm nội bộ. Chặn phát hành rộng cho đến khi lỗi định tuyến và đồng bộ được sửa, runtime được nâng cấp và luồng hai dự án được nghiệm thu qua giao diện của chính bộ cài bàn giao.

## Phụ lục · Kiểm tra bản cập nhật video_production_master

Bộ cài hiện tại vẫn có SHA-256 `AAA19649C1457CEF6BCC5C1FA6DE86B559CB16349B4A14C60AD2085D72306717`. Tôi kiểm tra ASAR trích từ bộ cài này và xác nhận main bundle chưa có `video_production_master`, đồng thời gói chưa có thư mục `resources/skills`. Các cập nhật dưới đây thuộc **mã nguồn sau lần đóng gói**. Nhận định ở phần 1–5 vẫn áp dụng cho bộ cài nêu trên.

| Hạng mục | Kết quả đối chiếu |
|---|---|
| **Skill mặc định và chuyển dữ liệu cũ** | Chạy trực tiếp `AiHubModule.init` với ConfigStore giả lập. Hồ sơ mới được thêm skill bật sẵn. Hồ sơ cũ giữ skill tự tạo, được thêm mục mặc định nếu thiếu và giữ trạng thái tắt nếu người dùng đã tắt. AI Hub gửi bản tóm tắt nhúng trong mã khi chọn kèm skill. Tệp Markdown đầy đủ có nội dung dài hơn và có thể nhập như một mục riêng. Trạng thái bật/tắt lưu chung ở `ai:skills`, nên thay đổi áp dụng cho lần gửi tiếp theo ở các dự án khác. [Mặc định và chuyển dữ liệu](../../src/main/modules/ai/AiHubModule.ts) · [Tài liệu skill](../../resources/skills/video_production_master.md) |
| **Gửi prompt và áp dụng JSON** | Preload hiện điền prompt vào ô nhập nhà cung cấp. Người dùng cần tự gửi trên cửa sổ AI. Main cho qua bốn loại hành động, nhưng hàm xác nhận ở renderer chỉ thực hiện `create_scenes` và `set_product`. `aspectRatio` có tác dụng khi đi trong `create_scenes`. Hai hành động riêng `set_aspect_ratio` và `goto_step` chưa được áp dụng. Chưa xác minh với tài khoản thật. [Điền prompt](../../src/preload/preload-ai.ts) · [Xác nhận JSON](../../src/renderer/core/AppContext.tsx) |
| **Chuẩn MP4 từ mã mới** | Đã render một tệp thử bằng hàm production. FFmpeg báo AAC 48.000 Hz và cấu trúc MP4 có `moov` trước `mdat`, đúng mục đích của `+faststart`. Mã đặt bitrate mục tiêu AAC 192 kb/s. Pipeline dùng `loudnorm` một lượt với mục tiêu −14 LUFS. Chuẩn hai lượt, đo lại master, cấu hình −16 LUFS cho whiteboard và CRF 18 vẫn là hướng dẫn của skill, chưa được thực thi theo profile riêng. [Lệnh xuất](../../src/shared/ffmpegPipeline.ts) |
| **Giọng đọc và công cụ ngoài** | Kokoro, Piper, phân tích kênh và whiteboard là nội dung hướng dẫn. Mã Bước 4 chưa truyền `voiceId` từ cấu hình khi thử giọng hoặc xuất, nên ID ElevenLabs ghi trong skill không tự chọn giọng ở bước này. [Luồng thử giọng và xuất](../../src/renderer/modules/workflow/Step4MergeExportTab.tsx) · [Provider ElevenLabs](../../src/main/modules/tts/providers/ElevenLabsProvider.ts) |

Bản mã cập nhật qua TypeScript và **10/10 bài kiểm thử**. Ca kiểm tra migration và ca render AAC/faststart ở trên được chạy riêng. Chưa có bộ cài mới cho các thay đổi này. Khi đóng gói lại, xác minh SHA-256 mới, sự tồn tại của skill trong ASAR, rồi thử luồng AI Hub và xuất MP4 từ giao diện của bản cài mới.

## Phụ lục · Đối chiếu bản Nexus sau Đợt 1–3 (30/11/2026)

Bộ cài mới có SHA-256 `53EA33B053C9EB0B48974A3EC7F8665E6529FD2739EBA11ED0FC18641DD5AD66`, dung lượng 105.701.878 byte. Kiểm tra độc lập xác nhận `video_production_master` có trong main bundle và tệp Markdown có trong ASAR. TypeScript qua và lần chạy lại `node --test tests/*.test.js` đạt **13/13**. Kết quả cài và khởi chạy với hồ sơ sạch do Antigravity báo cáo. Chưa có bằng chứng thao tác mở từ shortcut, khôi phục hai dự án và xuất MP4 từ cửa sổ bản đã cài ở lần này. Bộ cài · Báo cáo Antigravity

- **Đã tiến bộ.** Mã có khóa lane, định tuyến theo `jobId` khi kết quả mang mã, đọc token thống kê từ SecretStore, hai profile âm thanh, đo LUFS sau xuất và ghi MP4 trực tiếp ở main. Test mới bao phủ hàm production của hợp đồng AI và lỗi cấu hình hỏng. Ca Muse trong test truyền `jobId` vào kết quả giả lập. [Bài kiểm thử mới](../../tests/acceptance.test.js)
- **`goto_step` còn đứt ở giao diện.** Hàm production trả về đích hợp lệ, nhưng AppContext chỉ gọi `setActiveTab` và chưa chọn lại dự án đích. Shell không có nhánh riêng cho `step4`. Phần Ghép phim của Chi tiết dùng `rightView` cục bộ, được đổi bởi nút trong Studio. Vì vậy, test helper qua trong khi lệnh vẫn chưa mở đúng Ghép phim từ AI Hub. `set_aspect_ratio` đã có nhánh cập nhật dự án, còn cần kiểm tra xác nhận sau khi đổi tab và khôi phục sau khi mở lại. [Xác nhận AI Hub](../../src/renderer/core/AppContext.tsx) · [Shell](../../src/renderer/App.tsx) · [Ghép phim](../../src/renderer/modules/workflow/DetailStudioView.tsx)
- **Làm nhanh tạo đủ số job, chưa có hàng đợi chờ lane rảnh.** Renderer gửi cả lô luân phiên vào hai lane bằng IPC một chiều. Nếu mỗi lane vẫn bận, từ job thứ ba trở đi có thể nhận `busy` ở main. Renderer hiện chỉ ghi sự kiện vào log, nên các job đó có thể vẫn hiển thị “đang chạy”. Cần kiểm thử ít nhất ba job với hai lane, theo dõi đến khi cả ba có trạng thái cuối. [Gửi lô](../../src/renderer/modules/workflow/QuickModeTab.tsx) · [Khóa lane](../../src/main/modules/automation/MuseLaneModule.ts)
- **Phạm vi phát hành.** Đợt 1–3 tập trung sửa app hiện tại và đóng gói. Báo cáo này chưa xác nhận các mô-đun mới như worker 24/7, Messenger, Connect, runner Android/Windows, Trading demo và Company. Các hạng mục Electron được hỗ trợ, CSP, xác thực IPC và ký số vẫn còn trong kế hoạch phát hành rộng.

## Phụ lục · Bản Thư viện giọng và tạo hồ sơ nhân vật (30/11/2026)

Tệp Setup hiện tại có SHA-256 `E61B0CF2F65BD63575A9E3931F13C247753C62D4C1279FDEFC4A757CC4C6B150`, dung lượng 105.704.343 byte, Authenticode `NotSigned`. Đã giải nén chính tệp Setup và xác nhận renderer chứa Thư viện giọng và tính năng tạo hồ sơ từ ý tưởng. ASAR vẫn có tệp Markdown `video_production_master`. TypeScript qua và chạy lại **13/13 bài kiểm thử**. Bộ test hiện tại chưa có ca riêng cho hai tính năng mới. Chưa cài hoặc mở bản này từ shortcut trong lần đối chiếu. Bộ cài

- **Thư viện giọng đã có, nhưng Voice ID còn dùng chung theo nhà cung cấp.** Nút chọn lưu `ttsProvider` và `voiceName` vào dự án, còn `voiceId` được ghi vào `ttsCfg` toàn cục. Bước 4 cũng đọc ID từ đó. Nếu dự án A chọn giọng A và dự án B chọn giọng B của cùng provider, A có thể vẫn hiện tên giọng A nhưng thử giọng hoặc xuất bằng ID của B. Cần lưu Voice ID theo dự án và dùng cấu hình toàn cục làm giá trị dự phòng cho dự án cũ. Chưa nghe thử bằng Windows SAPI hay gọi tài khoản TTS thật. [Thư viện giọng](../../src/renderer/components/VoiceLibraryModal.tsx) · [Cách Bước 4 lấy ID](../../src/renderer/modules/workflow/Step4MergeExportTab.tsx)
- **Tạo nhân vật sinh hồ sơ và prompt bằng quy tắc từ khóa.** Chạy hàm production cho câu mẫu “Cô gái 22 tuổi tóc ngắn năng động review mỹ phẩm, giọng miền Nam” cho kết quả nữ, 22 tuổi, miền Nam và seed sáu số. Hồ sơ chưa có ảnh khuôn mặt. Câu “Người review mỹ phẩm, giọng miền Nam” bị suy ra giới tính nam từ tên vùng. Cần tách dấu hiệu giới tính khỏi vùng miền và cho người dùng rà lại trường được suy ra. [Hàm tạo hồ sơ](../../src/renderer/components/CharacterLibraryModal.tsx)
- **Hai lỗi từ lần nghiệm thu trước vẫn hiện diện trong mã.** `goto_step` vẫn chỉ đổi tab, phần Ghép phim vẫn dùng `rightView` cục bộ. Làm nhanh vẫn gửi cả lô qua hai lane bằng IPC một chiều và chưa thấy hàng đợi tự lấy job khi lane rảnh. Chưa có ca xuất MP4 từ giao diện bản mới đã cài. [Xác nhận AI Hub](../../src/renderer/core/AppContext.tsx) · [Ghép phim trong Studio](../../src/renderer/modules/workflow/DetailStudioView.tsx) · [Gửi lô Làm nhanh](../../src/renderer/modules/workflow/QuickModeTab.tsx)

## Phụ lục · Kiểm thử goto_step và hàng đợi hai lane (30/11/2026)

Đối chiếu báo cáo Antigravity mới và kiểm thử trên mã hiện tại. TypeScript chạy thành công, `node --test tests/*.test.js` đạt **15/15**. Tệp Setup đã có sẵn khớp SHA-256 `FF3B200A1B3C7E888B5643BDCC4B6DB38C83F3A19E8808BB9F1D0928877C7109`. Không chạy đóng gói hoặc cài thử lại theo yêu cầu tạm dừng đóng gói. Báo cáo Antigravity

- **`goto_step` đã nối vào trạng thái của Studio.** Mã dùng `studioView` chung để hiển thị Ghép phim và có nhánh chọn dự án đích khi xác nhận. Test #10 gọi hàm production và xác nhận dự án A, tab Studio, chế độ merge và các ca từ chối. Test chưa bấm UI. Hàm xác nhận hiện gán kết quả trong callback `setProjects` rồi đọc ngay bên ngoài. Nếu React chưa chạy callback lúc đọc, thao tác có thể đóng khung xem trước mà bỏ qua điều hướng. Cần kiểm thử bấm xác nhận trên renderer, kể cả lúc có tác vụ khác cập nhật state. [Xác nhận lệnh](../../src/renderer/core/AppContext.tsx) · [Test #10](../../tests/acceptance.test.js)
- **Hàng đợi đã điều phối bốn job trên hai lane trong test chuẩn.** Test #11 dùng main module thật với cửa sổ giả lập, kiểm tra tiến hàng khi xong/lỗi, chống trùng khi kết quả có ID và phục hồi job gián đoạn. [Test #11](../../tests/acceptance.test.js)
- **Tái hiện hai lỗi ngoài ca chuẩn.** Một là hủy A, cho C vào lane vừa rảnh rồi gửi clip đến muộn không có `jobId`. Mã gắn clip vào C, không đưa vào Chờ gán. Preload hiện gửi sự kiện thu clip không kèm `jobId`. Hai là gọi hai lượt xếp hàng đồng thời khi `ensure` còn chờ. Hai lượt cùng lấy lane đầu, job thứ hai bị lấy ra khỏi hàng đợi rồi mất khi `send` trả `busy`. Cần giữ chỗ lane trước điểm chờ hoặc tuần tự hóa dispatcher, giữ job trong hàng đợi khi busy và chỉ tự gán clip khi xác định được nguồn. [Thu clip](../../src/preload/preload-muse.ts) · [Xử lý kết quả](../../src/main/modules/automation/MuseLaneModule.ts) · [Dispatcher](../../src/main/modules/automation/MuseLaneModule.ts)
- **MP4 từ UI vẫn chờ nghiệm thu.** Hai đường dẫn trong báo cáo trỏ tới các clip mẫu đã có từ lần QA trước. Báo cáo Antigravity cũng ghi chưa thao tác qua giao diện để tạo hai dự án, mở lại và bấm Ghép & Xuất. Thực hiện ca này trên bản dev hoặc build chạy trực tiếp. Mẫu dọc · Mẫu ngang

## Phụ lục · Nghiệm thu bản dev và hồi quy hàng đợi (30/11/2026)

TypeScript qua và chạy lại **17/17** bài kiểm thử. Antigravity báo đã dùng giao diện Electron dev để tạo hai dự án, xác nhận `goto_step`, mở lại và bấm xuất. Tôi đối chiếu ảnh đúng màn hình Ghép phim của A và xác minh hai MP4 có thật, giải mã toàn bộ thành công. Mẫu A 1080 × 1920, 4,00 giây. Mẫu B 1920 × 1080, 3,00 giây. Cả hai H.264 30 fps và AAC 48 kHz. Tôi chưa chạy lại các thao tác GUI hay kết nối tài khoản thật. Ảnh goto_step · Ảnh mở lại · MP4 A · MP4 B

Hai ca hồi quy cũ đã qua. Clip thiếu mọi mã sau khi hủy A vào Chờ gán. Hai lượt enqueue với ensure chậm được điều phối tuần tự. Tôi tái hiện thêm một trường hợp trên main module với cửa sổ giả lập. Khi X chạy lại, clip cũ mang `jobId: X` nhưng thiếu `runId` được ánh xạ sang lần chạy mới và đánh dấu hoàn tất. Cần yêu cầu mã lần chạy hoặc mã kết quả xác thực với tác vụ đã có nhiều lần chạy. Preload thu video theo DOM hiện không gửi mã lần chạy, nên luồng Muse thật có thể đẩy cả clip hợp lệ vào Chờ gán nếu chưa nối được ID từ provider. [Định tuyến theo mã](../../src/main/modules/automation/MuseLaneModule.ts) · [Preload thu clip](../../src/preload/preload-muse.ts) · [Test hồi quy](../../tests/acceptance.test.js)

Cờ `NEXUS_CDP_PORT` được đọc khi khởi động để phục vụ nghiệm thu. Mã hiện chưa giới hạn cờ ở chế độ dev. Trước khi phát hành, cần giới hạn khả năng mở cổng debug ở môi trường kiểm thử. Đợt này không đóng gói bộ cài. [Điểm cấu hình kiểm thử](../../src/main/main.ts)

## Phụ lục · Đối chiếu báo cáo Studio hợp nhất (30/11/2026)

TypeScript đạt và lần chạy lại `node --test tests/*.test.js` đạt **18/18**. Đã xem hai ảnh Studio dev và giải mã hai MP4 mới. Mẫu A 1080 × 1920, 4,00 giây. Mẫu B 1920 × 1080, 3,00 giây. Cả hai H.264 30 fps và AAC 48 kHz, giải mã hết tệp với mã 0. Việc bấm giao diện, mở lại dự án và xuất MP4 ghi nhận theo báo cáo Antigravity. Tôi chưa lặp lại thao tác GUI ở lần đối chiếu này. Báo cáo gốc · Ảnh Studio rộng · Ảnh Studio hẹp · MP4 A · MP4 B

- **Đã cải tiến Studio Chi tiết.** Có thanh dự án cuộn ngang, thanh bốn bước, ngăn AI theo dự án, thư viện bối cảnh và mẫu cài đặt. Bước xuất đọc `voiceId` của dự án trước. `NEXUS_CDP_PORT` đã giới hạn ở bản chưa đóng gói. Với job đã có nhiều lần chạy, clip chỉ mang `jobId` được chuyển Chờ gán. [Cấu hình giọng](../../src/renderer/modules/workflow/Step4MergeExportTab.tsx) · [Định tuyến](../../src/main/modules/automation/MuseLaneModule.ts) · [Cổng debug](../../src/main/main.ts)
- **Còn tách ba màn hình ở cấp ứng dụng.** `App.tsx` vẫn trả `QuickModeTab`, `CloneIdeaTab` hoặc `DetailStudioView` theo chế độ. Ảnh cho thấy phần xem của Chi tiết hiển thị lời thoại và tên clip, chưa có trình phát. Hai bộ nút ở thanh bước và cuối cột trái vẫn cùng xuất hiện. Cần một khung Studio chung, ba chế độ là phần nhập khác nhau và cùng chuyển sang bảng cảnh, trình xem và luồng xuất. [Chọn màn hình](../../src/renderer/App.tsx) · [Vùng xem](../../src/renderer/modules/workflow/DetailStudioView.tsx)
- **Job ảnh đã được xếp hàng, cần nối kết quả ảnh.** UI gửi `kind: image`, nhưng phần thu kết quả đang dùng sự kiện `muse:capturedVideo` và bộ áp dụng clip vào `videoWorkName`. Chưa thấy luồng kết quả ảnh có mã lần chạy được lưu và cập nhật `imageUrl` đúng cảnh. Test hàng đợi hiện bao phủ tác vụ/clip giả lập. Cần test từ nút tạo ảnh đến ảnh xuất hiện ở đúng cảnh và được duyệt. [Gửi yêu cầu ảnh](../../src/renderer/modules/workflow/DetailStudioView.tsx) · [Thu video](../../src/preload/preload-muse.ts) · [Áp dụng clip](../../src/shared/projectState.ts)
- **Bản nháp và thư viện cần thêm ca UI.** Tự động tạo hiện chọn một chặng theo mỗi lần bấm. Sao chép ý tưởng có lưu video mẫu theo mediaId và chuyển bản nháp vào bảng cảnh, chưa có bằng chứng phân tích transcript/khung hình thực. Test giọng hiện ghi hai ID trực tiếp vào ConfigStore. Cần ca chọn hai giọng qua thư viện rồi kiểm tra Voice ID thực sự truyền sang TTS của từng dự án, đồng thời kiểm tra nạp ảnh, bối cảnh và áp mẫu bằng nút bấm. [Điều phối từng chặng](../../src/renderer/modules/workflow/DetailStudioView.tsx) · [Test giọng](../../tests/acceptance.test.js)

Không đóng gói trong đợt này.
