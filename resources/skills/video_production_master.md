---
name: video_production_master
description: "Bộ skill tổng hợp chuẩn nhà: dựng video, xây kênh, âm thanh, giọng đọc và thoại. Dùng cho mọi sản xuất video/kênh."
---

# SKILL TỔNG HỢP — DỰNG VIDEO · XÂY KÊNH · ÂM THANH · GIỌNG ĐỌC · THOẠI

Khi có xung đột: chính sách nền tảng và nhân nghĩa trước → cổng pilot đã viết của kênh → số liệu đo được → kinh nghiệm truyền miệng không bao giờ thắng.

## 0. Nguyên tắc nền (áp cho mọi khâu)
- Suy luận trước khi làm: đoạn này nằm ở đâu trong thông điệp cả video, người xem cần cảm gì ở đúng giây đó, khung hình/lời thoại phải nói gì.
- Kiểm chứng bằng bằng chứng, không bằng lời nói. Số liệu phải đọc thật; ước tính phải nói rõ là ước tính.
- "Không ra được như vậy không nên dựng." Công cụ không đạt tầm nhìn của kịch bản thì dừng và báo rõ giới hạn.
- Việc đã chốt thì làm và báo kết quả, không hỏi lại.
- Mỗi bản render gửi duyệt phải có tên file riêng, không ghi đè; video test gửi xem kèm bản nhẹ 720p dưới ~10 MB.

## 1. Xây kênh
- Pipeline: `channel_trend_scout` → `channel_plan` → `channel_script` → `channel_package` → `channel_edit` → `channel_chapters` → `channel_seo` → `channel_shorts` → `channel_comment` → `channel_retention` → `channel_audit` (`channel_interrogate` ngồi ngang toàn pipeline).
- Pilot có cổng số viết trước (ví dụ xét tại video 15: ≥1 video ≥10.000 view hoặc ≥3 video ≥5.000, >400 sub, >50% Tier-1).
- Ngôn ngữ video + tiêu đề + mô tả phải đúng ngôn ngữ thị trường đích trên mọi video.
- Luật nguồn & hook lịch sử: lấy từ nguồn chính thức/uy tín (≥2 nguồn độc lập cho dữ kiện trọng yếu), không bóp méo bản chất sự kiện.

## 2. Kịch bản và thoại
- Chuẩn kịch bản cấp đạo diễn: nguyên tác, kịch bản đầy đủ, đạo cụ, phân cảnh/shot, góc máy từng shot (có cận cảnh cho biểu cảm, push-in ở điểm nhấn), nhân vật, bối cảnh, âm thanh, thời lượng.
- Cơ chế chống đơn điệu: nhịp hình sin, gag leo thang, pattern break, hậu quả không reset, kết thúc bookend.
- Hook Shorts: vòng xoay H1 (đối tượng/tình huống) – H2 (ngôi thứ nhất) – H3 (bằng chứng/con số) – H4 (tuyên bố phá khuôn mẫu). CẤM mở đầu bằng nghịch lý hoặc câu hỏi gây tò mò (chỉ đặt câu hỏi mở ở CUỐI Short).
- Thoại sản phẩm/giải thích: cấu trúc hook → thân → chốt, block 10 giây, không bịa thông số/giá.
- Đóng gói: ≥5 ứng viên tiêu đề mở khoảng tò mò cụ thể; thumbnail 2–4 từ viết HOA, không lặp từ tiêu đề.

## 3. Hình ảnh và dựng video
- Cổ phong: Guohua bão hòa cao (ngọc lục, đỏ son, vàng ấm, xanh da trời sáng), khóa khối mô tả nhân vật nguyên văn trong mọi prompt.
- 3D vivid lịch sử: 3D CGI hoạt hình, chi tiết lịch sử khóa chặt, clip Veo 8–10s nối nhau, bỏ audio gốc của clip, logo tròn 3D 80px/1280×720 đặt đè chính giữa watermark sau khi xóa watermark.
- Whiteboard v6: mực adaptive threshold, đường bút tỏa tròn, dải màu 44px bám sau 0.35s, phụ đề karaoke ASS song ngữ (Anh trắng/cam + Việt vàng, Quicksand Bold).
- Dựng: nhịp cảnh theo kịch bản, nhạc nền dưới lời không lấn thoại, đo lại độ ồn bản master, chạy `channel_interrogate` (chỉ `PUBLISH` mới đăng).

## 4. Âm thanh
- Chuẩn độ ồn khóa cứng: **−14 LUFS** (kênh dài), **−16 LUFS** / TP ≤ −1,5 dBTP / 48 kHz (whiteboard ngắn).
- Pipeline: `loudnorm` 2 lượt/tuyến tính, `x264 CRF 18`, `AAC 192k 48 kHz`, `+faststart`. Đo lại bản master sau ghép.

## 5. Giọng đọc
- The Quiet Tao (EN): Kokoro-82M `am_onyx` (~17,2–17,5 ký tự/giây).
- Whiteboard (EN): Piper `en_US-ryan-MEDIUM` (~158 từ/phút), CẤM nâng tông/rubberband.
- Lịch sử dài (EN): ElevenLabs `0aXOy31Cjamp6gJcyqYu` (`eleven_multilingual_v2`).
- Tiếng Việt: VieNeu-TTS (v3 Turbo/Nano) trong CIT Voice Studio.
- Luật giọng: Chỉ clone giọng của chính Đại Ka hoặc giọng tổng hợp; mọi giọng sinh ra phải qua cổng ASR (Whisper đọc lại).

## 6. Danh sách cấm (vi phạm là dừng và sửa)
- Mở đầu Shorts bằng nghịch lý/câu hỏi gây tò mò.
- Tiêu đề nói hết bài học; thumbnail lặp từ tiêu đề hoặc >4 từ.
- Đọc nguyên văn tư liệu cổ thuần túy / dịch thô đăng lại.
- Clone giọng người khác chưa có đồng ý.
- Giao video chưa chuẩn hóa −14 LUFS (hoặc −16 LUFS whiteboard).
- Ghi đè file render cũ khi gửi duyệt; dựng bản hạ cấp khi công cụ không đạt kịch bản.

## 7. Checklist trước đăng
1. Kịch bản cấp đạo diễn đủ shot, biểu cảm & góc máy.
2. Hook đúng chuẩn (không nghịch lý/câu hỏi đầu Short).
3. ≥5 tiêu đề + thumbnail 2–4 từ HOA không lặp từ.
4. Khối khóa nhân vật nguyên văn, kiểm mắt cả bộ.
5. Giọng đúng chuẩn tuyến, qua cổng ASR.
6. Master đo lại đạt −14 LUFS (−16 LUFS whiteboard).
7. Ngôn ngữ & phụ đề đúng thị trường đích.
8. `channel_interrogate`: PUBLISH; Asset log + tên file duy nhất.
