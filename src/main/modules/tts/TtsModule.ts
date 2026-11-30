import path from 'path';
import type { IpcMain } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { FfmpegModule } from '../media/FfmpegModule';
import type { SecretStore } from '../../core/SecretStore';
import type { ConfigStore } from '../../core/ConfigStore';
import { CIT_DEFAULT_ENDPOINT, CIT_WRONG_ENDPOINT } from '../../../shared/voiceNameMap';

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

  init(container: Container): void {
    this.ffmpeg = container.resolve<FfmpegModule>('ffmpegModule');
    try { this.secrets = container.resolve<SecretStore>('secretStore'); } catch {}
    try { this.store = container.resolve<ConfigStore>('store'); } catch {}
    container.register('ttsModule', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('tts:providers', () => this.listProviders());
    ipcMain.handle('tts:status', () => this.getStatus());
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

  getStatus(): Record<string, { configured: boolean; detail: string }> {
    const elKey = this.secrets?.getSecret('tts.elevenlabs.apiKey') || '';
    const citKey = this.secrets?.getSecret('tts.cit.apiKey') || '';
    // CIT Voice Studio chạy offline trên cùng máy: không cần API key, endpoint mặc định
    // là http://127.0.0.1:8001/api/tts/generate (chỉ cần key khi gọi từ máy khác trong LAN,
    // xem docs/cit-voice-studio.md §4.0). Trạng thái "đã cấu hình" ở đây chỉ nghĩa là
    // đã biết gọi vào đâu — ứng dụng CIT có đang mở hay không chỉ biết khi gọi thật.
    const citEndpoint = (this.store?.get('tts.cit.endpoint') as string) || CIT_DEFAULT_ENDPOINT;
    const vieneuEndpoint = (this.store?.get('tts.vieneu.endpoint') as string) || 'http://127.0.0.1:8000/tts';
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
        detail: `Endpoint: ${vieneuEndpoint}`
      },
      cit: {
        configured: true,
        detail: citKey
          ? `Endpoint: ${citEndpoint} • Đã có API key (dùng khi gọi từ máy khác)`
          : `Offline — cần mở CIT Voice Studio • Endpoint: ${citEndpoint} • Không cần API key trên cùng máy`
      }
    };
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
      if (!endpoint) endpoint = (this.store?.get('tts.cit.endpoint') as string) || '';
      // Endpoint CIT sai của bản cũ (cổng 8080) — tự sửa về endpoint thật, vì giá trị
      // này không có UI nào cho sửa tay mà chỉ có thể là mặc định cũ bị lưu lại.
      if (endpoint === CIT_WRONG_ENDPOINT) endpoint = CIT_DEFAULT_ENDPOINT;
    }
    if (providerId === 'vieneu' && !endpoint) {
      endpoint = (this.store?.get('tts.vieneu.endpoint') as string) || '';
    }
    const baseName = path.basename(req.fileName || `tts-${Date.now()}`, path.extname(req.fileName || ''));
    const result = await provider.synthesize({ ...req, apiKey, endpoint, fileName: baseName }, this.ffmpeg.workDir);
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
      const retry = await provider.synthesize(
        { ...req, apiKey, endpoint, fileName: baseName, voiceId: req.fallbackVoiceId, language: 'vi' },
        this.ffmpeg.workDir
      );
      if (retry.ok && retry.fileName) {
        if (!retry.mediaUrl) retry.mediaUrl = `nexus-media://work/${encodeURIComponent(retry.fileName)}`;
        retry.note = `Giọng Kokoro ${req.voiceId} lỗi (${(result.error || '').slice(0, 80)}) — đã tự đổi sang giọng Việt ${req.fallbackVoiceId} để thoại vẫn ra tiếng. Mở app CIT Voice Studio và tải model Kokoro để dùng giọng Kokoro.`;
        return retry;
      }
    }
    return result;
  }
}
