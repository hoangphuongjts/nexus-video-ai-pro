// Giọng Kokoro của CIT Voice Studio (model Kokoro-82M tải thêm) + tự chọn giọng
// theo ngôn ngữ thoại.
//
// Nguồn đã đối chiếu (không bịa mã giọng):
// - docs/cit-voice-studio.md §2 trong repo Cuongyd196/cit-voice-studio: Kokoro-82M
//   41 giọng, giọng mặc định Heart (tiếng Anh Mỹ); voice_id nhận tên hiển thị
//   ('Heart', 'Siwis (FR)', 'Alpha (JA)') hoặc mã gốc ('af_heart'); mỗi giọng chỉ
//   đọc đúng MỘT thứ tiếng; GET /voices trả trường `language` cho từng giọng;
//   Kokoro LUÔN đọc theo tiếng của giọng và bỏ qua tham số `language` (mã gửi lên
//   vẫn phải có trong `languages` của GET /health); văn bản tiếng Việt gửi sang
//   Kokoro → lỗi 400 (Kokoro không có mã `vi`); tần số mẫu Kokoro 24 kHz.
// - apps/kokoro_engine.py: LANGS (chữ cái đầu mã giọng -> ngôn ngữ), _display_name
//   (tên hiển thị = tên sau dấu `_` + hậu tố ngôn ngữ), _ORDER (giọng xếp đầu),
//   PREVIEW_TEXTS (câu nghe thử từng thứ tiếng).
// - apps/model_catalog.py: KOKORO_REPO onnx-community/Kokoro-82M-v1.0-ONNX,
//   gói tải thêm ja/zh (jf_*/zf_*).
// - Mã giọng dưới đây đã đối chiếu bằng grep toàn repo CIT (mẫu `[a-z]{2}_[a-z]+`):
//   en có 12 mã trong _ORDER; es ef_dora, fr ff_siwis, hi hf_alpha, ja jf_alpha,
//   pt pf_dora, zh zf_xiaoxiao đều xuất hiện trong code/docs của CIT.
// - Tiếng Ý ('it') CÓ trong LANGS của Kokoro nhưng KHÔNG có mã giọng nào (if_*/im_*)
//   xuất hiện trong repo CIT — nên KHÔNG map tiếng Ý ở đây; chờ GET /voices trên
//   app CIT thật rồi bổ sung, không bịa mã.

import { DEFAULT_VOICE_ID } from './voiceNameMap';

export interface KokoroVoice {
  /** voice_id gửi cho CIT, vd 'af_heart'. */
  code: string;
  /** Tên hiển thị của CIT, vd 'Heart' / 'Siwis (FR)'. */
  displayName: string;
  /** Mã ISO của thứ tiếng giọng này đọc: en/es/fr/hi/ja/pt/zh. */
  languageCode: string;
  /** Tên tiếng Việt của thứ tiếng đó, vd 'tiếng Anh'. */
  languageLabel: string;
  gender: 'female' | 'male';
}

// Một giọng mặc định cho mỗi thứ tiếng Kokoro có mã đã kiểm chứng (đều là giọng nữ
// xếp đầu theo bảng chấm điểm của tác giả Kokoro trong _ORDER / pack marker).
export const KOKORO_VOICES: KokoroVoice[] = [
  { code: 'af_heart', displayName: 'Heart', languageCode: 'en', languageLabel: 'tiếng Anh', gender: 'female' },
  { code: 'ef_dora', displayName: 'Dora (ES)', languageCode: 'es', languageLabel: 'tiếng Tây Ban Nha', gender: 'female' },
  { code: 'ff_siwis', displayName: 'Siwis (FR)', languageCode: 'fr', languageLabel: 'tiếng Pháp', gender: 'female' },
  { code: 'hf_alpha', displayName: 'Alpha (HI)', languageCode: 'hi', languageLabel: 'tiếng Hindi', gender: 'female' },
  { code: 'jf_alpha', displayName: 'Alpha (JA)', languageCode: 'ja', languageLabel: 'tiếng Nhật', gender: 'female' },
  { code: 'pf_dora', displayName: 'Dora (PT)', languageCode: 'pt', languageLabel: 'tiếng Bồ Đào Nha', gender: 'female' },
  { code: 'zf_xiaoxiao', displayName: 'Xiaoxiao (ZH)', languageCode: 'zh', languageLabel: 'tiếng Trung', gender: 'female' }
];

export const KOKORO_VOICE_BY_LANGUAGE: Record<string, KokoroVoice> = Object.fromEntries(
  KOKORO_VOICES.map((v) => [v.languageCode, v])
);

// Câu nghe thử từng thứ tiếng (PREVIEW_TEXTS trong apps/kokoro_engine.py).
export const KOKORO_PREVIEW_TEXTS: Record<string, string> = {
  en: 'Hello, this is a sample voice from CIT Voice Studio. Have a wonderful day.',
  es: 'Hola, esta es una voz de muestra de CIT Voice Studio. Que tengas un día maravilloso.',
  fr: 'Bonjour, ceci est une voix d\'exemple de CIT Voice Studio. Passez une excellente journée.',
  it: 'Ciao, questa è una voce di esempio di CIT Voice Studio. Buona giornata.',
  pt: 'Olá, esta é uma voz de exemplo do CIT Voice Studio. Tenha um ótimo dia.',
  hi: 'नमस्ते, यह CIT Voice Studio की एक नमूना आवाज़ है। आपका दिन शुभ हो।',
  ja: 'こんにちは。CIT Voice Studioのサンプル音声です。素敵な一日をお過ごしください。',
  zh: '你好，这是CIT Voice Studio的示例声音。祝你今天过得愉快。'
};

// Nhãn ngôn ngữ thoại (Step 2) -> mã ISO. null = tự nhận theo lời thoại.
// Cả hai cách viết 'Tự nhận' (Step 2 và DetailStudioView) đều có ở đây.
export const DIALOGUE_LANGUAGE_TO_CODE: Record<string, string | null> = {
  'Tự nhận theo ý tưởng': null,
  'Tự nhận (Tiếng Việt)': null,
  'Tiếng Việt': 'vi',
  'English': 'en',
  '中文': 'zh',
  'Español': 'es',
  'Français': 'fr',
  '日本語': 'ja',
  'Português': 'pt',
  'हिन्दी': 'hi',
  '한국어': 'ko',
  'ไทย': 'th',
  'Bahasa Indonesia': 'id',
  'Bahasa Melayu': 'ms',
  'Filipino': 'fil'
};

// Danh sách tùy chọn ngôn ngữ thoại dùng chung cho UI (đủ 7 ngôn ngữ Kokoro đã kiểm chứng).
export const DIALOGUE_LANGUAGE_OPTIONS: string[] = [
  'Tự nhận theo ý tưởng',
  'Tiếng Việt',
  'English',
  '中文',
  'Español',
  'Français',
  '日本語',
  'Português',
  'हिन्दी',
  '한국어',
  'ไทย',
  'Bahasa Indonesia',
  'Bahasa Melayu',
  'Filipino'
];

// Ngôn ngữ thoại chưa có giọng Kokoro (không bịa voice_id cho các tiếng này).
export const KOKORO_UNSUPPORTED_LANGUAGE_LABELS: Record<string, string> = {
  ko: 'Tiếng Hàn',
  th: 'Tiếng Thái',
  id: 'Tiếng Indonesia',
  ms: 'Tiếng Malay',
  fil: 'Tiếng Filipino'
};

const LANGUAGE_LABELS: Record<string, string> = {
  vi: 'Tiếng Việt',
  en: 'tiếng Anh',
  es: 'tiếng Tây Ban Nha',
  fr: 'tiếng Pháp',
  it: 'tiếng Ý',
  pt: 'tiếng Bồ Đào Nha',
  hi: 'tiếng Hindi',
  ja: 'tiếng Nhật',
  zh: 'tiếng Trung',
  ko: 'Tiếng Hàn',
  th: 'Tiếng Thái',
  id: 'Tiếng Indonesia',
  ms: 'Tiếng Malay',
  fil: 'Tiếng Filipino'
};

export function languageLabelOf(code: string): string {
  return LANGUAGE_LABELS[code] || code;
}

// Tên hiển thị trong dropdown giọng Step 2 / thư viện giọng, vd 'Kokoro Heart — tiếng Anh'.
// Ghi rõ ngôn ngữ để không chọn nhầm (Alpha có ở cả Hindi lẫn Nhật, Dora có ở cả
// Tây Ban Nha lẫn Bồ Đào Nha — tên + ngôn ngữ mới phân biệt được).
export function kokoroVoiceLabel(voice: KokoroVoice): string {
  return `Kokoro ${voice.displayName} — ${voice.languageLabel}`;
}

export function kokoroVoiceByCode(code: string | undefined | null): KokoroVoice | null {
  if (!code) return null;
  return KOKORO_VOICES.find((v) => v.code === code) || null;
}

export function kokoroVoiceByDisplayName(name: string | undefined | null): KokoroVoice | null {
  if (!name) return null;
  return KOKORO_VOICES.find((v) => v.displayName === name) || null;
}

// Tên giọng đã chọn ở Step 2 / thư viện có phải giọng Kokoro không (nhận cả tên
// hiển thị của CIT lẫn nhãn 'Kokoro ... — ...' của Nexus).
export function kokoroVoiceByVoiceName(name: string | undefined | null): KokoroVoice | null {
  if (!name) return null;
  const byDisplay = kokoroVoiceByDisplayName(name);
  if (byDisplay) return byDisplay;
  return KOKORO_VOICES.find((v) => kokoroVoiceLabel(v) === name) || null;
}

export function isKokoroVoiceId(voiceId: string | undefined | null): boolean {
  if (!voiceId) return false;
  return kokoroVoiceByCode(voiceId) !== null || kokoroVoiceByDisplayName(voiceId) !== null;
}

// Thứ tiếng của một voiceId Kokoro (mã hoặc tên hiển thị), null khi không phải Kokoro.
export function kokoroVoiceLanguage(voiceId: string | undefined | null): string | null {
  const v = kokoroVoiceByCode(voiceId) || kokoroVoiceByDisplayName(voiceId);
  return v ? v.languageCode : null;
}

// Đoán mã ngôn ngữ từ lời thoại (chỉ dùng khi ngôn ngữ thoại để 'Tự nhận').
// Heuristic đơn giản, đủ để quyết định dùng preset Việt hay giọng Kokoro:
// - Chuỗi rỗng hoặc không có chữ cái -> vi (mặc định an toàn).
// - Ký tự đặc trưng tiếng Việt (ă, đ, ơ, ư + dấu hỏi/ngã/nặng/mũ) -> vi.
// - Kana (kể cả halfwidth) -> ja; Hangul -> ko; chữ Thái -> th; Devanagari -> hi; chữ Hán -> zh.
// - Ký tự đặc trưng tiếng Tây Ban Nha / Pháp (khi không có chữ Việt đặc trưng) -> es / fr.
// - Dấu thanh Latin chung (á/à/é/è/í/ó/ò/ú/ù/â/ê/ô) -> vi; còn lại -> en.
export function detectDialogueLanguageCode(text: string | undefined | null): string {
  const t = (text || '').trim();
  if (!t || !/\p{L}/u.test(t)) return 'vi';
  if (/[ăđơưảãạấầẩẫậắằẳẵặẻẽẹếềểễệỉĩịỏõọốồổỗộớờởỡợủũụứừửữựỷỹỵ]/i.test(t)) return 'vi';
  if (/[぀-ヿ･-ﾟ]/.test(t)) return 'ja';
  if (/[가-힯ᄀ-ᇿ㄰-㆏]/.test(t)) return 'ko';
  if (/[ก-๛]/.test(t)) return 'th';
  if (/[ऀ-ॿ]/.test(t)) return 'hi';
  if (/[㐀-鿿豈-﫿]/.test(t)) return 'zh';
  if (/[ñ¿¡]/i.test(t)) return 'es';
  if (/[çœæëïüÿ]/i.test(t)) return 'fr';
  if (/[áàâéèêíìóòôúùý]/i.test(t)) return 'vi';
  return 'en';
}

export interface DialogueVoiceInput {
  /** Nhãn ngôn ngữ thoại ở Step 2 (vd 'English', 'Tiếng Việt', 'Tự nhận theo ý tưởng'). */
  language: string;
  /** Tên giọng đã chọn (có thể là tên Kokoro 'Kokoro Heart — tiếng Anh'). */
  voiceName?: string | null;
  /** voiceId đã giải quyết trước đó (preset Việt hoặc mã Kokoro). */
  voiceId?: string | null;
  /** Engine TTS đang chọn ('vieneu' | 'elevenlabs' | 'cit' | 'windows'). */
  provider: string;
  /** Lời thoại mẫu để đoán ngôn ngữ khi để 'Tự nhận'. */
  sampleText?: string;
  /** Preset Việt dùng khi cần quay về (mặc định Trúc Ly). */
  defaultVoiceId?: string;
}

export interface DialogueVoiceResolution {
  provider: string;
  voiceId: string;
  /** Mã ISO đưa vào request TTS (CIT nhận `language`; VieNeu bỏ qua). */
  languageCode: string;
  /** true khi giọng cuối cùng là giọng Kokoro. */
  kokoro: boolean;
  /** true khi đã đổi giọng so với giọng người dùng chọn. */
  switched: boolean;
  /** Preset Việt để thử lại nếu gọi Kokoro lỗi 400 (app CIT chưa tải model Kokoro). */
  fallbackVoiceId: string | null;
  /** Ghi chú thông tin (đã tự đổi giọng) — hiện trong UI/log, không phải lỗi. */
  note: string | null;
  /** Cảnh báo (không khớp ngôn ngữ / chưa có giọng / đã quay về giọng Việt). */
  warning: string | null;
}

// Điểm nối duy nhất cho "chọn ngôn ngữ nào thì tự sinh đúng ngôn ngữ nước đó".
// Quy tắc (anh chốt 30/11/2026):
// - Tiếng Việt: LUÔN dùng preset Việt, không bao giờ gửi văn bản tiếng Việt sang
//   Kokoro (CIT trả lỗi 400 vì Kokoro không có mã `vi`). Nếu người dùng chọn tay
//   giọng Kokoro mà ngôn ngữ thoại là tiếng Việt thì tự quay về preset Việt kèm
//   cảnh báo — kết quả thoại ra phải là tiếng Việt mới đạt.
// - Ngôn ngữ Kokoro có (en/es/fr/hi/ja/pt/zh) + Engine CIT: tự dùng giọng Kokoro
//   của ngôn ngữ đó (chọn tay giọng Kokoro đúng tiếng thì giữ nguyên giọng đó;
//   chọn tay giọng Kokoro khác tiếng thì giữ giọng đã chọn tay + cảnh báo rõ).
// - Ngôn ngữ Kokoro có nhưng Engine khác CIT: giữ giọng hiện tại + cảnh báo đổi
//   sang CIT (không tự đổi Engine).
// - Ngôn ngữ Kokoro chưa có (ko/th/id/ms/fil): giữ giọng hiện tại + cảnh báo,
//   không bịa giọng Kokoro.
export function resolveDialogueVoice(input: DialogueVoiceInput): DialogueVoiceResolution {
  const fallback = input.defaultVoiceId || DEFAULT_VOICE_ID;
  const manual = kokoroVoiceByVoiceName(input.voiceName) || kokoroVoiceByCode(input.voiceId) || kokoroVoiceByDisplayName(input.voiceId);
  let code = DIALOGUE_LANGUAGE_TO_CODE[input.language];
  if (code === undefined) code = 'vi'; // nhãn lạ: về phía an toàn (preset Việt).
  if (code === null) code = detectDialogueLanguageCode(input.sampleText);
  const label = languageLabelOf(code);

  // Tiếng Việt: tuyệt đối không đưa sang Kokoro.
  if (code === 'vi') {
    if (manual) {
      return {
        provider: input.provider,
        voiceId: fallback,
        languageCode: 'vi',
        kokoro: false,
        switched: true,
        fallbackVoiceId: null,
        note: null,
        warning: `Giọng Kokoro ${manual.displayName} (${manual.languageLabel}) không đọc được tiếng Việt — đã tự đổi sang giọng Việt ${fallback} để thoại ra tiếng Việt.`
      };
    }
    return {
      provider: input.provider,
      voiceId: input.voiceId || fallback,
      languageCode: 'vi',
      kokoro: false,
      switched: false,
      fallbackVoiceId: null,
      note: null,
      warning: null
    };
  }

  const auto = KOKORO_VOICE_BY_LANGUAGE[code];

  // Người dùng chọn tay giọng Kokoro: giọng đã chọn thắng; tiếng của giọng quyết
  // định mã language gửi lên (Kokoro đọc theo tiếng của giọng, bỏ qua `language`).
  if (manual) {
    const providerNote = input.provider !== 'cit'
      ? ' Engine đã tự đổi sang CIT Voice Studio vì giọng Kokoro chỉ có ở CIT.'
      : '';
    if (manual.languageCode === code) {
      return {
        provider: 'cit',
        voiceId: manual.code,
        languageCode: code,
        kokoro: true,
        switched: false,
        fallbackVoiceId: fallback,
        note: providerNote ? providerNote.trim() : null,
        warning: null
      };
    }
    return {
      provider: 'cit',
      voiceId: manual.code,
      languageCode: manual.languageCode,
      kokoro: true,
      switched: false,
      fallbackVoiceId: fallback,
      note: providerNote ? providerNote.trim() : null,
      warning: `Giọng ${manual.displayName} đọc ${manual.languageLabel}, nhưng ngôn ngữ thoại đang là ${label} — lời thoại sẽ được đọc bằng giọng ${manual.languageLabel}. Đổi ngôn ngữ thoại sang ${manual.languageLabel} hoặc chọn giọng Kokoro khác cho đúng.`
    };
  }

  // Tự động: ngôn ngữ Kokoro có + Engine CIT -> đổi sang giọng Kokoro của tiếng đó.
  if (auto) {
    if (input.provider === 'cit') {
      return {
        provider: 'cit',
        voiceId: auto.code,
        languageCode: code,
        kokoro: true,
        switched: true,
        fallbackVoiceId: fallback,
        note: `Ngôn ngữ thoại là ${label} — tự dùng giọng Kokoro ${auto.displayName} (CIT) thay cho giọng đã chọn.`,
        warning: null
      };
    }
    return {
      provider: input.provider,
      voiceId: input.voiceId || fallback,
      languageCode: code,
      kokoro: false,
      switched: false,
      fallbackVoiceId: null,
      note: null,
      warning: `Ngôn ngữ thoại là ${label} nhưng Engine ${input.provider === 'vieneu' ? 'VieNeu' : input.provider} không có giọng Kokoro — đổi Engine sang CIT để tự dùng giọng Kokoro ${auto.displayName}, hoặc giọng hiện tại có thể đọc sai ngôn ngữ.`
    };
  }

  // Ngôn ngữ Kokoro chưa có: giữ giọng hiện tại + cảnh báo, không bịa giọng.
  return {
    provider: input.provider,
    voiceId: input.voiceId || fallback,
    languageCode: code,
    kokoro: false,
    switched: false,
    fallbackVoiceId: null,
    note: null,
    warning: `${languageLabelOf(code)} chưa có giọng Kokoro — đang dùng giọng đã chọn, có thể đọc sai ngôn ngữ.`
  };
}
