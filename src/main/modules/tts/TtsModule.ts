import path from 'path';
import type { IpcMain } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { FfmpegModule } from '../media/FfmpegModule';
import type { SecretStore } from '../../core/SecretStore';
import type { ConfigStore } from '../../core/ConfigStore';
import { CIT_DEFAULT_ENDPOINT, CIT_WRONG_ENDPOINT, VIENEU_DEFAULT_ENDPOINT, isOfflinePresetName } from '../../../shared/voiceNameMap';
import { kokoroVoiceLanguage } from '../../../shared/kokoroVoices';
import { probeVoiceServers, voiceServerDefs } from '../../../shared/onboarding';

export interface TtsRequest {
  provider?: string;
  text: string;
  voiceId?: string;
  speed?: number;
  apiKey?: string;
  endpoint?: string;
  modelId?: string;
  fileName?: string;
  /** Mã ISO của ngôn ngữ thoại (vd 'en'/'zh') — CIT nhận `language`, VieNeu bỏ qua. */
  language?: string;
  /** Preset Việt để thử lại một lần nếu giọng Kokoro lỗi 400 (app CIT chưa tải model Kokoro). */
  fallbackVoiceId?: string;
}

export interface TtsResult {
  ok: boolean;
  provider?: string;
  fileName?: string;
  path?: string;
  mediaUrl?: string;
  dataUrl?: string;
  error?: string;
  connectionFailed?: boolean;
  /** Ghi chú khi đã tự đổi giọng (vd đã thử lại bằng preset Việt vì Kokoro lỗi). */
  note?: string;
}

export interface TtsProvider {
  id: string;
  label: string;
  synthesize(req: TtsRequest, workDir: string): Promise<TtsResult>;
  listVoices?(): Promise<Array<{ id: string; name: string }>>;
  listVoicesDetailed?(): Promise<{ ok: boolean; voices: Array<{ id: string; name: string }>; error?: string }>;
}

export class TtsModule implements AppModule {
  id = 'tts';
  version = '1.0.0';
  private providers = new Map<string, TtsProvider>();
  private ffmpeg!: FfmpegModule;
  private secrets?: SecretStore;
  private store?: ConfigStore;

  constructor(initialProviders: TtsProvider[] = []) {
    initialProviders.forEach((p) => this.registerProvider(p));
  }

  registerProvider(provider: TtsProvider): this {
    this.providers.set(provider.id, provider);
    return this;
  }

  listProviders(): Array<{ id: string; label: string }> {
    return Array.from(this.providers.values()).map((p) => ({ id: p.id, label: p.label }));
  }

  private resolveSecretStore(container: Container): SecretStore | undefined {
    for (const key of ['secrets', 'secretStore']) {
      try {
        const candidate = container.resolve<SecretStore>(key);
        if (candidate && typeof candidate.getSecret === 'function') return candidate;
      } catch {}
    }
    return undefined;
  }

  init(container: Container): void {
    this.ffmpeg = container.resolve<FfmpegModule>('ffmpegModule');
    this.secrets = this.resolveSecretStore(container);
    try { this.store = container.resolve<ConfigStore>('store'); } catch {}
    container.register('ttsModule', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('tts:providers', () => this.listProviders());
    ipcMain.handle('tts:status', () => this.getStatus());
    // Kiểm tra server giọng có đang mở không — dùng cho wizard lần đầu.
    // Chỉ probe HTTP (trả mã nào cũng tính đang chạy); SAPI xét theo hệ điều
    // hành. Xem src/shared/onboarding.ts.
    ipcMain.handle('tts:checkServers', () => this.checkVoiceServers());
    ipcMain.handle('tts:voices', async () => {
      const win = this.providers.get('windows');
      return win?.listVoices ? win.listVoices() : [];
    });
    ipcMain.handle('tts:voicesDetailed', async () => {
      const win = this.providers.get('windows');
      if (win?.listVoicesDetailed) return win.listVoicesDetailed();
      const voices = win?.listVoices ? await win.listVoices() : [];
      return { ok: true, voices };
    });
    ipcMain.handle('tts:synthesize', (_e, req: TtsRequest) => this.synthesize(req));
  }

  private async checkCit(endpoint: string): Promise<{ configured: boolean; ready: boolean; detail: string }> {
    const state = { configured: true, ready: false };
    try {
      const health = new URL('/health', endpoint);
      const response = await fetch(health, { signal: AbortSignal.timeout(1800), redirect: 'error' });
      if (!response.ok) return { ...state, detail: `CIT Voice Studio trả lỗi kiểm tra kết nối (${response.status}).` };
      const { status } = await response.json();
      if (status === 'ok') return { ...state, ready: true, detail: 'CIT Voice Studio sẵn sàng.' };
      if (status === 'loading') return { ...state, detail: 'CIT Voice Studio đang nạp mô hình giọng đọc.' };
      return { ...state, detail: 'CIT Voice Studio chưa báo sẵn sàng.' };
    } catch {
      return { ...state, detail: 'Chưa kết nối được CIT Voice Studio. Mở ứng dụng CIT rồi kiểm tra lại.' };
    }
  }

  async checkVoiceServers() {
    const vieneuEndpoint = (this.store?.get('tts.vieneu.endpoint') as string) || VIENEU_DEFAULT_ENDPOINT;
    let citEndpoint = (this.store?.get('tts.cit.endpoint') as string) || CIT_DEFAULT_ENDPOINT;
    if (citEndpoint === CIT_WRONG_ENDPOINT) citEndpoint = CIT_DEFAULT_ENDPOINT;
    const defs = voiceServerDefs(vieneuEndpoint, citEndpoint, process.platform);
    return probeVoiceServers(fetch, defs);
  }

  async getStatus(): Promise<Record<string, { configured: boolean; ready?: boolean; detail: string }>> {
    const elKey = this.secrets?.getSecret('tts.elevenlabs.apiKey') || '';
    const citEndpoint = this.getCitEndpoint();
    const vieneuEndpoint = (this.store?.get('tts.vieneu.endpoint') as string) || VIENEU_DEFAULT_ENDPOINT;
    const [vieNeu] = voiceServerDefs(vieneuEndpoint, citEndpoint, process.platform);
    const [[vieNeuStatus], citStatus] = await Promise.all([
      probeVoiceServers(fetch, [vieNeu], 900),
      this.checkCit(citEndpoint)
    ]);
    return {
      windows: {
        configured: process.platform === 'win32',
        detail: process.platform === 'win32' ? 'Sẵn sàng (Windows SAPI)' : 'Chỉ hỗ trợ trên Windows'
      },
      elevenlabs: {
        configured: Boolean(elKey),
        detail: elKey ? 'Đã cấu hình API key (safeStorage)' : 'Chưa có ElevenLabs API key'
      },
      vieneu: {
        configured: Boolean(vieneuEndpoint),
        ready: vieNeuStatus.running,
        detail: vieNeuStatus.running ? 'VieNeu đã kết nối.' : citStatus.ready
          ? 'VieNeu chưa mở. Giọng Việt có cùng preset sẽ dùng CIT.'
          : 'Chưa kết nối được VieNeu. Mở VieNeu hoặc CIT rồi kiểm tra lại.'
      },
      cit: citStatus
    };
  }

  private getCitEndpoint(requestEndpoint?: string): string {
    const endpoint = requestEndpoint || (this.store?.get('tts.cit.endpoint') as string);
    return !endpoint || endpoint === CIT_WRONG_ENDPOINT ? CIT_DEFAULT_ENDPOINT : endpoint;
  }

  async synthesize(req: TtsRequest): Promise<TtsResult> {
    if (!req?.text?.trim()) {
      return { ok: false, error: 'Nội dung kịch bản đọc đang trống' };
    }
    const providerId = req.provider || 'windows';
    const provider = this.providers.get(providerId);
    if (!provider) {
      return { ok: false, error: `Không tìm thấy TTS provider: ${providerId}` };
    }
    let apiKey = req.apiKey;
    let endpoint = req.endpoint;
    if (providerId === 'elevenlabs' && !apiKey) {
      apiKey = this.secrets?.getSecret('tts.elevenlabs.apiKey') || '';
    }
    if (providerId === 'cit') {
      if (!apiKey) apiKey = this.secrets?.getSecret('tts.cit.apiKey') || '';
      endpoint = this.getCitEndpoint(endpoint);
    }
    if (providerId === 'vieneu' && !endpoint) {
      endpoint = (this.store?.get('tts.vieneu.endpoint') as string) || '';
    }
    const baseName = path.basename(req.fileName || `tts-${Date.now()}`, path.extname(req.fileName || ''));
    const result = await provider.synthesize({ ...req, apiKey, endpoint, fileName: baseName }, this.ffmpeg.workDir);
    if (providerId === 'vieneu' && result.connectionFailed &&
        (!endpoint || endpoint === VIENEU_DEFAULT_ENDPOINT) &&
        (!req.language || req.language === 'vi') && isOfflinePresetName(req.voiceId || '') &&
        this.getCitEndpoint() === CIT_DEFAULT_ENDPOINT && this.providers.has('cit')) {
      const citStatus = await this.checkCit(CIT_DEFAULT_ENDPOINT);
      if (citStatus.ready) {
        const fallback = await this.synthesize({ ...req, provider: 'cit', apiKey: undefined, endpoint: CIT_DEFAULT_ENDPOINT, language: 'vi' });
        if (fallback.ok) {
          fallback.note = `VieNeu chưa mở. Đang dùng cùng preset ${req.voiceId} qua CIT Voice Studio.`;
          return fallback;
        }
        return { ...fallback, error: `VieNeu chưa mở. CIT chưa đọc được preset ${req.voiceId}: ${fallback.error || 'lỗi tạo âm thanh'}` };
      }
      return { ...result, error: 'VieNeu chưa kết nối và CIT chưa sẵn sàng. Mở VieNeu hoặc CIT Voice Studio rồi thử lại.' };
    }
    if (result.ok && result.fileName && !result.mediaUrl) {
      result.mediaUrl = `nexus-media://work/${encodeURIComponent(result.fileName)}`;
    }
    // Giọng Kokoro lỗi 400 (app CIT chưa tải/chưa chọn model Kokoro, hoặc voice_id
    // không có trong model đang chạy) thì thử lại MỘT lần bằng preset Việt đã chọn
    // trước đó — render không hỏng vì thiếu model. Chỉ thử lại khi lỗi trông như lỗi
    // giọng/model (400 / Voice not found / voice_id); lỗi kết nối thì không thử lại
    // (thử lại cũng lỗi y vậy, chỉ tốn thời gian chờ).
    if (
      !result.ok &&
      req.fallbackVoiceId &&
      req.fallbackVoiceId !== req.voiceId &&
      /400|not found|voice_id/i.test(result.error || '')
    ) {
      const fallbackKokoroLang = kokoroVoiceLanguage(req.fallbackVoiceId);
      const fallbackIsVietnamese = !fallbackKokoroLang && isOfflinePresetName(req.fallbackVoiceId);
      const retryLanguage = fallbackKokoroLang || (fallbackIsVietnamese ? 'vi' : undefined);
      const retry = await provider.synthesize(
        { ...req, apiKey, endpoint, fileName: baseName, voiceId: req.fallbackVoiceId, language: retryLanguage },
        this.ffmpeg.workDir
      );
      if (retry.ok && retry.fileName) {
        if (!retry.mediaUrl) retry.mediaUrl = `nexus-media://work/${encodeURIComponent(retry.fileName)}`;
        const errSnippet = (result.error || '').slice(0, 80);
        retry.note = fallbackIsVietnamese
          ? `Giọng Kokoro ${req.voiceId} lỗi (${errSnippet}) — đã tự đổi sang giọng Việt ${req.fallbackVoiceId} để thoại vẫn ra tiếng. Mở app CIT Voice Studio và tải model Kokoro để dùng giọng Kokoro.`
          : `Giọng ${req.voiceId} lỗi (${errSnippet}) — đã tự đổi sang giọng dự phòng ${req.fallbackVoiceId} để thoại vẫn ra tiếng.`;
        return retry;
      }
    }
    return result;
  }
}
