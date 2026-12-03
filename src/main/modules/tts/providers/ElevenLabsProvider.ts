import fs from 'fs';
import path from 'path';
import type { TtsProvider, TtsRequest, TtsResult } from '../TtsModule';

export class ElevenLabsProvider implements TtsProvider {
  id = 'elevenlabs';
  label = 'ElevenLabs (v1.4.29)';

  async synthesize(req: TtsRequest, workDir: string): Promise<TtsResult> {
    if (!req.apiKey) return { ok: false, error: 'Thiếu ElevenLabs API Key' };
    const vid = req.voiceId || '21m00Tcm4TlvDq8ikWAM';
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(vid)}`;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'xi-api-key': req.apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg'
        },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
          text: req.text,
          model_id: req.modelId || 'eleven_multilingual_v2',
          voice_settings: { stability: 0.5, similarity_boost: 0.75 }
        })
      });

      if (!res.ok) {
        const errText = await res.text();
        return { ok: false, error: `ElevenLabs lỗi (${res.status}): ${errText.slice(0, 200)}` };
      }

      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0) {
        return { ok: false, error: 'ElevenLabs trả về dữ liệu âm thanh rỗng' };
      }
      const outName = `${req.fileName || `el-${Date.now()}`}.mp3`;
      const outPath = path.join(workDir, outName);
      fs.writeFileSync(outPath, buf);

      return {
        ok: true,
        provider: this.id,
        fileName: outName,
        path: outPath,
        dataUrl: `data:audio/mpeg;base64,${buf.toString('base64')}`
      };
    } catch (err: any) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        return { ok: false, error: 'ElevenLabs phản hồi quá thời gian chờ (30s)' };
      }
      return { ok: false, error: err?.message || 'Lỗi kết nối ElevenLabs' };
    }
  }
}
