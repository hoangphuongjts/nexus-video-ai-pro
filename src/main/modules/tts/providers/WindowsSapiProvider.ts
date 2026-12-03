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
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;',
      'Add-Type -AssemblyName System.Speech;',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
      '$s.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name + "|" + $_.VoiceInfo.Culture.Name }'
    ].join(' ');

    return new Promise((resolve) => {
      execFile('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 8000, windowsHide: true }, (err, stdout, stderr) => {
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
    const baseName = req.fileName || `win-${Date.now()}`;
    const outName = `${baseName}.wav`;
    const outPath = path.join(workDir, outName);
    const textPath = path.join(workDir, `${baseName}.txt`);
    const rate = Math.max(-10, Math.min(10, Math.round(((Number(req.speed) || 1) - 1) * 5)));
    const safeVoice = String(req.voiceId || '').replace(/'/g, "''");

    // Ghi văn bản qua tệp UTF-8 tạm để tránh giới hạn độ dài dòng lệnh Windows
    // và lỗi thoát ký tự đặc biệt/xuống dòng khi truyền vào -Command.
    try {
      fs.mkdirSync(workDir, { recursive: true });
      fs.writeFileSync(textPath, String(req.text), 'utf8');
    } catch (err: any) {
      return { ok: false, error: `Không chuẩn bị được tệp văn bản tạm cho Windows SAPI: ${err?.message || 'I/O error'}` };
    }

    const ps = [
      "$ErrorActionPreference = 'Stop';",
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;',
      'Add-Type -AssemblyName System.Speech;',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;',
      safeVoice ? `$s.SelectVoice('${safeVoice}');` : '',
      `$s.Rate = ${rate};`,
      `$s.SetOutputToWaveFile('${outPath.replace(/'/g, "''")}');`,
      `$txt = [System.IO.File]::ReadAllText('${textPath.replace(/'/g, "''")}', [System.Text.Encoding]::UTF8);`,
      '$s.Speak($txt);',
      '$s.Dispose();'
    ].filter(Boolean).join(' ');

    return new Promise((resolve) => {
      execFile('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 30000, windowsHide: true }, (err, _stdout, stderr) => {
        try { if (fs.existsSync(textPath)) fs.unlinkSync(textPath); } catch {}
        if (err || !fs.existsSync(outPath)) {
          if (err?.killed) {
            return resolve({ ok: false, error: 'Windows SAPI tạo giọng quá thời gian chờ.' });
          }
          const detail = String(stderr || err?.message || '').trim().replace(/\s+/g, ' ').slice(0, 220);
          return resolve({
            ok: false,
            error: detail
              ? `Windows SAPI lỗi: ${detail}`
              : 'Windows SAPI không tạo được âm thanh. Hãy kiểm tra giọng đã chọn trên máy.'
          });
        }
        const buf = fs.readFileSync(outPath);
        if (buf.length === 0) {
          return resolve({ ok: false, error: 'Windows SAPI tạo ra tệp âm thanh rỗng.' });
        }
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
