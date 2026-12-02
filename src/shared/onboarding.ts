// Wizard hướng dẫn lần đầu (kiểu Vanzo) + kiểm tra server giọng.
//
// Bối cảnh: Vanzo mở app lần đầu có onboarding 5 bước (thấy bước 2/5 trong
// đợt khảo sát 30/11/2026 — bước 1 là đăng nhập Muse). Nexus chưa có gì tương
// tự nên người mới lúng túng ở khâu mở server giọng + đăng nhập Muse.
// File này chỉ chứa logic thuần (không chạm Electron/React) để test được
// bằng esbuild như các module shared khác. Trạng thái wizard lưu trong
// ConfigStore qua khóa ONBOARDING_STORE_KEY ('onboarding').
//
// Lưu ý kiểm tra server giọng: endpoint /health của CIT Voice Studio trả
// {"status": "ok"} (docs CIT §4.0). Server VieNeu riêng KHÔNG có tài liệu
// /health công khai trong repo này nên probe thử /health rồi rơi xuống /:
// chỉ cần server TRẢ BẤT KỲ mã HTTP nào cũng tính là "đang chạy" — chỉ khi
// không kết nối được (từ chối kết nối/timeout) mới báo "chưa mở". Đây là
// heuristic, không phải kiểm tra sức khỏe sâu; ghi rõ trong câu chữ hiển thị.

export type OnboardingStepId = 'gioi-thieu' | 'giong-noi' | 'muse-video' | 'muse-agent' | 'hoan-tat';

export interface OnboardingStepDef {
  id: OnboardingStepId;
  title: string;
  subtitle: string;
  /** Nhãn ngắn cho chip chuyển bước — phải phân biệt được nhau. */
  short: string;
}

export const ONBOARDING_STEPS: OnboardingStepDef[] = [
  { id: 'gioi-thieu', title: 'Chào mừng đến Nexus Video AI Pro', subtitle: 'App cần những gì để chạy video đầu tiên', short: 'Chào mừng' },
  { id: 'giong-noi', title: 'Mở server giọng nói', subtitle: 'VieNeu (cổng 8000) / CIT Voice Studio (cổng 8001) / SAPI Windows', short: 'Giọng nói' },
  { id: 'muse-video', title: 'Đăng nhập Muse làm video', subtitle: 'Tài khoản Muse tạo ảnh và clip — nên dùng tài khoản riêng cho video', short: 'Muse video' },
  { id: 'muse-agent', title: 'Đăng nhập Muse cho agent', subtitle: 'Tài khoản Muse RIÊNG cho việc chữ của agent — tách khỏi tài khoản làm video', short: 'Muse agent' },
  { id: 'hoan-tat', title: 'Xong — vào app', subtitle: 'Tóm tắt những gì đã xong và kiểm tra bản mới', short: 'Xong' }
];

export const ONBOARDING_VERSION = 1;
export const ONBOARDING_STORE_KEY = 'onboarding';

export interface OnboardingState {
  version: number;
  completed: boolean;
  completedSteps: OnboardingStepId[];
  skippedSteps: OnboardingStepId[];
}

export function defaultOnboardingState(): OnboardingState {
  return { version: ONBOARDING_VERSION, completed: false, completedSteps: [], skippedSteps: [] };
}

function isValidStepId(value: unknown): value is OnboardingStepId {
  return typeof value === 'string' && ONBOARDING_STEPS.some((s) => s.id === value);
}

function normalizeState(state: unknown): OnboardingState {
  const base = defaultOnboardingState();
  if (!state || typeof state !== 'object') return base;
  const s = state as Partial<OnboardingState>;
  const completedSteps = Array.isArray(s.completedSteps) ? s.completedSteps.filter(isValidStepId) : [];
  const skippedSteps = Array.isArray(s.skippedSteps)
    ? s.skippedSteps.filter(isValidStepId).filter((id) => !completedSteps.includes(id))
    : [];
  return {
    version: ONBOARDING_VERSION,
    completed: s.completed === true,
    completedSteps,
    skippedSteps
  };
}

/** Wizard có hiện khi mở app không: chưa từng hoàn thành (kể cả chưa có state). */
export function shouldShowOnboarding(state: unknown): boolean {
  return !normalizeState(state).completed;
}

export function markStepDone(state: OnboardingState, step: OnboardingStepId): OnboardingState {
  const s = normalizeState(state);
  return {
    ...s,
    completedSteps: s.completedSteps.includes(step) ? s.completedSteps : [...s.completedSteps, step],
    skippedSteps: s.skippedSteps.filter((id) => id !== step)
  };
}

export function markStepSkipped(state: OnboardingState, step: OnboardingStepId): OnboardingState {
  const s = normalizeState(state);
  return {
    ...s,
    completedSteps: s.completedSteps.filter((id) => id !== step),
    skippedSteps: s.skippedSteps.includes(step) ? s.skippedSteps : [...s.skippedSteps, step]
  };
}

/** Bước chưa xong đầu tiên (chưa hoàn thành và chưa bỏ qua), hoặc null nếu hết. */
export function nextIncompleteStep(state: OnboardingState): OnboardingStepId | null {
  const s = normalizeState(state);
  for (const step of ONBOARDING_STEPS) {
    if (!s.completedSteps.includes(step.id) && !s.skippedSteps.includes(step.id)) return step.id;
  }
  return null;
}

export function finishOnboarding(state: OnboardingState): OnboardingState {
  const s = normalizeState(state);
  return { ...s, completed: true };
}

/** Mở lại hướng dẫn: giữ lịch sử các bước, chỉ bỏ cờ hoàn thành. */
export function reopenOnboarding(state: OnboardingState): OnboardingState {
  const s = normalizeState(state);
  return { ...s, completed: false };
}

// --- Kiểm tra server giọng -------------------------------------------------

export type VoiceServerId = 'vieneu' | 'cit' | 'sapi';

export interface VoiceServerDef {
  id: VoiceServerId;
  label: string;
  endpoint: string;
  /** Các URL thử theo thứ tự — chỉ cần một URL trả mã HTTP là tính đang chạy. */
  probeUrls: string[];
  note: string;
  /** Chỉ có trên Windows (SAPI) — không probe qua HTTP mà xét theo hệ điều hành. */
  windowsOnly?: boolean;
}

export interface VoiceServerStatus {
  id: VoiceServerId;
  label: string;
  endpoint: string;
  running: boolean;
  detail: string;
}

function originOf(endpoint: string): string {
  try {
    const u = new URL(endpoint);
    return `${u.protocol}//${u.host}`;
  } catch {
    return endpoint.replace(/\/+$/, '');
  }
}

export function voiceServerDefs(
  vieneuEndpoint: string,
  citEndpoint: string,
  platform: string
): VoiceServerDef[] {
  const vieneuOrigin = originOf(vieneuEndpoint);
  const citOrigin = originOf(citEndpoint);
  return [
    {
      id: 'vieneu',
      label: 'VieNeu (server riêng)',
      endpoint: vieneuOrigin,
      probeUrls: [`${vieneuOrigin}/health`, `${vieneuOrigin}/`],
      note: 'Chạy server VieNeu-TTS rồi mở lại bước này để kiểm tra. Cổng mặc định 8000.'
    },
    {
      id: 'cit',
      label: 'CIT Voice Studio',
      endpoint: citOrigin,
      probeUrls: [`${citOrigin}/health`, `${citOrigin}/`],
      note: 'Mở app CIT Voice Studio (miễn phí, chạy offline) rồi kiểm tra lại. Cổng mặc định 8001.'
    },
    {
      id: 'sapi',
      label: 'Windows SAPI (giọng hệ thống)',
      endpoint: 'Có sẵn trên Windows',
      probeUrls: [],
      note:
        platform === 'win32'
          ? 'Có sẵn trên Windows, không cần mở thêm gì.'
          : 'Chỉ hỗ trợ trên Windows — máy này không dùng được SAPI.',
      windowsOnly: true
    }
  ];
}

type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ status: number }>;

async function probeOne(
  fetchImpl: FetchLike,
  def: VoiceServerDef,
  timeoutMs: number,
  platform: string
): Promise<VoiceServerStatus> {
  if (def.windowsOnly) {
    const running = platform === 'win32';
    return { id: def.id, label: def.label, endpoint: def.endpoint, running, detail: def.note };
  }
  for (const url of def.probeUrls) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(url, { signal: controller.signal });
        return {
          id: def.id,
          label: def.label,
          endpoint: def.endpoint,
          running: true,
          detail: `Đang chạy (trả mã HTTP ${res.status}). Chỉ kiểm tra server có mở không, chưa kiểm tra giọng đọc được.`
        };
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Thử URL tiếp theo; hết URL mới báo chưa mở.
    }
  }
  return {
    id: def.id,
    label: def.label,
    endpoint: def.endpoint,
    running: false,
    detail: `Chưa mở — ${def.note}`
  };
}

/** Kiểm tra từng server giọng có đang mở không. Bỏ qua bước này vẫn vào app được. */
export async function probeVoiceServers(
  fetchImpl: FetchLike,
  servers: VoiceServerDef[],
  timeoutMs = 2500,
  platform = process.platform
): Promise<VoiceServerStatus[]> {
  const out: VoiceServerStatus[] = [];
  for (const def of servers) out.push(await probeOne(fetchImpl, def, timeoutMs, platform));
  return out;
}
