// Tự kiểm tra cập nhật — mức tối thiểu khả thi.
//
// Chưa có electron-updater trong repo (package.json không có dependency này)
// và bộ cài NSIS hiện tại không có kênh tự cập nhật, nên đợt này chỉ làm:
// kiểm tra bản mới từ GitHub Releases của repo, báo cho người dùng và dẫn
// link tải để tự tải bộ cài mới. KHÔNG tự tải, KHÔNG tự cài, KHÔNG tự
// khởi động lại app — người dùng tự quyết có lên bản mới hay không.
// Logic thuần ở đây để test được; module main chỉ nối fetch + IPC.

export const UPDATE_REPO = 'hoangphuongjts/nexus-video-ai-pro';
export const UPDATE_RELEASES_URL = `https://github.com/${UPDATE_REPO}/releases`;
export const UPDATE_LATEST_API_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`;

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion?: string;
  updateAvailable?: boolean;
  releaseUrl?: string;
  /** Link tải trực tiếp file .exe (nếu release có), nếu không thì trang release. */
  downloadUrl?: string;
  publishedAt?: string;
  notes?: string;
  error?: string;
}

export function normalizeVersion(input: unknown): string {
  const raw = String(input || '').trim().replace(/^[vV]/, '');
  return raw.split('-')[0].split('+')[0];
}

/** So sánh 2 số phiên bản dạng x.y.z: -1 nhỏ hơn, 0 bằng, 1 lớn hơn. */
export function compareVersions(a: unknown, b: unknown): number {
  const pa = normalizeVersion(a).split('.').map((p) => Number(p) || 0);
  const pb = normalizeVersion(b).split('.').map((p) => Number(p) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da < db) return -1;
    if (da > db) return 1;
  }
  return 0;
}

export function parseLatestRelease(data: unknown, currentVersion: string): UpdateCheckResult {
  const current = normalizeVersion(currentVersion) || '0.0.0';
  if (!data || typeof data !== 'object') {
    return { ok: false, currentVersion: current, error: 'GitHub không trả về thông tin bản mới.' };
  }
  const d = data as { tag_name?: unknown; html_url?: unknown; assets?: unknown; published_at?: unknown; body?: unknown };
  const latest = normalizeVersion(d.tag_name);
  if (!latest) {
    return { ok: false, currentVersion: current, error: 'Không đọc được số phiên bản mới từ GitHub.' };
  }
  const releaseUrl = typeof d.html_url === 'string' && d.html_url ? d.html_url : UPDATE_RELEASES_URL;
  let downloadUrl = releaseUrl;
  if (Array.isArray(d.assets)) {
    const exe = d.assets.find(
      (a: any) => a && typeof a.name === 'string' && a.name.toLowerCase().endsWith('.exe') &&
        typeof a.browser_download_url === 'string'
    );
    if (exe) downloadUrl = exe.browser_download_url;
  }
  const notes = typeof d.body === 'string' ? d.body.slice(0, 1000) : '';
  return {
    ok: true,
    currentVersion: current,
    latestVersion: latest,
    updateAvailable: compareVersions(latest, current) > 0,
    releaseUrl,
    downloadUrl,
    publishedAt: typeof d.published_at === 'string' ? d.published_at : undefined,
    notes
  };
}

type FetchLike = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

/** Hỏi GitHub Releases xem có bản mới không. Lỗi mạng trả { ok:false, error } — không ném. */
export async function checkForUpdate(
  fetchImpl: FetchLike,
  currentVersion: string,
  timeoutMs = 10000
): Promise<UpdateCheckResult> {
  const current = normalizeVersion(currentVersion) || '0.0.0';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(UPDATE_LATEST_API_URL, {
        signal: controller.signal,
        headers: { Accept: 'application/vnd.github+json' }
      });
      if (!res.ok) {
        if (res.status === 404) {
          // 404 nghĩa là repo chưa có release nào, hoặc repo riêng tư nên
          // gọi không kèm token không thấy được — cả hai đều chưa có bản
          // mới để tải, không được bịa phiên bản.
          return { ok: false, currentVersion: current, error: 'Chưa thấy bản phát hành nào trên GitHub (repo riêng tư hoặc chưa tạo release) — mở trang Releases của repo để xem.' };
        }
        return { ok: false, currentVersion: current, error: `GitHub trả mã ${res.status} khi kiểm tra bản mới.` };
      }
      return parseLatestRelease(await res.json(), current);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return { ok: false, currentVersion: current, error: 'Không kết nối được GitHub để kiểm tra bản mới. Kiểm tra mạng rồi thử lại.' };
  }
}
