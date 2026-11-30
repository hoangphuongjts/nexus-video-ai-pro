# Báo cáo kiểm tra nút bấm Nexus Video AI Pro 1.0.0 so với Vanzo 1.4.29

> **Cập nhật 30/11/2026:** Xóa cảnh đã có xác nhận và hàng đợi đã nối vào Sao chép ý tưởng trong Studio. Nhận ảnh tự động qua Muse còn mở. Dùng nút Nạp ảnh kết quả Muse theo tác vụ. [Biên bản sửa và kiểm chứng](sua-loi-p0-20261130.md).

- **Ngày:** 30/11/2026
- **Nexus:** repo `hoangphuongjts/nexus-video-ai-pro`, commit `6f405cb`
- **Vanzo:** v1.4.29, khảo sát ngày 29/11/2026 trên máy của anh
- **Ảnh Vanzo:** 28 file JPEG 1266×798 (6,5 MB) tại `vanzo-1.4.29/` trong cùng thư mục với báo cáo này, lấy từ commit `63dce78` ("docs: add 28 redacted Vanzo 1.4.29 reference screenshots")

## Phạm vi và phương pháp

- **Audit nút bấm Nexus: chỉ đọc code.** Không chạy, không cài, không build, không test gì từ repo. Không dùng tài khoản Muse/TTS thật. Không bấm UI Electron của Nexus — mọi kết luận về Nexus là đọc code (handler → IPC/module → phản hồi).
- **Phía Vanzo: xem trực tiếp từng ảnh trong 28 ảnh** (đọc file ảnh, không chỉ dựa vào tài liệu khảo sát). Đối chiếu nhãn nút, trạng thái bật/tắt, bố cục, thứ tự mục cấu hình, nút mờ/disabled, dòng chữ gợi ý trong ảnh với tài liệu khảo sát `docs/nexus-vanzo/khao-sat-vanzo-1.4.29.md`.
- **Video thao tác Vanzo: ĐÃ xem cả 3 video + 3 ảnh PNG** (link Drive anh gửi 30/11 trong khung chat — trong repo không có link này). Xem §7. Âm thanh cả 3 video chỉ có nhạc nền, không có lời thuyết minh; mọi kết luận lấy từ hình.

## Kết quả tổng quát

- **66 nút bấm/hành động đã audit:** 49 NỐI THẬT · 6 NỐI MỘT NỬA · 4 CHỈ MỞ MÀN HÌNH · 4 BẢN NHÁP-GIẢ LẬP · 3 CHƯA NỐI.
- **6 nhận định cũ trong tài liệu được kiểm chứng lại:** 5 ĐÃ SỬA, 1 ĐÃ SỬA MỘT NỬA (xem §4). Thêm 3 nhận định cũ khác cũng xác nhận ĐÃ SỬA (hàng đợi job thứ 3, suy giới tính từ vùng miền, top bar tràn).
- **3 phát hiện quan trọng nhất:** (1) nút "LÀM MỚI" xóa toàn bộ cảnh; (2) CloneIdea "TẠO N VIDEO" gửi mù tới lane-1, không theo dõi được; (3) job ảnh không có đường về tự động — preload chỉ bắt video.

---

## §0. Đối chiếu 28 ảnh Vanzo với tài liệu khảo sát

### §0.1. Kết luận chung: tài liệu khảo sát chính xác gần như toàn bộ

Đã xem trực tiếp cả 28 ảnh và đối chiếu từng mục với tài liệu khảo sát. **Không phát hiện mâu thuẫn nội dung nào đáng kể** — mọi mục lớn trong tài liệu đều có mặt trong ảnh đúng như mô tả:

- 3 chế độ làm video (ảnh 01: Làm nhanh / Chi tiết / Sao chép ý tưởng, kèm mô tả chi tiết từng chế độ).
- 7 mẫu kịch bản (ảnh 13 thấy 6 mục + thanh cuộn — mục thứ 7 "Review sản phẩm (có TVC)" nằm dưới vùng cuộn, khớp tài liệu).
- 6 phong cách hình ảnh (ảnh 15: Vlog thực tế, Điện ảnh, Review sản phẩm, Livestream bán hàng, Hoài cổ 90s, Hoạt hình 3D).
- 3 biểu cảm (ảnh 16: Tự nhiên điềm đạm / Vui tươi năng động / Chuyên gia điềm tĩnh).
- 8 giọng Bắc (ảnh 20/27/28: Nữ Chuẩn, Nữ Bạn bè, Nữ Dịu dàng, Bé gái Hà Nội, Bé trai Hà Nội, Nam Chuẩn, Nam Tâm sự, Nam Trẻ trung).
- 3 vùng miền (ảnh 19: Bắc / Nam Sài Gòn / Miền Tây); 9 ngôn ngữ + Tự nhận (ảnh 18).
- Ghép phim: phụ đề 3 kiểu (TikTok / Cổ điển / Nền đen) + màu chữ Trắng/Vàng, end card +2,5 giây, logo shop + vị trí, tốc độ 1x/1.15x/1.25x, nhạc MP3/M4A/WAV, nút GHÉP LẠI (ảnh 04).
- Tài khoản: 10/20, tổng 3 việc (nên dùng), mỗi tài khoản tối đa 8 việc, tài khoản hết lượt nghỉ 3 giờ, gợi ý tối đa 3 việc với máy 8 GB RAM (ảnh 06).
- Thống kê: 12 hôm nay / 64 trong 7 ngày / 152 tổng video / 246 phút tổng thời lượng (ảnh 07).
- Thư viện nhân vật: thẻ Dùng/Sửa/Xóa; form tạo nhân vật hỏi 1–3 ảnh khuôn mặt, tên, giới tính, độ tuổi, vùng miền, giọng, biểu cảm, trang phục + nút "Tạo ảnh bằng AI" (ảnh 09–12).
- Bối cảnh chỉ có 2 lựa chọn: "Bối cảnh: AI tự chọn" và "Lung mat reference" (ảnh 26) — tài liệu đã ghi đúng nhãn này và ghi rõ giao diện không giải thích ý nghĩa của nó.
- Cảnh báo đỏ "Đã buộc dừng lập kịch bản. Bấm "Lập kịch bản" để làm lại." (ảnh 02, 03, 14…) — tài liệu §11 đã nhắc, và ảnh cho thấy cảnh báo này hiện ngay cả khi các cảnh đã đủ 6/6.

### §0.2. Những gì THẤY trong ảnh mà tài liệu khảo sát không nhắc tới

1. **Mỗi thẻ cảnh có số từ thoại** — "ý chính - 27 từ", "ý chính - 19 từ" (ảnh 02) — giúp ước lượng thoại có vừa ~10 giây/cảnh không. Tài liệu không nhắc tới chỉ số này.
2. **Badge trạng thái trên từng thumbnail cảnh** — "Ảnh xong" / "Video xong" (màu xanh lá) ngay trên ảnh và video của cảnh (ảnh 02, 03). Video cảnh có trình phát đầy đủ (play, âm lượng, toàn màn hình, menu ⋮) và nút "Ảnh cũ (1)" để xem lại ảnh cũ, kèm các nút tải/xem ảnh.
3. **Dòng trạng thái nhân vật/giọng đang dùng** ở đầu cột trái: "Đang dùng Thu Hà 35 giọng, vùng miền, biểu cảm theo nhân vật." (ảnh 03, 26).
4. **Mục "LỜI THOẠI" là một khu vực riêng trong cột trái**, có nút chuyển "Không thoại / Có thoại" (ảnh 17), rồi mới tới ngôn ngữ, vùng miền, giọng, mục nâng cao, kỹ thuật. Tài liệu mô tả các mục này nhưng không nói rõ chúng nằm chung một cột trái cuộn dài với thứ tự: tư liệu tham chiếu → kiểu video → phong cách hình ảnh → biểu cảm → ý tưởng → lời thoại → nâng cao → kỹ thuật → cảnh báo đỏ → TỰ ĐỘNG TẠO → checklist 4 bước.
5. **Hàng "NÂNG CAO · VỪA · TỰ CHỌN · TỰ NHIÊN" là bản tóm tắt thu gọn** của mục nâng cao (ảnh 17, 22): tốc độ nói = Vừa, hook = Tự chọn, cách nói = Tự nhiên. Bấm vào mới mở ra tốc độ nói (Chậm rãi/Vừa/Nhanh), kiểu mở đầu hook cảnh 1, lời kêu gọi cuối video.
6. **Thư viện nhân vật có sẵn nhân vật động vật/hoạt hình** — Rắn Latiao, Ếch Guagua, Càng (cua), Lời (cá), Chuông (rắn), Lửng, Báo, người que (ảnh 10, 11) — và tất cả đều mang hồ sơ giọng như nhân vật người ("Nữ · 25-30 · Nữ Hà Nội (Chuẩn)"). Có mã preset F01/M01/M02 (F01 Yuna, M01 Jun, M02 Ren); nhân vật "Gia Huy 24" có badge "Questioning Satchel".
7. **Form tạo nhân vật có placeholder cụ thể**: tên "VD: Linh", mô tả thêm "VD: tóc dài uốn nhẹ, đeo kính" (ảnh 12).
8. **Tài khoản Muse: mỗi tài khoản có checkbox "Nhận việc"**, nút "Kiểm tra" / "Xem", ô proxy + nút "Lưu / Kiểm tra", và nút "+ Thêm tài khoản Muse" (ảnh 06). Quan trọng nhất: dòng chú thích cuối drawer — "Mỗi dự án mặc định 'Tự động'; muốn cố định 1 tài khoản thì chọn ở cột trái của dự án" — tức Vanzo có **ghim tài khoản theo dự án**, điều tài liệu không nhắc tới.
9. **Thống kê có biểu đồ 14 ngày + thanh việc theo từng tài khoản + thời gian trung bình từng khâu**: "kịch bản ~98s · ảnh ~109s · video ~2.3 phút · giọng ~54s", kèm ghi chú "Số liệu lấy từ danh sách 'Video đã làm' (xóa lịch sử thì thống kê cũng mất)" (ảnh 07).
10. **Video đã làm: các video trùng tên nhau** ("Tạo video review sản" ×2, "Review TikTok dọc 9:16," ×3) vẫn liệt kê riêng từng dòng với giờ/phút, thời lượng và số cảnh (60s · 6 cảnh) + nút "Mở" từng dòng + "Xóa lịch sử" (ảnh 05).
11. **Form báo lỗi chỉ có 1 ô mô tả + Hủy/Đồng ý** — không có chọn loại lỗi, không đính kèm ảnh chụp màn hình (ảnh 08).
12. **Modal chọn chế độ (ảnh 01) mô tả "Sao chép ý tưởng" là "Muse xem video mẫu và viết kịch bản mới giống hệt cho sản phẩm của bạn (thay cho chatbot), rồi làm tất cả 10 video song song, mỗi video 1 bối cảnh"** — tức Vanzo dùng chính Muse để phân tích video mẫu, không dùng chatbot riêng. Đây là điểm chuẩn để đo chế độ CloneIdea của Nexus.
13. **Hint phụ đề: "Chỉ từ in hoa, 2-3 chữ mỗi lần."** (ảnh 04) và hint kỹ thuật: "Mỗi cảnh ~10 giây (Muse cố định) · Thoại gợi ý 32-38 từ/cảnh · Tổng khoảng 60 giây" (ảnh 20, 21).
14. **Top bar luôn hiện bộ đếm "10/10" (tài khoản) và "0/3" (việc đang chạy/tổng)**; các tab dự án hiện số cảnh "0/6", "6/6"; có nút "+ Mới" và 4 icon: trợ giúp (?), báo lỗi (bọ), thống kê, video đã làm (ảnh 01–28).
15. **Nút TỰ ĐỘNG TẠO là nút gradient hồng-vàng nổi bật nhất màn hình**, đặt ngay trên checklist 4 bước có tick xanh + số đếm (6 cảnh, 6/6, 6/6, "xong") và dòng "Đang xuất" ở đáy cột trái (ảnh 02).

---

## §1. Bảng tổng kết verdict — 66 nút bấm/hành động đã audit

> Bảng này ghi mốc lúc audit. Tình trạng P0 sau rà soát nằm trong [biên bản cập nhật](sua-loi-p0-20261130.md), gồm nút Xóa cảnh, hàng đợi ở tuyến Studio và phương án nạp ảnh Muse theo job.

**Đếm:** 49 NỐI THẬT · 6 NỐI MỘT NỬA · 4 CHỈ MỞ MÀN HÌNH · 4 BẢN NHÁP-GIẢ LẬP · 3 CHƯA NỐI.

Quy ước verdict: **NỐI THẬT** = handler gọi IPC/module thật và làm đúng việc nhãn nói; **NỐI MỘT NỬA** = có gọi thật nhưng thiếu một khâu khiến kết quả không tới tay người dùng hoặc không theo dõi được; **CHỈ MỞ MÀN HÌNH** = chỉ chuyển view/mở modal, không làm việc gì; **BẢN NHÁP-GIẢ LẬP** = mẫu cố định local (timer/template), không gọi AI, nhãn "bản nháp" thì còn thật nhưng nội dung là giả lập; **CHƯA NỐI** = không có handler làm đúng việc nhãn nói, hoặc nhãn sai hoàn toàn so với handler.

### 1.1. DetailStudioView.tsx (Studio chi tiết)

| # | Nút (nhãn) | File:dòng | Handler thực làm gì | Phản hồi cho người dùng | Verdict |
|---|---|---|---|---|---|
| 1 | TỰ ĐỘNG TẠO | `:938-940`, `handleAutoCreate :493` | Một lần bấm = một bước: chưa có cảnh → mở cửa sổ AI, điền prompt lập kịch bản (người dùng phải tự bấm Gửi trên trang web, rồi dán JSON về); ảnh chưa đủ → tạo ảnh; video chưa đủ → tạo video; xong → sang bước 4. Không chạy hết quy trình trong một lần bấm. | Log + trạng thái từng bước | NỐI MỘT NỬA |
| 2 | Lập kịch bản bằng AI | `:792-793` | Soạn prompt JSON-schema, `api.ai.sendTask` → preload chỉ **điền prompt vào ô chat AI**, không bấm Gửi, không đính kèm gì. Người dùng tự gửi trên web, rồi dán JSON kết quả vào ô "Xem trước lệnh AI" và bấm Xác nhận. | `aiPromptStatus` "Đã điền prompt…" | NỐI MỘT NỬA |
| 3 | 1. Tạo bản nháp | `:950` | `handleGenerateScript`: 3 chuỗi thoại mẫu cố định theo template, chia cảnh local. Không gọi AI. | Log "Đã tạo bản nháp…" | BẢN NHÁP-GIẢ LẬP |
| 4 | 2. Tạo ảnh tất cả cảnh | `:957-959`, `handleGenerateAllImages :469` | Lọc cảnh chưa duyệt ảnh → `queueMuseScenes(kind='image')` → IPC `museEnqueueBatch` với jobId/runId thật. Nhưng preload **không có bộ bắt ảnh tự động** → kết quả ảnh không bao giờ tự về, chỉ về bằng tay ("Nạp kết quả Muse"). | Tiến độ từng job; ảnh không tự về | NỐI MỘT NỬA |
| 5 | 3. Tạo video tất cả cảnh | `:966-968`, `handleGenerateAllVideos :481` | Lọc cảnh chưa có video (đã duyệt ảnh) → enqueue `kind='video'` qua hàng đợi thật; video về qua observer tự động (có jobId/runId thì gán đúng cảnh, không có thì vào "Chờ gán"). Vẫn cần người dùng tự đính kèm tư liệu + bấm Gửi trong Muse. | Tiến độ job; clip chờ gán | NỐI MỘT NỬA |
| 6 | 4. Ghép phim (nút bước) | `:977` | `setStudioView('merge')` + `setStudioStep('step4')` — chỉ chuyển màn hình. | Chuyển view | CHỈ MỞ MÀN HÌNH |
| 7 | Tạo lại ảnh (từng cảnh) | `queueMuseScenes(kind='image')` | Enqueue thật; cùng hạn chế như (4): không có đường về tự động cho ảnh. | Tiến độ job | NỐI MỘT NỬA |
| 8 | Nạp ảnh (từng cảnh) | file input | `api.media.save` → `imageUrl`, `imageApproved=false` — local thật. | Ảnh hiện ngay, trạng thái "Chờ duyệt" | NỐI THẬT |
| 9 | Duyệt (từng cảnh) | — | `disabled` khi không có `imageUrl` và không có `imageMediaId` → **chặn duyệt ảnh trống**; bấm → `imageApproved=true`. | Nút mờ khi chưa có ảnh | NỐI THẬT |
| 10 | Tạo video (từng cảnh) | — | `disabled` khi chưa duyệt ảnh hoặc chưa có ảnh; enqueue `kind='video'`. | Nút mờ + tiến độ | NỐI THẬT |
| 11 | Xem (từng cảnh) | — | Mở tab xem trước (preview) của cảnh. | Mở màn hình xem trước | CHỈ MỞ MÀN HÌNH |
| 12 | Nạp clip (từng cảnh) | file input | `api.ffmpeg.write` + `api.media.save` → `videoWorkName` — local thật. | Clip hiện ngay | NỐI THẬT |
| 13 | DỰ ÁN MỚI (TAB MỚI) | `:537` | `createNewProject('detail')` — tạo dự án thật, mở tab mới. | Tab mới xuất hiện | NỐI THẬT |
| 14 | LÀM MỚI | `:539-540` | `onClick={() => setScenes([])}` — **XÓA TOÀN BỘ cảnh, không tải lại dự án/media, không hỏi xác nhận.** Nhãn hứa "làm mới", handler làm "xóa sạch". | Không có phản hồi gì | CHƯA NỐI |
| 15 | Tạo bản nháp nhanh | `:602` | Cùng `handleGenerateScript` — mẫu cố định local. | Log | BẢN NHÁP-GIẢ LẬP |
| 16 | Đẩy lô vào hàng đợi | `:605` | Ảnh chưa duyệt → `handleGenerateAllImages`; ngược lại enqueue video; qua hàng đợi thật. | Tiến độ job | NỐI THẬT |
| 17 | Đưa bản nháp vào Studio (thẻ clone) | — | Tách `scriptText` thành ≤6 cảnh local. | Cảnh xuất hiện trong Studio | NỐI THẬT |
| 18 | Nạp video mẫu (thẻ clone) | — | `api.media.save` → mediaId, preview qua `api.media.resolve` (file://). | Preview hiện | NỐI THẬT |
| 19 | Quản lý Muse | `:552` | Mở `MuseAccountDrawer` (bản thân drawer có nối: concurrency, proxy, kiểm tra). | Mở drawer | CHỈ MỞ MÀN HÌNH |
| 20 | Xác nhận (xem trước lệnh AI) | `:1440` | `confirmAiAction` áp dụng action vào đúng dự án đích (có validate + xem trước). | Preview card vàng; log lỗi nếu JSON sai | NỐI THẬT |
| 21 | Hủy (xem trước lệnh AI) | `:1440` | `setPendingAiAction(null)` — hủy lệnh chờ. | Card biến mất | NỐI THẬT |

### 1.2. QuickModeTab.tsx (Làm nhanh)

| # | Nút (nhãn) | File:dòng | Handler thực làm gì | Phản hồi | Verdict |
|---|---|---|---|---|---|
| 22 | Đọc link | — | `api.shopRead` từng URL (tối đa 10), nút Dừng → `api.shopStop`. | Loading + lỗi từng link | NỐI THẬT |
| 23 | Nhập tay 1 sản phẩm | — | Thêm sản phẩm local vào danh sách. | Hiện trong danh sách | NỐI THẬT |
| 24 | Đăng nhập Shopee / TikTok | — | `api.shopShow` mở cửa sổ đăng nhập shop. | Mở cửa sổ | NỐI THẬT |
| 25 | TẠO N VIDEO | `:121`, `:355` | `handleStartBatch`: tạo đúng **sản phẩm × biến thể** job, progress 0, eta "Đang chờ lane", gửi `museEnqueueBatch` tới 2 lane. Số hiển thị = số job tạo. **Không còn 10% cứng.** | Tiến độ từng job; job bận lane thì ở "Chờ lane" | NỐI THẬT |
| 26 | Thử lại (job lỗi) | — | `handleRetryJob`: enqueue lại cùng jobId, runId mới; main chỉ chặn retry của job đã xong/đang chạy, không chặn job lỗi. | Job chạy lại | NỐI THẬT |
| 27 | Tiếp tục hàng đợi | — | Enqueue lại các job đang queued. | Chạy tiếp | NỐI THẬT |
| 28 | Hủy hàng đợi | — | `api.museCancelAll`. | Job bị hủy | NỐI THẬT |
| 29 | Mở (từng job) | — | `api.museShow(laneId)`. | Mở cửa sổ Muse | NỐI THẬT |
| 30 | Hủy (từng job) | — | `api.museCancelJob(jobId)`. | Job hủy | NỐI THẬT |
| 31 | Gán vào dự án này (clip chờ gán) | — | `assignUnassignedClip(clipId, projectId)`. | Clip vào đúng dự án | NỐI THẬT |

### 1.3. CloneIdeaTab.tsx (Sao chép ý tưởng)

| # | Nút (nhãn) | File:dòng | Handler thực làm gì | Phản hồi | Verdict |
|---|---|---|---|---|---|
| 32 | Tải/Đổi video mẫu | — | `api.media.save` → mediaId; preview qua `api.media.resolve` (file://); thiếu file → "Thiếu tệp mẫu". | Preview bền qua khởi động lại | NỐI THẬT |
| 33 | Đọc link | — | `api.shopRead` (như QuickMode). | Loading + lỗi từng link | NỐI THẬT |
| 34 | Tạo bản nháp theo mẫu | `:115-118`, `:237` | `setTimeout` 600 ms + `scriptText` mẫu cố định. **KHÔNG đọc transcript/khung hình video mẫu.** Log vẫn ghi "Đã phân tích video mẫu" (sai sự thật). | Spinner 600 ms rồi hiện bản nháp | BẢN NHÁP-GIẢ LẬP |
| 35 | Đưa vào bảng cảnh Studio | — | Tách bản nháp thành ≤6 cảnh local. | Cảnh xuất hiện | NỐI THẬT |
| 36 | 7. TẠO N VIDEO | `:141-143` | `api.museEnsure('lane-1')` rồi `api.museSend('lane-1', {slotId, aspectRatio, prompt, lockedProductImages})` cho từng sản phẩm — **KHÔNG jobId/runId/kind, tất cả dồn lane-1, không await, không kiểm tra busy, không ghi job vào UI.** Lệnh gửi đi nhưng không theo dõi được; lane-1 bận thì payload rơi lặng. | Không có phản hồi; không job nào hiện trong khay tác vụ | NỐI MỘT NỬA |

### 1.4. Step4MergeExportTab.tsx (Ghép & Xuất)

| # | Nút (nhãn) | File:dòng | Handler thực làm gì | Phản hồi | Verdict |
|---|---|---|---|---|---|
| 37 | GHÉP LẠI & XUẤT MP4 | `handleMergeExport` | Pipeline thật: probe clip, TTS từng dòng thoại (giọng theo từng người nói), SRT, `buildMergeFfmpegArgs`, `api.ffmpeg.run`, đo loudness, xuất vào thư mục (kèm thư mục con theo dự án). | Rendering/disabled, tiến độ, lỗi, đường dẫn file xuất + nút Mở MP4/Mở thư mục/Mở Kho video/Tạo bản nháp đăng | NỐI THẬT |
| 38 | Thử giọng | `handleTestVoice` | `api.ttsSynthesize` thật với voiceId theo dự án; cần provider đã cấu hình. | Disabled khi đang thử, lỗi, audio player | NỐI THẬT |
| 39 | Thư viện giọng | — | Mở `VoiceLibraryModal`. | Mở modal | CHỈ MỞ MÀN HÌNH |
| 40 | Cắt khoảng lặng (trimSilence) | — | `patchMerge` lưu theo dự án; pipeline dùng thật. | Checkbox giữ trạng thái | NỐI THẬT |
| 41 | Phụ đề (subtitle) | — | `patchMerge` lưu theo dự án; pipeline dùng thật. | Checkbox giữ trạng thái | NỐI THẬT |
| 42 | Tạo Caption + Hashtag | `:169`, `:590` | `handleGenerateCaption`: mẫu local từ tiêu đề/giá/mô tả; **không gọi AI/Muse**. | Caption hiện trong ô | BẢN NHÁP-GIẢ LẬP |
| 43 | Lấy nhạc TikTok | — | `api.shopMusic`. | Nhạc về danh sách | NỐI THẬT |
| 44 | Chọn nhạc MP3/M4A/WAV | — | File picker → đường dẫn nhạc đưa vào pipeline. | Tên file hiện | NỐI THẬT |
| 45 | Tải/Đổi Logo Shop | — | File picker → logo đưa vào pipeline (chọn được góc). | Logo hiện | NỐI THẬT |
| 46 | Nạp giọng thoại thủ công | — | File picker → voice file thay TTS. | Tên file hiện | NỐI THẬT |
| 47 | Mở MP4 / Mở thư mục / Mở Kho video / Tạo bản nháp đăng (sau xuất) | — | Mở file/thư mục/archive/draft thật. | Mở đúng đích | NỐI THẬT |
| 48 | Tạo/chọn ảnh bìa | `:371` | `coverImageUrl` được khai báo (`AppContext :96`) và được dùng ở `:371`, nhưng **không có chỗ nào set** — không có UI tạo/chọn ảnh bìa; xuất luôn `cover` undefined. | — | CHƯA NỐI |
| 49 | Checkbox thư mục con theo dự án | `:94`, `:369` | `useProjectSubfolder` state (mặc định `true`) được dùng ở `:369`, setter không được nối vào checkbox nào — **luôn bật ngầm, người dùng không tắt được**. | — | CHƯA NỐI |

### 1.5. VoiceLibraryModal.tsx / CharacterLibraryModal.tsx / AI Hub / MuseJobActions.tsx

| # | Nút (nhãn) | File:dòng | Handler thực làm gì | Phản hồi | Verdict |
|---|---|---|---|---|---|
| 50 | Chọn giọng | `VoiceLibraryModal` | `handleSelectVoice`: ghi **cả** global `ttsCfg` **và** per-project `scriptCfg.voiceId/ttsProvider/voiceName`; Step4 `resolveVoiceId` ưu tiên theo dự án. | Giọng hiện là "đang dùng" | NỐI THẬT |
| 51 | Nghe thử (giọng) | `VoiceLibraryModal` | `handlePreview`: `api.ttsSynthesize` thật với voiceId preset; cần provider cấu hình. | Disabled khi thử, trạng thái, audio player, lỗi | NỐI THẬT |
| 52 | Thêm giọng | `VoiceLibraryModal` | Lưu preset mới vào thư viện local. | Preset xuất hiện | NỐI THẬT |
| 53 | Tạo hồ sơ từ ý tưởng | `CharacterLibraryModal` | `generateCharacterFromIdea`: suy luận bằng luật từ khóa; lỗi suy giới tính từ vùng miền **ĐÃ SỬA** (loại "miền nam/phương nam/việt nam/nam bộ" trước khi đoán giới tính); có bước xem lại bản nháp trước khi lưu; log nói rõ "chưa tạo ảnh chân dung". | Bản nháp hiển thị để sửa | NỐI THẬT |
| 54 | Lưu hồ sơ vào thư viện | `CharacterLibraryModal` | Thêm vào library + cast. | Nhân vật xuất hiện | NỐI THẬT |
| 55 | Thêm nhân vật | `CharacterLibraryModal` | Mở form tạo mới. | Form mở | NỐI THẬT |
| 56 | Tải ảnh khuôn mặt (1-3 ảnh) | `CharacterLibraryModal` | File picker → mediaId local. | Ảnh hiện trong form | NỐI THẬT |
| 57 | Dùng trong dự án | `CharacterLibraryModal` | Gán nhân vật vào cast của dự án. | Nhân vật vào cast | NỐI THẬT |
| 58 | create_scenes (AI Hub) | `AppContext.tsx` | Áp dụng qua `applyAiActionToProjects`, có validate schema + kiểm tra xung đột baseline (`projectsRef` đồng bộ mỗi render `:379-380`). | Preview card + log | NỐI THẬT |
| 59 | set_product (AI Hub) | `AppContext.tsx` | Áp dụng title/price/description vào dự án đích. | Như trên | NỐI THẬT |
| 60 | set_aspect_ratio (AI Hub) | `AppContext.tsx` | Áp dụng, validate 9:16/16:9. | Như trên | NỐI THẬT |
| 61 | goto_step (AI Hub) | `AppContext.tsx` | `resolveStepNavigation` + chuyển đúng dự án đích, mở đúng bước (step4 yêu cầu dự án đích có clip, không thì từ chối có lý do). | Chuyển tab + view đúng dự án | NỐI THẬT |
| 62 | Nạp kết quả Muse | `MuseJobActions.tsx` | `api.museImportResult(jobId, runId)` — file picker tay; **đây là đường về duy nhất cho job ảnh**. | Lỗi nếu không nạp được | NỐI THẬT |
| 63 | Mở Muse | `MuseJobActions.tsx` | `api.museShow(laneId, true)`. | Mở cửa sổ | NỐI THẬT |
| 64 | Sao chép prompt | `MuseJobActions.tsx` | `navigator.clipboard.writeText(job.prompt)`. | Copy thật | NỐI THẬT |
| 65 | Mở ảnh đã duyệt | `MuseJobActions.tsx` | `api.media.resolve(imageMediaId)` → `api.openPath`. | Mở file ảnh | NỐI THẬT |
| 66 | Hủy việc | `MuseJobActions.tsx` | `api.museCancelJob(jobId)`. | Job hủy | NỐI THẬT |

### 1.6. Hàng đợi Muse — kết quả audit `MuseLaneModule.ts` + `preload-muse.ts` (không phải nút bấm, nhưng quyết định các verdict trên)

- **Job thứ 3 trở đi khi 2 lane bận:** `enqueueBatch` (`MuseLaneModule.ts:438`) dedupe theo jobId, gán runId, xếp vào `batchQueue` (`:82`); dispatcher nối tiếp (`_dispatchAvailableLanes`, gọi lại ở `:313/:316/:407/:435/:464`) gửi job khi lane rỗi; `send()` (`:832`) trả `{ok:false, busy:true}` thì job ở lại hàng đợi, **không mất**. Vấn đề cũ đã sửa.
- **Video bắt được không có jobId/runId:** `tryCaptureVideo` (`preload-muse.ts:15-26`) gửi `muse:capturedVideo` chỉ có `src/base64/width/height`, không có ID. Main áp dụng **quy tắc gán chặt**: không có ID → clip vào "Chờ gán" (unassigned), không bao giờ đoán gán vào task đang chạy. Không có nguy cơ gán nhầm, nhưng video tự bắt được sẽ nằm chờ gán tay.
- **Ảnh bắt được:** main đã có handler `muse:capturedImage` (`MuseLaneModule.ts:162`) và renderer đã có đường áp dụng `applyCapturedImageToProjects` (`AppContext.tsx:591`, set `imageUrl` + `imageApproved=false`). **Nhưng preload không có producer nào gửi `muse:capturedImage`** — không có bộ bắt ảnh trong webview. Ảnh chỉ về qua "Nạp kết quả Muse" tay (mục 62).
- **`muse:command` chỉ điền prompt:** `preload-muse.ts:72` — điền prompt vào ô chat, báo `prompt_filled` kèm jobId/runId. Không đính kèm tư liệu, không bấm Gửi, không bắt ảnh. Mọi bước sau đó đều cần tay người dùng trong cửa sổ Muse.
- **Đồng thời:** mặc định tổng 2 việc, mỗi tài khoản tối đa 1; drawer có ô "Không giới hạn" (để trống = `null` = không giới hạn) cho cả tổng và từng tài khoản (`MuseAccountDrawer.tsx:148-150, :203-205`).

---

## §2. So sánh tính năng Nexus vs Vanzo

Nguồn Vanzo: 28 ảnh đã xem trực tiếp (số ảnh ghi trong bảng) + tài liệu khảo sát. Nguồn Nexus: code hiện tại commit 6f405cb.

| Tính năng | Vanzo 1.4.29 (theo ảnh) | Nexus 1.0.0 (theo code) | Kết luận |
|---|---|---|---|
| Chế độ dự án | 3 chế độ trong 1 modal: Làm nhanh / Chi tiết / Sao chép ý tưởng (ảnh 01) | 3 chế độ nhưng tách 3 màn hình ở `App.tsx` (Quick/Clone/Detail trả về component khác nhau), không có khung Studio thống nhất | Nexus đủ chế độ, thiếu khung chung |
| Mẫu kịch bản | 7 mẫu (ảnh 13) | 7 mẫu, tên giống hệt (`DetailStudioView.tsx:25-33`) | Ngang nhau |
| Phong cách hình ảnh | 6 phong cách (ảnh 15) | 6 phong cách, tên giống hệt (`:35`) | Ngang nhau |
| Biểu cảm / thần thái | 3 lựa chọn (ảnh 16) | 3 lựa chọn, tên giống hệt (`MOODS :36`) | Ngang nhau |
| Ngôn ngữ thoại | 9 ngôn ngữ + Tự nhận (ảnh 18) | 10 lựa chọn: Tự nhận + Tiếng Việt + English + 中文 + 한국어 + ไทย + Bahasa Indonesia + Bahasa Melayu + Filipino + Español | Nexus hơn 1 mục "Tiếng Việt" tường minh |
| Vùng miền | 3: Bắc / Nam Sài Gòn / Miền Tây (ảnh 19) | 3, giống hệt | Ngang nhau |
| Giọng đọc | 8 giọng Bắc + mô tả từng giọng, vd "tâm sự với bạn thân" (ảnh 20/27/28); có cả giọng trẻ em (Bé gái/Bé trai Hà Nội) | 8 preset (VieNeu 3 + ElevenLabs 3 + CIT 2) + Windows SAPI động + nghe thử TTS thật; **không có giọng trẻ em** | Nexus hơn ở nghe thử thật; thiếu giọng trẻ em |
| Nhân vật | Thư viện thẻ Dùng/Sửa/Xóa; form 1–3 ảnh + nút "Tạo ảnh bằng AI" theo giới tính/tuổi/vùng miền/trang phục (ảnh 12); động vật là nhân vật thường có hồ sơ giọng (ảnh 09–11) | Thư viện + cast động, khóa mặt + seed, upload 1–3 ảnh, tạo hồ sơ từ câu ý tưởng (luật từ khóa, đã sửa lỗi giới tính–vùng miền); **không có tạo chân dung AI** | Nexus thiếu tạo chân dung AI |
| Sản phẩm | Ô SP1–SP3 + "+ Sản phẩm", gợi ý ảnh chụp rõ/nền gọn (ảnh 02/03) | Danh sách ảnh sản phẩm + `lockedImages`; QuickMode tối đa 10 sản phẩm × 3 biến thể; checkbox "Có sản phẩm" từng cảnh — cả hai đều có | Ngang nhau, Nexus linh hoạt hơn ở Làm nhanh |
| Bối cảnh | "AI tự chọn" + 1 preset "Lung mat reference" + "+ Bối cảnh" (ảnh 26) | `bgMode` AI/tham chiếu + `BackgroundLibraryModal` | Ngang nhau |
| Số cảnh / tỷ lệ | 6 cảnh mặc định, ~10s/cảnh cố định, gợi ý 32–38 từ/cảnh, 9:16 (ảnh 20/21) | Nhập 1–20 cảnh, 9:16/16:9, ước lượng ~10s/cảnh; **thiếu gợi ý 32–38 từ** | Nexus linh hoạt hơn; thiếu gợi ý số từ |
| Lời thoại nâng cao | Tốc độ 3 mức + hook 6 kiểu + CTA 4 kiểu + cách nói 3 kiểu + checkbox "Rà soát lời thoại cho tự nhiên" (ảnh 22–24) | Có đủ cả 5: `speed` / `hookType` / `ctaType` / `speechStyle` / `reviewDialogueNatural` (`DetailStudioView.tsx:896-926`) | Ngang nhau (cần kiểm tra thêm cờ rà soát có thực sự thêm 1 lượt Muse không — xem §6) |
| Ghép phim | Cắt lặng + phụ đề 3 kiểu/2 màu + end card +2,5s + logo + vị trí + tốc độ 3 mức + nhạc + GHÉP LẠI + caption (ảnh 04) | Có đủ, cộng thêm chuẩn hóa loudness LUFS, TTS đa giọng theo người nói, nạp giọng thủ công, lấy nhạc TikTok; **thiếu: tạo/chọn ảnh bìa (không UI) + checkbox thư mục con (state có, không checkbox)** | Nexus hơn ở âm thanh; thiếu 2 mục nhỏ |
| Caption + hashtag | "Muse viết caption… kèm 6-10 hashtag" (ảnh 04) | Mẫu local từ tiêu đề/giá/mô tả, không gọi AI (§1 mục 42) | **Nexus thua thật** |
| Tài khoản Muse | 10/20, tổng 3 việc (khuyên dùng), mỗi TK tối đa 8 việc, hết lượt nghỉ 3 giờ, proxy từng TK + Lưu/Kiểm tra, "Nhận việc" từng TK, **ghim TK theo dự án** ("mặc định Tự động") (ảnh 06) | 2 lane, tổng mặc định 2, mỗi TK tối đa 1 (mặc định), có ô "Không giới hạn", proxy từng TK, "Nhận việc"; **chưa thấy ghim TK theo dự án** trong code đã rà | Nexus mặc định ít việc đồng thời hơn (2 vs 3); thiếu ghim TK theo dự án |
| Video đã làm | Thư mục + Đổi/Mở + auto-save thư mục con (đang bật) + lưu clip từng cảnh + chế độ máy yếu + danh sách có giờ/thời lượng/số cảnh + Xóa lịch sử (ảnh 05) | `ArchiveStatsTab` có tổng số video/tổng thời lượng/danh sách (chưa rà chi tiết); auto-save thư mục con: state có nhưng không có checkbox (§1 mục 49) | Nexus thiếu checkbox auto-save; phần còn lại chưa rà hết |
| Thống kê | 4 thẻ (12 hôm nay / 64 7 ngày / 152 tổng / 246 phút) + biểu đồ 14 ngày + thanh việc theo TK + thời gian trung bình từng khâu (ảnh 07) | `ArchiveStatsTab`: tổng số video, tổng thời lượng, danh sách — **không có biểu đồ 14 ngày, không có thống kê theo TK, không có thời gian trung bình từng khâu** | **Nexus thua thật** |
| Báo lỗi | Form 1 ô mô tả + Hủy/Đồng ý (ảnh 08) | `LogsTab` tồn tại (chưa rà chi tiết trong đợt này) | Chưa đối chiếu được |
| Trạng thái Muse | Top bar luôn hiện "10/10" (tài khoản) và "0/3" (việc đang chạy/tổng) (ảnh 01–28) | "Muse đang mở (N luồng)" / "Muse chưa mở" từ `api.museOpenLanes()` — động, không còn chữ cố định | Ngang nhau về bản chất; Nexus thiếu bộ đếm việc đang chạy trên top bar |

---

## §3. So sánh giao diện (những gì NHÌN THẤY trong ảnh Vanzo vs code Nexus)

### 3.1. Bố cục tổng thể

- **Vanzo là 1 màn hình duy nhất.** Cột trái là một cột cuộn dài theo đúng thứ tự làm việc: tư liệu tham chiếu (nhân vật / bối cảnh / SP1–SP3) → kiểu video (mẫu kịch bản, Lộ mặt/POV, động vật biết nói) → phong cách hình ảnh → biểu cảm → ý tưởng video → lời thoại (Không/Có thoại, ngôn ngữ, vùng miền, giọng, nâng cao, kỹ thuật) → cảnh báo đỏ → nút TỰ ĐỘNG TẠO gradient hồng-vàng → checklist 4 bước có tick xanh + số đếm (6 cảnh, 6/6, 6/6, "xong") → "Đang xuất" ở đáy. Cột phải là nội dung theo ngữ cảnh: thẻ cảnh, màn hình ghép phim, hoặc drawer (Video đã làm / Tài khoản / Thống kê) trượt từ phải sang. Top bar: tab dự án có số cảnh (0/6, 6/6) + "+ Mới" + bộ đếm "10/10" và "0/3" + 4 icon (trợ giúp, báo lỗi, thống kê, video đã làm).
- **Nexus tách thành 3 màn hình** (Quick/Clone/Detail) ở `App.tsx`, không có khung Studio thống nhất và không có modal chọn chế độ như ảnh 01. `DetailStudioView` có cột trái ~340px + vùng cảnh + thanh bước; TopBar đã sửa lỗi tràn (flexWrap `nowrap` + cuộn ngang cho tab dự án) nhưng chưa có bộ đếm việc đang chạy/tổng trên top bar.

### 3.2. Nhãn hứa nhiều hơn handler làm

| Nhãn Nexus | Vanzo làm thật ra sao (theo ảnh) | Nexus thực tế (theo code) |
|---|---|---|
| TỰ ĐỘNG TẠO | 1 nút chạy hết quy trình, tick xanh từng bước (ảnh 02) | 1 bấm = 1 bước; bấm đầu chỉ mở cửa sổ AI điền prompt (§1 mục 1) |
| Tạo ảnh tất cả cảnh | Ảnh về tự động, badge "Ảnh xong" trên thumbnail (ảnh 02) | Enqueue thật nhưng ảnh không tự về — phải nạp tay (§1 mục 4) |
| Tạo Caption + Hashtag | "Muse viết caption… kèm 6-10 hashtag" (ảnh 04) | Mẫu local, không gọi AI (§1 mục 42) |
| LÀM MỚI | (Vanzo không có nút này) | Nhãn sai hoàn toàn: xóa toàn bộ cảnh (§1 mục 14) |
| Sao chép ý tưởng / Tạo bản nháp theo mẫu | "Muse xem video mẫu và viết kịch bản mới giống hệt… (thay cho chatbot)" (ảnh 01) | Timer 600 ms + mẫu cố định, không đọc video mẫu; log còn ghi sai "Đã phân tích video mẫu" (§1 mục 34) |
| Lập kịch bản bằng AI | (Vanzo lập kịch bản trong luồng TỰ ĐỘNG TẠO) | Chỉ điền prompt; người dùng tự gửi trên web + dán JSON về (§1 mục 2) |

### 3.3. Tùy chọn ghép phim rải rác

- **Vanzo:** toàn bộ hậu kỳ nằm gọn trong 1 màn hình ghép (ảnh 04): kiểu phụ đề + màu chữ + end card + logo + tốc độ + nhạc + GHÉP LẠI, caption ngay bên dưới.
- **Nexus:** tùy chọn ghép nằm ở Step4 (phụ đề/tốc độ/logo/nhạc/caption), nhưng đường vào bước ghép có tới 3 chỗ: cụm 4 nút bước cuối cột trái (`:977`), nút "Sang Ghép phim" (`:1051`), và top step bar — trùng lặp, dễ rối. Thêm nữa, 3 màn hình Quick/Clone/Detail tách rời khiến người dùng phải nhớ mình đang ở chế độ nào.

### 3.4. Chi tiết nhỏ trong ảnh Vanzo mà Nexus chưa có

- Số từ thoại từng cảnh ("ý chính - 27 từ") — giúp biết thoại có vừa ~10 giây không.
- Badge "Ảnh xong" / "Video xong" trên từng thumbnail cảnh; video cảnh có trình phát đầy đủ + menu ⋮; nút "Ảnh cũ (1)" xem lại ảnh cũ.
- Dòng trạng thái "Đang dùng Thu Hà 35 giọng, vùng miền, biểu cảm theo nhân vật."
- Cảnh báo đỏ "Đã buộc dừng lập kịch bản…" hiện ngay cả khi 6/6 cảnh đã xong.
- Hint phụ đề "Chỉ từ in hoa, 2-3 chữ mỗi lần."; hint kỹ thuật "Thoại gợi ý 32-38 từ/cảnh".
- Drawer "Video đã làm" đặt checkbox auto-save thư mục con ngay đầu danh sách (đang bật) — đúng chỗ Nexus còn thiếu checkbox (§1 mục 49).

---

## §4. Kiểm chứng lại các nhận định cũ trong tài liệu (đối chiếu code hiện tại commit 6f405cb)

| # | Nhận định cũ trong tài liệu | Kết quả kiểm chứng | Bằng chứng (file:dòng) |
|---|---|---|---|
| (a) | Trạng thái "Đã kết nối Muse" hiển thị cố định | **ĐÃ SỬA** | `DetailStudioView.tsx:128, :548-549`: "Muse đang mở (N luồng)" / "Muse chưa mở" từ `api.museOpenLanes()` — số luồng động, không còn chữ cố định |
| (b) | QuickMode tiến độ 10% + ETA ghi cứng | **ĐÃ SỬA** | `QuickModeTab.tsx:121` (`handleStartBatch`): job mới progress 0, eta "Đang chờ lane"; số video hiển thị = sản phẩm × biến thể = số job tạo thật |
| (c) | Kết quả job ảnh không bao giờ cập nhật imageUrl (sự kiện chỉ dùng `muse:capturedVideo`) | **ĐÃ SỬA MỘT NỬA** | Đường cập nhật **đã có**: main xử lý `muse:capturedImage` (`MuseLaneModule.ts:162`) → renderer `applyCapturedImageToProjects` (`AppContext.tsx:591`) set `imageUrl` + `imageApproved=false`. Nhưng **preload không có producer nào gửi `muse:capturedImage`** — không có bộ bắt ảnh trong webview; ảnh chỉ về qua "Nạp kết quả Muse" tay (§1 mục 62) |
| (d) | voiceId lưu global, không theo dự án | **ĐÃ SỬA** | `VoiceLibraryModal`: `handleSelectVoice` ghi cả global `ttsCfg` và per-project `scriptCfg.voiceId/ttsProvider/voiceName`; Step4 `resolveVoiceId` ưu tiên theo dự án |
| (e) | `goto_step` chỉ đổi tab, không mở đúng bước của đúng dự án | **ĐÃ SỬA** | `AppContext.tsx`: `resolveStepNavigation` + `confirmAiAction` chuyển đúng dự án đích và mở đúng bước (step4 yêu cầu dự án đích có clip, không thì từ chối có lý do); `projectsRef` đồng bộ mỗi render (`:379-380`) nên không còn lỗi đọc state cũ trong callback |
| (f) | `NEXUS_CDP_PORT` không giới hạn | **ĐÃ SỬA** | `main.ts:30`: chỉ bật khi `!app.isPackaged` (dev-only) |
| (g) | Job thứ 3 bị busy khi cả 2 lane bận (mất job) | **ĐÃ SỬA** | `MuseLaneModule.ts:438` (`enqueueBatch`): dedupe theo jobId, gán runId, xếp `batchQueue`; dispatcher nối tiếp gửi khi lane rỗi; `send()` bận → job ở lại hàng đợi, không mất |
| (h) | Suy giới tính nhân vật từ vùng miền (vd "miền nam" → nữ) | **ĐÃ SỬA** | `CharacterLibraryModal`: loại "miền nam/phương nam/việt nam/nam bộ" khỏi chuỗi trước khi đoán giới tính; có bước xem lại bản nháp trước khi lưu |
| (i) | Top bar bị tràn/wrap khi nhiều tab dự án | **ĐÃ SỬA** | `App.tsx` TopBar: `flexWrap: 'nowrap'` + cuộn ngang cho hàng tab dự án; nút tiện ích nằm hàng riêng, không co lại |

---

## §5. Danh sách sửa ưu tiên (P0 trước, kèm file:dòng chính xác)

### P0 — làm ngay (mất dữ liệu / mất việc lặng / sai nhãn nghiêm trọng)

- **P0-1 — "LÀM MỚI" xóa toàn bộ cảnh.** `src/renderer/modules/workflow/DetailStudioView.tsx:539-540` — `onClick={() => setScenes([])}`, không xác nhận, không tải lại. Sửa: đổi nhãn thành "Xóa cảnh" + hộp xác nhận, hoặc làm đúng nhãn (tải lại dự án từ store đã lưu). Một cú bấm nhầm hiện mất toàn bộ kịch bản.
- **P0-2 — CloneIdea "TẠO N VIDEO" gửi mù, không theo dõi.** `src/renderer/modules/workflow/CloneIdeaTab.tsx:141-143` — `api.museSend('lane-1', …)` không jobId/runId/kind, không await, không ghi job vào UI; lane-1 bận thì payload rơi lặng. Sửa: đi qua `museEnqueueBatch` với jobId/runId/kind như QuickMode/Detail, ghi job vào khay tác vụ, hiện lỗi khi lane bận.
- **P0-3 — Job ảnh không có đường về tự động.** `src/preload/preload-muse.ts:15-26` — `tryCaptureVideo` chỉ bắt video; không có bộ bắt ảnh nào gửi `muse:capturedImage`. Sửa: thêm bộ bắt ảnh (MutationObserver cho ảnh kết quả trong webview Muse) gửi `muse:capturedImage` kèm jobId/runId — preload đã nhận jobId/runId trong `muse:command` (`:72`) nên có thể đính kèm; main đã có handler (`MuseLaneModule.ts:162`) và renderer đã có đường áp dụng (`AppContext.tsx:591`). Tới khi có: đặt nút "Nạp kết quả Muse" nổi bật ngay trên job ảnh đang chạy.
- **P0-4 — "TỰ ĐỘNG TẠO" 1 bấm = 1 bước.** `src/renderer/modules/workflow/DetailStudioView.tsx:493-508` (`handleAutoCreate`). Sửa: cho chạy vòng lặp các bước tới khi xong/bị chặn (hiện log "Chờ lập và duyệt kịch bản" rồi dừng), hoặc đổi nhãn thành "Chạy bước tiếp theo". Vanzo (ảnh 01–02) chạy hết quy trình với tick từng bước — đây là kỳ vọng người dùng mang từ Vanzo sang.

### P1 — nên làm trong đợt sửa tới

- **P1-1 — Step4 tự gộp clip "Chờ gán" vào phim xuất.** `src/renderer/modules/workflow/Step4MergeExportTab.tsx:196` — `capturedClips` không thuộc cảnh nào vẫn được append vào danh sách ghép. Sửa: chỉ ghép clip của cảnh đã chọn + clip người dùng thêm tay.
- **P1-2 — Ảnh bìa không có UI.** `src/renderer/modules/workflow/Step4MergeExportTab.tsx:371` — `coverImageUrl` luôn undefined vì không chỗ nào set. Sửa: thêm nút "Tạo/chọn ảnh bìa" ghi `mCfg.coverImageUrl` (pipeline đã chờ sẵn giá trị).
- **P1-3 — Checkbox thư mục con theo dự án.** `src/renderer/modules/workflow/Step4MergeExportTab.tsx:94, :369` — nối `setUseProjectSubfolder` vào checkbox (đặt cạnh tùy chọn lưu trữ, như Vanzo đặt trong drawer "Video đã làm", ảnh 05).
- **P1-4 — CloneIdea "Tạo bản nháp theo mẫu" là timer + mẫu cố định.** `src/renderer/modules/workflow/CloneIdeaTab.tsx:115-118` — thay bằng phân tích thật (transcript/khung hình video mẫu; `AutoVideoModule` đã có faster-whisper) hoặc sửa log "Đã phân tích video mẫu" thành "Đã tạo bản nháp theo mẫu" để khỏi nói sai. Vanzo (ảnh 01): "Muse xem video mẫu và viết kịch bản mới giống hệt" — đây là khoảng cách lớn nhất của chế độ Clone.
- **P1-5 — Caption là mẫu local.** `src/renderer/modules/workflow/Step4MergeExportTab.tsx:169, :590` — nối sang AI (như nhãn Vanzo "Muse viết caption… kèm 6-10 hashtag", ảnh 04) hoặc đổi nhãn thành "Caption mẫu".
- **P1-6 — Kiểm tra cờ "Rà soát lời thoại cho tự nhiên".** `src/renderer/modules/workflow/DetailStudioView.tsx:924-926` — checkbox đã có (`reviewDialogueNatural`), nhưng đợt này chưa truy vết nó tới prompt/handler: cần xác nhận nó có thực sự thêm 1 lượt Muse sau khi lập kịch bản như Vanzo (ảnh 23) hay chỉ là cờ trong prompt.

### P2 — cải thiện

- **P2-1 — Thoại dài hơn clip chỉ cảnh báo rồi vẫn chạy.** `src/renderer/modules/workflow/Step4MergeExportTab.tsx:284` — chặn hoặc tự cắt ngắn thoại cho vừa clip thay vì log cảnh báo.
- **P2-2 — QuickMode không báo khi `queuedCount` lệch.** `src/renderer/modules/workflow/QuickModeTab.tsx:121` — `handleStartBatch` bỏ qua `res.queuedCount`; hiện cảnh báo khi số job xếp hàng ≠ số job tạo.
- **P2-3 — Thống nhất 3 màn hình thành 1 khung Studio.** `src/renderer/App.tsx` — Quick/Clone/Detail trả về component khác nhau; Vanzo là 1 màn hình với modal chọn chế độ (ảnh 01).
- **P2-4 — Gộp 2 cụm nút bước thành 1.** `DetailStudioView.tsx:977` (cụm 4 nút cuối cột trái) + `:1051` ("Sang Ghép phim") + top step bar.
- **P2-5 — Thêm số từ thoại + badge trạng thái lên thẻ cảnh** như Vanzo (ảnh 02): "ý chính - N từ", "Ảnh xong"/"Video xong".
- **P2-6 — Thống kê:** thêm biểu đồ 14 ngày + việc theo tài khoản + thời gian trung bình từng khâu (Vanzo ảnh 07); `ArchiveStatsTab` hiện chỉ có tổng số/tổng thời lượng/danh sách.

### P3/P4 — dài hạn

- **P3-1 — Electron 33 đã EOL:** lên kế hoạch nâng cấp (tài liệu đánh giá đã nêu; không đụng trong đợt này).
- **P3-2 — Thu hẹp IPC surface:** rà lại các kênh `ipcMain.handle` còn mở (tài liệu đánh giá đã nêu).
- **P4-1 — Giọng trẻ em (Bé gái/Bé trai Hà Nội):** Vanzo có sẵn (ảnh 28); Nexus chưa có preset tương đương — kiểm tra VieNeu/ElevenLabs có giọng trẻ em không trước khi thêm.

---

## §6. Những gì CHƯA kiểm chứng được (nói thẳng)

1. ~~**Video thao tác Vanzo chưa xem được.**~~ **Đã xem xong 30/11 (xem §7).** Link Drive anh gửi trong khung chat (trong repo không có link này — đã tra docs, code, README, repo meta, issues, cây file; không có `drive.google.com`). "MP4 A / MP4 B" trong tài liệu đánh giá là 2 file MP4 mẫu xuất local, không phải link.
2. **Vanzo build không chạy trên máy này** — chỉ xem 28 ảnh tĩnh (1266×798). Những gì ảnh không thể hiện (vd: hành vi khi bấm nút, tốc độ thật, lỗi chạy) chưa được kiểm chứng.
3. **Không dùng tài khoản Muse/TTS thật; không bấm UI Electron của Nexus** — mọi kết luận về Nexus là đọc code. Các luồng cần tài khoản thật (TTS preview, đăng nhập shop, gửi prompt trong Muse) mới chỉ kiểm chứng tới mức "handler gọi đúng IPC/module", chưa kiểm chứng đầu ra thật.
4. **`ArchiveStatsTab` / `LogsTab`:** chỉ xác nhận tồn tại trong `App.tsx`, chưa rà chi tiết trong đợt này — nên mục "Video đã làm" và "Báo lỗi" ở §2 chỉ đối chiếu được một phần.
5. **Cờ `reviewDialogueNatural`:** chưa truy vết tới prompt/handler (xem P1-6).
6. **Ghim tài khoản theo dự án:** Vanzo có ghi chú "muốn cố định 1 tài khoản thì chọn ở cột trái của dự án" (ảnh 06) — Nexus chưa thấy trong code đã rà; cần rà thêm `DetailStudioView.tsx` / `AppContext.tsx` trước khi kết luận thiếu.
7. **Ảnh 13 (mẫu kịch bản):** chỉ thấy 6 mục + thanh cuộn; mục thứ 7 "Review sản phẩm (có TVC)" suy ra từ tài liệu khảo sát, không nhìn thấy trực tiếp trong ảnh này.
8. **Ảnh 14/17:** mục "LỜI THOẠI" chỉ thấy tiêu đề + vài dòng đầu; nội dung đầy đủ của khu vực này (ô thoại từng cảnh hay thoại chung) không nhìn rõ trong ảnh — không kết luận.

---

## §7. Video thao tác Vanzo — đã xem (bổ sung 30/11)

Nguồn: folder Drive anh gửi 30/11 (8 file: 3 video MP4, 1 file .md hướng dẫn phân tích, 1 file .zip khảo sát, 3 ảnh PNG). File .md trong Drive là chính tài liệu khảo sát `khao-sat-vanzo-1.4.29.md` trong repo, không phải hướng dẫn riêng cho video. Âm thanh cả 3 video chỉ có nhạc nền + watermark "subscribe kênh La La School", không có lời thuyết minh. Ghi chú chi tiết từng video: `vanzo-video/video-1-ghi-chu.md`, `video-2-ghi-chu.md`, `video-3-ghi-chu.md`.

### Video 1 — `VANZO_MUSE_PRO_GZsKsuWW5v.mp4` (59,5 giây, 1920×1032)

Luồng Sao chép ý tưởng cho 1 sản phẩm (áo khoác HAGOO [B8084], 5 ảnh): mục 3 NHÂN VẬT ("Giống video mẫu" đang chọn) → 4 BỐI CẢNH (tối đa 10) → 5 "MUSE XEM VIDEO MẪU VÀ VIẾT KỊCH BẢN CHO TỪNG SẢN PHẨM" (nút "Phân tích lại") → 6 KIỂM TRA KỊCH BẢN (mẫu "Vấn đề → Giải pháp", 6 cảnh, 9:16, tốc độ Vừa, Miền Bắc, Nữ Hà Nội (Chuẩn), Lộ mặt, checkbox phụ đề TikTok) → nút lớn "7. TẠO 1 VIDEO (1 SẢN PHẨM)". Thấy trực tiếp: dropdown số cảnh (1–5+), thẻ kịch bản có badge "Có kịch bản" + nút "Viết lại", thoại trong ngoặc kép ("Lời trong ngoặc kép được đọc đúng từng chữ (Nguyên văn)"), sau khi bấm tạo nút chuyển thành "ĐANG CHUẨN BỊ..." (olive, disabled), dòng trạng thái "Đang tạo 1 ảnh nhân vật dùng chung cho mọi video...", bộ đếm việc 0/3 → 1/3, tài khoản 8/10.

### Video 2 — `VANZO_MUSE_PRO_keWCIeV257.mp4` (4 phút 37 giây, 1920×1032)

Cùng dự án HAGOO, quay từ đầu màn hình Sao chép ý tưởng (mục 1–5): video mẫu "CHINH-HANG-Tham-dien-ngai-cuu-20261129-0339.mp4 · 11.1MB" (nút "Đổi video"); mục 2 có thêm nút "Đăng nhập Shopee" / "Đăng nhập TikTok" / "Mở trang sản"; mục 5 **tiến trình thật theo thời gian**: lúc ~2:30 nút "Muse đang xem video..." + "Đính kèm ảnh (1 ảnh (thử lại)) · 1:29", lúc ~4:30 nút "Đang viết kịch bản (1 sản phẩm)..." + "Viết kịch bản cho 1 sản phẩm · 3:29" — video kết thúc khi vẫn đang viết. Bộ đếm góc phải đổi 10/10 → 8/10 trong lúc chạy, việc 0/3 → 1/3. **Đây là khoảng cách lớn nhất của chế độ Clone:** Vanzo có pipeline bất đồng bộ thật với nút trạng thái theo từng giai đoạn + đồng hồ đếm giờ + trạng thái đính kèm; Nexus "Tạo bản nháp theo mẫu" chỉ là timer 600 ms + mẫu cố định, log ghi sai "Đã phân tích video mẫu" (§1 mục 34, P1-4).

### Video 3 — `VANZO_MUSE_PRO_YEpd0htvBN.mp4` (4 phút 30 giây, 1920×1008)

Đi dạo nhiều màn hình: (a) **Onboarding 5 bước** (thấy bước 2/5): "1. Đăng nhập Muse" — đăng nhập bằng Facebook, nên dùng tài khoản phụ; tool tự chia việc, tài khoản nào hết lượt thì tự chuyển sang tài khoản khác. Nexus không có onboarding. Sidebar trái lúc này lộ checklist 4 bước (1. Lập kịch bản, 2. Tạo ảnh tất cả cảnh, 3. Tạo video tất cả cảnh, 4. Ghép phim) + SĐT 0376.94.1994 + "Chọn mẫu cài đặt...". (b) Màn hình thống kê (biểu đồ cột — đã có ảnh 07). (c) Chế độ **LÀM NHANH**: cột trái có "Đăng nhập Shopee/TikTok", "Có người review / POV (chỉ tay)", "AI tự chọn nhân vật", "Bối cảnh: AI tự chọn", mẫu kịch bản Review sản phẩm, Tiếng Việt, Miền Bắc, giọng Nam Hà Nội (Chuẩn) — dropdown mở ra thấy thêm Nữ Hà Nội (Chuẩn/Bạn bè/Dịu dàng), Bé gái Hà Nội, Bé trai Hà Nội; mặc định 3 cảnh (~30s), 9:16, 1 video/sản phẩm, checkbox "Không nhắc giá trong video (affiliate)" đang bật. Cột phải: "2. KIỂM TRA SẢN PHẨM (tối đa 5 ảnh gửi Muse)" — mỗi dòng có ô tên, ô giá, ô "+ Ảnh", ô "Lưu ý cho Muse (không bắt buộc). VD: chỉ quay màu hồng, nhấn mạnh freeship, đang giảm 50%"; dòng HAGOO đã điền đủ 6 ảnh + "Mô tả đọc được (1500 ký tự)". Nút cuối "3. TẠO 1 VIDEO CHO 1 SẢN PHẨM". **Panel phải lúc đầu trắng hoàn toàn** (đang tải trang sản, không thấy chỉ báo loading) — điểm trừ nhỏ của Vanzo. Giữa video có mở folder Drive này trên Chrome và trang Shopee của áo HAGOO (1.840.000đ) — bước thu thập bằng chứng, không phải giao diện Vanzo.

### 3 ảnh PNG trong Drive (chế độ Làm nhanh, cùng áo HAGOO)

Ba ảnh là 3 khoảnh khắc liên tiếp của luồng Làm nhanh: (1) đang đọc link — nút "Đang đọc link..." (olive, disabled), dòng sản phẩm "Đang đọc..." kèm thanh tiến độ vàng, nút tạo video "3. TẠO 0 VIDEO CHO 0 SẢN PHẨM" (olive, disabled); (2) đọc xong — sản phẩm đã điền đủ (6 ảnh, 1.840.000đ), nút "3. TẠO 1 VIDEO CHO 1 SẢN PHẨM" vàng sáng; (3) sau khi bấm tạo — dòng "Đã tạo 1 video. Tool tự chạy lần lượt theo số việc cùng lúc: theo dõi ở danh sách bên dưới.", mục **"VIDEO ĐANG LÀM (0/1 XONG)"** hiện ra: "0% — Video xong tự lưu kèm caption vào thư mục 'Video đã làm'", nút "Chạy tiếp" (xanh) và "Buộc dừng tất cả" (đỏ), dòng việc "Đang chạy — Áo khoác dáng ngắn cổ tàu", "0%", nút "Mở"/"Xoá", "Đang viết kịch bản", "còn ~14 phút" (thời gian còn lại ước tính). Vanzo có hàng đợi việc sống với tiến độ %, bước hiện tại, ETA, nút chạy tiếp/dừng tất cả theo từng việc — Nexus Làm nhanh có tiến độ từng job trong khay tác vụ (§1 mục 25) nhưng thiếu nút chạy tiếp/dừng tất cả và ETA dạng "còn ~N phút".

---

*Báo cáo viết ngày 30/11/2026. Phương pháp: đọc code (Nexus commit 6f405cb) + xem trực tiếp 28 ảnh Vanzo 1.4.29 + xem 3 video thao tác và 3 ảnh PNG từ Drive anh gửi. Không chạy app, không tài khoản thật, không bấm UI.*
