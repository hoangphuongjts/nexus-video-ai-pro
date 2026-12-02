# Phương án CloneIdea đọc link video mẫu — để anh chốt (§4.4)

- Ngày: 02/12/2026 · Người chuẩn bị: Agent 4 (CloneIdea đọc link + lane video)
- Mốc code đọc: nhánh `kiem-tra-nhan-anh-muse-20261130`, commit `a1cec4b`
  ("rà kịch bản Bước 2 trong tab qua đường việc chữ đã nối").
- Worktree làm việc: `~/workspace/tmp/nexus-5agents/cloneidea`, nhánh `nexus/cloneidea`
  (không sửa checkout chính, không push).
- Tài liệu này CHỈ CHUẨN BỊ phương án. Quyết định §4.4 vẫn chờ anh — tôi không tự
  quyết thay anh, và chưa sửa code của bất kỳ phương án nào trong đợt này.

## 0. Tóm tắt một dòng

- **Đề xuất của tôi: làm phương án (b) trước, lấy (c) làm đích; đừng chọn (a) một mình.**
  Lý do: (b) đã chạy thật được trên máy Linux này (số liệu §5), không phụ thuộc
  vào hành vi không kiểm chứng được của trang web Muse; (a) đơn độc rủi ro cao
  vì chưa có bằng chứng nào cho thấy Muse (web) xem được video ở link TikTok/
  Shopee — Muse có thể không mở được link và bịa nội dung video mà không ai
  phát hiện. (c) dùng transcript local làm căn cứ đối chiếu nên an toàn nhất,
  nhưng tốn công nhất. Quyết định cuối cùng là của anh.

## 1. Hiện trạng đã đọc trong code (tại a1cec4b)

### 1.1 CloneIdea hôm nay chưa hề cho Muse xem video mẫu

Đây là phát hiện quan trọng nhất của đợt rà này, cần anh biết trước khi chốt:

- `src/renderer/modules/workflow/CloneIdeaTab.tsx`:
  - Video mẫu chỉ nhận **file local** (ô "Tải video mẫu", tối đa 40 MB), lưu qua
    `api.media.save` thành `cloneSampleVideo { name, mediaId }`. Không có ô dán
    link video mẫu.
  - Nút "Tạo bản nháp theo mẫu" (`handleAnalyzeSample`) **không phân tích video
    thật**: nó sinh kịch bản từ một mẫu câu cố định (3 cảnh viết sẵn theo
    `scriptCfg.template`), rồi ghi log "Đã phân tích video mẫu và sinh kịch bản
    cho từng sản phẩm." — câu log này **không đúng bản chất**: không có khung
    hình hay lời thoại nào của video mẫu được đọc ở bước này.
  - `queueCloneProducts` (`src/renderer/modules/workflow/cloneMuseJobs.ts`)
    gửi sang lane Muse mỗi sản phẩm một job với `prompt = scriptText` (bản nháp
    mẫu trên) + `lockedCharacters` + `lockedProductImages`. **Video mẫu không
    có trong payload** — không file, không link, không transcript.
  - Hệ quả: dòng chữ trên giao diện "Muse xem video mẫu, viết kịch bản giống
    video mẫu cho từng sản phẩm." hiện **chưa đúng với code**. Muse chỉ nhận
    kịch bản mẫu đã viết sẵn, không thấy video mẫu. Cả ba phương án dưới đây
    đều nhằm sửa đúng chỗ này.
- `api.shopRead` (`src/main/modules/scraper/ShopScraperModule.ts`, IPC
  `shop:read`) — chỉ đọc link SHOP, không đọc link video:
  - Mở cửa sổ ẩn riêng (partition `persist:shop`), tải URL, đợi 2,5 giây, đọc
    `h1` / `og:title` / `meta description`, giá bằng regex tiền Việt, ảnh tối đa
    12 (lọc avatar/icon).
  - Gặp captcha/đăng nhập (`/verify`, `captcha`, `verify to continue`) thì phát
    sự kiện `shop:captcha`, **mở cửa sổ trình duyệt cho người dùng xác minh tay**,
    trả lỗi rõ ràng. Không tự thử đi thử lại.
  - Không tải video, không chép lời.
- Đã có sẵn nền tảng cho phương án (b), nhưng nằm ở chỗ khác, chưa nối vào
  CloneIdea:
  - `src/renderer/modules/workflow/DetailStudioView.tsx` đã có
    `inspectCloneSample` (FFmpeg dò điểm cắt, lưu `inspection` gồm `durationSec`,
    `hasAudio`, `cutsSec`, `frames`) và `transcribeCloneSample`
    (`api.media.transcribeSample` → `src/main/modules/media/localSpeech.ts`,
    faster-whisper chạy local). Kết quả lưu vào `cloneSampleVideo.inspection` /
    `.transcript`, riêng theo từng dự án (test 34 khóa việc này).
  - Giới hạn hiện tại của `transcribeSample` (`src/main/main.ts`): **chỉ chép
    tối đa 120 giây đầu** (`scannedSec = min(duration, 120)`), model **`small`**,
    `localOnly: true`, ngôn ngữ chỉ `vi` / `en` / tự nhận. Video mẫu dài hơn
    120 giây thì phần sau chưa được chép lời.
  - Tab Sao chép ý tưởng (`CloneIdeaTab.tsx`) không có nút Dò/Chép lời, và nút
    "Tạo bản nháp" không dùng transcript đã chép.

### 1.2 Bắt ảnh tự động từ lane Muse (P0-3) — đã có gì trong code

- `src/preload/preload-muse.ts`:
  - `tryCaptureImage` / `tryCaptureVideo`: quét `img`/`video` trong DOM Muse qua
    `MutationObserver`; ảnh giao diện bị loại (`isUiOrComposerImage` — ảnh trong
    `form` / ô soạn / `nav` / `header` / `footer` / `aside`), ảnh nhỏ hơn 200px
    bị loại; ảnh đã thấy (`seenImages`) không xét lại; ảnh dưới 10.000 byte bỏ qua.
  - Đối chiếu ảnh theo **dấu vân tay prompt** (`matchRunForImage`, xem
    `src/shared/museImageAttribution.ts`): lấy 160 ký tự ở giữa prompt (tránh
    đầu prompt dùng chung và đuôi anchor dùng chung; prompt ngắn thì dùng toàn
    bộ), đi từ ảnh lên các phần tử cha tối đa 8 tầng, không leo qua `BODY` /
    `MAIN` / phần tử bọc `form` / ô soạn. **Chỉ gán khi đúng MỘT lần chạy khớp**;
    không khớp hoặc khớp mơ hồ đều trả `null` → ảnh vào khay "Ảnh chờ gán".
  - `handleMuseCommand`: ghi nhớ lần chạy (`promptRuns`, tối đa 10) + đánh dấu
    toàn bộ ảnh đã có trong DOM là "đã thấy" trước khi điền prompt mới.
  - Tự đính kèm ảnh tham chiếu vào ô soạn: thử 3 cách theo thứ tự — (1) gán vào
    `<input type=file>` gần ô soạn, xác nhận bằng `input.files` còn giữ đủ tệp;
    (2) sự kiện `paste` tổng hợp, xác nhận bằng số thumbnail `<img>` trong vùng
    soạn tăng lên; (3) sự kiện `drop` tổng hợp, xác nhận như cách paste. Cách
    nào cũng phải **xác nhận được mới tính thành công**; cả 3 đều thất bại thì
    báo `attachments_failed` để người dùng đính kèm tay. Người dùng vẫn bấm
    Gửi tay trong Muse.
- `src/main/modules/automation/MuseLaneModule.ts` (`handleCapturedImage` /
  `handleCapturedVideo`): chỉ nhận ảnh/clip khi có `runId` khớp đúng lần chạy
  đang mở, hoặc `jobId` khi job đó chỉ có đúng 1 lần chạy; từ chối (đưa vào khay
  chờ, không gán mò) khi: sai loại tài sản (job ảnh nhận clip và ngược lại),
  lần chạy đã hủy / đã lỗi / đã hoàn tất / đã bị thay bằng lần chạy mới, sai
  lane, thiếu mã. Ảnh trùng nội dung → `duplicateIgnored` (khay chờ chống trùng
  bằng SHA-256, tối đa 20 mục). Gán tay (`assignUnassignedImage`) và bỏ ảnh
  (`discardUnassignedImage`) kiểm tra lại lúc gán như đường nạp tay
  (`importResult`).
- Vòng canh job ảnh: sau khi gửi mà quá 5 phút không thấy ảnh thì gửi lại với
  câu lệnh mạnh hơn (`IMAGE_RETRY_DIRECTIVE`), giữ `jobId`, cấp `runId` mới,
  tối đa 3 lần gửi, rồi đánh dấu job lỗi rõ ràng thay vì treo. Lệnh gửi lại chỉ
  **điền lại vào ô chat, không tự bấm Gửi**.
- `resolveCommandAttachments`: ảnh tham chiếu trong lệnh tối đa 10 ảnh (tối đa
  5 ảnh mặt / nhân vật); ảnh sản phẩm dạng **link http(s) từ shop bị bỏ qua**
  (chỉ nhận data URL) — prompt chỉ nhắc người dùng đính kèm tay. Đây là một
  giới hạn liên quan trực tiếp tới phương án (a)/(b): ảnh shop chưa tự đính kèm
  được.

## 2. Phương án (a) — Muse xem link trong lane (kiểu Vanzo)

### Các bước cụ thể

1. Thêm ô "Link video mẫu" vào tab Sao chép ý tưởng (`CloneIdeaTab.tsx`,
   Bước 1, cạnh nút "Tải video mẫu"), chấp nhận link TikTok / Shopee Video /
   YouTube Shorts / Reels.
2. Khi xếp hàng (`queueCloneProducts`), prompt gửi Muse kèm link + yêu cầu rõ:
   "Xem video ở link này, phân tích cấu trúc/nhịp/lời thoại, rồi viết kịch bản
   cho sản phẩm mới theo đúng cấu trúc đó" (kèm thông tin sản phẩm mới như hiện
   tại).
3. Không cần tải file, không cần Whisper, không cần thêm model hay Python.
4. Người dùng vẫn duyệt kịch bản trước khi tạo video (giữ nguyên Bước 6).

### Làm được ngay trên máy Linux này

- Sửa UI + prompt là làm được ngay (chỉ là text). Không phụ thuộc công cụ ngoài.
- Không làm được trên Linux: **kiểm chứng Muse thật có xem được link hay
  không** — máy Linux này không có phiên Muse đăng nhập (theo biên bản bàn giao).

### Cần máy Windows của anh

- Toàn bộ phần kiểm chứng (§2.4): đăng nhập Muse trong lane, gửi 2–3 link mẫu
  thật (1 TikTok, 1 Shopee Video, 1 YouTube Shorts), xem Muse mô tả có đúng
  nội dung video không.

### Rủi ro / hạn chế

- **Rủi ro lớn nhất, chưa xác minh: không có bằng chứng nào cho thấy Muse
  (trang web bên thứ ba) xem được video ở link ngoài.** Muse có thể: không mở
  được TikTok (chặn bot / captcha / yêu cầu đăng nhập), chỉ đọc được trang mô
  tả mà không xem được video, hoặc trả lời chung chung. Trong repo không có
  tín hiệu nào xác nhận Muse đã xem (không có field nào trong DOM trả về).
- **Nguy cơ bịa nội dung:** nếu Muse không xem được mà vẫn trả lời như đã xem,
  kịch bản sẽ sai cấu trúc/nhịp/lời thoại của video gốc mà không có cách nào
  phát hiện từ phía Nexus — trừ khi đối chiếu với transcript local (tức là vẫn
  cần phương án (b) làm căn cứ).
- Link TikTok/Shopee mở bằng trình duyệt có thể gặp captcha: theo quy tắc nhà,
  khi đó **mở trình duyệt cho anh xác minh từ sớm, không tự thử đi thử lại
  nhiều lần** (đúng như `ShopScraperModule.readProduct` đang làm với link shop).
- Muse là web bên thứ ba, giao diện/điều khoản có thể đổi bất cứ lúc nào; đường
  này không có hợp đồng ổn định như API.
- Không có transcript lưu lại trong dự án để dùng lại (mỗi lần cần lại phải nhờ
  Muse xem lại link).

### Kiểm chứng cần làm (trên Windows, phiên Muse thật)

1. Gửi link TikTok mẫu (video sản phẩm có lời thoại, 30–60 giây) trong lane,
   yêu cầu Muse chép lại lời thoại + chia khối 10 giây.
2. Đối chiếu với transcript local (chạy phương án (b) trên cùng video) và với
   video gốc xem bằng mắt: lời thoại có đúng từng câu không? Mốc giây có đúng
   không? Cấu trúc khối có đúng không?
3. Lặp lại với 1 link Shopee Video và 1 link YouTube Shorts.
4. Tiêu chí đạt: cả 3 link đều mô tả đúng nội dung thật (lời thoại khớp
   transcript local, không bịa chi tiết không có trong video). Nếu 1/3 link
   thất bại → coi (a) là không đáng tin, không dùng một mình.

## 3. Phương án (b) — Tải video + faster-whisper chép lời + skill vanzo-script-adapter Bước 1 (đề xuất)

### Các bước cụ thể

1. **Dán link → tải về:** thêm ô "Link video mẫu" vào tab Sao chép ý tưởng;
   main dùng `yt-dlp` tải video về `@work/` (file local, giữ giới hạn 40 MB như
   hiện tại; video vượt giới hạn thì báo rõ và gợi ý tải bản thấp hơn / cắt
   ngắn). TikTok thêm `--no-check-certificates --socket-timeout 120` (đã xác
   minh trên máy này, xem §5).
2. **Tách tiếng + trích khung hình:** FFmpeg tách audio thành WAV mono 16 kHz
   (đúng chuẩn `localSpeech.ts` yêu cầu) và trích khung hình (1 khung / 10 giây,
   hoặc theo điểm cắt của `inspectSampleVideo` đã có).
3. **Chép lời:** faster-whisper local (model `small` như `transcribeSample`
   đang dùng, hoặc `base` cho nhanh / `medium` cho chính xác hơn — xem số liệu
   §5), kèm word timestamps để có mốc giây từng từ. Lưu transcript + khung hình
   vào `cloneSampleVideo` (schema đã có, riêng theo dự án).
4. **Phân tích Bước 1 theo skill `vanzo-script-adapter`** (`~/workspace/custom-skills/vanzo-script-adapter/SKILL.md`):
   thông tin chung (thời lượng, dạng video, hình thức, giọng, tốc độ nói, bối
   cảnh, góc máy, nhịp cắt), lời thoại nguyên văn kèm mốc giây, chia khối
   10 giây (vai trò / hình / lời thoại từng khối), công thức rút ra. Kết quả
   Bước 1 trình cho anh duyệt (đúng nhịp skill: làm từng bước, chờ anh giữa các
   bước), rồi mới sang Bước 2 viết kịch bản cho sản phẩm mới.
5. **Nối vào CloneIdea:** nút "Tạo bản nháp theo mẫu" đổi sang dùng transcript +
   khung hình thật thay cho mẫu câu cố định hiện tại; transcript được dùng làm
   căn cứ để viết kịch bản (không bịa thông số/giá — đúng quy tắc skill).

### Làm được ngay trên máy Linux này

- **Đã thử nghiệm được toàn bộ chuỗi tải → WAV → Whisper → khung hình** (số
  liệu thật ở §5). Công cụ đều có sẵn: `yt-dlp` (qua `PYTHONPATH`), `ffmpeg`
  hệ thống, `faster-whisper 1.2.1` tại `~/workspace/fw/` (model `tiny`/`base`/
  `small`/`medium` đã có trong cache Hugging Face, chạy offline được).
- Đã có sẵn trong Nexus: `inspectSampleVideo` (dò điểm cắt), `transcribeSample`
  + `localSpeech.ts` (faster-whisper, đã vá decode WAV bằng wave+numpy — đúng
  bản vá của nhà, vì `decode_audio` của faster-whisper 1.2.1 lỗi với `av`
  19.0.2). Việc cần làm thêm là: bước tải link → file local, rồi dùng lại đúng
  hai hàm trên; nối transcript vào tab CloneIdea thay cho mẫu cố định.

### Cần máy Windows của anh

- Python + faster-whisper trên máy Windows: Nexus gọi `python -c` qua
  `NEXUS_PYTHON` hoặc `python` trong PATH (`localSpeech.ts`); máy anh cần có
  Python và gói `faster-whisper` (pip install), model Whisper tải lần đầu cần
  mạng (sau đó chạy offline nhờ cache). **Chưa kiểm chứng trên Windows** — cần
  chạy thử `transcribeSample` thật trên máy anh 1 video mẫu.
- Nghe/đọc thử kết quả Bước 1 bằng mắt/tai để chốt chất lượng phân tích.

### Rủi ro / hạn chế

- **Tải TikTok có thể bị chặn:** `yt-dlp` đi thẳng CDN nên lần thử 02/12 thành
  công, nhưng TikTok có thể chặn theo IP/thời điểm hoặc yêu cầu captcha với
  link khác. Khi tải thất bại: báo rõ lỗi, gợi ý anh tải tay file rồi nạp local
  (đường local hiện tại vẫn giữ). Không tự thử đi thử lại nhiều lần.
- **Whisper `medium` chậm trên CPU:** 60 giây audio mất 97,2 giây (chậm hơn thời
  gian thực); video 6 phút ước tính ~9–10 phút (xem §5). Nên mặc định dùng
  `small` (như `transcribeSample` hiện tại) hoặc `base`, chỉ dùng `medium` khi
  cần chính xác từng từ. Máy Windows của anh có thể nhanh/chậm khác máy Linux
  này — cần đo lại trên máy anh.
- **Video dài hơn 120 giây:** `transcribeSample` hiện tại chỉ chép 120 giây đầu.
  Muốn chép hết video dài thì phải nâng giới hạn này (và chấp nhận thời gian
  chờ dài hơn) — là một quyết định nhỏ cần ghi rõ khi triển khai, không tự ý
  đổi ngầm.
- **Video ít lời thoại / nhiều nhạc:** transcript sẽ thưa (video thử nghiệm §5
  là hoạt hình thiếu nhi nhiều nhạc, 60 giây đầu chỉ có 1–2 câu). Khi đó phải
  dựa thêm vào khung hình trích ra; phân tích hình ảnh vẫn cần người (hoặc
  Muse) xem khung hình, Whisper không thay được.
- **Giới hạn 40 MB:** video TikTok 720p ~6 phút đã 27,6 MB; video dài hơn hoặc
  1080p có thể vượt. Cần xử lý rõ: tải bản thấp hơn hoặc báo vượt giới hạn.
- **Bản quyền:** chỉ dùng transcript/phân tích nội bộ để viết kịch bản mới cho
  sản phẩm mới; không re-upload video gốc, không sao chép danh tính giọng người
  trong video mẫu (đúng ranh giới skill vanzo-script-adapter).

## 4. Phương án (c) — Cả hai

### Các bước cụ thể

- Làm đủ phương án (b) trước (tải + transcript + khung hình + Bước 1).
- Khi xếp hàng sang lane Muse, prompt kèm **cả link lẫn transcript + mô tả
  khung hình**: "Xem video ở link này; đối chiếu với lời thoại đã chép dưới
  đây; viết kịch bản theo đúng cấu trúc đó".
- Transcript local là căn cứ đối chiếu: nếu Muse mô tả sai lệch transcript thì
  biết ngay là Muse không xem được link (hoặc bịa), và kịch bản vẫn có
  transcript đúng để dựa vào.

### Làm được ngay / cần Windows / rủi ro

- Làm được ngay trên Linux: phần (b) (đã thử thật). Phần (a) chỉ kiểm chứng
  được trên Windows (phiên Muse thật).
- Cần Windows: toàn bộ kiểm chứng §2.4, cộng kiểm chứng (b) trên Windows (§3).
- Rủi ro: tốn công nhất (làm cả hai đường, hai lần kiểm chứng); nhưng an toàn
  nhất — mỗi đường bù cho điểm yếu của đường kia: (a) cho thêm mô tả hình ảnh
  mà transcript không có (nếu Muse xem được thật), (b) cho căn cứ đúng để phát
  hiện Muse bịa.
- Thứ tự triển khai đề xuất (nếu anh chọn (c)): làm (b) trước, chạy thật trên
  Windows, rồi mới thử (a); chỉ giữ phần (a) trong prompt khi kiểm chứng §2.4
  đạt — nếu Muse không xem được link thì prompt chỉ gửi transcript (tức là
  rơi về (b) thuần).

## 5. Thử nghiệm thật trên máy Linux này (02/12/2026)

Video thử: TikTok `@toonyjoykids`, video `7703535394062650646` (hoạt hình thiếu
nhi, đã từng teardown ngày 24/11/2026). Lệnh tải:

```text
PYTHONPATH=/home/hatch/.local/lib/python3.12/site-packages python3 -m yt_dlp \
  --no-check-certificates --socket-timeout 120 \
  -f "bv*[height<=720]+ba/b[height<=720]" --merge-output-format mp4 \
  -o "sample-tiktok-%(id)s.%(ext)s" \
  "https://www.tiktok.com/@toonyjoykids/video/7703535394062650646"
```

| Hạng mục | Số liệu thật |
|---|---|
| Video tải về | 27.634.228 byte (~27,6 MB), 1280×720 HEVC 30 fps, audio mp3, dài **356,1 giây** |
| Thời gian tải | **24,2 giây** (video ~9 s + audio ~6 s + merge) |
| Tách audio | FFmpeg → WAV mono 16 kHz 16-bit, 11.396.234 byte cho toàn bộ 356 giây |
| Trích khung hình | `fps=1/10, scale=640:-1` → **36 khung** cho 356 giây; cả bước cắt WAV 60 s + trích khung hết **~41 giây** |
| faster-whisper `base`, 60 s đầu | **9,8 giây** wall (6,1× thời gian thực); ngôn ngữ `en` (p=0,702); 1 đoạn: "I don't know, I don't know, I don't know." (5,9–8,2 s); có word timestamps |
| faster-whisper `medium`, 60 s đầu | **97,2 giây** wall (0,62× thời gian thực — chậm hơn thời gian thực); ngôn ngữ `en` (p=0,808); 2 đoạn: "PLEASE LIKE, COMMENT, SHARE, AND SUBSCRIBE." (7,0–8,4 s), "THANKS FOR WATCHING." (16,7–17,4 s); có word timestamps |

Lưu ý khi đọc số liệu:

- Video này nhiều nhạc, ít lời thoại nên transcript thưa là **đúng bản chất
  video**, không phải Whisper sai. Video sản phẩm có người nói liên tục sẽ cho
  transcript đầy đủ hơn nhiều.
- `medium` chính xác hơn `base` ở đoạn này (bắt được cả 2 câu kêu gọi cuối
  video mà `base` bỏ sót), nhưng chậm gấp ~10 lần. Với video sản phẩm 30–60
  giây: `base`/`small` chỉ mất ~10–20 giây, `medium` mất ~1,5–3,5 phút.
- Decode WAV trong thử nghiệm dùng đúng bản vá của nhà (đọc bằng `wave` +
  `numpy`, đưa mảng `float32` cho model), không truyền đường dẫn file cho
  `decode_audio` (lỗi với `av` 19.0.2). Script thử nghiệm lưu tạm tại
  `/tmp/cloneidea-exp/whisper_test.py` (không đưa vào repo).
- Model chạy offline hoàn toàn (`HF_HUB_OFFLINE=1`, model đã có trong cache
  `~/.cache/huggingface`: `tiny`/`base`/`small`/`medium`).

## 6. Kiểm chứng bắt ảnh tự động từ lane Muse (P0-3)

### 6.1 Đã xác minh trên Linux (code + test thật, 02/12/2026)

Baseline worktree `nexus/cloneidea` tại `a1cec4b` (chưa sửa code nào):

- `npm run typecheck`: exit 0.
- `npm test`: **51/53 pass**. Chỉ 2 lỗi có sẵn, đúng như biên bản bàn giao:
  test 1 (FFmpeg render thật — thiếu filter `drawtext` trong ffmpeg-static trên
  Linux) và test 32 (Timeline GHÉP — 32 khung hình thay vì 38). Không sửa test
  để cho qua.
- `npm run build`: đạt (Vite, JS 451,97 kB).
- Các test liên quan trực tiếp tới bắt ảnh / CloneIdea đều PASS:
  - Test 7 — lane bận thì khóa lane, kết quả muộn/sai thứ tự về đúng dự án gốc.
  - Test 11 — hàng đợi 2 lane: 2 chạy / 2 chờ, xong/lỗi thì tiến tiếp, không
    trùng, khôi phục sau gián đoạn.
  - Test 11b — mở cùng hồ sơ Muse dùng chung một cửa sổ, bỏ qua sự kiện từ cửa
    sổ cũ bị thay.
  - Test 12 — clip muộn thiếu `jobId` sau khi hủy A → vào Chờ gán; C vẫn chạy
    tới khi clip đúng của C về.
  - Test 13 — `enqueueBatch` đồng thời + `ensure()` chậm: không mất job nào,
    hủy trong lúc mở phiên và `runId` retry cũ đều xử lý đúng.
  - Test 15 — ảnh A/B muộn: ảnh muộn của A đã hủy không bao giờ vào B; ảnh
    trùng bỏ qua; ảnh không mã vào Chờ gán.
  - Test 15b — khay "Ảnh chờ gán": trùng bỏ qua, gán tay vào job đang chạy thì
    về đúng cảnh, gán vào job đã xong thì từ chối, bỏ ảnh thì xóa.
  - Test 15c — vòng canh: không thấy ảnh thì gửi lại giữ `jobId` đổi `runId`,
    quá giới hạn thì đánh dấu job lỗi rõ ràng thay vì treo.
  - Test 15d — dấu vân tay prompt: prompt ngắn dùng toàn bộ, prompt dài lấy 160
    ký tự giữa; chỉ đúng 1 lần chạy khớp mới trả về, mơ hồ/không khớp trả null.
  - Test 16 — CloneIdea: Tạo 2 video → 2 job riêng; gọi lại → 0 job (chống xếp
    trùng); thử lại giữ `jobId`; lane không nhận việc thì cả 2 vẫn chờ riêng.
  - Test 18 — đính kèm ảnh tham chiếu: resolve data URL + mediaId thành base64,
    cap 5 ảnh/nhân vật và 10 ảnh/lệnh, lược byte trùng trong lệnh, gửi lại mang
    đúng ảnh cũ.
- Đường lỗi đã rà bằng đọc code (khớp với test trên):
  - **Muse bận:** `send()` trả `{ ok: false, busy: true }` khi lane đang có task;
    `_dispatchAvailableLanes` giữ job trong `batchQueue`, trạng thái `queued`
    ("Chờ lane"), không mất job, không gửi chồng.
  - **Hết quota:** `updateAccount(id, { status: 'quota' })` → `holdWorkerTask`
    giữ task ở trạng thái `awaitingReconcile` (giữ nguyên `jobId`/`runId`, bước
    "Chờ đối soát Muse. Nạp kết quả đã tải hoặc hủy nếu Muse chưa nhận."); lane
    không nhận job mới khi tài khoản ở trạng thái `quota` / `need_login` /
    `error` / `paused`. Khôi phục tài khoản lỗi theo backoff 30 giây → tối đa
    300 giây (`scheduleAccountRecovery` / `recheckNextAccount`); tài khoản hết
    lượt cần người dùng xác nhận đã có lượt trở lại (`checkAccount` với
    `confirmQuota`).
  - **Ảnh không về:** vòng canh 5 phút × tối đa 3 lần gửi lại (chỉ điền lại
    prompt, không tự bấm Gửi), rồi đánh dấu job lỗi rõ ràng.
  - **Gán nhầm job:** bị chặn ở 3 lớp — preload chỉ gán khi dấu vân tay khớp
    đúng 1 lần chạy; main chỉ nhận khi `runId` khớp lần chạy đang mở (hoặc
    `jobId` khi job chỉ có 1 lần chạy); `activeRunIdByJobId` phải trỏ đúng
    `runId` đó. Ảnh sai lane / sai loại / đã hủy / đã thay lần chạy mới đều vào
    khay chờ.
  - **Ảnh trùng:** khay chờ chống trùng bằng SHA-256 nội dung; ảnh đã hoàn tất
    gửi lại → `duplicateIgnored`, không phát thêm sự kiện `muse:imageCaptured`.
  - **Tài khoản agent:** lane video bỏ qua tài khoản đã chỉ định cho agent
    (`send()` trực tiếp bị từ chối, `availableWorkers()` bỏ qua, gỡ tài khoản bị
    chặn khi đang chỉ định); job chữ bị `enqueueBatch` từ chối (test 22).

### 6.2 Chưa xác minh — cần phiên Muse thật trên Windows của anh

Tất cả các mục dưới đây đều **chưa xác minh** (chỉ kiểm chứng trên mock
composer / test mô phỏng). Cần làm trên máy Windows, phiên Muse đã đăng nhập:

1. **Ảnh tự động có về qua `MutationObserver` trên DOM thật của Muse không?**
   - DOM thật của Muse có render ảnh kết quả dưới dạng `<img>` mà preload quét
     được không, hay ảnh nằm trong canvas / shadow DOM / blob URL?
   - `fetch(src)` trong `tryCaptureImage` có bị chặn CORS không? (Nếu bị chặn,
     code hiện xóa `src` khỏi `seenImages` và sẽ thử lại ở mỗi lần quét — cần xem
     có spam request không.)
   - Các bước: tạo 1 ảnh cảnh trong lane, xem ảnh có tự vào cảnh ở trạng thái
     "Chờ duyệt" không (không bấm "Nạp ảnh kết quả Muse"); kiểm tra log main có
     `muse:capturedImage` không.
2. **Dấu vân tay prompt có khớp trên DOM thật không?**
   - Tin nhắn người dùng trong đoạn hội thoại Muse có hiển thị đủ đoạn 160 ký
     tự giữa prompt không, hay Muse cắt ngắn / thu gọn / render theo định dạng
     khác khiến `text.includes(fingerprint)` không khớp?
   - Các bước: gửi 2 job ảnh liên tiếp 2 cảnh khác nhau trên cùng lane, xem ảnh
     có về đúng cảnh không; nếu ảnh vào khay "Ảnh chờ gán" thì ghi rõ lý do
     (không khớp / khớp mơ hồ).
3. **Ca A/B ảnh muộn trên phiên thật** (mục §3.1 của prompt): 2 dự án A/B, ảnh A
   đến muộn sau khi B đã nhận cùng lane; xác nhận ảnh A không ghi vào B (giống
   test 15 nhưng trên phiên thật). Ghi kết quả vào
   `docs/nexus-vanzo/sua-loi-p0-20261130.md` theo mẫu ca thật / mô phỏng / còn
   thiếu.
4. **3 cách đính kèm ảnh tham chiếu vào ô soạn thật** (input file / paste /
   drop): ô soạn thật của Muse có `<input type=file>` không? Handler paste/drop
   của app có nhận sự kiện tổng hợp không, hay app kiểm tra sự kiện thật?
   - Các bước: tạo ảnh 1 nhân vật đã khóa (3–5 ảnh mặt), gửi job ảnh, xem ảnh
     tham chiếu có hiện trong ô soạn không (báo `attachments_attached` kèm cách
     nào) hay rơi về `attachments_failed` → đính kèm tay. Sau đó xem mặt có giữ
     qua 2–3 cảnh không (vẫn duyệt tay từng ảnh trước khi làm video).
5. **Vòng canh gửi lại trên phiên thật:** job ảnh 5 phút không thấy ảnh → có
   gửi lại với câu lệnh mạnh hơn không? Có đánh dấu job lỗi sau 3 lần không?
6. **Nạp tay vẫn là đường dự phòng đáng tin:** nút "Nạp ảnh kết quả Muse"
   (`importResult`, kiểm tra `runId` còn đúng lúc chọn tệp + lúc nhận tệp) đã
   được kiểm chứng trên Electron dev; giữ nguyên đường này cho tới khi 1–5 đạt.

### 6.3 Điểm yếu / giới hạn tìm thấy khi rà (chưa sửa — ghi lại để anh biết)

- **CloneIdea chưa cho Muse xem video mẫu** (§1.1) — đây là vấn đề của quyết
  định §4.4, không phải bug lặt vặt.
- **`tryCaptureImage` thử lại vô hạn khi `fetch(src)` lỗi:** `catch` xóa `src`
  khỏi `seenImages`, nên lần quét sau sẽ thử tải lại ảnh đó. Với ảnh bị chặn
  CORS trên DOM thật, điều này có thể thành vòng lặp tải lại. Chưa đo thật vì
  chưa có phiên Muse thật; cần quan sát ở ca §6.2.1.
- **Handler không lọc ảnh theo kích thước/nội dung khi có mã `runId` hợp lệ:**
  test 15 bước 8 đã ghi lại — ảnh PNG 1×1 kèm `runId` hợp lệ vẫn được nhận.
  Hôm nay không có bộ bắt tự động nào chạy thật nên ảnh giao diện không tự lọt
  vào; khi bắt tự động chạy thật thì cần xem lại điểm này.
- **Khay "Ảnh chờ gán" + `batchQueue` + các `Set` theo dõi chỉ nằm trong bộ nhớ
  main:** khởi động lại app thì khay chờ mất (file trong `@work/` còn nhưng
  mapping mất), hàng đợi main mất theo. Chỉ `quickJobs` (renderer, lưu trong
  `projects`) còn lại — xem §7.
- **Ảnh sản phẩm dạng link http(s) từ shop không tự đính kèm được** (§1.2):
  `resolveCommandAttachments` bỏ qua link, prompt chỉ nhắc đính kèm tay.

## 7. Đánh giá độ tin cậy của lane video nói chung

Dựa trên code `MuseLaneModule.ts`, `projectState.ts`, `AppContext.tsx` và test
hiện có (không có phiên Muse thật để đo thêm):

### 7.1 Giữ trạng thái khi Muse bận / hết quota — TỐT (đã khóa bằng test)

- Điều phối có chống nhận trùng nhiều lớp: `reservingLanes` (giữ chỗ trước khi
  mở phiên), `openingLanes` (dùng chung một lượt khởi tạo cho mỗi lane — nút Mở
  phiên và hàng đợi không mở 2 cửa sổ), cờ `isDispatching` + `dispatchRequested`
  (không chạy 2 vòng điều phối chồng nhau), `maxConcurrent` từng tài khoản +
  `globalConcurrency` toàn hệ thống.
- Tài khoản ở trạng thái `paused` / `quota` / `need_login` / `error` thì
  `_dispatchAvailableLanes` bỏ qua; job lỗi mở phiên không bị xóa khỏi hàng đợi
  mà giữ trạng thái `queued` với lỗi rõ ("Chờ tài khoản Muse khác hoặc kiểm tra
  lại phiên").
- Tác vụ đang chạy mà cửa sổ gặp sự cố (unresponsive / render-process-gone /
  tải trang lỗi / đóng cửa sổ) thì `holdWorkerTask` chuyển sang
  `awaitingReconcile`: giữ nguyên `jobId`/`runId`, không gửi lại tự động, chờ
  người dùng đối soát (nạp kết quả đã tải hoặc hủy). Lỗi muộn của cửa sổ cũ
  không ảnh hưởng cửa sổ mới (test 11b).
- Khôi phục tài khoản lỗi theo backoff 30 giây → nhân đôi → tối đa 300 giây;
  chỉ rà lại khi còn job chờ tài khoản đó.
- Test khóa hành vi: 7, 11, 11b, 12, 13, 15c, 24 (phòng Marketing đối soát
  việc đang chạy khi khởi động lại).

### 7.2 Không trùng lặp khi khởi động lại — TỐT ở phía renderer, CÓ GIỚI HẠN ở phía main

- Phía renderer (đã khóa bằng test 3, 24, 27): `restoreProjectsState`
  (`projectState.ts`) chuyển mọi `quickJob` đang `running` / `queued` thành
  `interrupted` với bước "Bị gián đoạn khi tắt app — cần xử lý / Thử lại".
  Job `interrupted` **không tự chạy lại** — phải bấm Thử lại tay, và thử lại
  giữ nguyên `jobId` (test 16, test 4 QuickMode). `applyQuickJobStatusToProjects`
  chặn cập nhật trạng thái cũ đè lên job đã `done`, và chặn cập nhật từ `runId`
  cũ khi job đã sang lần chạy mới.
- Phía main (giới hạn): `batchQueue`, `activeTaskByLane`, `runsByRunId`,
  `completedJobIds`/`completedRunIds`, khay "Ảnh chờ gán" đều chỉ nằm trong bộ
  nhớ tiến trình main — **khởi động lại app là mất**. Chỉ tài khoản
  (`muse:accounts`) và giới hạn đồng thời (`muse:globalConcurrency`) được lưu
  vào `ConfigStore`. Hệ quả thực tế:
  - Job đang `running` lúc tắt app: sau khởi động lại thành `interrupted` ở
    renderer, main không còn biết job đó — Thử lại tay sẽ xếp hàng mới, không
    gửi trùng job cũ (vì job cũ không còn trong main). An toàn, nhưng không tự
    tiếp tục.
  - Ảnh/clip trong khay "Ảnh chờ gán" lúc tắt app: file còn trong `@work/` nhưng
    mapping trong bộ nhớ mất → sau khởi động lại không còn gán được từ khay.
    Cần gán xong hoặc nạp tay trước khi tắt app.
- Chống trùng trong một phiên: `enqueueBatch` bỏ qua job đã có trong
  `batchQueue` / đang chạy / đã hoàn tất (theo `jobId`); `cloneMuseJobs` và
  `museSceneJobs` kiểm tra `quickJobs` đang `queued`/`running` + cờ `submitting`
  trong lúc gửi; `completedRunIds`/`completedJobIds` chặn áp trùng kết quả.
  Test khóa: 11, 13, 16, 4.

### 7.3 Kết luận độ tin cậy lane

- Logic giữ trạng thái và chống trùng **đã được thiết kế cẩn thận và khóa bằng
  test mô phỏng** (đặc biệt là test 11–13, 15–15d, 16). Điểm mạnh nhất: mọi
  đường gán ảnh/clip đều yêu cầu mã `runId`/`jobId` đúng và kiểm tra lại ở
  thời điểm áp dụng; mọi trường hợp mơ hồ đều rơi về khay chờ / nạp tay thay
  vì gán mò.
- Điểm yếu còn lại đều nằm ở **ranh giới với web Muse thật** (DOM thật, CORS,
  ô soạn thật, Muse có xem được link không) — những thứ không thể xác minh bằng
  test mô phỏng trên máy Linux này. Cho tới khi các ca §6.2 chạy đạt trên
  Windows, **nhận ảnh tự động = CHƯA XÁC MINH** và nút "Nạp ảnh kết quả Muse"
  vẫn là đường đáng tin.

## 8. Việc KHÔNG làm trong đợt này (theo phân công)

- Không động vào bố cục / splitter tab AI Agent (luồng 6 làm riêng).
- Không động giọng nói hay việc chữ.
- Không sửa `resources/skills/video_production_master.md`.
- Không sửa code phương án (a)/(b)/(c) — chỉ chuẩn bị tài liệu để anh chốt.
- Không push: mọi thay đổi chỉ commit local trong worktree `nexus/cloneidea`.

## 9. Đề nghị anh chốt

1. **Chọn phương án (a), (b) hay (c)** cho CloneIdea đọc link video mẫu (§4.4).
   Đề xuất của tôi: **(b) trước, đích là (c)** — lý do ở §0.
2. Nếu chọn (b) hoặc (c): có đồng ý nâng giới hạn chép lời `transcribeSample`
   từ 120 giây đầu lên toàn bộ video mẫu (với thời gian chờ tương ứng) không,
   hay giữ 120 giây?
3. Nếu chọn (b) hoặc (c): model Whisper mặc định dùng `small` (như hiện tại),
   `base` (nhanh hơn) hay `medium` (chính xác hơn nhưng chậm hơn thời gian thực
   trên CPU)?
4. Sau khi chốt, luồng triển khai sẽ: (i) thêm bước tải link → file local,
   (ii) nối transcript + khung hình vào tab CloneIdea thay cho mẫu cố định,
   (iii) kiểm chứng trên Windows theo §6.2 (phiên Muse thật) + kiểm chứng
   `transcribeSample` trên Windows.

---

### Phụ lục — File và lệnh đã dùng để kiểm chứng (02/12/2026)

- Worktree: `git worktree add ~/workspace/tmp/nexus-5agents/cloneidea -b nexus/cloneidea a1cec4b`
  (node_modules symlink từ checkout chính thay vì `npm install`).
- `npm run typecheck` → exit 0. `npm test` → 51/53 pass (chỉ lỗi có sẵn test 1
  + test 32). `npm run build` → đạt.
- Thử nghiệm tải + Whisper: xem §5 (file thử tạm `/tmp/cloneidea-exp/`,
  không đưa vào repo).
- File đọc chính: `CloneIdeaTab.tsx`, `cloneMuseJobs.ts`, `museSceneJobs.ts`,
  `MuseLaneModule.ts` (1556 dòng), `preload-muse.ts`, `museImageAttribution.ts`,
  `ShopScraperModule.ts`, `localSpeech.ts`, `projectState.ts`,
  `AppContext.tsx`, `DetailStudioView.tsx` (phần video mẫu),
  `docs/nexus-vanzo/sua-loi-p0-20261130.md` (test 15/16),
  `~/workspace/custom-skills/vanzo-script-adapter/SKILL.md`.
