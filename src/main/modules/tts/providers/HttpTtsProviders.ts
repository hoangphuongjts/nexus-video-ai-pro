import fs from 'fs';
import path from 'path';
import type { TtsProvider, TtsRequest, TtsResult } from '../TtsModule';
import { CIT_DEFAULT_ENDPOINT, VIENEU_DEFAULT_ENDPOINT } from '../../../../shared/voiceNameMap';

const HTTP_TTS_TIMEOUT_MS = 30000;

async function callHttpTts(
  providerId: string,
  providerLabel: string,
  url: string,
  req: TtsRequest,
  workDir: string
): Promise<TtsResult> {
  let awaitingResponse = true;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (req.apiKey) headers.Authorization = `Bearer ${req.apiKey}`;
    const endpoint = new URL(url);
    const localV3 = providerId === 'vieneu' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname) &&
      endpoint.pathname.replace(/\/$/, '') === '/v1/audio/speech';
    const speed = Number(req.speed) || 1.0;

    const res = await fetch(url, {
      method: 'POST',
      headers,
      redirect: req.localOnly ? 'error' : 'follow',
      signal: AbortSignal.timeout(HTTP_TTS_TIMEOUT_MS),
      body: JSON.stringify(localV3 ? {
        model: 'vieneu-v3-turbo',
        input: req.text,
        voice: req.voiceId,
        speed,
        response_format: 'wav'
      } : {
        text: req.text,
        voice: req.voiceId,
        voice_id: req.voiceId,
        speed,
        // Mã ngôn ngữ chỉ gửi cho CIT (docs CIT §3/§4.4: Kokoro bỏ qua `language`
        // nhưng mã phải có trong `languages` của GET /health; VieNeu bỏ qua tham
        // số này). Không gửi cho server VieNeu riêng để body giữ nguyên như cũ.
        ...(providerId === 'cit' && req.language ? { language: req.language } : {})
      })
    });

    awaitingResponse = false;
    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, error: `${providerLabel} lỗi (${res.status}): ${errText.slice(0, 200)}` };
    }

    const contentType = res.headers.get('content-type') || '';
    let buf: Buffer;
    let ext = '.wav';
    let mime = 'audio/wav';

    if (contentType.includes('application/json')) {
      const json: any = await res.json();
      const b64 = json.audio_base64 || json.audio || json.data;
      if (!b64) return { ok: false, error: `${providerLabel} trả JSON không chứa audio_base64` };
      buf = Buffer.from(String(b64).replace(/^data:.*;base64,/, ''), 'base64');
      if (json.format === 'mp3') {
        ext = '.mp3';
        mime = 'audio/mpeg';
      }
    } else {
      buf = Buffer.from(await res.arrayBuffer());
      if (contentType.includes('mpeg') || contentType.includes('mp3')) {
        ext = '.mp3';
        mime = 'audio/mpeg';
      }
    }

    if (!buf || buf.length === 0) {
      return { ok: false, error: `${providerLabel} trả về dữ liệu âm thanh rỗng` };
    }

    const outName = `${req.fileName || `${providerId}-${Date.now()}`}${ext}`;
    const outPath = path.join(workDir, outName);
    fs.writeFileSync(outPath, buf);

    return {
      ok: true,
      provider: providerId,
      fileName: outName,
      path: outPath,
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`
    };
  } catch (err: any) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      return { ok: false, error: `${providerLabel} (${url}) phản hồi quá thời gian chờ (${HTTP_TTS_TIMEOUT_MS / 1000}s)` };
    }
    return {
      ok: false, connectionFailed: awaitingResponse && err instanceof TypeError,
      error: awaitingResponse ? `Không kết nối được ${providerLabel} (${url}): ${err.message}`
        : `Không xử lý được âm thanh từ ${providerLabel}: ${err.message}`
    };
  }
}

export class VieNeuProvider implements TtsProvider {
  id = 'vieneu';
  label = 'VieNeu (VieNeu-TTS)';

  synthesize(req: TtsRequest, workDir: string): Promise<TtsResult> {
    return callHttpTts(this.id, this.label, req.endpoint || VIENEU_DEFAULT_ENDPOINT, req, workDir);
  }
}

export class CitVoiceProvider implements TtsProvider {
  id = 'cit';
  label = 'CIT Voice Studio';

  synthesize(req: TtsRequest, workDir: string): Promise<TtsResult> {
    // CIT Voice Studio (app offline miễn phí của Cường IT) chạy API ở cổng 8001,
    // đường dẫn /api/tts/generate — xem docs/cit-voice-studio.md §4.4 trong repo
    // Cuongyd196/cit-voice-studio. Cùng máy không cần API key.
    return callHttpTts(this.id, this.label, req.endpoint || CIT_DEFAULT_ENDPOINT, req, workDir);
  }
}
