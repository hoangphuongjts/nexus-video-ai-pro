// Tài khoản Muse RIÊNG cho agent — đường chạy việc chữ của phòng Marketing.
//
// RANH GIỚI KIẾN TRÚC (quyết định của anh 2/12/2026, song song cả hai):
// Việc chữ của agent được phục vụ bởi CẢ HAI nhà cung cấp nối song song:
//   (1) tài khoản Muse RIÊNG cho agent (module này),
//   (2) khóa OpenAI qua api.agentChat (AiHubModule, giữ nguyên).
// Định tuyến mặc định: thử tài khoản Muse cho agent trước; tự động chuyển
// sang OpenAI khi Muse agent chưa đăng nhập, đang bận, lỗi hoặc timeout
// (xem marketingExecutor.ts). Người dùng chọn ưu tiên trong tab AI Agent:
// Tự động / Chỉ Muse agent / Chỉ OpenAI.
//
// TÁCH RIÊNG TUYỆT ĐỐI với lane Muse làm video (MuseLaneModule):
// - Tài khoản được chỉ định làm "agent" KHÔNG được lane video dùng để tạo
//   ảnh/clip (lane tự bỏ qua khi điều phối — xem MuseLaneModule).
// - Module này mở cửa sổ BrowserWindow RIÊNG trên đúng partition của tài
//   khoản agent, với preload RIÊNG (preload-muse-agent.ts) chỉ làm việc chữ:
//   điền câu hỏi, bấm Gửi (hoặc chờ người dùng bấm), đọc câu trả lời bằng chữ
//   từ DOM. KHÔNG bắt ảnh/clip, KHÔNG dùng hàng đợi video, KHÔNG gọi
//   enqueueBatch. Việc chữ không bao giờ đi qua lane video.
// - Đăng nhập bằng đúng tài khoản đã đăng nhập trong app (partition đã có);
//   không có luồng đăng nhập riêng, không kho credential mới — tài khoản
//   Muse vốn đã lưu trong ConfigStore ('muse:accounts') như lane video.
//
// - TỰ ẨN SAU KHI ĐĂNG NHẬP (chuẩn Vanzo, yêu cầu cứng của anh 2/12/2026):
//   cửa sổ đăng nhập tự ẩn ngay khi đăng nhập thành công, không để người
//   dùng phải đóng tay. Preload canh trang: thấy màn hình chính của Muse
//   (ô soạn) thì báo 'login_ready' — kể cả khi cửa sổ mở thẳng vào trang
//   chính mà không qua trang đăng nhập (đã đăng nhập từ trước); main ẩn
//   cửa sổ, đánh dấu tài khoản sẵn sàng và báo cho giao diện. Nếu cửa sổ
//   hiện lại trang đăng nhập sau khi đã vào màn hình chính thì preload báo
//   'session_lost' để main ghi phiên đã hết; màn hình không nhận ra thì
//   báo 'login_unknown' để giao diện nhắc anh kiểm tra tay.
//   Nếu Muse hiện bước onboarding lần đầu (chọn tên Arlo / Pepper / Muse),
//   preload tự qua bằng `advanceOnboarding`
//   (museAgentLogin.ts): chưa chọn tên thì chọn tên mặc định 'Muse' rồi
//   bấm Tiếp tục; ĐÃ chọn tên nhưng màn hình vẫn kẹt (anh gặp 2/12/2026
//   13:55 — bấm chọn tên rồi mà màn hình không biến mất) thì KHÔNG chọn
//   lại tên, chỉ bấm Tiếp tục/Bỏ qua để đi tiếp. Không tự qua được thì
//   cửa sổ ở lại và giao diện báo rõ để anh chọn tay, rồi vẫn tự ẩn ngay
//   khi đăng nhập xong.
//   CHƯA xác minh trên phiên Muse thật: DOM của trang đăng nhập/onboarding
//   là của web bên thứ ba, có thể khác giả định — khi đó cửa sổ ở lại và
//   giao diện báo rõ để anh chọn tay, không kẹt lặng.
//
// Giới hạn đã biết (CHƯA xác minh trên phiên Muse thật):
// - Giao diện web của Muse là trang bên thứ ba, DOM có thể đổi: preload
//   tìm ô soạn/nút Gửi bằng nhiều cách (xem preload-muse-agent.ts); nếu
//   không tự bấm Gửi được thì báo manual_required, mở cửa sổ để người dùng
//   bấm Gửi tay, rồi vẫn đọc câu trả lời khi nó về.
// - Đọc câu trả lời bằng cách đối chiếu văn bản trang trước/sau khi gửi
//   (không dựa vào class/selector riêng của Muse). Nếu trang đổi cấu trúc
//   khiến không đối chiếu được, chat trả lỗi timeout rõ ràng thay vì bịa
//   kết quả.

import path from 'path';
import { BrowserWindow, session, type IpcMain } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { EventBus } from '../../core/EventBus';
import type { ProxyModule } from '../proxy/ProxyModule';
import type { ConfigStore } from '../../core/ConfigStore';
import { MUSE_AGENT_ACCOUNT_KEY, type MuseAccountProfile, type MuseAccountStatus } from './MuseLaneModule';

const DEFAULT_MUSE_URL = 'https://muse.ai/';
const AGENT_ACCOUNT_KEY = MUSE_AGENT_ACCOUNT_KEY;
const LOGIN_URL_RE = /login|signin|accounts\.google|auth/i;
const BLOCKED_STATUSES = new Set<MuseAccountStatus>(['paused', 'quota', 'need_login', 'error']);

/** Tài khoản Muse làm video không được dùng để đăng nhập hay chạy agent. */
export const AGENT_CHAT_TIMEOUT_MS = 300_000;

export interface AgentMuseChatResult {
  ok: boolean;
  text?: string;
  error?: string;
  /** Tài khoản agent chưa sẵn sàng (chưa chọn/chưa đăng nhập/tạm dừng). */
  needLogin?: boolean;
  /** Đang có một câu hỏi khác chờ Muse agent trả lời. */
  busy?: boolean;
  /** Hết thời gian chờ câu trả lời. */
  timeout?: boolean;
}

export interface AgentMuseState {
  designatedAccountId?: string;
  account?: { id: string; name: string; status: MuseAccountStatus; enabled: boolean } | null;
  windowOpen: boolean;
  busy: boolean;
  ready: boolean;
  reason?: string;
  /** Lần cuối phiên được xác minh thật (đăng nhập xong / kiểm tra phiên /
   * dò trước khi gửi). undefined = chưa kiểm tra lần nào. */
  lastCheckedAt?: string;
}

interface PendingChat {
  backgroundOnly?: boolean;
  requestId: string;
  acknowledged: boolean;
  resolve: (r: AgentMuseChatResult) => void;
}

export class MuseAgentModule implements AppModule {
  id = 'muse-agent';
  version = '1.0.0';
  private proxyModule?: ProxyModule;
  private store?: ConfigStore;
  private bus!: EventBus;
  private win: BrowserWindow | null = null;
  private pending: PendingChat | null = null;
  /** Đang canh cửa sổ đăng nhập để tự ẩn khi đăng nhập xong (chuẩn Vanzo).
   * Bật khi mở cửa sổ cho mục đích đăng nhập, tắt khi cửa sổ đã tự ẩn
   * hoặc người dùng ẩn tay. */
  private loginWatch = false;
  /** Module lane (để đánh dấu tài khoản sẵn sàng sau khi đăng nhập xong
   * cho đồng bộ cả bộ nhớ lane + ConfigStore + giao diện). */
  private laneModule?: { updateAccount?: (id: string, patch: any) => any; refreshAfterAgentAccountChange?: () => void };
  /** Test có thể hạ xuống để kiểm tra timeout mà không chờ 5 phút. */
  chatTimeoutMs = AGENT_CHAT_TIMEOUT_MS;

  init(container: Container): void {
    try { this.proxyModule = container.resolve<ProxyModule>('proxyModule'); } catch { /* không có proxy vẫn chạy */ }
    try { this.store = container.resolve<ConfigStore>('store'); } catch { /* không có store: không chỉ định được tài khoản */ }
    try { this.laneModule = container.resolve('museModule'); } catch { /* không có lane: ghi thẳng ConfigStore */ }
    this.bus = container.resolve<EventBus>('bus');
    container.register('museAgentModule', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('muse-agent:state', () => this.getState());
    ipcMain.handle('muse-agent:check', () => this.checkSession());
    ipcMain.handle('muse-agent:setAccount', (_e, id: string) => this.setAccount(id));
    ipcMain.handle('muse-agent:clearAccount', () => this.clearAccount());
    ipcMain.handle('muse-agent:ensure', () => this.ensureAndShow());
    ipcMain.handle('muse-agent:hide', () => this.hide());
    ipcMain.handle('muse-agent:chat', (_e, prompt: string, opts?: { timeoutMs?: number }) => this.chat(prompt, opts));
    ipcMain.handle('muse-agent:cancel', () => this.cancelPending('Người dùng hủy câu hỏi đang chờ Muse agent.'));
    ipcMain.on('muse-agent:event', (_event, ev: any) => this.onPreloadEvent(ev));
  }

  // --- Tài khoản agent: chỉ định / đọc từ ConfigStore (chung với lane) ---

  private readAccounts(): MuseAccountProfile[] {
    const list = typeof this.store?.get === 'function' ? this.store.get<MuseAccountProfile[]>('muse:accounts') : undefined;
    return Array.isArray(list) ? list : [];
  }

  private designatedAccountId(): string | undefined {
    const id = typeof this.store?.get === 'function' ? this.store.get<string>(AGENT_ACCOUNT_KEY) : undefined;
    return typeof id === 'string' && id ? id : undefined;
  }

  private designatedAccount(): MuseAccountProfile | undefined {
    const id = this.designatedAccountId();
    if (!id) return undefined;
    return this.readAccounts().find((a) => a.id === id);
  }

  /** Lane video dùng hàm này để bỏ qua tài khoản agent khi điều phối. */
  static agentAccountKey(): string {
    return AGENT_ACCOUNT_KEY;
  }

  getState(): AgentMuseState {
    const account = this.designatedAccount();
    const windowOpen = Boolean(this.win && !this.win.isDestroyed());
    const lastCheckedAt = this.lastCheckedAt();
    if (!account) {
      return {
        designatedAccountId: undefined, account: null, windowOpen,
        busy: Boolean(this.pending), ready: false,
        reason: 'Chưa chọn tài khoản Muse cho agent — mở mục "Tài khoản Muse chạy agent" để chọn và đăng nhập.',
        lastCheckedAt
      };
    }
    if (!account.enabled || BLOCKED_STATUSES.has(account.status)) {
      return {
        designatedAccountId: account.id,
        account: { id: account.id, name: account.name, status: account.status, enabled: account.enabled },
        windowOpen, busy: Boolean(this.pending), ready: false,
        reason: account.status === 'need_login'
          ? `Tài khoản Muse cho agent (${account.name}) chưa đăng nhập — mở cửa sổ agent và đăng nhập.`
          : `Tài khoản Muse cho agent (${account.name}) chưa sẵn sàng (${account.status}) — kiểm tra trong ngăn Muse.`,
        lastCheckedAt
      };
    }
    if (account.status === 'unchecked') {
      return {
        designatedAccountId: account.id,
        account: { id: account.id, name: account.name, status: account.status, enabled: account.enabled },
        windowOpen, busy: Boolean(this.pending), ready: false,
        reason: `Tài khoản Muse cho agent (${account.name}) chưa được xác minh phiên đăng nhập — mở cửa sổ agent để đăng nhập rồi bấm "Kiểm tra phiên" trong Cài đặt.`,
        lastCheckedAt
      };
    }
    return {
      designatedAccountId: account.id,
      account: { id: account.id, name: account.name, status: account.status, enabled: account.enabled },
      windowOpen, busy: Boolean(this.pending), ready: true,
      lastCheckedAt
    };
  }

  setAccount(id: string) {
    const account = this.readAccounts().find((a) => a.id === id);
    if (!account) return { ok: false, error: 'Không tìm thấy tài khoản Muse này trong app.' };
    if (typeof this.store?.set === 'function') this.store.set(AGENT_ACCOUNT_KEY, id);
    // Hủy câu hỏi đang chờ (nếu có) vì tài khoản phục vụ đã đổi.
    this.cancelPending('Đã đổi tài khoản Muse cho agent.');
    this.emitToRenderer('muse-agent:changed', this.getState());
    this.laneModule?.refreshAfterAgentAccountChange?.();
    return { ok: true, state: this.getState() };
  }

  clearAccount() {
    if (typeof this.store?.remove === 'function') this.store.remove(AGENT_ACCOUNT_KEY);
    else if (typeof this.store?.set === 'function') this.store.set(AGENT_ACCOUNT_KEY, undefined);
    this.cancelPending('Đã gỡ tài khoản Muse cho agent.');
    this.emitToRenderer('muse-agent:changed', this.getState());
    this.laneModule?.refreshAfterAgentAccountChange?.();
    return { ok: true, state: this.getState() };
  }

  // --- Cửa sổ agent: partition riêng của tài khoản agent ---

  private partitionFor(account: MuseAccountProfile): string {
    return account.partition || `persist:muse-lane-${account.id}`;
  }

  async ensure(): Promise<{ ok: boolean; created?: boolean; error?: string }> {
    const account = this.designatedAccount();
    if (!account) {
      return { ok: false, error: 'Chưa chọn tài khoản Muse cho agent — mở mục "Tài khoản Muse chạy agent" để chọn và đăng nhập.' };
    }
    if (this.win && !this.win.isDestroyed()) return { ok: true, created: false };
    const partition = this.partitionFor(account);
    try {
      const ses = session.fromPartition(partition);
      if (this.proxyModule) await this.proxyModule.applyToSession(ses, this.proxyModule.getProxy(account.id));
    } catch { /* không có proxy vẫn mở cửa sổ */ }
    const win = new BrowserWindow({
      width: 1180,
      height: 780,
      show: false,
      title: `Nexus AI Studio — Agent Muse (${account.name})`,
      webPreferences: {
        partition,
        preload: path.join(__dirname, 'preload', 'preload-muse-agent.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });
    win.on('unresponsive', () => this.flagWindowError('Cửa sổ Muse agent không phản hồi.'));
    win.webContents.on('render-process-gone', () => this.flagWindowError('Tiến trình Muse agent đã đóng.'));
    win.on('close', (e) => {
      e.preventDefault();
      win.hide();
    });
    this.win = win;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        win.loadURL(DEFAULT_MUSE_URL),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('Quá thời gian mở trang Muse.')), 20_000);
        })
      ]);
      return { ok: true, created: true };
    } catch (err: any) {
      this.win = null;
      if (!win.isDestroyed()) win.destroy();
      return { ok: false, error: err?.message || 'Không mở được trang Muse.' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private flagWindowError(error: string) {
    this.cancelPending(error);
    this.emitToRenderer('muse-agent:changed', { ...this.getState(), reason: error });
  }

  async ensureAndShow() {
    const res = await this.ensure();
    if (!res.ok) return res;
    // Mở cửa sổ cho mục đích đăng nhập: canh để tự ẩn khi đăng nhập xong.
    this.loginWatch = true;
    if (this.win && !this.win.isDestroyed()) {
      this.win.show();
      this.win.focus();
    }
    return { ok: true, state: this.getState() };
  }

  async hide() {
    // Người dùng ẩn tay: không canh tự ẩn nữa.
    this.loginWatch = false;
    if (this.win && !this.win.isDestroyed()) this.win.hide();
    return { ok: true };
  }

  /** Đánh dấu tài khoản agent đã đăng nhập xong: đồng bộ qua lane module
   * (bộ nhớ lane + ConfigStore + sự kiện đổi tài khoản) để trạng thái sẵn
   * sàng hiện đúng ở mọi nơi; không có lane thì ghi thẳng ConfigStore. */
  private markAccountReady() {
    this.touchChecked();
    const account = this.designatedAccount();
    if (!account) return;
    try {
      const res = this.laneModule?.updateAccount?.(account.id, { status: 'ready' as const, lastError: '' });
      if (res && res.ok !== false) return;
    } catch { /* rơi xuống ghi thẳng store */ }
    try {
      const list = this.readAccounts().map((a) => (a.id === account.id ? { ...a, status: 'ready' as const, lastError: '' } : a));
      if (typeof this.store?.set === 'function') this.store.set('muse:accounts', list);
    } catch { /* bỏ qua */ }
  }

  /** Giờ xác minh phiên lần cuối (lưu ConfigStore để dialog hiện "kiểm tra
   * lúc nào", kể cả sau khi mở lại app). */
  private lastCheckedAt(): string | undefined {
    try {
      const v = this.store?.get<string>('muse:agentLastCheckedAt');
      return typeof v === 'string' && v ? v : undefined;
    } catch { return undefined; }
  }

  private touchChecked(): void {
    try { this.store?.set('muse:agentLastCheckedAt', new Date().toISOString()); } catch { /* bỏ qua */ }
  }

  /** Đánh dấu tài khoản agent đã hết phiên (phát hiện lúc gửi việc chữ
   * hoặc khi cửa sổ agent hiện lại trang đăng nhập): đồng bộ qua lane
   * module như markAccountReady, để dialog Cài đặt hiện đúng
   * "Cần đăng nhập" thay vì giữ "sẵn sàng" cũ. */
  private markAccountNeedsLogin(error?: string) {
    const account = this.designatedAccount();
    if (!account) return;
    this.touchChecked();
    try {
      const res = this.laneModule?.updateAccount?.(account.id, { status: 'need_login' as const, lastError: error || 'Phiên Muse cho agent đã hết — đăng nhập lại.' });
      if (res && res.ok !== false) return;
    } catch { /* rơi xuống ghi thẳng store */ }
    try {
      const list = this.readAccounts().map((a) => (a.id === account.id ? { ...a, status: 'need_login' as const, lastError: error || 'Phiên Muse cho agent đã hết — đăng nhập lại.' } : a));
      if (typeof this.store?.set === 'function') this.store.set('muse:accounts', list);
    } catch { /* bỏ qua */ }
  }

  /** Dò phiên thật trên cửa sổ agent (cùng mẫu visible() như
   * probeAccountWindow của lane): trả { login } khi thấy ô mật khẩu,
   * { composer } khi thấy ô soạn. Trang đang tải hoặc dò lỗi thì trả
   * { checked: false } — gọi tiếp như cũ, không chặn việc vì lỗi dò. */
  private async probeAgentSession(): Promise<{ login: boolean; composer: boolean; checked: boolean }> {
    const notChecked = { login: false, composer: false, checked: false };
    try {
      const win = this.win;
      if (!win || win.isDestroyed()) return notChecked;
      const wc: any = win.webContents;
      if (!wc || typeof wc.getURL !== 'function') return notChecked;
      if (typeof wc.isLoadingMainFrame === 'function' && wc.isLoadingMainFrame()) return notChecked;
      if (typeof wc.executeJavaScript !== 'function') return notChecked;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const probe = await Promise.race([
          wc.executeJavaScript(`(() => {
            const visible = (selector) => Array.from(document.querySelectorAll(selector)).some(
              (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
            );
            return {
              login: visible('input[type="password"]'),
              composer: visible('textarea:not([disabled]):not([readonly]), [contenteditable="true"]:not([aria-hidden="true"])')
            };
          })()`) as Promise<{ login: boolean; composer: boolean }>,
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new Error('Cửa sổ Muse agent không phản hồi khi kiểm tra phiên.')), 5000);
          })
        ]);
        return { login: Boolean(probe?.login), composer: Boolean(probe?.composer), checked: true };
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      return notChecked;
    }
  }

  /** Kiểm tra phiên agent theo yêu cầu (nút "Kiểm tra phiên" trong Cài
   * đặt): mở cửa sổ ẩn, dò thật rồi ghi trạng thái vào hồ sơ tài khoản
   * (ready / need_login / error) để dialog hiện đúng, không còn
   * "unchecked mà vẫn sẵn sàng". */
  async checkSession(): Promise<{ ok: boolean; status?: string; error?: string }> {
    const account = this.designatedAccount();
    if (!account) {
      return { ok: false, error: 'Chưa chọn tài khoản Muse cho agent — mở mục "Tài khoản Muse chạy agent" để chọn và đăng nhập.' };
    }
    if (!account.enabled) {
      return { ok: false, status: 'paused', error: `Tài khoản Muse cho agent (${account.name}) đang tạm dừng — bật lại trong ngăn Muse rồi kiểm tra lại.` };
    }
    const ensured = await this.ensure();
    if (!ensured.ok || !this.win || this.win.isDestroyed()) {
      this.touchChecked();
      return { ok: false, status: 'error', error: ensured.error || 'Không mở được cửa sổ Muse cho agent.' };
    }
    const url = this.win.webContents.getURL() || '';
    if (LOGIN_URL_RE.test(url)) {
      this.markAccountNeedsLogin('Cần đăng nhập tài khoản Muse cho agent.');
      this.emitToRenderer('muse-agent:changed', this.getState());
      return { ok: false, status: 'need_login', error: 'Tài khoản Muse cho agent chưa đăng nhập — mở cửa sổ agent và đăng nhập.' };
    }
    const probe = await this.probeAgentSession();
    if (probe.login) {
      this.markAccountNeedsLogin('Cần đăng nhập tài khoản Muse cho agent.');
      this.emitToRenderer('muse-agent:changed', this.getState());
      return { ok: false, status: 'need_login', error: 'Tài khoản Muse cho agent chưa đăng nhập — mở cửa sổ agent và đăng nhập.' };
    }
    if (!probe.checked) {
      this.touchChecked();
      return { ok: false, status: 'error', error: 'Không dò được phiên Muse cho agent (trang đang tải hoặc cửa sổ không phản hồi) — thử lại sau vài giây.' };
    }
    if (!probe.composer) {
      this.touchChecked();
      return { ok: false, status: 'error', error: 'Không thấy ô soạn Muse trong cửa sổ agent — mở cửa sổ agent kiểm tra trang rồi bấm kiểm tra lại.' };
    }
    this.markAccountReady();
    this.touchChecked();
    this.emitToRenderer('muse-agent:changed', this.getState());
    return { ok: true, status: 'ready' };
  }

  private async waitForComposerReady(maxWaitMs = 4000): Promise<void> {
    const wc: any = this.win?.webContents;
    if (!wc || typeof wc.executeJavaScript !== 'function') return;
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      if (!this.win || this.win.isDestroyed()) return;
      if (LOGIN_URL_RE.test(this.win.webContents.getURL() || '')) return;
      const probe = await this.probeAgentSession();
      if (probe.login || probe.composer) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  private async showForManualSend(): Promise<void> {
    if (!this.win || this.win.isDestroyed()) {
      const res = await this.ensure();
      if (!res.ok) return;
    }
    if (this.win && !this.win.isDestroyed()) {
      this.win.show();
      this.win.focus();
    }
  }

  private cancelPending(reason: string) {
    const pending = this.pending;
    if (!pending) return;
    pending.resolve({ ok: false, error: reason });
  }

  // --- Gửi câu hỏi chữ và chờ câu trả lời ---

  async chat(prompt: string, opts?: { timeoutMs?: number; signal?: AbortSignal; backgroundOnly?: boolean }): Promise<AgentMuseChatResult> {
    const signal = opts?.signal;
    signal?.throwIfAborted();
    const text = String(prompt || '');
    if (!text.trim()) return { ok: false, error: 'Chưa nhập nội dung.' };
    if (this.pending) {
      return { ok: false, busy: true, error: 'Tài khoản Muse cho agent đang bận trả lời việc khác — việc sẽ chuyển sang OpenAI hoặc thử lại sau.' };
    }
    const account = this.designatedAccount();
    if (!account) {
      return { ok: false, needLogin: true, error: 'Chưa chọn tài khoản Muse cho agent — mở mục "Tài khoản Muse chạy agent" trong tab AI Agent để chọn và đăng nhập.' };
    }
    if (!account.enabled) {
      return { ok: false, needLogin: true, error: `Tài khoản Muse cho agent (${account.name}) đang tạm dừng — bật lại trong ngăn Muse rồi giao lại việc.` };
    }
    if (BLOCKED_STATUSES.has(account.status)) {
      return {
        ok: false, needLogin: account.status === 'need_login',
        error: account.status === 'need_login'
          ? `Tài khoản Muse cho agent (${account.name}) chưa đăng nhập — mở cửa sổ agent và đăng nhập rồi giao lại việc.`
          : `Tài khoản Muse cho agent (${account.name}) chưa sẵn sàng (${account.status}) — kiểm tra trong ngăn Muse.`
      };
    }
    const ensured = await this.ensure();
    signal?.throwIfAborted();
    if (!ensured.ok || !this.win || this.win.isDestroyed()) {
      return { ok: false, error: ensured.error || 'Không mở được cửa sổ Muse cho agent.' };
    }
    // Khi vừa mở cửa sổ mới (created: true), đợi ngắn cho SPA mount ô soạn
    // trước khi probeAgentSession kiểm tra (tránh báo lỗi giả khi trang mới tải).
    if (ensured.created) {
      await this.waitForComposerReady();
    }
    // Kiểm tra thật trên URL: phiên có thể đã hết hạn dù trạng thái còn 'unchecked'.
    const url = this.win.webContents.getURL() || '';
    if (LOGIN_URL_RE.test(url)) {
      // Mở cửa sổ cho mục đích đăng nhập: canh để tự ẩn khi đăng nhập xong.
      this.loginWatch = true;
      if (opts?.backgroundOnly) {
        return { ok: false, needLogin: true, error: 'Tài khoản Muse cho agent cần đăng nhập lại trong mục Muse.' };
      }
      this.win.show();
      this.win.focus();
      return { ok: false, needLogin: true, error: 'Tài khoản Muse cho agent chưa đăng nhập — cửa sổ agent đã mở, anh đăng nhập rồi giao lại việc. Cửa sổ sẽ tự ẩn khi đăng nhập xong.' };
    }
    // Kiểm tra thật phiên trên cửa sổ agent trước khi gửi (tránh chờ 5
    // phút trên trang đã đăng xuất): thấy ô đăng nhập thì báo chưa đăng
    // nhập ngay và ghi trạng thái need_login để dialog hiện đúng; không
    // thấy ô soạn thì báo rõ, không gửi prompt vào trang trống.
    const probe = await this.probeAgentSession();
    signal?.throwIfAborted();
    if (probe.login) {
      this.markAccountNeedsLogin('Tài khoản Muse cho agent chưa đăng nhập — mở cửa sổ agent và đăng nhập rồi giao lại việc.');
      return { ok: false, needLogin: true, error: `Tài khoản Muse cho agent (${account.name}) chưa đăng nhập — mở cửa sổ agent và đăng nhập rồi giao lại việc. Cửa sổ sẽ tự ẩn khi đăng nhập xong.` };
    }
    if (probe.checked && !probe.composer) {
      return { ok: false, error: 'Không thấy ô soạn Muse trong cửa sổ agent — tài khoản có thể đã đăng xuất hoặc trang chưa tải xong. Mở cửa sổ agent kiểm tra rồi giao lại việc.' };
    }
    if (probe.composer && account.status !== 'ready') {
      // Phiên đang sống thật (ô soạn hiện) dù trạng thái lưu chưa phải
      // ready — tự chữa trạng thái để dialog hiện đúng.
      this.markAccountReady();
    }
    if (this.pending) return { ok: false, busy: true, error: 'Muse agent đang trả lời yêu cầu khác.' };
    const requestId = `agent-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const timeoutMs = typeof opts?.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : this.chatTimeoutMs;
    return await new Promise<AgentMuseChatResult>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending?.requestId === requestId) {
          this.pending.resolve({
            ok: false, timeout: true,
            error: 'Hết thời gian chờ Muse agent trả lời. Kiểm tra cửa sổ Muse hoặc thử lại.'
          });
        }
      }, timeoutMs);
      if (typeof (timer as unknown as { unref?: unknown }).unref === 'function') {
        (timer as unknown as { unref: () => void }).unref();
      }
      const ackTimer = setTimeout(() => {
        if (this.pending?.requestId === requestId && !this.pending.acknowledged) {
          this.pending.resolve({ ok: false, error: 'Cửa sổ Muse chưa nhận yêu cầu. Mở Muse kiểm tra rồi thử lại.' });
        }
      }, 12_000);
      ackTimer.unref?.();
      const abort = () => {
        if (this.pending?.requestId === requestId) this.pending.resolve({ ok: false, error: 'Đã dừng chờ Muse agent.' });
      };
      this.pending = {
        requestId,
        acknowledged: false,
        backgroundOnly: opts?.backgroundOnly,
        resolve: (r) => {
          clearTimeout(timer);
          clearTimeout(ackTimer);
          signal?.removeEventListener('abort', abort);
          this.pending = null;
          if (!r.ok && this.win && !this.win.isDestroyed()) {
            try { this.win.webContents.send('muse-agent:cancel-watch', requestId); } catch { /* cửa sổ đã đóng */ }
          }
          resolve(r);
          this.emitToRenderer('muse-agent:changed', this.getState());
        }
      };
      signal?.addEventListener('abort', abort, { once: true });
      try {
        this.win!.webContents.send('muse-agent:command', { requestId, prompt: text });
      } catch {
        this.pending.resolve({ ok: false, error: 'Không gửi được yêu cầu sang cửa sổ Muse.' });
      }
      this.emitToRenderer('muse-agent:changed', this.getState());
    });
  }

  private onPreloadEvent(ev: any): void {
    if (!ev || typeof ev.type !== 'string') return;
    // --- Sự kiện đăng nhập (không gắn với câu hỏi đang chờ) ---
    if (ev.type === 'session_lost') {
      // Cửa sổ agent vừa hiện lại trang đăng nhập sau khi đã vào màn
      // hình chính: phiên đã rớt — ghi need_login để dialog hiện đúng.
      this.markAccountNeedsLogin('Phiên Muse cho agent đã hết — đăng nhập lại trong cửa sổ agent.');
      this.cancelPending('Phiên Muse cho agent đã hết. Đăng nhập lại rồi gửi lại yêu cầu.');
      this.emitToRenderer('muse-agent:changed', this.getState());
      return;
    }
    if (ev.type === 'login_unknown') {
      // Đăng nhập xong nhưng không nhận ra màn hình chính: báo rõ để
      // người dùng kiểm tra tay, không im lặng.
      this.emitToRenderer('muse-agent:unknown', {
        detail: typeof ev.detail === 'string' ? ev.detail : ''
      });
      return;
    }
    if (ev.type === 'login_ready') {
      // Đăng nhập xong: đánh dấu tài khoản sẵn sàng ở mọi nơi.
      this.markAccountReady();
      // Chuẩn Vanzo: cửa sổ đăng nhập tự ẩn ngay, không để người dùng
      // phải đóng tay — chỉ khi đang canh cửa sổ đăng nhập.
      if (this.loginWatch) {
        this.loginWatch = false;
        if (this.win && !this.win.isDestroyed()) this.win.hide();
        this.emitToRenderer('muse-agent:loginReady', {
          accountId: this.designatedAccountId(),
          accountName: this.designatedAccount()?.name
        });
      }
      this.emitToRenderer('muse-agent:changed', this.getState());
      return;
    }
    if (ev.type === 'onboarding') {
      // Muse hiện bước onboarding lần đầu (vd: chọn tên Arlo/Pepper/Muse).
      // Preload đã thử tự qua (chọn tên mặc định 'Muse'); báo cho giao
      // diện để anh biết, cửa sổ vẫn tự ẩn khi vào màn hình chính.
      this.emitToRenderer('muse-agent:onboarding', {
        handled: ev.handled === true,
        detail: typeof ev.detail === 'string' ? ev.detail : ''
      });
      return;
    }
    // --- Sự kiện câu hỏi đang chờ ---
    const pending = this.pending;
    if (!pending || ev.requestId !== pending.requestId) return;
    if (ev.type === 'prompt_sent' || ev.type === 'manual_required') pending.acknowledged = true;
    if (ev.type === 'reply') {
      const text = String(ev.text || '').trim();
      if (!text) {
        pending.resolve({ ok: false, error: 'Muse agent trả về nội dung trống — việc sẽ chuyển sang OpenAI hoặc thử lại sau.' });
        return;
      }
      pending.resolve({ ok: true, text });
    } else if (ev.type === 'error') {
      pending.resolve({ ok: false, error: String(ev.error || 'Muse agent báo lỗi — việc sẽ chuyển sang OpenAI hoặc thử lại sau.') });
    } else if (ev.type === 'manual_required') {
      if (pending.backgroundOnly) {
        pending.resolve({ ok: false, error: 'Muse chưa xác nhận gửi kịch bản. Kiểm tra mục Muse trước khi chạy lại.' });
        return;
      }
      // Không tự bấm Gửi được: mở cửa sổ để người dùng bấm Gửi tay (KHÔNG bật
      // loginWatch để tránh cửa sổ tự ẩn khi đang thao tác), vẫn chờ câu trả lời.
      void this.showForManualSend();
      this.emitToRenderer('muse-agent:manual', { requestId: ev.requestId });
    }
    if (ev.type === 'prompt_sent') this.emitToRenderer('muse-agent:sent', { requestId: ev.requestId });
  }

  private emitToRenderer(channel: string, payload: unknown): void {
    this.bus.emit('renderer:send', { channel, payload });
  }

  dispose(): void {
    this.cancelPending('Đã đóng cửa sổ Muse agent.');
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }
}
