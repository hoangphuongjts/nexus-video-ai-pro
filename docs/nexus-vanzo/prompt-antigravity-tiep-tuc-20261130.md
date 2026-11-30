# Prompt cho Antigravity — tiếp tục Nexus Video AI Pro sau khi Bear bàn giao

> Dành cho Antigravity (chạy trên máy Windows của anh Hoàng Phương). Đọc hết file này rồi làm theo thứ tự. Không tự mở rộng phạm vi, không tự quyết những điểm ghi là "chờ anh".

## 0. Bắt đầu

- Repo: `https://github.com/hoangphuongjts/nexus-video-ai-pro` (public).
- Nhánh làm việc duy nhất: `kiem-tra-nhan-anh-muse-20261130`. Chỉ commit lên nhánh này, **không gộp vào main**.
- Trước khi sửa: `git fetch origin` rồi checkout nhánh, kiểm tra HEAD mới nhất. Trạng thái mô tả dưới đây là tại thời điểm Bear bàn giao; nếu code trên nhánh mới hơn prompt này thì lấy code làm chuẩn.
- Đọc trước khi sửa (theo thứ tự):
  1. `AGENTS.md` (quy tắc nhà của repo — đọc kỹ, tuân thủ).
  2. `docs/nexus-vanzo/README.md` (mục "Mốc hiện tại").
  3. `docs/nexus-vanzo/sua-loi-p0-20261130.md` (biên bản bàn giao đầy đủ nhất: 3 lỗi P0, đợt kiểm chứng, đợt khôi phục).
  4. `docs/nexus-vanzo/kiem-tra-nut-bam-20261130.md` (audit 66 nút + video thao tác Vanzo 1.4.29).
  5. `~/workspace/research_notes/nexus-vanzo-nut-bam-20261130/test-giong-noi-20261130.md` (nằm NGOÀI repo — báo cáo test giọng 30/11/2026, có bảng map 13 tên → giọng thật ở §8.2; nếu không thấy file này thì hỏi anh).
- Đây là app desktop Windows: Electron 33 + TypeScript + React/Vite + FFmpeg-static v5. Mọi text UI bằng tiếng Việt.

## 1. Bối cảnh ngắn (để khỏi làm lại việc đã xong)

- 30/11/2026: sửa 3 lỗi P0, đẩy lên main — commit `a314ee3` (nút "LÀM MỚI" có xác nhận xóa cảnh; CloneIdea "TẠO N VIDEO" có jobId; bộ bắt ảnh tự động `tryCaptureImage` trong preload).
- Sau đó Codex làm buổi chiều, commit `5508e6e` (17:18, trên main): nối hàng đợi Sao chép ý tưởng với việc gán ảnh Muse theo tác vụ — **nhưng đã gỡ toàn bộ bộ bắt ảnh tự động của a314ee3** (`tryCaptureImage`, `seenImages`, `currentJob` đều bị xóa). Mô tả P0-3 trong biên bản cũ chỉ còn là lịch sử.
- Nhánh kiểm chứng tạo từ main `5508e6e`, đã đẩy lên GitHub (snapshot commit `b97a4ca6`): kiểm chứng nhận ảnh Muse — test mô phỏng 15 (ảnh A muộn sau B cùng lane không gán nhầm, ảnh trùng bỏ qua, ảnh không mã không gán) và test 16 (CloneIdea Tạo 2 video → 2 job riêng, retry giữ jobId đổi runId) đều PASS; sửa 1 cầu nối: prompt tạo clip nhắc Muse dùng ảnh tham chiếu đã đính kèm.
- Hành vi mục tiêu do anh xác nhận: **trên Vanzo, bắt ảnh hoàn toàn tự động — khi Muse tạo xong ảnh thì ảnh tự trả về đúng cảnh, không bấm nạp tay.** Nút "Nạp ảnh kết quả Muse" thủ công chỉ là đường dự phòng.
- Bản chất khóa nhân vật do anh nói rõ: **ảnh được thêm vào nhân vật, sau đó khóa cứng nhân vật** — đó là cơ chế ép Muse tạo ảnh đúng nhân vật đã khóa. Nexus đã có khóa nhân vật: `faceLocked` + seed 6 số, prompt gửi Muse có dòng `FACE-LOCK seed:...` + mô tả mặt; sản phẩm có `lockedImages`. Đây là ghim ở tầng prompt (không phải thuật toán nhận diện khuôn mặt — Muse là web đóng nên không nhét model khóa mặt thật vào được; xem §4.3).

## 2. Trạng thái tại thời điểm bàn giao (đã xong, đã đẩy lên nhánh)

- Commit `171654b` — "khôi phục bắt ảnh tự động bằng dấu vân tay prompt + khay ảnh chờ gán + vòng canh job ảnh" (10 file, +682/−21): file mới `src/shared/museImageAttribution.ts`; sửa `MuseLaneModule.ts`, `preload-muse.ts`, `preload-app.ts`, `AppContext.tsx`, `DetailStudioView.tsx`, `cloneMuseJobs.ts`, `museSceneJobs.ts`, `tests/acceptance.test.js`, biên bản.
- Commit `ffb5357` — "tự đính kèm ảnh tham chiếu vào ô soạn Muse + mở cap ảnh mặt/sản phẩm lên 5 + bỏ giới hạn 2 nhân vật/video" (15 file, +637/−121, trên nền `171654b`). Cả hai đã đẩy lên nhánh (snapshot `263147c3c9fdecbccf0ec3e5848795c320c5a74f`, đã xác minh đầu nhánh remote + blob `preload-muse.ts` khớp local). Đã làm xong phần tham chiếu nhân vật/sản phẩm —
  - Preload tự đính kèm ảnh tham chiếu vào ô soạn Muse trước khi điền prompt (3 cách: input file / paste / drop, cách nào cũng phải xác nhận mới tính thành công, thất bại thì báo đính kèm tay, không báo mò). Người dùng vẫn bấm Gửi tay trong Muse. Chỉ kiểm chứng trên mock composer, chưa chạy trên ô soạn thật của Muse.
  - Mỗi nhân vật tối đa **5 ảnh mặt** (ảnh thứ 6 bị cắt, có test khóa việc này); mỗi lệnh Muse tối đa 10 ảnh đính kèm (`MAX_COMMAND_ATTACHMENTS = 10`).
  - Tooltip khi di chuột vào nút thêm ảnh (đã viết sẵn nội dung, giữ nguyên câu chữ):
    - Nhân vật: "Thêm 3–5 ảnh để giữ mặt: 1 chính diện, 1 nghiêng 3/4, 1 nghiêng hẳn, 1 toàn thân. Ảnh phải cùng người, cùng kiểu tóc, cùng độ tuổi. Quá 5 ảnh không giữ mặt tốt hơn."
    - Sản phẩm: "Thêm 4–5 ảnh để giữ đúng sản phẩm: 1 chính diện, 1 bên hông, 1 mặt sau hoặc nhãn, 1 cận cảnh chi tiết (logo, chất liệu, khóa...). Thêm ảnh so kích thước hoặc ảnh đang dùng nếu cần. Ảnh phải cùng một sản phẩm, cùng màu, cùng phiên bản."
  - Giới hạn 2 nhân vật/video đã được mở (theo lệnh của anh: không giới hạn nhân vật trong một video). Đã sửa dropdown nhân vật ở QuickMode/CloneIdea trước đây chỉ là trang trí (payload không hề mang `lockedCharacters`).
- Commit `3193d45` — "thêm giọng offline VieNeu/CIT vào thư viện giọng + nối 13 tên vùng miền sang voiceId thật" (10 file, +471/−29, local — sẽ đẩy kèm file prompt này): map mới `src/shared/voiceNameMap.ts` nối **9 tên** vùng miền → preset thật (dùng chung cho VieNeu và CIT vì cùng engine); sửa endpoint CIT sai `8080/api/tts` → đúng `8001/api/tts/generate`; thư viện giọng nay 14 preset (sửa 5 voiceId hỏng, thêm 6 preset VieNeu); Step 2 chọn tên đổi thật `voiceId`; fallback không gửi tên hiển thị làm `voiceId` nữa; giọng mặc định dự án mới là Trúc Ly. Test 19 khóa con số 9 tên.
- Test giọng đã xong (báo cáo `test-giong-noi-20261130.md`): 13 tên vùng miền ở dropdown Step 2 **chỉ là nhãn** — chọn không đổi giọng thật (lỗi này đã sửa ở `3193d45`); giọng mặc định dự án mới `vieneu-hn-nu` lỗi `Voice not found` (đã sửa thành Trúc Ly); cả 3 preset VieNeu trong thư viện (`vieneu-hn-nu` / `vieneu-sg-nu` / `vieneu-hn-nam`) đều không tồn tại trong SDK (đã sửa); 25 preset tên người thật của VieNeu v3 Turbo đều ra tiếng. **Đính chính số liệu báo cáo: bảng §8.2 chỉ có 9 tên ✅, không phải 11** (2 trẻ em + 2 Miền Tây không có preset) — map đợt này có đúng 9 tên.
- CIT Voice Studio là app desktop **miễn phí, chạy offline hoàn toàn** của Cường IT (repo `Cuongyd196/cit-voice-studio`, bản 1.0.7), engine VieNeu-TTS v3 Turbo — cùng engine, cùng 25 preset với server VieNeu. API local `http://127.0.0.1:8001` (`GET /health`, `GET /voices`, `POST /api/tts/generate`); cùng máy không cần API key. Không có bằng chứng trực tiếp Vanzo dùng CIT, nhưng danh sách tên giọng Vanzo trùng hệt 13 tên vùng miền của Nexus và các giọng đó chính là preset VieNeu mà CIT cung cấp — nên thực tế lấy được giọng Vanzo: cùng giọng, miễn phí, offline.

## 3. Việc cần làm tiếp (theo thứ tự)

### 3.1 Hoàn thiện khôi phục bắt ảnh tự động (ưu tiên 1)

- Rà lại commit `171654b`: dấu vân tay prompt, khay ảnh chờ gán, vòng canh job ảnh. Bảo đảm: ảnh về muộn không gán nhầm sang job khác (test 15 đã khóa hành vi này — không được làm yếu test); ảnh giao diện Muse không được nhận làm kết quả; ảnh trùng không áp hai lần; job bị hủy hoặc bị thay bằng lần chạy mới thì ảnh cũ không được gán.
- Chạy `npm run typecheck`, `npm test`, `npm run build`. Mốc Linux: 28/29 pass (test 1 FFmpeg render thật hỏng do thiếu filter `drawtext` trong ffmpeg-static trên Linux — lỗi có từ trước, cây sạch `5508e6e` cũng hỏng đúng test đó; trên Windows kỳ vọng 29/29). Không sửa test để cho qua.
- Chạy ca Muse thật trên máy Windows của anh (máy Linux của Bear không có phiên Muse đăng nhập được nên 0 ca thật): 2 dự án A/B, ảnh A đến muộn sau khi B đã nhận cùng lane; xác nhận ảnh A không ghi vào B. Ghi kết quả vào `docs/nexus-vanzo/sua-loi-p0-20261130.md` theo mẫu sẵn có (ca thật / ca mô phỏng / ca còn thiếu + cách tái hiện).
- Nếu trong lúc chạy thật phát hiện Muse không gắn mã nào vào ảnh trên trang (tra cứu 30/11 chưa tìm được tín hiệu DOM đáng tin cậy): giữ nguyên khay ảnh chờ gán + nút nạp tay, ghi rõ "nhận ảnh tự động = Chưa xác minh" và nêu chính xác còn thiếu tín hiệu gì. **Không tự gán ảnh dựa vào kích thước, thời điểm xuất hiện, lane đang bận hay tab đang mở.**

### 3.2 Cầu nối agent → tham chiếu nhân vật (ĐÃ XONG ở commit `ffb5357`, còn chờ kiểm chứng trên phiên thật)

- Đã làm: `resolveCommandAttachments` ở main resolve ảnh tham chiếu thành base64 đưa vào lệnh (ảnh đầu cảnh → faceImages theo thứ tự cast, tối đa 5/nhân vật → lockedProductImages chỉ data URL; cap 10 ảnh/lệnh); `preload-muse.ts` đính kèm ảnh TRƯỚC khi điền prompt, thử 3 cách (input file / paste / drop), cách nào cũng phải XÁC NHẬN mới tính thành công, thất bại thì báo `attachments_failed` để đính kèm tay. Người dùng vẫn bấm Gửi tay trong Muse. Chỉ kiểm chứng trên mock composer, chưa chạy trên ô soạn thật của Muse.
- Prompt FaceLock tối ưu (đưa vào research của repo, tự động đính kèm sau khi gắn nhân vật tham chiếu): giữ nguyên 1 đoạn mô tả mặt cố định cho mỗi nhân vật + seed 6 số không đổi + 3–5 ảnh mặt đúng góc (chính diện, nghiêng 3/4, nghiêng hẳn, toàn thân); mỗi lần gửi job đều kèm đủ bộ này. Số ảnh tối ưu 3–5: 1 ảnh vẫn chạy nhưng mặt dễ trôi, quá 5 ảnh không giữ tốt hơn.
- Còn lại: kiểm chứng trên phiên Muse thật — tạo ảnh 1 nhân vật đã khóa, xem mặt có giữ qua 2–3 cảnh không, xem ảnh tham chiếu có hiện trong ô soạn không; vẫn phải duyệt từng ảnh trước khi làm video (đây là cách Vanzo làm, không bỏ bước duyệt).

### 3.3 Nối thật 13 tên giọng vùng miền vào giọng thật (ĐÃ XONG 9/13 ở commit `3193d45`, còn 4 tên chờ quyết định của anh) + nối giọng Kokoro theo ngôn ngữ thoại (ĐÃ XONG ở commit `af98a5e` — xem mục Kokoro bên dưới)

- Anh đã chốt: **nối thật cả 13 tên, không bỏ dropdown, không để nhãn.**
- Đã làm: map mới `src/shared/voiceNameMap.ts` nối **9 tên** → preset thật (dùng chung cho VieNeu và CIT vì cùng engine VieNeu-TTS v3 Turbo); sửa endpoint CIT sai `8080/api/tts` → đúng `8001/api/tts/generate`; thư viện giọng nay 14 preset (sửa 5 voiceId hỏng: `vieneu-hn-nu` → Trúc Ly, `vieneu-sg-nu` → Thùy Dung, `vieneu-hn-nam` → Thiện Minh, `cit-vi-female` → Trúc Ly, `cit-vi-male` → Hải Đăng; thêm 6 preset VieNeu); Step 2 chọn tên đổi thật `voiceId`; fallback ở `resolveSpeakerTts`/`handlePlaySceneTts` không gửi tên hiển thị làm `voiceId` nữa (tra map, không có thì dùng giọng mặc định + log cảnh báo); giọng mặc định dự án mới là Trúc Ly. Test 19 khóa con số 9 tên; 9/9 preset ra tiếng thật qua cả 2 đường VieNeu (cổng 8000) và CIT (cổng 8001).
- **Đính chính:** báo cáo test giọng ghi cột VieNeu có ✅ cho 11/13 tên là sai — đếm lại bảng §8.2 chỉ có 9 tên ✅. Chỉ voiceId nào đã test ra tiếng thật mới được ghi là dùng được.
- Còn lại: nghe thử bằng tai trên máy Windows của anh để chốt cặp tên → preset (bảng §8.2 mới là đề xuất theo vùng/giới tính/phong cách, chưa nghe thử); mở app CIT Voice Studio thật, kiểm tra `http://127.0.0.1:8001/health` trả `{"status": "ok"}`, bấm Nghe thử 2 preset CIT (Trúc Ly, Hải Đăng) và Thử giọng Step 4 với Engine CIT. Nếu chưa cài app thì tải `CIT-Voice-Studio-v1.0.3-win-x86_64.exe` từ Releases repo `Cuongyd196/cit-voice-studio` (miễn phí, ~363 MB).
- ElevenLabs/SAPI: chỉ test được trên máy Windows của anh sau khi nhập key/endpoint vào SecretStore qua UI Settings của Nexus (ElevenLabs: Matt `0aXOy31Cjamp6gJcyqYu`, Rachel `21m00Tcm4TlvDq8ikWAM`, Adam `pNInz6obpgDQGcFmaJgB`; SAPI: chạy `listVoicesDetailed` trên Windows). **Không tìm key trong file, không ghi key vào báo cáo hay code.**
- **Kokoro — TỰ CHỌN GIỌNG THEO NGÔN NGỮ THOẠI (ĐÃ XONG ở commit `af98a5e`).** Yêu cầu của anh: chọn ngôn ngữ thoại nào thì tự sinh đúng ngôn ngữ nước đó, không cần biết mình thêm giọng nào. Kokoro-82M là model tải thêm trong app CIT (miễn phí, offline), 41 giọng, mỗi giọng chỉ đọc đúng MỘT thứ tiếng, 24 kHz; **không đọc tiếng Việt** (không có mã `vi` — gửi văn bản tiếng Việt sang Kokoro thì CIT trả lỗi 400).
  - Map ngôn ngữ → giọng Kokoro (`src/shared/kokoroVoices.ts`, đã đối chiếu registry `apps/kokoro_engine.py` trong repo CIT bằng grep toàn repo — không bịa mã): en → `af_heart` (Heart), es → `ef_dora` (Dora ES), fr → `ff_siwis` (Siwis FR), hi → `hf_alpha` (Alpha HI), ja → `jf_alpha` (Alpha JA), pt → `pf_dora` (Dora PT), zh → `zf_xiaoxiao` (Xiaoxiao ZH). **Tiếng Ý có trong LANGS của Kokoro nhưng KHÔNG có mã giọng nào (if_\*/im_\*) trong repo CIT nên KHÔNG map** — chờ `GET /voices` trên app CIT thật rồi bổ sung.
  - Điểm nối duy nhất `resolveDialogueVoice` (trong `kokoroVoices.ts`): ngôn ngữ Kokoro có + Engine CIT → tự đổi sang giọng Kokoro của tiếng đó, kèm mã `language` đúng trong request generate và preset Việt dự phòng; ngôn ngữ để `Tự nhận` thì đoán từ lời thoại (dấu tiếng Việt → vi; kana → ja; chữ Hán → zh...); tiếng Việt → **LUÔN preset Việt, không bao giờ sang Kokoro**; ko/th/id/ms/fil → giữ giọng hiện tại + cảnh báo rõ, không bịa giọng; Engine khác CIT + ngôn ngữ nước ngoài → giữ giọng + cảnh báo đổi sang CIT. `TtsModule.synthesize` thử lại MỘT lần bằng preset Việt khi giọng Kokoro lỗi 400 (app CIT chưa tải model Kokoro) + ghi chú đã đổi giọng.
  - **Chọn tay giọng Kokoro:** 7 giọng Kokoro có trong thư viện giọng và dropdown giọng Step 2, mỗi giọng ghi rõ ngôn ngữ (vd `Kokoro Heart — tiếng Anh`, `Kokoro Siwis (FR) — tiếng Pháp`, `Kokoro Xiaoxiao (ZH) — tiếng Trung`); chọn tay giọng Kokoro thì tự đổi Engine sang CIT. Ngôn ngữ thoại không khớp giọng đã chọn tay → cảnh báo rõ trong Step 2 (không im lặng đọc sai).
  - **Tiêu chí đạt cho ca tiếng Việt (anh chốt):** ngôn ngữ thoại = tiếng Việt mà giọng đã chọn là Kokoro Heart (tiếng Anh) → **kết quả thoại ra phải là tiếng Việt**: tự quay về preset Việt Trúc Ly kèm cảnh báo "Giọng Kokoro không đọc được tiếng Việt". Test 20 khóa hành vi này (cả ở mức resolver lẫn mức `TtsModule` retry). Đã kiểm chứng qua shim CIT mở rộng (xem dưới).
  - Bảng phủ ngôn ngữ: Kokoro có **en/es/fr/hi/ja/pt/zh**; chưa có **ko/th/id/ms/fil** (không bịa giọng); tiếng Việt giữ preset VieNeu/CIT (Trúc Ly...); tiếng Ý chưa map (chờ `GET /voices` thật).
  - Kiểm chứng trên máy này (test 20 pass, 29/30 — chỉ test 1 FFmpeg hỏng từ trước trên Linux): map 7 giọng đúng mã; tiếng Việt + tự động → Trúc Ly; tiếng Việt + Kokoro Heart → Trúc Ly + cảnh báo; en/zh/es + CIT → af_heart/zf_xiaoxiao/ef_dora; ko/th → cảnh báo, không đổi; `GET /voices` của shim CIT mở rộng liệt kê đủ 32 giọng (25 VieNeu + 7 Kokoro, có trường `language`); audio thật qua `CitVoiceProvider` biên dịch thật: en Heart 4,76s, es Dora 4,91s, zh Xiaoxiao 4,44s, fr Siwis 5,78s, ja Alpha 6,0s, hi Alpha 6,4s, pt Dora 4,4s — đều 24 kHz, đã qua cổng ASR (en verbatim; es/fr/hi/pt/zh gần như verbatim; ja sau khi dùng đúng misaki JAG2P). Tiếng Việt gửi thẳng sang Kokoro → 400 đúng như app thật. **Tất cả đều qua shim, CHƯA phải app CIT thật.**
  - Còn chờ kiểm chứng trên máy Windows của anh: mở app CIT Voice Studio thật, tải model Kokoro trong app (mục Kokoro/model tải thêm), kiểm tra `GET /voices` có 7 giọng Kokoro + trường `language`, kiểm tra `GET /health` có mã ngôn ngữ; nghe thử bằng tai en/zh/es (và fr/ja nếu cần) trong thư viện giọng Nexus; thử ca tiếng Việt + Kokoro Heart xem có ra tiếng Việt + cảnh báo không; thử ca app CIT chưa tải model Kokoro xem có fallback êm về Trúc Ly không. Lưu ý khi test ja trên máy này: espeak `ja` cho ra âm lặp rác — phải dùng đúng G2P của misaki (JAG2P, cần pyopenjtalk + fugashi + unidic-lite); CIT thật tự xử lý phần này trong app, Nexus chỉ gửi text + voice_id nên không ảnh hưởng code Nexus.

### 3.4 Bàn giao

- Cập nhật `docs/nexus-vanzo/sua-loi-p0-20261130.md` (thêm mục mới, ghi ca thật/mô phỏng/còn thiếu) và `docs/nexus-vanzo/README.md` (mục "Mốc hiện tại").
- Commit + push thẳng lên nhánh `kiem-tra-nhan-anh-muse-20261130`, báo anh mã commit + link nhánh. Không gộp main.

## 4. Hai điểm CHỜ ANH QUYẾT — Antigravity không tự quyết

1. **Giọng Miền Tây:** SDK VieNeu không có preset Miền Tây; gần nhất là giọng Nam — nữ `Thùy Dung`, nam `Thái Sơn`. Dùng tạm giọng Nam cho 2 tên Miền Tây, hay để trống 2 tên này? (Chờ anh trả lời; nếu anh chưa trả lời thì để 2 tên này ở trạng thái "chưa có giọng" + cảnh báo trong dropdown, không tự gán.)
2. **Giọng trẻ em (`Bé gái Hà Nội` / `Bé trai Hà Nội`):** trong cả 4 provider của Nexus hiện tại đều không có giọng trẻ em thật; ElevenLabs cấm giọng trẻ em theo chính sách. Nguồn thay thế cụ thể nhất là **Vbee AIVoice**: hãng ghi có `HN - Ngân Hà` (bé gái) và `HN - Việt Bách` (bé trai), có API. Việc này cần anh đăng ký tài khoản Vbee + lấy API key rồi mới thêm provider Vbee mới vào Nexus (kiểu HTTP giống CIT) và test ra tiếng rồi mới chốt — **chưa test live, chưa nối code**. Tuyệt đối **không clone giọng trẻ em thật** (dù là con mình hay trẻ khác — trẻ chưa đủ tuổi đồng ý, chạm chính sách mạo danh của YouTube); chỉ dùng giọng trẻ em có sẵn của hãng.

## 5. Quy tắc làm việc (bắt buộc)

- **Bỏ qua khâu đóng gói bộ cài.** Không chạy `npm run dist` / electron-builder. Chỉ làm trên bản Electron dev.
- Sau mọi thay đổi code: `npm run typecheck` + `npm test` + `npm run build` đều phải pass (trừ test 1 FFmpeg trên Linux như §3.1), rồi mới commit + push.
- Toàn bộ text UI tiếng Việt. Không chạy file `.sh` / `.ps1` trong repo khi chưa đọc kỹ và chưa được dặn.
- Không sửa test để cho qua; không bịa voiceId, không bịa số liệu test; cái nào chưa kiểm chứng thì ghi rõ là chưa kiểm chứng.
- Ảnh/log bàn giao phải che thông tin tài khoản.

## 6. Checklist xong việc (đánh dấu từng dòng khi bàn giao)

- [ ] Bắt ảnh tự động: ảnh Muse về đúng cảnh trên phiên thật (Windows), ảnh muộn không gán nhầm, ảnh trùng không áp 2 lần.
- [x] Preload tự đính kèm ảnh mặt nhân vật vào ô soạn Muse (chỉ kiểm chứng trên mock composer — cần phiên Muse thật). FaceLock giữ mặt qua 2–3 cảnh (duyệt tay từng ảnh vẫn giữ) — chưa kiểm chứng.
- [x] 9/13 tên giọng đã nối sang voiceId thật và ra tiếng ở Engine mặc định (VieNeu); 5 voiceId sai đã sửa; fallback không gửi tên hiển thị làm voiceId. Còn 4 tên (2 trẻ em + 2 Miền Tây) chờ anh quyết (§4).
- [ ] Typecheck + test + build pass; biên bản + README đã cập nhật; đã push lên nhánh, báo mã commit cho anh.
