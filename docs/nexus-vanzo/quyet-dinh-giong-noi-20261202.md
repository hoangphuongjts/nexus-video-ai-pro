# Quyết định về giọng nói — phương án trình anh chốt

- **Ngày:** 02/12/2026
- **Người chuẩn bị:** Agent 3 — Giọng nói (đội 5+1 Nexus Video AI Pro)
- **Mốc mã nguồn:** `a1cec4b` (nhánh `kiem-tra-nhan-anh-muse-20261130`), worktree riêng nhánh `nexus/voice`
- **Trạng thái:** PHƯƠNG ÁN CHỜ ANH CHỐT. Tài liệu này chỉ chuẩn bị lựa chọn, không tự quyết thay anh.
- **Phạm vi:** 3 điểm còn mở ở mục §4 của `docs/nexus-vanzo/prompt-antigravity-tiep-tuc-20261130.md`
  (giọng Miền Tây, giọng trẻ em, nhân bản giọng trên app).
- **Quy tắc:** toàn bộ text UI tiếng Việt; không sửa `resources/skills/video_production_master.md`;
  không bịa số liệu kiểm chứng — cái gì chưa xác minh ghi rõ là chưa xác minh.

## 0. Tóm tắt những gì đã kiểm chứng được (02/12/2026)

| Hạng mục | Kết quả |
| --- | --- |
| SDK VieNeu `vieneu 3.8.5` | Đã đọc trực tiếp code trong venv trên máy này (`~/workspace/tmp/vieneu-venv/lib/python3.12/site-packages/vieneu/`). Registry `assets/voices_v3_turbo.json`: đúng **25 preset**, trường `region` chỉ có 3 giá trị `Bắc / Trung / Nam` — **không có preset nào ghi `Miền Tây`**. |
| Map hiện tại | `src/shared/voiceNameMap.ts`: đúng **9/13 tên** nối sang preset thật (Trúc Ly, Ngọc Huyền, Đoan Trang, Hải Đăng, Thiện Minh, Quốc Tuấn, Kim Thanh, Thùy Dung, Thái Sơn). 4 tên chưa có giọng: 2 trẻ em + 2 Miền Tây. |
| Kokoro | `src/shared/kokoroVoices.ts`: 7 giọng en/es/fr/hi/ja/pt/zh; tiếng Việt luôn quay về preset Việt. Không liên quan trực tiếp tới 3 quyết định này. |
| Test giọng | Chạy `npm test` trong worktree (node_modules symlink từ checkout chính, không `npm install` lại): **51/53 pass**. Test 19 (map giọng offline + endpoint CIT) và test 20 (Kokoro) đều PASS. 2 test hỏng là 2 lỗi có sẵn từ trước trên Linux, không liên quan giọng nói: test 1 FFmpeg thiếu filter `drawtext`, test 32 Timeline GHÉP (32 ≠ 38 khung hình). |
| CIT Voice Studio | Đã đọc tài liệu API trong bản sao repo Cường IT trên máy này (`~/workspace/github/cuongyd196/cit-voice-studio/docs/cit-voice-studio.md` §4.6 + code `apps/web_stream.py`): `POST /api/tts/clone` **đã bỏ từ bản 1.0.2**; nhân bản chỉ làm trong giao diện app, giọng đã lưu dùng lại qua `voice_id` ở `POST /api/tts/generate`. |
| Vbee AIVoice | Đã tra tài liệu công khai trên web (xem §2.5): 2 giọng trẻ em có thật; mã giọng của Việt Bách đã xác minh; mã giọng của Ngân Hà **chưa xác minh**; API theo tài liệu chính thức là **bất đồng bộ** (gửi request → nhận `request_id` → chờ callback hoặc hỏi lại), không phải gọi một lần trả audio ngay như CIT. |
| ElevenLabs + trẻ em | Chính sách cấm của ElevenLabs (cập nhật 09/10/2026, đọc qua bản lưu ngày 27/11/2026): không được gửi bản ghi của người dưới 18 tuổi để tạo/train giọng. |

> **Lưu ý về thư mục `~/workspace/voice-clone/vieneu-tts/`:** thư mục này không còn trên máy này
> (nhiệm vụ ghi đường dẫn đó nhưng `ls` báo không tồn tại). SDK VieNeu 3.8.5 vẫn kiểm chứng
> được qua venv tại `~/workspace/tmp/vieneu-venv/` — cùng SDK, cùng registry preset.
> Mọi kết luận về SDK dưới đây lấy từ code SDK thật trong venv đó, không lấy từ trí nhớ.

---

## 1. Giọng Miền Tây — 2 tên chưa có giọng thật

Tên chưa có giọng: **"Nữ Miền Tây (Ngọt ngào)"** và **"Nam Miền Tây (Thân thiện)"**
(`src/shared/voiceNameMap.ts`, hàm `unmappedVoiceReason` đã ghi rõ lý do).

### 1.1 Sự thật kiểm chứng được trong SDK

- Registry `voices_v3_turbo.json` có 25 preset. Phân theo trường `region`:
  **Bắc 13, Trung 2 (Quang Sơn, Ngọc Trân), Nam 8, Miền Tây 0.**
- 8 preset miền Nam (tên — giới tính — phong cách ghi trong registry):

| Preset | Giới tính | Phong cách trong registry |
| --- | --- | --- |
| Thùy Dung | Nữ | Tin tức |
| Thái Sơn | Nam | Kể chuyện |
| Thục Đoan | Nữ | Kể chuyện |
| Minh Triết | Nam | Tin tức |
| Mỹ Duyên | Nữ | Đọc truyện |
| Đức Trí | Nam | Đọc truyện |
| Kim Thanh | Nữ | Đọc truyện |
| Adam | Nam | Tự nhiên |

- "Nam" trong registry là **miền Nam nói chung**, không phải Miền Tây. Không có preset nào
  được ghi là giọng Miền Tây (Cần Thơ, An Giang, Cà Mau…), không có cách nào phân biệt
  Miền Tây với Sài Gòn chỉ từ registry — muốn biết một preset nghe có giống Miền Tây không
  thì **chỉ có cách nghe thử bằng tai**, không có số đo nào trong SDK nói điều đó.
- Đánh giá độ "Nam" của 2 preset từng nêu:
  - **Thùy Dung (nữ):** đúng là giọng Nam (region `Nam`), nhưng phong cách registry là
    **tin tức** — giọng đọc tin, dứt khoát — trong khi tên dropdown cần là
    **"Ngọt ngào"**. Về vùng thì đúng, về phong cách thì lệch.
  - **Thái Sơn (nam):** đúng là giọng Nam (region `Nam`), phong cách **kể chuyện** —
    gần với "Thân thiện" hơn Thùy Dung gần với "Ngọt ngào", nhưng vẫn là giọng Nam chung,
    không phải Miền Tây.
  - Cả hai preset này **đã được dùng cho Sài Gòn** trong map hiện tại
    (Thùy Dung = "Nữ Sài Gòn (Chuyên nghiệp)", Thái Sơn = "Nam Sài Gòn (Ấm áp)").
    Nếu gán thêm cho Miền Tây thì **2 tên dropdown khác nhau sẽ ra cùng một giọng** —
    người dùng chọn "Nữ Miền Tây" và "Nữ Sài Gòn (Chuyên nghiệp)" sẽ nghe giống hệt nhau.
    Đây là điểm phải nói rõ với anh, không được giấu.
- Lựa chọn khác trong cùng 8 preset Nam (chưa từng nêu): **Thục Đoan** (nữ, kể chuyện)
  hợp với "Ngọt ngào" hơn Thùy Dung về phong cách; **Mỹ Duyên** (nữ, đọc truyện) cũng là
  ứng viên. Nhưng cả hai đều chưa nghe thử, và đều vẫn là giọng Nam chung — đổi preset
  chỉ đổi phong cách, không tạo ra được âm sắc Miền Tây thật.

### 1.2 Các phương án

#### Phương án 1a — Dùng tạm giọng Nam cho 2 tên Miền Tây (khuyến nghị của Agent 3)

- **Cách làm:** thêm vào `VOICE_NAME_TO_PRESET`:
  `"Nữ Miền Tây (Ngọt ngào)" → "Thục Đoan"` (nữ Nam, kể chuyện — gần "ngọt ngào" nhất
  trong các preset chưa dùng) hoặc giữ đề xuất cũ `"Thùy Dung"`;
  `"Nam Miền Tây (Thân thiện)" → "Thái Sơn"` (nam Nam, kể chuyện).
  Ghi rõ trong dropdown/thư viện giọng là **"tạm giọng Nam"** để người dùng không tưởng
  đó là giọng Miền Tây thật. Cần 1 buổi nghe thử trên máy Windows của anh để chốt
  Thục Đoan hay Thùy Dung cho giọng nữ.
- **Ưu điểm:** xong ngay trong ngày, không tốn tiền, không cần gì thêm từ anh ngoài việc
  nghe thử; đủ 13/13 tên đều có tiếng, không còn tên "chưa có giọng".
- **Nhược điểm:** không phải giọng Miền Tây thật; 2 tên Miền Tây và 1 tên Sài Gòn có thể
  trùng giọng nhau (nếu chọn Thùy Dung/Thái Sơn) hoặc giọng nữ Miền Tây vẫn chỉ là
  "Nam chung" (nếu chọn Thục Đoan). Video nào cần chất Miền Tây rõ (vd. nhân vật quê
  Miền Tây) thì giọng này sẽ nghe "Sài Gòn hóa".
- **Cần gì từ anh:** (1) chốt "dùng tạm giọng Nam" hay không; (2) nghe thử 2–3 preset nữ
  (Thục Đoan, Thùy Dung, Mỹ Duyên) và 2 preset nam (Thái Sơn, Đức Trí) rồi chọn 1 cặp;
  (3) đồng ý cho hiển thị nhãn "tạm giọng Nam" trong dropdown.

#### Phương án 1b — Để trống 2 tên Miền Tây, chờ preset thật

- **Cách làm:** giữ nguyên như hiện tại — 2 tên ở trạng thái "chưa có giọng" + cảnh báo
  trong dropdown (code đã có sẵn `unmappedVoiceReason`, không cần sửa code).
- **Ưu điểm:** trung thực tuyệt đối — không bán giọng Nam dưới tên Miền Tây; không tốn
  công nghe thử; khi VieNeu/CIT ra preset Miền Tây thật thì chỉ việc thêm 2 dòng map.
- **Nhược điểm:** 2 tên trong dropdown vẫn là tên "chết" — chọn vào không ra tiếng
  (hiện fallback về giọng mặc định Trúc Ly kèm cảnh báo); video cần giọng Miền Tây vẫn
  không làm được; trông như tính năng dở dang.
- **Cần gì từ anh:** chỉ cần một câu chốt "để trống, chờ preset thật". Không cần nghe thử,
  không cần tiền, không cần tài khoản.

#### Phương án 1c — Thu giọng Miền Tây thật (có đồng ý) rồi nhân bản vào Nexus

- **Cách làm:** nhờ một người nói giọng Miền Tây thật (người quen của anh) đọc mẫu
  3–8 giây, có **đồng ý bằng văn bản** của chính người đó, rồi nhân bản bằng CIT
  (trong app) hoặc VieNeu (xem §3). Giọng mới mang tên "Miền Tây — [tên người đó]".
- **Ưu điểm:** giọng Miền Tây thật 100%, khác hẳn giọng Sài Gòn; dùng được lâu dài.
- **Nhược điểm:** tốn công nhất trong 3 phương án; phụ thuộc vào việc tìm được người đọc
  mẫu và xin được đồng ý; chất lượng nhân bản phải nghe thử mới biết (giọng clone
  không bao giờ giống 100% giọng thật); chạm tới §3 — nếu anh chưa chốt cách nhân bản
  (§3) thì phương án này chưa làm được.
- **Cần gì từ anh:** (1) chốt có làm theo hướng này không; (2) người đọc mẫu + file ghi âm
  mẫu + giấy đồng ý của người đó (chỉ nhân bản giọng người lớn đã đồng ý — tuyệt đối
  không nhân bản giọng trẻ em, xem §2.4); (3) quyết định ở §3 (nhân bản bằng CIT hay
  VieNeu) vì phương án này đi kèm §3.

> **Gợi ý của Agent 3 (chỉ là gợi ý, anh quyết):** chọn **1a** để đủ 13/13 tên dùng được
> ngay, nhưng đổi nhãn dropdown thành "Nữ Miền Tây (tạm giọng Nam)" cho trung thực, và
> nghe thử để chốt Thục Đoan hay Thùy Dung. Nếu anh thấy "tạm" là không chấp nhận được
> thì chọn **1b** — đừng chọn 1c khi chưa chốt §3.

---

## 2. Giọng trẻ em — Bé gái / Bé trai Hà Nội (Vbee AIVoice)

Tên chưa có giọng: **"Bé gái Hà Nội"** và **"Bé trai Hà Nội"**. Hiện tại cả 4 provider
của Nexus (VieNeu, CIT, ElevenLabs, Windows SAPI) đều không có giọng trẻ em thật.
ElevenLabs không chỉ "không có" mà còn **cấm**: Chính sách cấm dùng của ElevenLabs
(cập nhật 09/10/2026) ghi rõ không được gửi bản ghi của người dưới 18 tuổi để tạo
hoặc train giọng, và không được tạo giọng giống một trẻ em thật cụ thể. Vì vậy
ElevenLabs không phải là đường đi cho giọng trẻ em.

### 2.1 Sự thật kiểm chứng được về Vbee

Nguồn: bài viết chính thức trên `vbee.vn`, tài liệu API của Vbee (Postman, ví dụ
trả về ngày 27/09/2025 và 24/06/2022), trang giá Vbee, và tài liệu của plugin
WordPress chính thức của Vbee. Toàn bộ đều là tài liệu công khai, chưa có tài khoản
Vbee để test live nên các mục "chưa xác minh" dưới đây là thật — chưa thử bằng
tài khoản thật.

- **2 giọng trẻ em có thật.** Bài viết chính thức của Vbee giới thiệu "hai giọng nói
  AI trẻ em mới: bé Ngân Hà và bé Việt Bách" — Ngân Hà nhẹ nhàng/dịu dàng (bé gái),
  Việt Bách năng động/hứng khởi (bé trai). Đây là giọng AI có sẵn của hãng, **không
  phải giọng clone từ một trẻ em thật** — dùng được mà không chạm chính sách nhân
  bản giọng trẻ em.
- **Mã giọng đã xác minh 1/2.** Trong ví dụ trả về của API liệt kê giọng
  (`GET /voices`), giọng **"HN - Việt Bách"** có mã
  `hn_male_vietbach_child_22k-vc` (nam, `vi-VN`, có file demo nghe thử kèm theo).
  Giọng **"HN - Ngân Hà" không xuất hiện trong danh sách mẫu đó** (danh sách mẫu
  chỉ 20 giọng đầu, có phân trang) nên **mã giọng của Ngân Hà chưa xác minh**.
  Theo quy luật đặt mã của hãng thì mã có thể là `hn_female_nganha_child_22k-vc`,
  nhưng đó chỉ là suy đoán theo mẫu — **tuyệt đối không được dùng mã này khi chưa
  tra `GET /voices` bằng tài khoản thật**. Mã đúng phải lấy từ API hoặc từ giao
  diện AIVoice Studio của anh.
- **API hoạt động ra sao (quan trọng — khác hẳn CIT):**
  - Tài liệu chính thức (Postman): `POST https://vbee.vn/api/v1/tts` với header
    `Authorization: Bearer <token>` và body JSON gồm `app_id`, `response_type`,
    `callback_url` (ghi là **bắt buộc**), `input_text`, `voice_code`,
    `audio_type` (mp3/wav), `bitrate`, `speed_rate`, `sample_rate`.
    Trả về ngay chỉ là `{request_id, status: "IN_PROGRESS"}` — **không trả audio
    ngay**. Audio xong thì Vbee gọi ngược vào `callback_url` (webhook), hoặc mình
    hỏi lại bằng `GET https://vbee.vn/api/v1/tts/{request_id}` để lấy `audio_link`.
  - Link audio **hết hạn sau 3 phút** (audio vẫn lưu trên hệ thống Vbee 3 ngày;
    muốn link mới thì gọi lại API Get Request). Nexus phải tải file về ngay khi
    có link, không được lưu link để dùng sau.
  - Tài liệu API mới hơn (qua `api.vbee.vn`, thấy trong tài liệu của gói MCP không
    chính thức `vbee-mcp`) có thêm chế độ đồng bộ `mode=sync`, text **tối đa 300
    ký tự**, nhưng theo tài liệu đó thì **chế độ đồng bộ hiện chỉ hỗ trợ 5 giọng**:
    HN - Ngọc Huyền, SG - Tường Vy, HN - Mai Phương, SG - Lan Trinh, SG - Thảo
    Trinh — **không có giọng trẻ em trong 5 giọng đó**. Chưa xác minh được giọng
    trẻ em có dùng được chế độ đồng bộ hay không; tài liệu chính thức (Postman)
    không nhắc tới chế độ đồng bộ. **Kết luận: phải tính theo hướng bất đồng bộ
    + hỏi lại (polling), không được tính theo hướng "gọi một lần trả audio ngay"
    như CIT.**
  - Vấn đề webhook: Nexus là app desktop trên máy anh, không có địa chỉ web công
    khai để Vbee gọi ngược vào. Tài liệu cũ ghi `callback_url` là bắt buộc —
    chưa xác minh được có được phép bỏ trống / điền URL giả hay không. Hướng làm
    thực tế là **dùng polling** (`GET /tts/{request_id}` lặp lại tới khi
    `status = SUCCESS` rồi tải `audio_link`), nhưng phải thử thật mới biết Vbee
    có chấp nhận request không có callback thật hay không. Đây là rủi ro kỹ thuật
    lớn nhất của phương án Vbee.
- **Giá (tháng, theo trang giá Vbee — giá năm các nguồn thứ cấp ghi khác nhau
  do khuyến mãi, nên dưới đây chỉ dùng giá tháng):**

| Gói | Giá/tháng | Điểm/tháng | API | Ghi chú |
| --- | --- | --- | --- | --- |
| Miễn phí | 0đ | 3.000 điểm/ngày | **Không** | Có chèn audio quảng cáo vào file |
| Tiêu chuẩn | 169.000đ | 125.000 | Có | Mốc rẻ nhất có API |
| Đặc biệt | 239.000đ | 250.000 | Có | Thêm giọng nâng cao |
| VIP | 399.000đ | 450.000 | Có | Thêm giọng cao cấp |
| VIP+ | chỉ bán theo năm, từ ~1.050.000đ/năm | 6 triệu điểm/năm | Có | Thêm API realtime/streaming |

  - 1 điểm ≈ 1 ký tự với giọng cơ bản (theo Vbee). Giọng trẻ em thuộc nhóm nào
    (cơ bản / nâng cao / cao cấp) và hệ số điểm (`credit_factor`) của Ngân Hà thì
    **chưa xác minh** — ví dụ API ghi `credit_factor: 1` cho Việt Bách, nhưng
    không có nghĩa Ngân Hà cũng vậy, và không có nghĩa gói Tiêu chuẩn đã bao gồm
    giọng trẻ em. Phải hỏi trong tài khoản thật mới biết.
  - Gói Custom cho doanh nghiệp: 500đ/1.000 ký tự, tối thiểu 5 triệu ký tự,
    hiệu lực 1 năm — chỉ hợp khi làm số lượng lớn, không hợp cho pilot.
- **Cách lấy tài khoản/key (theo hướng dẫn chính thức của Vbee, plugin WordPress):**
  tạo tài khoản tại `vbee.vn` → vào `studio.vbee.vn/apps` → tạo App → nhận
  **App ID** và **Token (JWT, có thời hạn do lúc tạo App chọn)**. Token hết hạn
  thì phải tạo lại — Nexus phải lưu cả hai vào SecretStore (như key ElevenLabs),
  không ghi vào code, và phải báo rõ khi token hết hạn.

### 2.2 Nối vào Nexus sẽ cần những gì (về kỹ thuật)

1. **Provider mới `VbeeProvider`** (kiểu HTTP như `CitVoiceProvider`, file
   `src/main/modules/tts/providers/HttpTtsProviders.ts`): `POST /v1/tts` →
   nhận `request_id` → polling `GET /v1/tts/{request_id}` tới khi `SUCCESS`
   (cần timeout + số lần hỏi lại hợp lý) → tải `audio_link` về ngay (link chỉ
   sống 3 phút) → lưu file WAV/MP3 vào thư mục làm việc như các provider khác.
   Ước lượng thô: **1–2 ngày làm việc** cho provider + test (chưa tính thời gian
   chờ tài khoản/key của anh).
2. **Lưu trữ:** App ID + Token vào SecretStore qua UI Settings (đường đã có sẵn
   cho ElevenLabs); thêm mục trạng thái Vbee trong `TtsModule.getStatus()`.
3. **Map giọng:** thêm vào `voiceNameMap.ts` (hoặc file map riêng cho Vbee):
   `"Bé gái Hà Nội" → <mã Ngân Hà lấy từ GET /voices>`,
   `"Bé trai Hà Nội" → "hn_male_vietbach_child_22k-vc"` (mã này đã xác minh,
   nhưng vẫn phải kiểm tra lại bằng `GET /voices` trong tài khoản thật trước khi
   chốt, vì hãng có thể đổi mã).
4. **Giới hạn phải xử lý trong code:** text dài phải chia nhỏ (chế độ đồng bộ —
   nếu dùng được — chỉ 300 ký tự; chế độ bất đồng bộ lên tới 100.000 ký tự
   theo tài liệu MCP, chưa xác minh bằng tài liệu chính thức); sample rate giọng
   trẻ em là 22 kHz (không phải 48 kHz như VieNeu) — FFmpeg ghép phải xử lý
   resample, code hiện tại đã có resample ở pipeline nên khả năng cao là được,
   nhưng phải test thật.
5. **Test bắt buộc trước khi chốt:** gọi thật 2 giọng trẻ em bằng tài khoản của
   anh, nghe thử bằng tai, kiểm tra polling có nhận được audio không, kiểm tra
   `callback_url` có bắt buộc thật không, kiểm tra gói Tiêu chuẩn có đủ quyền
   dùng giọng trẻ em không.

### 2.3 Phương án

#### Phương án 2a — Thử Vbee (phương án duy nhất có giọng trẻ em thật)

- **Ưu điểm:** nguồn duy nhất tìm được có sẵn giọng trẻ em AI (không cần clone
  trẻ em thật); hãng Việt Nam, giọng Hà Nội đúng như tên dropdown cần; có API
  chính thức + tài liệu đầy đủ; giá thấp nhất có API là 169.000đ/tháng.
- **Nhược điểm:** trả phí hàng tháng (không còn "miễn phí" như VieNeu/CIT);
  API bất đồng bộ + webhook là rủi ro kỹ thuật chưa tháo được (có thể phải
  polling, có thể Vbee bắt buộc callback thật); mã giọng Ngân Hà chưa xác minh;
  chưa biết gói Tiêu chuẩn có bao gồm giọng trẻ em không; tốn điểm theo ký tự
  nên video dài sẽ tốn điểm nhanh.
- **Cần gì từ anh (liệt kê chính xác):**
  1. Tài khoản Vbee (đăng ký bằng email của anh tại `vbee.vn` — anh tự đăng ký,
     em không giữ mật khẩu).
  2. App ID + Token tạo trong `studio.vbee.vn/apps` (anh tạo rồi nhập vào UI
     Settings của Nexus; token là JWT có thời hạn — cho em biết anh chọn thời
     hạn bao lâu, và khi hết hạn anh tạo lại).
  3. Gói cước anh chọn (khuyến nghị bắt đầu từ **Tiêu chuẩn 169.000đ/tháng**
     để test; nếu gói này không có giọng trẻ em thì mới tính lên Đặc biệt).
  4. Quyền dùng điểm trong tài khoản của anh để test thật 2 giọng (mỗi test
     vài trăm ký tự, tốn không đáng kể so với 125.000 điểm/tháng — nhưng vẫn
     phải xin phép vì là tiền/điểm của anh).
  5. Mã giọng Ngân Hà lấy từ `GET /voices` hoặc giao diện Studio (anh gửi
     mã, hoặc cho em tra bằng tài khoản sau khi anh đăng nhập).
  6. Xác nhận anh đồng ý dùng giọng trẻ em AI của hãng cho video (và chỉ dùng
     cho nội dung phù hợp trẻ em — không dùng giọng trẻ em để quảng cáo gây
     hiểu lầm hay nội dung người lớn).

#### Phương án 2b — Không làm giọng trẻ em, để trống 2 tên

- **Cách làm:** giữ nguyên trạng thái hiện tại, 2 tên "chưa có giọng" + cảnh báo.
- **Ưu điểm:** không tốn tiền, không tốn công, không rủi ro kỹ thuật/pháp lý.
- **Nhược điểm:** video cần nhân vật trẻ em (vd. truyện thiếu nhi, quảng cáo đồ
  chơi) vẫn không làm được giọng trẻ em.
- **Cần gì từ anh:** chỉ một câu chốt "chưa làm giọng trẻ em".

> **Không có phương án 2c "giả giọng trẻ em".** Không dùng giọng nữ người lớn
> tăng tông/pitch để giả trẻ em, không dùng giọng clone của bất kỳ trẻ em thật
> nào (kể cả con mình), không dùng giọng trẻ em lậu từ nguồn không rõ. Cả ba
> đều hoặc là lừa người nghe, hoặc chạm chính sách mạo danh trẻ em của YouTube
> và chính sách cấm của ElevenLabs. Nếu anh cần thoại cho nhân vật trẻ em mà
> chưa có giọng trẻ em thì dùng giọng người dẫn chuyện (Trúc Ly/Thiện Minh) đọc
> lời thoại đó kèm chữ trên màn hình — nói rõ là người lớn kể chuyện, không giả
> làm trẻ em.
>
> **Gợi ý của Agent 3:** chọn **2a** nếu anh thật sự cần giọng trẻ em cho video
> (đây là nguồn duy nhất tìm được, và là giọng AI của hãng chứ không phải clone
> trẻ em thật). Chọn **2b** nếu giọng trẻ em chỉ là "có thì tốt" — đừng trả phí
> hàng tháng cho một tính năng chưa chắc dùng thường xuyên. Dù chọn 2a hay 2b,
> **không chọn phương án giả giọng**.

### 2.4 Ranh giới đỏ (áp dụng cho cả §2 và §3)

- **Tuyệt đối không nhân bản giọng trẻ em thật** — dù là con anh hay trẻ nào khác,
  dù có phụ huynh đồng ý hay không. Trẻ chưa đủ tuổi đồng ý, và YouTube +
  ElevenLabs đều cấm.
- **Chỉ nhân bản giọng người lớn khi chính người đó đồng ý** (xem §3.4).
- **Chỉ dùng giọng trẻ em có sẵn của hãng** (Vbee Ngân Hà/Việt Bách) cho nhân vật
  trẻ em, và chỉ cho nội dung phù hợp.

### 2.5 Nguồn tra cứu cho §2 (đã đọc ngày 02/12/2026)

- Bài viết chính thức của Vbee về giọng trẻ em (Ngân Hà, Việt Bách):
  `https://vbee.vn/blog/chuyen-van-ban-thanh-giong-noi/giong-doc-ai-tre-em/`
- Tài liệu Vbee TTS API (Postman, có ví dụ `GET /voices` với mã Việt Bách
  `hn_male_vietbach_child_22k-vc`, `POST /v1/tts`, `GET /v1/tts/{request_id}`):
  `https://documenter.getpostman.com/view/12951168/Uz5FHbSd`
- Trang API/docs của Vbee: `https://vbee.vn/api-docs` (đường dẫn `https://api-docs.vbee.vn/`)
- Giá Vbee: `https://vbee.vn/en/pricing` (giá tháng dùng trong §2.1; giá năm
  các nguồn thứ cấp ghi khác nhau do khuyến mãi nên không dùng giá năm ở đây)
- Hướng dẫn tạo App ID/Token: plugin WordPress chính thức của Vbee
  `https://wordpress.org/plugins/vbee-aivoice-text-to-speech/`
  (tài khoản → `studio.vbee.vn/apps` → tạo App → App ID + Token; API mặc định
  `https://api.vbee.vn/v1/tts`)
- Chính sách cấm của ElevenLabs (bản cập nhật 09/10/2026, đọc qua bản lưu
  27/11/2026): `https://ai.info/policies/elevenlabs/prohibited-use-policy/2026-11-27`
- Chế độ đồng bộ 300 ký tự / 5 giọng realtime: tài liệu gói MCP **không chính
  thức** `vbee-mcp` (ghi rõ "Unofficial… Not affiliated with vbee.vn") —
  chỉ dùng làm manh mối, chưa xác minh bằng tài liệu chính thức.

---

## 3. Nhân bản giọng nằm trên app (chưa quyết)

Câu hỏi của anh: có phương án nào để giọng nhân bản **nằm trên app Nexus** không,
thay vì CIT giữ giọng rồi Nexus gọi bằng tên?

### 3.1 Sự thật kiểm chứng được

**Về VieNeu SDK 3.8.5 (đọc code thật trong venv trên máy này):**

- Có hỗ trợ nhân bản từ file mẫu. Lớp `V3TurboVieNeuTTS` (`vieneu/v3turbo.py`):
  - `encode_reference(ref_audio)` → trả về cặp `(speaker_emb, ref_codes)`
    (vector đặc trưng giọng 192 chiều + mã tham chiếu đã mã hóa từ file mẫu).
  - `infer(text, voice=..., ref_audio=..., ref_codes=..., ref_text=...)` nhận
    `ref_codes` để đọc bằng giọng mẫu đó.
  - `add_voice(name, ref_audio, save=False)` đăng ký giọng mới dưới một tên để
    dùng lại bằng `infer(voice=name)`; `save_voices()` ghi toàn bộ giọng
    (speaker_emb + codes) ra file JSON `assets/voices_v3_turbo.json` để dùng
    cho lần sau. Tức là **cơ chế lưu giọng nhân bản ngay trong SDK đã có sẵn**,
    không cần phát minh thêm.
  - Lớp cơ sở (`vieneu/base.py`) cũng có `encode_reference` nhưng cần **torch**
    (backend ONNX của v3 Turbo thì dùng engine riêng, không cần torch cho bước này
    — chi tiết backend nào cần torch phải test trên máy Windows khi nối thật).
- **Nhưng: SDK không có server HTTP nào nhận ref code.** Cái gọi là "server VieNeu
  cổng 8000" trên máy này thực chất chỉ là **shim test**
  (`~/workspace/tmp/tts-test/vieneu_shim.py`) do đợt test giọng tự viết: nó chỉ
  nhận `POST /tts` với `{text, voice, voice_id, speed}` rồi gọi
  `engine.infer(text, voice=voice)` — **không có tham số nào cho ref code hay
  file mẫu**. File `vieneu/serve.py` trong SDK là server LMDeploy cho mô hình
  remote (API kiểu khác, không phải `/tts` của Nexus). Kết luận: **chưa có
  server VieNeu nào trên Windows nhận được ref code — vì chưa có server nào như
  vậy tồn tại; muốn có thì phải viết mới** (xem phương án 3b). Đây là điểm đính
  chính so với cách nói "chưa kiểm chứng server có nhận ref code không" — đúng
  hơn là "chưa có server để mà kiểm chứng".
- **Chưa xác minh:** giọng nhân bản qua VieNeu nghe giống giọng gốc tới mức nào
  (chưa có test nghe thử nào trên máy này); backend ONNX trên Windows có chạy
  ổn không; file JSON giọng lưu ở đâu cho hợp lý trên Windows (ghi đè
  `assets/voices_v3_turbo.json` trong venv là không được — phải lưu riêng).

**Về CIT Voice Studio (đọc tài liệu + code trong repo Cường IT trên máy này):**

- Nhân bản **chỉ trong giao diện app**: tab "Nhân bản giọng", thu bằng micro
  (đọc nội dung bất kỳ, khuyến nghị 3–8 giây) hoặc nhập file MP3; giao diện cắt
  mẫu còn tối đa 15,5 giây. Trước khi lưu, người dùng xác nhận đây là giọng của
  mình hoặc đã được chủ giọng cho phép; cam kết + thời điểm + nguồn mẫu + phiên
  bản điều khoản lưu cùng giọng **trên máy**; xóa giọng thì xóa cả cam kết.
  Đây không phải xác minh danh tính — chỉ là cam kết lưu local.
- Sau khi lưu, mọi endpoint đọc văn bản dùng giọng đó qua `voice_id` (tên giọng),
  qua `GET /voices` (giọng clone có cờ `isCloned`). Tức là **giọng nhân bản đã
  "nằm trên app CIT"** — Nexus chỉ cần gọi tên, không giữ file mẫu.
- **API công khai không nhận file giọng mẫu.** `POST /api/tts/clone` đã bỏ từ
  bản 1.0.2; `/api/tts/clone-to-history` cũng không còn hoạt động. Trong code
  còn route nội bộ `POST /api/voices/custom` (form: tên + file mẫu + cam kết),
  nhưng tài liệu ghi rõ các route tạo giọng trong ứng dụng là **API nội bộ,
  không dành cho tích hợp bên ngoài** — Nexus không được dựa vào route này
  (hãng có thể đổi/bỏ mà không báo trước, và dùng lén route nội bộ để qua mặt
  bước xác nhận cam kết là sai về mặt quy trình).
- CIT dùng cùng engine VieNeu-TTS v3 Turbo, cùng 25 preset — giọng nhân bản
  bằng CIT và giọng nhân bản bằng VieNeu thẳng là cùng một công nghệ lõi, khác
  nhau ở chỗ ai giữ file giọng (app CIT hay Nexus) và ai lo bước xác nhận đồng ý.

**Về ElevenLabs (để đủ bức tranh):** giọng nhân bản nằm trên cloud của hãng,
Nexus chỉ giữ `voice_id` (đã có sẵn trong Nexus qua SecretStore). Trả phí duy
nhất trong các nguồn giọng; clone chỉ được làm giọng của chính mình (Professional
Voice Clone) và cấm giọng dưới 18 tuổi. Không phải là "giọng nằm trên app".

**Hiện trạng code Nexus:** `TtsModule` + `HttpTtsProviders.ts` chưa có bất kỳ
đường nào cho giọng nhân bản (không có `ref_codes`, `add_voice`, hay kho giọng
tùy chỉnh nào trong `src/` — đã grep toàn bộ `src/`, không có kết quả). Thư viện
giọng (`VoiceLibraryModal.tsx`) chỉ liệt kê preset có sẵn. Muốn có giọng nhân
bản trong Nexus thì phải viết thêm, dù chọn hướng nào.

### 3.2 Các phương án

#### Phương án 3a — Giữ cách CIT, dùng ngay (không viết code mới)

- **Cách làm:** người dùng mở CIT Voice Studio → tab Nhân bản giọng → thu/nhập
  mẫu → xác nhận cam kết → lưu tên giọng → trong Nexus chọn giọng đó như preset
  thường (qua `voice_id`, `GET /voices` đã liệt kê cả giọng clone). Không sửa
  code Nexus. Hướng dẫn sử dụng viết thêm 1 đoạn ngắn vào tài liệu Nexus.
- **Ưu điểm:** dùng được **ngay hôm nay**, 0 ngày code; miễn phí, offline hoàn
  toàn; bước xác nhận đồng ý đã có sẵn trong app CIT (không phải tự làm);
  giọng lưu trên máy anh, không đưa lên cloud nào; đã có 1 ca kiểm chứng CIT
  thật trên Windows (01/12: MP4 2 giọng Trúc Ly/Hải Đăng qua CIT — nhưng đó là
  preset, **không phải giọng nhân bản**, nên phần nhân bản vẫn chưa có ca thật).
- **Nhược điểm:** giọng nằm trong app CIT, không nằm trong Nexus — đổi máy hoặc
  CIT lỗi thì mất giọng (phải nhân bản lại); người dùng phải mở 2 app (CIT để
  nhân bản, Nexus để dùng); không quản lý được giọng nhân bản trong thư viện
  giọng của Nexus (không sửa/xóa/đổi tên từ Nexus); phụ thuộc vào app của Cường IT.
- **Công sức ước lượng:** 0 ngày code + 0,5 ngày viết hướng dẫn + 1 buổi test
  thật (nhân bản 1 giọng mẫu của chính anh rồi gọi qua Nexus).
- **Cần gì từ anh:** (1) chốt dùng cách CIT; (2) cài/mở CIT Voice Studio bản
  1.0.7 trên máy Windows (đã nhắc ngày 01/12, chưa có xác nhận đã cài);
  (3) file ghi âm mẫu giọng của chính anh (hoặc thu trực tiếp bằng micro trong
  app CIT, 3–8 giây đọc nội dung bất kỳ) + anh tự bấm xác nhận cam kết trong app.

#### Phương án 3b — Nối thẳng VieNeu vào Nexus (giọng nằm hẳn trong Nexus)

- **Cách làm:** viết thêm 3 phần: (1) **server/sidecar Python** chạy cùng Nexus
  trên Windows, dùng SDK `vieneu 3.8.5` (ONNX) để nhận request nhân bản + đọc
  văn bản bằng giọng đã lưu — vì SDK không có sẵn server HTTP nhận ref code
  nên phải viết mới (dựa trên `encode_reference` / `add_voice` / `save_voices`
  đã có trong SDK, và mẫu shim `/tts` hiện có); (2) **Nexus provider mới**
  (kiểu `VieNeuProvider` mở rộng: thêm endpoint nhân bản + tham số giọng tùy
  chỉnh); (3) **UI trong Nexus**: màn hình nhân bản giọng (chọn file mẫu hoặc
  thu micro, nhập tên giọng, ô xác nhận "đây là giọng của tôi / tôi đã được chủ
  giọng cho phép", lưu + liệt kê + xóa giọng nhân bản trong thư viện giọng).
  File giọng lưu riêng trong thư mục dữ liệu của Nexus trên Windows (không ghi
  đè file registry của SDK).
- **Ưu điểm:** giọng nhân bản **nằm hẳn trong Nexus** đúng như anh hỏi — 1 app
  làm hết, không mở CIT; quản lý được giọng trong thư viện Nexus; miễn phí,
  offline; không phụ thuộc app bên thứ ba.
- **Nhược điểm:** nhiều việc nhất; phải viết + test server Python trên Windows
  (chưa có ca thật nào — máy Linux chỉ chạy được SDK qua shim, chưa chạy
  server nhân bản); phải tự làm bước xác nhận đồng ý + lưu cam kết (CIT đã làm
  sẵn, mình phải làm lại cho đúng); rủi ro chất lượng: chưa biết giọng nhân
  bản qua đường này nghe giống bao nhiêu % — phải có vòng nghe thử; bảo trì:
  mỗi lần SDK VieNeu đổi API thì server sidecar phải sửa theo.
- **Công sức ước lượng (thô, chưa bóc task chi tiết):** khoảng **3–5 ngày làm
  việc** cho 1 người (server sidecar 1–2 ngày, provider Nexus 0,5–1 ngày, UI
  nhân bản + thư viện giọng 1–1,5 ngày, test thật trên Windows + nghe thử
  0,5–1 ngày). Con số này là ước lượng — chỉ chốt sau khi anh chọn hướng và
  có bản bóc task.
- **Cần gì từ anh:** (1) chốt làm hướng này; (2) file ghi âm mẫu giọng của chính
  anh (WAV/MP3 sạch, đọc rõ, 8–30 giây — thời lượng chính xác sẽ chốt sau test
  đầu tiên; CIT dùng 3–8 giây thu micro / tối đa 15,5 giây, VieNeu thì chưa có
  con số test nào nên chưa dám ghi cứng); (3) anh nghe thử giọng nhân bản đầu
  tiên và chốt "giống đủ dùng" hay chưa; (4) đồng ý cho Nexus lưu file giọng
  nhân bản trên máy Windows của anh (file này chính là "giọng" — mất file là
  mất giọng, cần anh biết để sao lưu).

#### Phương án 3c — Làm cả hai (CIT dùng ngay + VieNeu nối sau)

- **Cách làm:** triển khai 3a ngay (tuần này, không code), song song làm 3b theo
  lịch riêng. Khi 3b xong và nghe thử đạt thì chuyển giọng nhân bản sang Nexus;
  CIT vẫn giữ làm đường dự phòng (giọng nào đã nhân bản trong CIT thì vẫn dùng
  được qua `voice_id`).
- **Ưu điểm:** có giọng nhân bản dùng ngay từ hôm nay (qua CIT) mà vẫn đi tới
  đích "giọng nằm trên app Nexus"; không bị kẹt chờ 3b xong mới có giọng;
  có đường dự phòng nếu server VieNeu trên Windows gặp vấn đề.
- **Nhược điểm:** tổng công sức bằng 3b cộng thêm công duy trì 2 đường
  (2 nơi lưu giọng, 2 cách nhân bản — người dùng có thể nhầm); giọng nhân bản
  trong CIT và trong Nexus là 2 bản riêng — nhân bản 1 lần trong CIT không tự
  sang Nexus được, phải nhân bản lại (hoặc xuất/nhập file giọng, chưa có cách
  làm sẵn).
- **Công sức ước lượng:** 3a (0,5 ngày) + 3b (3–5 ngày) + duy trì 2 đường về sau.
- **Cần gì từ anh:** toàn bộ mục "cần gì" của cả 3a và 3b (cài CIT 1.0.7, file
  mẫu giọng của chính anh, nghe thử 2 vòng — 1 vòng CIT, 1 vòng VieNeu).

> **Gợi ý của Agent 3:** chọn **3c theo thứ tự** — 3a dùng ngay trong tuần này
> (không tốn code, anh có giọng nhân bản để thử video luôn), 3b làm tiếp sau
> khi anh đã nghe thử giọng CIT và thấy nhân bản VieNeu đáng làm. Đừng chọn 3b
> độc lập khi chưa biết giọng nhân bản nghe ra sao — test rẻ nhất (CIT) nên đi
> trước test đắt nhất (viết server mới).

### 3.3 Bảng so sánh nhanh §3

| Tiêu chí | 3a — CIT | 3b — VieNeu thẳng | 3c — Cả hai |
| --- | --- | --- | --- |
| Dùng được khi nào | Ngay | Sau 3–5 ngày làm việc (ước lượng) | Ngay (CIT) + sau (VieNeu) |
| Giọng nằm ở đâu | App CIT | Trong Nexus | Cả hai nơi |
| Tiền | Miễn phí | Miễn phí | Miễn phí |
| Code mới | Không | Server Python + provider + UI | Như 3b |
| Xác nhận đồng ý | Có sẵn trong CIT | Phải tự làm | Cả hai |
| Rủi ro chính | Phụ thuộc app ngoài | Chưa có server, chưa test Windows | Duy trì 2 đường |

### 3.4 Ranh giới đỏ khi nhân bản giọng

- Chỉ nhân bản **giọng của chính anh**, hoặc giọng người lớn khác **đã đồng ý
  bằng văn bản** (ghi rõ: đồng ý cho nhân bản, dùng vào video nào, trong thời
  gian bao lâu). Không có đồng ý thì không nhân bản — kể cả giọng người nổi
  tiếng, giọng demo chuyên nghiệp (6 giọng demo anh gửi ngày 20/11 chỉ để nghe,
  không được clone khi chưa có đồng ý của chủ giọng), giọng đồng nghiệp, giọng
  khách hàng.
- **Tuyệt đối không nhân bản giọng trẻ em thật** (xem §2.4).
- Giọng nhân bản phải được ghi nhãn trong Nexus (vd. "Giọng nhân bản — [tên]"),
  không được giả làm preset của hãng hay giọng của người khác.
- File giọng nhân bản là dữ liệu nhạy cảm (mang đặc trưng sinh trắc giọng nói):
  lưu local trên máy anh, không đẩy lên GitHub, không gửi qua chat, không đưa
  lên cloud khi chưa có lệnh của anh.

---

## 4. Đề xuất tổng hợp của Agent 3 (anh quyết, em chỉ gợi ý)

| Quyết định | Gợi ý | Nếu anh không đồng ý thì sao |
| --- | --- | --- |
| §1 Miền Tây | **1a** dùng tạm giọng Nam, nhãn "tạm giọng Nam", nghe thử chốt Thục Đoan hay Thùy Dung (nữ) | → 1b để trống chờ preset thật |
| §2 Trẻ em | **2a** thử Vbee nếu anh thật sự cần giọng trẻ em; nếu chỉ "có thì tốt" thì **2b** để trống | → 2b để trống, không giả giọng |
| §3 Nhân bản | **3c theo thứ tự**: 3a (CIT) dùng ngay tuần này, 3b (VieNeu) làm sau khi nghe thử CIT đạt | → chỉ 3a, hoặc chỉ 3b nếu anh muốn 1 app duy nhất và chấp nhận chờ |

**Thứ tự làm nếu anh chốt theo gợi ý:** (1) nghe thử preset Nam + chốt cặp Miền Tây
(1 buổi); (2) anh đăng ký Vbee + tạo App/Token, em nối provider Vbee + test 2 giọng
trẻ em (1–2 ngày sau khi có key); (3) anh cài CIT 1.0.7 + nhân bản thử giọng của
chính anh trong CIT, gọi qua Nexus nghe thử (0,5 ngày); (4) bóc task + làm server
VieNeu nối thẳng (3–5 ngày) chỉ khi bước (3) đạt.

---

## 5. Những gì chưa xác minh (không được coi là đã xong)

1. **Mã giọng Vbee của Ngân Hà** — chưa có trong tài liệu mẫu; phải tra `GET /voices`
   bằng tài khoản thật. Không dùng mã suy đoán theo mẫu đặt tên.
2. **Vbee có bắt buộc `callback_url` thật không** — tài liệu cũ ghi bắt buộc; chưa
   thử request không có callback. Polling có thể là đủ, cũng có thể không.
3. **Giọng trẻ em Vbee có dùng được chế độ đồng bộ không** — tài liệu không chính
   thức nói chỉ 5 giọng realtime, không có giọng trẻ em; chưa xác minh.
4. **Gói Tiêu chuẩn có bao gồm giọng trẻ em không** và `credit_factor` của Ngân Hà —
   phải xem trong tài khoản thật.
5. **Server VieNeu trên Windows có nhận ref code không** — chưa có server nào để
   kiểm chứng (SDK không kèm server HTTP nhận ref code; shim cổng 8000 trên máy
   này chỉ nhận preset). Phải viết server mới rồi mới kiểm chứng được.
6. **Giọng nhân bản VieNeu/CIT nghe giống giọng gốc bao nhiêu** — chưa có ca nghe
   thử nào; chỉ anh nghe bằng tai mới chốt được.
7. **CIT Voice Studio 1.0.7 trên máy anh** — đã nhắc cài ngày 01/12, chưa có xác
   nhận; các kiểm chứng CIT thật trước đây (MP4 2 giọng 01/12) dùng preset, không
   phải giọng nhân bản.
8. **Giá năm của Vbee** — các nguồn thứ cấp ghi khác nhau do khuyến mãi; tài liệu
   này chỉ dùng giá tháng. Trước khi anh mua gói năm phải xem lại trang giá lúc đó.

---

## 6. Phụ lục — Kết quả test giọng trong worktree (02/12/2026)

- Lệnh: `npm test` tại worktree `~/workspace/tmp/nexus-5agents/voice`
  (nhánh `nexus/voice`, mốc `a1cec4b`; `node_modules` symlink từ checkout chính,
  không `npm install` lại).
- Kết quả: **51/53 pass** (tổng số test nay là 53, mốc trong prompt cũ ghi 52).
  - Test 19 PASS — map 13 tên vùng miền → preset thật; `CitVoiceProvider` gọi
    đúng endpoint CIT `8001/api/tts/generate`.
  - Test 20 PASS — map ngôn ngữ → giọng Kokoro; tiếng Việt luôn quay về preset Việt;
    fallback êm khi Kokoro lỗi 400.
  - Test 1 FAIL (có sẵn) — FFmpeg render thật thiếu filter `drawtext` trên Linux.
  - Test 32 FAIL (có sẵn) — Timeline GHÉP, 32 ≠ 38 khung hình.
  - Cả 2 test hỏng đều có từ trước trên Linux, không liên quan tới giọng nói,
    không sửa test để cho qua.
- Kết luận: **phần nối giọng hiện tại (9/13 tên + Kokoro) còn đúng**, không bị vỡ
  ở mốc `a1cec4b`.

## 7. Nguồn tra cứu (đã đọc ngày 02/12/2026)

- `src/shared/voiceNameMap.ts`, `src/shared/kokoroVoices.ts`,
  `src/main/modules/tts/providers/HttpTtsProviders.ts`, `src/main/modules/tts/TtsModule.ts`
  (repo Nexus, mốc `a1cec4b`).
- SDK VieNeu 3.8.5 trong venv máy này: `vieneu/v3turbo.py` (`encode_reference`,
  `add_voice`, `save_voices`), `vieneu/base.py`, `vieneu/serve.py`,
  `assets/voices_v3_turbo.json` (25 preset, region Bắc/Trung/Nam).
- Shim test VieNeu cổng 8000: `~/workspace/tmp/tts-test/vieneu_shim.py`
  (chỉ nhận `{text, voice, voice_id, speed}`, không nhận ref code).
- Tài liệu CIT: `~/workspace/github/cuongyd196/cit-voice-studio/docs/cit-voice-studio.md`
  §4.2/§4.4/§4.6 + `apps/web_stream.py` (route `/api/voices/custom` nội bộ,
  `POST /api/tts/clone` đã bỏ từ 1.0.2).
- Vbee: xem §2.5. ElevenLabs: xem §2.5.
- Báo cáo test giọng 30/11/2026 (ngoài repo):
  `~/workspace/research_notes/nexus-vanzo-nut-bam-20261130/test-giong-noi-20261130.md`
  §8.1–§8.2 (đã đối chiếu lại: đúng 9 tên ✅, không phải 11).
