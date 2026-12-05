import fs from 'fs';
import path from 'path';
import { abortable } from '../../../shared/abortable';
import { BrowserWindow, session, dialog, type IpcMain } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { ConfigStore } from '../../core/ConfigStore';
import type { EventBus } from '../../core/EventBus';
import type { ProxyModule } from '../proxy/ProxyModule';
import type { SecretStore } from '../../core/SecretStore';

interface AgentChatRequest {
  model?: string;
  role?: 'coordinator' | 'script';
  messages: Array<{ role: 'user' | 'assistant'; text: string }>;
}

export type AiProviderId = 'chatgpt' | 'gemini' | 'muse';

export interface SkillItem {
  id: string;
  name: string;
  description: string;
  content: string;
  enabled: boolean;
}

const PROVIDER_URLS: Record<AiProviderId, string> = {
  chatgpt: 'https://chatgpt.com/',
  gemini: 'https://gemini.google.com/',
  muse: 'https://muse.ai/'
};

function loadMasterSkillMarkdown(): string {
  const candidates = [
    path.join(__dirname, '..', 'resources', 'skills', 'video_production_master.md'),
    path.join(process.resourcesPath || '', 'resources', 'skills', 'video_production_master.md'),
    path.join(process.cwd(), 'resources', 'skills', 'video_production_master.md')
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      try {
        return fs.readFileSync(p, 'utf8');
      } catch {
        // continue
      }
    }
  }
  return 'SKILL TỔNG HỢP (video_production_master): Không tìm thấy file resources/skills/video_production_master.md.';
}

const DEFAULT_SKILLS: SkillItem[] = [
  {
    id: 'video_production_master',
    name: 'video_production_master (Chuẩn nhà)',
    description: 'Đọc trực tiếp từ resources/skills/video_production_master.md (chuẩn dựng, kênh, âm thanh -14/-16 LUFS, giọng đọc, hook)',
    content: '',
    enabled: true
  },
  {
    id: 'skill-sales-script',
    name: 'Skill Kịch Bản Bán Hàng',
    description: 'Viết kịch bản review 6 cảnh (32-38 từ/cảnh) tự nhiên, không nhắc giá nếu là affiliate',
    content:
      'Bạn là chuyên gia viết kịch bản video ngắn bán hàng (TikTok/Reels/YouTube). Mỗi cảnh ~10 giây, lời thoại 32-38 từ, mở đầu hook 3 giây đầu, kết thúc có CTA tự nhiên.',
    enabled: true
  },
  {
    id: 'skill-app-control',
    name: 'Skill Điều Khiển Nexus App (JSON)',
    description: 'Cho phép AI trả về JSON action để tự động tạo cảnh hoặc cấu hình trong Nexus Video AI Pro',
    content:
      'Khi được yêu cầu điều khiển app, hãy trả về đúng 1 khối JSON: {"action":"create_scenes","aspectRatio":"9:16","scenes":[{"visualPrompt":"...","dialogue":"...","hasProduct":true}]}',
    enabled: true
  }
];

export class AiHubModule implements AppModule {
  id = 'ai-hub';
  version = '1.0.0';
  private store!: ConfigStore;
  private bus!: EventBus;
  private proxyModule!: ProxyModule;
  private secrets?: SecretStore;
  private container?: Container;
  private windows = new Map<AiProviderId, BrowserWindow>();
  private lastTaskByWebContents = new Map<number, { projectId?: string; jobId?: string; requestId?: string; provider?: AiProviderId }>();
  private requestsById = new Map<string, { requestId: string; projectId?: string; jobId?: string; provider: AiProviderId; webContentsId?: number; createdAt: number; canceled?: boolean }>();

  private scriptControllers = new Map<string, AbortController>();

  init(container: Container): void {
    this.container = container;
    this.store = container.resolve<ConfigStore>('store');
    this.bus = container.resolve<EventBus>('bus');
    this.proxyModule = container.resolve<ProxyModule>('proxyModule');
    try { this.secrets = container.resolve<SecretStore>('secrets'); } catch {}
    const masterContent = loadMasterSkillMarkdown();
    const existing = this.store.get<SkillItem[]>('ai:skills');
    if (!Array.isArray(existing) || existing.length === 0) {
      const seeded = DEFAULT_SKILLS.map((s) =>
        s.id === 'video_production_master' ? { ...s, content: masterContent } : s
      );
      this.store.set('ai:skills', seeded);
    } else {
      const idx = existing.findIndex((s) => s.id === 'video_production_master');
      if (idx === -1) {
        this.store.set('ai:skills', [{ ...DEFAULT_SKILLS[0], content: masterContent }, ...existing]);
      } else {
        const updated = existing.map((s) =>
          s.id === 'video_production_master' ? { ...s, content: masterContent } : s
        );
        this.store.set('ai:skills', updated);
      }
    }
    container.register('aiHubModule', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('ai:agentChat', (_e, request: AgentChatRequest) => this.agentChat(request));
    ipcMain.handle('ai:agentTranscribe', (_e, audio: ArrayBuffer) => this.agentTranscribe(audio));
    ipcMain.handle('ai:skillsList', () => this.listSkills());
    ipcMain.handle('ai:skillsSave', (_e, skills: SkillItem[]) => this.saveSkills(skills));
    ipcMain.handle('ai:skillsImportMd', () => this.importSkillMarkdown());
    ipcMain.handle('ai:open', (_e, provider: AiProviderId) => this.openProvider(provider));
    ipcMain.handle('ai:hide', (_e, provider: AiProviderId) => this.hideProvider(provider));
    ipcMain.handle('ai:sendTask', (_e, opts: { provider: AiProviderId; prompt: string; includeSkills?: boolean; projectId?: string; jobId?: string; requestId?: string }) =>
      this.sendTask(opts)
    );
    // Lập kịch bản trong tab (không mở cửa sổ AI riêng — nguyên tắc
    // "1 tab = 1 chỗ làm việc" 2/12/2026): chạy qua đường việc chữ đã nối
    // (tài khoản Muse cho agent trước, OpenAI dự phòng), đọc JSON trả về
    // và phát 'ai:action' như luồng cửa sổ AI vẫn làm.
    ipcMain.handle('ai:generateScript', (_e, opts: { prompt: string; includeSkills?: boolean; projectId?: string; jobId?: string; requestId?: string; previewInStudio?: boolean; quickDraft?: boolean }) =>
      this.generateScript(opts)
    );
    ipcMain.handle('ai:cancelTask', (_e, requestId: string) => this.cancelTask(requestId));
    ipcMain.on('ai:promptStatus', (event, statusObj: any) => {
      const ctx = this.lastTaskByWebContents.get(event.sender.id);
      const reqId = statusObj?.requestId || ctx?.requestId;
      this.bus.emit('renderer:send', {
        channel: 'ai:promptStatus',
        payload: {
          ok: Boolean(statusObj?.ok),
          requestId: reqId,
          projectId: ctx?.projectId,
          provider: ctx?.provider,
          message: statusObj?.ok
            ? 'Đã điền prompt, chờ anh bấm gửi'
            : (statusObj?.error || 'Không tự điền được prompt — hãy sao chép prompt thủ công.')
        }
      });
    });
    ipcMain.on('ai:actionDetected', (event, actionObj: any) => {
      const allowed = new Set(['set_product', 'set_aspect_ratio', 'create_scenes', 'goto_step']);
      if (!actionObj || typeof actionObj !== 'object' || !allowed.has(String(actionObj.action || ''))) {
        return;
      }
      const reqId = typeof actionObj.requestId === 'string' ? actionObj.requestId : undefined;
      const reqCtx = reqId ? this.requestsById.get(reqId) : undefined;
      if (!reqCtx?.projectId || reqCtx.canceled || reqCtx.webContentsId !== event.sender.id) return;

      if (actionObj.action === 'create_scenes') {
        if (!Array.isArray(actionObj.scenes) || actionObj.scenes.length === 0 || actionObj.scenes.length > 20) {
          return;
        }
        actionObj.scenes = actionObj.scenes.slice(0, 20).map((s: any) => ({
          visualPrompt: typeof s?.visualPrompt === 'string' ? s.visualPrompt.slice(0, 1000) : '',
          dialogue: String(s?.dialogue || '').slice(0, 1000),
          durationSec: typeof s?.durationSec === 'number' ? s.durationSec : undefined,
          characterIds: Array.isArray(s?.characterIds) ? s.characterIds.map((x: any) => String(x || '')).filter(Boolean) : undefined,
          dialogueLines: Array.isArray(s?.dialogueLines) ? s.dialogueLines : undefined,
          hasProduct: s?.hasProduct !== false
        }));
      }
      const lockedProjectId = reqCtx.projectId;
      const fields = actionObj.action === 'create_scenes' ? { scenes: actionObj.scenes, aspectRatio: actionObj.aspectRatio }
        : actionObj.action === 'set_aspect_ratio' ? { aspectRatio: actionObj.aspectRatio }
        : actionObj.action === 'goto_step' ? { step: actionObj.step }
        : { title: actionObj.title, price: actionObj.price, description: actionObj.description };
      this.bus.emit('renderer:send', {
        channel: 'ai:action',
        payload: {
          ...fields,
          action: actionObj.action,
          requestId: reqCtx.requestId,
          lockedProjectId,
          projectId: lockedProjectId,
          jobId: reqCtx.jobId,
          responseDurationMs: actionObj.action === 'create_scenes' ? Math.max(0, Date.now() - reqCtx.createdAt) : undefined
        }
      });
    });
  }

  private async agentRequest(route: 'responses' | 'audio/transcriptions', body: string | FormData, signal?: AbortSignal) {
    const apiKey = this.secrets?.getSecret('ai.openai.apiKey') || process.env.OPENAI_API_KEY;
    if (!apiKey) return { ok: false, error: 'Hãy cấu hình khóa OpenAI trong tab AI Agent.' } as const;
    try {
      const response = await fetch('https://api.openai.com/v1/' + route, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          ...(typeof body === 'string' ? { 'Content-Type': 'application/json' } : {})
        },
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(90_000)]) : AbortSignal.timeout(90_000),
        body
      });
      if (!response.ok) {
        const error = response.status === 401 ? 'Khóa OpenAI không hợp lệ.'
          : response.status === 429 ? 'OpenAI đang giới hạn yêu cầu hoặc tài khoản hết hạn mức.'
          : 'OpenAI trả lỗi HTTP ' + response.status + '. Kiểm tra quyền dùng mô hình.';
        return { ok: false, error } as const;
      }
      return { ok: true, data: await response.json() as Record<string, unknown> } as const;
    } catch {
      return { ok: false, error: 'Không nhận được phản hồi từ OpenAI. Kiểm tra kết nối rồi thử lại.' } as const;
    }
  }

  async agentChat(request: AgentChatRequest, signal?: AbortSignal): Promise<{ ok: boolean; text?: string; error?: string }> {
    const model = String(request?.model || 'gpt-4.1-mini').trim();
    if (!/^[\w.-]{1,100}$/.test(model) || !Array.isArray(request?.messages)) {
      return { ok: false, error: 'Mô hình hoặc hội thoại không hợp lệ.' };
    }
    const input = request.messages.slice(-20)
      .filter((message) => message?.role === 'user' || message?.role === 'assistant')
      .map((message) => ({ role: message.role, content: String(message.text || '').slice(0, 18_000) }));
    if (!input.some((message) => message.role === 'user' && message.content.trim())) {
      return { ok: false, error: 'Hãy nhập nội dung trước khi gửi.' };
    }
    const script = request.role === 'script';
    const role = script
      ? 'Bạn phụ trách kịch bản Nexus. Trả đúng một đối tượng JSON action=create_scenes, aspectRatio và scenes. Mỗi cảnh có visualPrompt, dialogue, hasProduct, durationSec, characterIds và dialogueLines [{speakerId,text}]. Chỉ dùng mã nhân vật gửi kèm.'
      : 'Bạn là Agent Điều phối Nexus. Trả lời tiếng Việt có dấu. Chỉ mô tả dữ liệu được cung cấp, nêu rõ khi thiếu dữ kiện. Không tự nhận đã tạo ảnh hoặc xuất phim.';
    const skills = script ? this.listSkills().filter((item) => item.enabled)
      .map((item) => item.content).join('\n').slice(0, 35_000) : '';
    const result = await this.agentRequest('responses', JSON.stringify({
      model, input, instructions: [role, skills].filter(Boolean).join('\n'), store: false,
      ...(script ? { text: { format: { type: 'json_object' } } } : {})
    }), signal);
    if (!result.ok) return result;
    const output = result.data.output as Array<{ content?: Array<{ type?: string; text?: string }> }> | undefined;
    const text = output?.flatMap((item) => item.content || [])
      .filter((item) => item.type === 'output_text').map((item) => item.text).join('\n').trim();
    return text ? { ok: true, text } : { ok: false, error: 'OpenAI chưa trả nội dung văn bản.' };
  }

  async agentTranscribe(audio: ArrayBuffer) {
    if (!(audio instanceof ArrayBuffer) || audio.byteLength === 0 || audio.byteLength > 12 * 1024 * 1024) {
      return { ok: false, error: 'Bản ghi trống hoặc quá lớn.' };
    }
    const form = new FormData();
    form.set('model', 'gpt-transcribe');
    form.set('file', new Blob([audio], { type: 'audio/webm' }), 'nexus-voice.webm');
    const result = await this.agentRequest('audio/transcriptions', form);
    if (!result.ok) return result;
    return { ok: true, text: typeof result.data.text === 'string' ? result.data.text.trim() : '' };
  }

  listSkills(): SkillItem[] {
    return this.store.get<SkillItem[]>('ai:skills') || DEFAULT_SKILLS;
  }

  saveSkills(skills: SkillItem[]): boolean {
    return this.store.set('ai:skills', skills);
  }

  async importSkillMarkdown() {
    const res = await dialog.showOpenDialog({
      title: 'Chọn file Skill (.md)',
      properties: ['openFile'],
      filters: [{ name: 'Markdown / Text', extensions: ['md', 'txt'] }]
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };

    const filePath = res.filePaths[0];
    const content = fs.readFileSync(filePath, 'utf8');
    const item: SkillItem = {
      id: `skill-${Date.now()}`,
      name: path.basename(filePath, path.extname(filePath)),
      description: `Nhập từ ${path.basename(filePath)}`,
      content,
      enabled: true
    };
    const next = [item, ...this.listSkills()];
    this.saveSkills(next);
    return { ok: true, skill: item, skills: next };
  }

  private async _ensureWindow(provider: AiProviderId): Promise<BrowserWindow> {
    const existing = this.windows.get(provider);
    if (existing && !existing.isDestroyed()) return existing;

    const partition = `persist:ai-${provider}`;
    const ses = session.fromPartition(partition);
    await this.proxyModule.applyToSession(ses, this.proxyModule.getProxy('global'));

    const win = new BrowserWindow({
      width: 1180,
      height: 800,
      show: true,
      title: `Nexus AI Hub — ${provider.toUpperCase()}`,
      webPreferences: {
        partition,
        preload: path.join(__dirname, 'preload', 'preload-ai.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    win.on('close', (e) => {
      e.preventDefault();
      win.hide();
    });

    this.windows.set(provider, win);
    await win.loadURL(PROVIDER_URLS[provider]);
    return win;
  }

  async openProvider(provider: AiProviderId) {
    const win = await this._ensureWindow(provider);
    win.show();
    win.focus();
    return { ok: true, provider };
  }

  async hideProvider(provider: AiProviderId) {
    const win = this.windows.get(provider);
    if (win && !win.isDestroyed()) win.hide();
    return { ok: true, provider };
  }

  cancelTask(requestId: string): { ok: boolean } {
    const req = this.requestsById.get(requestId);
    if (req) req.canceled = true;
    const script = this.scriptControllers.get(requestId);
    script?.abort(new Error('Đã hủy lập kịch bản.'));
    return { ok: Boolean(req || script) };
  }

  async sendTask(opts: { provider: AiProviderId; prompt: string; includeSkills?: boolean; projectId?: string; jobId?: string; requestId?: string }) {
    const requestId = opts.requestId || `aireq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.requestsById.set(requestId, {
      requestId,
      projectId: opts.projectId,
      jobId: opts.jobId,
      provider: opts.provider,
      createdAt: Date.now(),
      canceled: false
    });

    const win = await this._ensureWindow(opts.provider);
    const request = this.requestsById.get(requestId);
    if (request) request.webContentsId = win.webContents.id;
    win.show();
    win.focus();
    this.lastTaskByWebContents.set(win.webContents.id, {
      projectId: opts.projectId,
      jobId: opts.jobId,
      requestId,
      provider: opts.provider
    });

    let finalPrompt = this.buildFinalPrompt(opts.prompt || '', opts.includeSkills, requestId);

    win.webContents.send('ai:sendPrompt', { prompt: finalPrompt, requestId });
    return { ok: true, provider: opts.provider, requestId, promptLength: finalPrompt.length };
  }

  /** Ghép skill + hướng dẫn requestId vào prompt (dùng chung cho cả đường
   * cửa sổ AI và đường việc chữ trong tab). */
  private buildFinalPrompt(prompt: string, includeSkills: boolean | undefined, requestId: string): string {
    let finalPrompt = prompt || '';
    if (includeSkills !== false) {
      const activeSkills = this.listSkills().filter((s) => s.enabled);
      if (activeSkills.length > 0) {
        const skillHeader = activeSkills
          .map((s) => `[SKILL: ${s.name}]\n${s.content}`)
          .join('\n\n');
        finalPrompt = `${skillHeader}\n\n[NHIỆM VỤ]\n${finalPrompt}`;
      }
    }

    // Mã ngẫu nhiên của yêu cầu giúp nhận lại đúng đề xuất khi nhiều dự án dùng chung cửa sổ AI.
    finalPrompt += '\n\nNếu trả một lệnh JSON để áp dụng trong Nexus, thêm trường requestId với giá trị ' + JSON.stringify(requestId) + ' vào đối tượng JSON.';
    return finalPrompt;
  }

  /** Client chat chữ của tài khoản Muse cho agent (module riêng, tách khỏi
   * lane video). Trả undefined khi module chưa đăng ký — đường Muse coi
   * như chưa sẵn sàng, không tự bịa. */
  private agentMuseClient(): { chat(prompt: string, opts?: { timeoutMs?: number; signal?: AbortSignal; backgroundOnly?: boolean }): Promise<{ ok: boolean; text?: string; error?: string; needLogin?: boolean; busy?: boolean; timeout?: boolean }> } | undefined {
    try {
      const mod = this.container?.resolve<any>('museAgentModule');
      return mod && typeof mod.chat === 'function' ? mod : undefined;
    } catch {
      return undefined;
    }
  }

  /** Tách khối JSON kịch bản khỏi câu trả lời (AI có thể kèm lời dẫn hoặc
   * bọc trong ```json). Trả null khi không có khối JSON hợp lệ. */
  private extractScriptJson(text: string): any | null {
    const cleaned = String(text || '').replace(/```(?:json)?\s*/gi, '```').trim();
    const fenced = cleaned.match(/```\s*([\s\S]*?)\s*```/);
    const candidate = fenced ? fenced[1] : cleaned;
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch {
      return null;
    }
  }

  /** Chuẩn hóa cảnh như luồng cửa sổ AI vẫn làm (giới hạn 20 cảnh, cắt
   * ngắn trường dài). Trả null khi không đúng dạng kịch bản. */
  private normalizeCreateScenes(parsed: any): { scenes: any[]; aspectRatio?: string } | null {
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.action !== 'create_scenes') return null;
    if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0 || parsed.scenes.length > 20) return null;
    const scenes = parsed.scenes.slice(0, 20).map((s: any) => ({
      visualPrompt: typeof s?.visualPrompt === 'string' ? s.visualPrompt.slice(0, 1000) : '',
      dialogue: String(s?.dialogue || '').slice(0, 1000),
      durationSec: typeof s?.durationSec === 'number' ? s.durationSec : undefined,
      characterIds: Array.isArray(s?.characterIds) ? s.characterIds.map((x: any) => String(x || '')).filter(Boolean) : undefined,
      dialogueLines: Array.isArray(s?.dialogueLines) ? s.dialogueLines : undefined,
      hasProduct: s?.hasProduct !== false
    }));
    return { scenes, aspectRatio: typeof parsed.aspectRatio === 'string' ? parsed.aspectRatio : undefined };
  }

  /** Kiểm tra câu trả lời chữ: đúng JSON kịch bản thì phát 'ai:action'
   * (renderer mở khung xem trước như khi nhận từ cửa sổ AI) và trả lại
   * JSON đã chuẩn hóa; sai thì trả lỗi rõ ràng, không bịa cảnh. */
  private tryScriptResult(
    text: string,
    requestId: string,
    opts: { projectId?: string; jobId?: string; previewInStudio?: boolean; quickDraft?: boolean },
    startedAt: number
  ): { ok: boolean; text?: string; error?: string } {
    // Lưu ý: repo để strict:false nên narrowing trên union phân biệt
    // (ok: true/false) không hoạt động — dùng mẫu chung của codebase
    // (ok: boolean + trường tùy chọn) để khỏi cần narrowing.
    const parsed = this.extractScriptJson(text);
    if (!parsed) {
      return { ok: false, error: 'AI trả về nội dung không phải JSON kịch bản — bấm lại "Lập kịch bản bằng AI" hoặc dán JSON thủ công vào ô Kịch bản.' };
    }
    const normalized = this.normalizeCreateScenes(parsed);
    if (!normalized) {
      return { ok: false, error: 'AI trả về JSON không đúng dạng kịch bản (cần action create_scenes với 1–20 cảnh) — bấm lại "Lập kịch bản bằng AI" hoặc dán JSON thủ công vào ô Kịch bản.' };
    }
    if (opts.quickDraft) {
      return { ok: true, text: JSON.stringify({ action: 'create_scenes', aspectRatio: normalized.aspectRatio, scenes: normalized.scenes }) };
    }
    this.requestsById.set(requestId, {
      requestId,
      projectId: opts.projectId,
      jobId: opts.jobId,
      provider: 'muse',
      createdAt: startedAt,
      canceled: false
    });
    this.bus.emit('renderer:send', {
      channel: 'ai:action',
      payload: {
        action: 'create_scenes',
        scenes: normalized.scenes,
        aspectRatio: normalized.aspectRatio,
        requestId,
        lockedProjectId: opts.projectId,
        projectId: opts.projectId,
        jobId: opts.jobId,
        previewInStudio: opts.previewInStudio === true,
        responseDurationMs: Math.max(0, Date.now() - startedAt)
      }
    });
    return {
      ok: true,
      text: JSON.stringify({ action: 'create_scenes', aspectRatio: normalized.aspectRatio, scenes: normalized.scenes }, null, 2)
    };
  }

  /** Lập kịch bản trong tab, qua đường việc chữ đã nối — KHÔNG mở cửa sổ
   * AI riêng, KHÔNG mở trang đăng nhập riêng (nguyên tắc "1 tab = 1 chỗ
   * làm việc" 2/12/2026). Định tuyến giống phòng Marketing: ưu tiên tài
   * khoản Muse cho agent, tự động chuyển sang OpenAI khi Muse không dùng
   * được; ưu tiên 'muse' thì không chuyển sang OpenAI, ưu tiên 'openai'
   * thì đi thẳng OpenAI. Trả về JSON kịch bản để hiện ngay trong ô
   * Kịch bản; đồng thời phát 'ai:action' để mở khung xem trước. */
  async generateScript(opts: { prompt: string; includeSkills?: boolean; projectId?: string; jobId?: string; requestId?: string; previewInStudio?: boolean; quickDraft?: boolean }) {
    const requestId = opts.requestId || `aireq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (this.scriptControllers.has(requestId)) return { ok: false, error: 'Yêu cầu lập kịch bản đang chạy.', requestId };
    const controller = new AbortController();
    this.scriptControllers.set(requestId, controller);
    try {
      return await this.generateScriptForRequest(opts, requestId, controller.signal);
    } catch {
      return { ok: false, error: controller.signal.aborted ? 'Đã hủy lập kịch bản.' : 'Không lập được kịch bản AI. Hãy thử lại.', requestId };
    } finally {
      this.scriptControllers.delete(requestId);
    }
  }

  private async generateScriptForRequest(opts: Parameters<AiHubModule['generateScript']>[0], requestId: string, signal: AbortSignal) {
    const startedAt = Date.now();
    const pref = this.store.get<string>('agent:providerPreference') || 'auto';
    const finalPrompt = this.buildFinalPrompt(opts.prompt || '', opts.includeSkills, requestId);

    let museError: string | undefined;
    if (pref !== 'openai') {
      const agent = this.agentMuseClient();
      if (agent) {
        const museSignal = opts.quickDraft ? AbortSignal.any([signal, AbortSignal.timeout(65_000)]) : signal;
        const res = await abortable(() => agent.chat(finalPrompt, {
          signal: museSignal, ...(opts.quickDraft ? { timeoutMs: 60_000, backgroundOnly: true } : {})
        }), museSignal).catch(() => ({
          ok: false, text: undefined,
          error: museSignal.aborted ? 'Hết thời gian chờ Muse agent.' : 'Không liên lạc được với Muse agent.'
        }));
        signal.throwIfAborted();
        if (res.ok && res.text) {
          const parsed = this.tryScriptResult(res.text, requestId, opts, startedAt);
          if (parsed.ok) {
            return { ok: true, via: 'muse-agent', text: parsed.text, requestId };
          }
          museError = parsed.error;
        } else {
          museError = res.error || 'Tài khoản Muse cho agent không trả lời được.';
        }
      } else {
        museError = 'Chưa nối tài khoản Muse cho agent trong app.';
      }
      if (pref === 'muse') {
        return { ok: false, via: 'muse-agent', error: museError || 'Tài khoản Muse cho agent không dùng được.', requestId };
      }
    }

    // Dự phòng OpenAI: agentChat tự ghép skill + ép JSON (role 'script'),
    // nên gửi prompt gốc (chưa ghép skill) để khỏi trùng.
    const model = this.store.get<string>('agent:model') || 'gpt-4.1-mini';
    const openAiSignal = opts.quickDraft ? AbortSignal.any([signal, AbortSignal.timeout(45_000)]) : signal;
    const ai = await abortable(() => this.agentChat({
      model, role: 'script', messages: [{ role: 'user', text: opts.prompt || '' }]
    }, openAiSignal), openAiSignal).catch(() => ({
      ok: false, text: undefined,
      error: openAiSignal.aborted ? 'Hết thời gian chờ OpenAI.' : 'Không liên lạc được với OpenAI.'
    }));
    signal.throwIfAborted();
    if (!ai.ok || !ai.text) {
      const why = ai.error || 'OpenAI chưa trả nội dung.';
      return {
        ok: false,
        via: 'openai',
        error: pref === 'openai'
          ? why
          : `Muse agent không dùng được (${museError || 'chưa rõ lý do'}) và OpenAI cũng lỗi: ${why}`,
        requestId
      };
    }
    const parsed = this.tryScriptResult(ai.text, requestId, opts, startedAt);
    if (!parsed.ok) {
      return { ok: false, via: 'openai', error: parsed.error, requestId };
    }
    return { ok: true, via: 'openai', text: parsed.text, requestId };
  }

  dispose(): void {
    for (const controller of this.scriptControllers.values()) controller.abort();
    for (const w of this.windows.values()) {
      if (!w.isDestroyed()) w.destroy();
    }
    this.windows.clear();
  }
}
