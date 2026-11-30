// Map tên giọng vùng miền (dropdown Step 2) -> preset VieNeu-TTS v3 Turbo đã test ra tiếng thật.
//
// VieNeu server (cổng 8000) và CIT Voice Studio (cổng 8001, app desktop miễn phí,
// chạy offline của Cường IT — Cuongyd196/cit-voice-studio) dùng CHUNG engine VieNeu-TTS
// v3 Turbo nên dùng chung tên preset; voiceId của cả hai provider đều là tên preset có dấu
// (vd 'Trúc Ly', 'Hải Đăng'). Nguồn: báo cáo test giọng 30/11/2026
// (research_notes/nexus-vanzo-nut-bam-20261130/test-giong-noi-20261130.md §8.1–§8.2:
// batch test 25/25 preset VieNeu ra tiếng thật) và tài liệu API của CIT Voice Studio
// (docs/cit-voice-studio.md trong repo Cuongyd196/cit-voice-studio, §2 + §4.4).
// Cặp tên -> preset là đề xuất theo vùng miền + giới tính + phong cách, cần nghe thử rồi
// mới chốt hẳn — nhưng voiceId nào ghi ở đây cũng đã test là có thật, không bịa.

// 25 preset của VieNeu-TTS v3 Turbo (SDK vieneu 3.8.5, registry assets/voices_v3_turbo.json;
// trùng danh sách GET /voices của CIT Voice Studio).
export const VIENEU_TURBO_PRESET_NAMES: string[] = [
  'Hải Đăng',
  'Adam bựa',
  'Trúc Ly',
  'Thiện Minh',
  'Mai Anh',
  'Thùy Dung',
  'Thiền Tâm Đức',
  'Ngọc Huyền',
  'Quang Sơn',
  'Ngọc Trân',
  'Minh Đức',
  'Phạm Tuyên',
  'Thái Sơn',
  'Xuân Vĩnh',
  'Thanh Bình',
  'Ngọc Linh',
  'Đoan Trang',
  'Thục Đoan',
  'Minh Triết',
  'Mỹ Duyên',
  'Quỳnh Anh',
  'Đức Trí',
  'Kim Thanh',
  'Adam',
  'Quốc Tuấn'
];

// 13 tên vùng miền ở Step 2 -> preset thật. Chỉ 9 tên có giọng; 2 tên trẻ em và 2 tên
// Miền Tây KHÔNG có trong map (xem unmappedVoiceReason) — không bịa voiceId cho chúng.
export const VOICE_NAME_TO_PRESET: Record<string, string> = {
  'Nữ Hà Nội (Bạn bè)': 'Trúc Ly',
  'Nữ Hà Nội (Chuẩn)': 'Ngọc Huyền',
  'Nữ Hà Nội (Dịu dàng)': 'Đoan Trang',
  'Nam Hà Nội (Chuẩn)': 'Hải Đăng',
  'Nam Hà Nội (Tâm sự)': 'Thiện Minh',
  'Nam Hà Nội (Trẻ trung)': 'Quốc Tuấn',
  'Nữ Sài Gòn (Tự nhiên)': 'Kim Thanh',
  'Nữ Sài Gòn (Chuyên nghiệp)': 'Thùy Dung',
  'Nam Sài Gòn (Ấm áp)': 'Thái Sơn'
};

// VoiceId hỏng đã lưu trong dự án/thư viện trước đây (test giọng 30/11/2026 §2–§3:
// gửi các ID này cho VieNeu/CIT đều trả lỗi "Voice not found").
export const BROKEN_VOICE_IDS = new Set<string>([
  'vieneu-hn-nu',
  'vieneu-sg-nu',
  'vieneu-hn-nam',
  'cit-vi-female',
  'cit-vi-male'
]);

// Sửa voiceId hỏng -> preset thật tương đương (dùng khi migrate thư viện giọng đã lưu).
export const BROKEN_VOICE_ID_FIXES: Record<string, string> = {
  'vieneu-hn-nu': 'Trúc Ly',
  'vieneu-sg-nu': 'Thùy Dung',
  'vieneu-hn-nam': 'Thiện Minh',
  'cit-vi-female': 'Trúc Ly',
  'cit-vi-male': 'Hải Đăng'
};

// Endpoint mặc định của hai provider offline (miễn phí, không cần API key trên cùng máy).
// CIT Voice Studio chạy API ở cổng 8001, đường dẫn /api/tts/generate — KHÔNG phải cổng 8080
// hay /api/tts như code cũ đã ghi sai (vì vậy test giọng 30/11 không kết nối được CIT).
export const VIENEU_DEFAULT_ENDPOINT = 'http://127.0.0.1:8000/tts';
export const CIT_DEFAULT_ENDPOINT = 'http://127.0.0.1:8001/api/tts/generate';
// Endpoint CIT sai của bản cũ — dùng để nhận diện và tự sửa giá trị đã lưu trước đây.
export const CIT_WRONG_ENDPOINT = 'http://127.0.0.1:8080/api/tts';

// Giọng mặc định cho dự án mới (nữ Bắc, tự nhiên).
export const DEFAULT_VOICE_NAME = 'Nữ Hà Nội (Bạn bè)';
export const DEFAULT_VOICE_ID = 'Trúc Ly';

// Tra preset thật cho một tên giọng vùng miền ở một provider.
// Chỉ VieNeu và CIT dùng chung engine VieNeu nên mới tra được; ElevenLabs/SAPI trả null.
export function resolvePresetForVoiceName(
  voiceName: string | undefined | null,
  provider: string
): string | null {
  if (!voiceName) return null;
  if (provider !== 'vieneu' && provider !== 'cit') return null;
  return VOICE_NAME_TO_PRESET[voiceName] ?? null;
}

// Lý do một tên giọng chưa có giọng thật (để hiện cảnh báo trong UI thay vì im lặng
// dùng giọng khác). Trả null khi tên đó đã có giọng.
export function unmappedVoiceReason(voiceName: string | undefined | null): string | null {
  if (!voiceName) return null;
  if (voiceName === 'Bé gái Hà Nội' || voiceName === 'Bé trai Hà Nội') {
    return 'chưa có giọng trẻ em trong VieNeu, CIT, ElevenLabs hay Windows SAPI';
  }
  if (voiceName === 'Nữ Miền Tây (Ngọt ngào)' || voiceName === 'Nam Miền Tây (Thân thiện)') {
    return 'SDK VieNeu chưa có preset Miền Tây (chờ anh chốt có dùng tạm giọng Nam không)';
  }
  if (VOICE_NAME_TO_PRESET[voiceName]) return null;
  return 'chưa có giọng tương ứng trong thư viện';
}

export function isKnownBrokenVoiceId(voiceId: string | undefined | null): boolean {
  if (!voiceId) return false;
  return BROKEN_VOICE_IDS.has(voiceId);
}

// true khi voiceId là tên preset của engine VieNeu (dùng để không gửi nhầm preset
// VieNeu/CIT sang ElevenLabs hay SAPI khi người dùng đổi Engine ở Step 2).
export function isOfflinePresetName(voiceId: string | undefined | null): boolean {
  if (!voiceId) return false;
  return VIENEU_TURBO_PRESET_NAMES.includes(voiceId);
}
