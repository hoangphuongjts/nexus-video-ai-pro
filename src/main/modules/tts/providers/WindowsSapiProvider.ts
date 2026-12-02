import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import type { TtsProvider, TtsRequest, TtsResult } from '../TtsModule';

export class WindowsSapiProvider implements TtsProvider {
  id = 'windows';
  label = 'Windows Offline (SAPI5)';

  async listVoicesDetailed(): Promise<{ ok: boolean; voices: Array<{ id: string; name: string }>; error?: string }> {
    if (process.platform !== 'win32') {
      return { ok: false, voices: [], error: 'Windows SAPI5 chỉ hỗ trợ trên Windows' };
    }
    const ps = [
      'Add-Type -AssemblyName System.Speech;',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
      '$s.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name + "|" + $_.VoiceInfo.Culture.Name }'
    ].join(' ');

    return new Promise((resolve) => {
      execFile('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 8000 }, (err, stdout, stderr) => {
        if (err) {
          return resolve({ ok: false, voices: [], error: stderr?.trim() || err.message || 'Lỗi truy vấn Windows SAPI' });
        }
        const voices = String(stdout || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((line) => {
            const [name, culture] = line.split('|');
            return { id: name, name: `${name} (${culture || 'unknown'})` };
          });
        resolve({ ok: true, voices });
      });
    });
  }

  async listVoices(): Promise<Array<{ id: string; name: string }>> {
    const res = await this.listVoicesDetailed();
    return res.voices;
  }

  async synthesize(req: TtsRequest, workDir: string): Promise<TtsResult> {
    if (process.platform !== 'win32') {
      return { ok: false, error: 'Windows SAPI5 chỉ hỗ trợ trên Windows' };
    }
    const outName = `${req.fileName || `win-${Date.now()}`}.wav`;
    const outPath = path.join(workDir, outName);
    const rate = Math.max(-10, Math.min(10, Math.round(((Number(req.speed) || 1) - 1) * 5)));
    const safeText = String(req.text).replace(/'/g, "''");
    const safeVoice = String(req.voiceId || '').replace(/'/g, "''");

    const ps = [
      "$ErrorActionPreference = 'Stop';",
      'Add-Type -AssemblyName System.Speech;',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
      safeVoice ? `$s.SelectVoice('${safeVoice}');` : '',
      `$s.Rate = ${rate};`,
      `$s.SetOutputToWaveFile('${outPath.replace(/'/g, "''")}');`,
      `$s.Speak('${safeText}');`,
      '$s.Dispose();'
    ].join(' ');

    return new Promise((resolve) => {
      execFile('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 30000 }, (err) => {
        if (err || !fs.existsSync(outPath)) {
          return resolve({ ok: false, error: err?.killed ? 'Windows SAPI tạo giọng quá thời gian chờ.' : 'Windows SAPI không tạo được âm thanh. Hãy kiểm tra giọng đã chọn trên máy.' });
        }
        const buf = fs.readFileSync(outPath);
        resolve({
          ok: true,
          provider: this.id,
          fileName: outName,
          path: outPath,
          dataUrl: `data:audio/wav;base64,${buf.toString('base64')}`
        });
      });
    });
  }
}
