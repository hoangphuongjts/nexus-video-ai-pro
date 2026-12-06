import fs from 'fs';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { app, type IpcMain } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { EventBus } from '../../core/EventBus';
import type { MediaStore } from '../../core/SysUtils';

interface ExportExtras {
  projectSubfolder?: string;
  caption?: string;
  coverBase64?: string;
  coverMediaId?: string;
  sceneClips?: Array<{ mediaId?: string; workName?: string }>;
}

export function getFfmpegPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  let bin: string = require('ffmpeg-static');
  if (bin && bin.includes('app.asar')) {
    bin = bin.replace('app.asar', 'app.asar.unpacked');
  }
  return bin;
}

interface SampleFrame {
  startSec: number;
  endSec: number;
  atSec: number;
  imageDataUrl?: string;
}

export class FfmpegModule implements AppModule {
  id = 'ffmpeg';
  version = '1.0.0';
  workDir!: string;
  private bus!: EventBus;
  private mediaStore!: MediaStore;

  init(container: Container): void {
    this.bus = container.resolve<EventBus>('bus');
    this.mediaStore = container.resolve<MediaStore>('mediaStore');
    this.workDir = path.join(app.getPath('temp'), 'nexus-video-ffmpeg');
    fs.mkdirSync(this.workDir, { recursive: true });
    container.register('ffmpegModule', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('ffmpeg:write', (_e, name: string, data: any) => this.write(name, data));
    ipcMain.handle('ffmpeg:read', (_e, name: string) => this.read(name));
    ipcMain.handle('ffmpeg:stageLut', (_e, mediaId: string, workName: string) => this.stageLut(mediaId, workName));
    ipcMain.handle('ffmpeg:remove', (_e, name: string) => this.remove(name));
    ipcMain.handle('ffmpeg:run', (_e, args: string[], jobId?: string) => this.run(args, jobId));
    ipcMain.handle('ffmpeg:probeDuration', (_e, target: string) => this.probeDuration(target));
    ipcMain.handle('ffmpeg:measureLoudness', (_e, target: string, targetLufs?: number) =>
      this.measureLoudness(target, targetLufs)
    );
    ipcMain.handle('ffmpeg:extractLastFrame', (_e, target: string) => this.extractLastFrame(target));
    ipcMain.handle('ffmpeg:exportToFolder', (_e, workName: string, folder: string, outName: string, extras?: ExportExtras) =>
      this.exportToFolder(workName, folder, outName, extras)
    );
  }

  resolveSafe(name: string): string {
    const clean = path.basename(String(name || ''));
    if (!clean) throw new Error('Tên file không hợp lệ');
    return path.join(this.workDir, clean);
  }

  write(name: string, data: any) {
    const target = this.resolveSafe(name);
    let buf: Buffer;
    if (typeof data === 'string') {
      buf = Buffer.from(data.replace(/^data:.*;base64,/, ''), 'base64');
    } else if (data instanceof Uint8Array || Buffer.isBuffer(data) || Array.isArray(data)) {
      buf = Buffer.from(data);
    } else {
      throw new Error('Định dạng dữ liệu không hỗ trợ');
    }
    fs.writeFileSync(target, buf);
    return { ok: true, path: target, size: buf.length };
  }

  read(name: string) {
    const target = this.resolveSafe(name);
    if (!fs.existsSync(target)) throw new Error(`Không tìm thấy file: ${name}`);
    const buf = fs.readFileSync(target);
    return { ok: true, base64: buf.toString('base64'), size: buf.length, path: target };
  }

  stageLut(mediaId: string, workName: string) {
    if (!/^[\w-]+\/lut-\d+-[\w.-]+\.cube$/i.test(mediaId) || !/^merge-[a-f\d-]+\.cube$/i.test(workName)) {
      throw new Error('Tham chiếu tệp màu LUT không hợp lệ.');
    }
    const media = this.mediaStore.resolveMedia(mediaId);
    if (!media.exists) throw new Error('Không tìm thấy tệp màu LUT.');
    const size = fs.statSync(media.path).size;
    if (!size || size > 4 * 1024 * 1024) throw new Error('Tệp màu LUT phải nhỏ hơn hoặc bằng 4 MB.');
    fs.copyFileSync(media.path, this.resolveSafe(workName));
  }

  remove(name: string) {
    const target = this.resolveSafe(name);
    if (fs.existsSync(target)) fs.unlinkSync(target);
    return { ok: true };
  }

  async extractLastFrame(target: string): Promise<{ ok: boolean; dataUrl?: string; error?: string }> {
    const ffmpegBin = getFfmpegPath();
    if (!ffmpegBin || !fs.existsSync(ffmpegBin)) {
      return { ok: false, error: 'Không tìm thấy ffmpeg.exe' };
    }
    let inputPath = '';
    try {
      if (target.includes('/') && this.mediaStore?.resolveMedia) {
        const resolved = this.mediaStore.resolveMedia(target);
        if (resolved.exists) inputPath = resolved.path;
      }
      if (!inputPath) {
        const clean = target.startsWith('@work/') ? target.slice(6) : target;
        const candidate = this.resolveSafe(clean);
        if (fs.existsSync(candidate)) inputPath = candidate;
      }
    } catch {}
    if (!inputPath) return { ok: false, error: 'Không tìm thấy tệp video nguồn.' };

    const outName = `lastframe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`;
    const outPath = this.resolveSafe(outName);
    try {
      const runExtract = (seekArgs: string[]) =>
        new Promise<boolean>((resolve) => {
          const proc = spawn(ffmpegBin, [...seekArgs, '-i', inputPath, '-frames:v', '1', '-q:v', '2', '-y', outPath], {
            windowsHide: true
          });
          proc.on('close', (code) => resolve(code === 0 && fs.existsSync(outPath) && fs.statSync(outPath).size > 0));
          proc.on('error', () => resolve(false));
        });
      let ok = await runExtract(['-sseof', '-0.15']);
      if (!ok) ok = await runExtract(['-ss', '0']);
      if (!ok) return { ok: false, error: 'Không trích xuất được khung hình cuối.' };
      const buf = fs.readFileSync(outPath);
      return { ok: true, dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}` };
    } finally {
      try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
    }
  }

  run(args: string[] = [], jobId = 'default'): Promise<{ ok: boolean; jobId: string; workDir?: string; code?: number; error?: string }> {
    const ffmpegBin = getFfmpegPath();
    if (!ffmpegBin || !fs.existsSync(ffmpegBin)) {
      return Promise.resolve({ ok: false, jobId, error: 'Không tìm thấy ffmpeg.exe' });
    }

    const mappedArgs = args.map((arg) =>
      typeof arg === 'string' && arg.startsWith('@work/') ? this.resolveSafe(arg.slice(6)) : String(arg)
    );

    return new Promise((resolve) => {
      const proc = spawn(ffmpegBin, ['-y', ...mappedArgs], { cwd: this.workDir, timeout: 300000, windowsHide: true });
      let stderr = '';

      proc.stderr.on('data', (chunk) => {
        const text = chunk.toString();
        stderr += text;
        const timeMatch = text.match(/time=(\d{2}:\d{2}:\d{2}\.\d{2})/);
        if (timeMatch) {
          this.bus.emit('renderer:send', {
            channel: 'ffmpeg:progress',
            payload: { jobId, time: timeMatch[1], raw: text.trim() }
          });
        }
      });

      proc.on('close', (code, signal) => {
        if (code === 0) resolve({ ok: true, jobId, workDir: this.workDir });
        else if (signal === 'SIGTERM' && code === null) {
          resolve({ ok: false, jobId, code: -1, error: 'FFmpeg xử lý vượt quá thời gian chờ.' });
        } else resolve({ ok: false, jobId, code: code ?? -1, error: stderr.slice(-800) });
      });

      proc.on('error', (err) => resolve({ ok: false, jobId, error: err.message }));
    });
  }

  probeDuration(target: string, localOnly = false): Promise<{ ok: boolean; durationSec?: number; hasAudio?: boolean; hasVideo?: boolean; error?: string }> {
    const ffmpegBin = getFfmpegPath();
    if (!ffmpegBin || !fs.existsSync(ffmpegBin)) {
      return Promise.resolve({ ok: false, error: 'Không tìm thấy ffmpeg.exe' });
    }
    const resolved = target.startsWith('@work/') ? this.resolveSafe(target.slice(6)) : target;
    if (!fs.existsSync(resolved)) {
      return Promise.resolve({ ok: false, error: `Không tìm thấy file: ${resolved}` });
    }

    return new Promise((resolve) => {
      const args = localOnly ? ['-nostdin', '-protocol_whitelist', 'file', '-i', resolved] : ['-i', resolved];
      const proc = spawn(ffmpegBin, args, { cwd: this.workDir, timeout: 10000, windowsHide: true });
      let stderr = '';
      proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      proc.on('close', (_code, signal) => {
        const match = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}\.\d+)/);
        if (!match) {
          if (signal === 'SIGTERM') {
            resolve({ ok: false, error: 'Kiểm tra thời lượng media vượt quá thời gian chờ.' });
            return;
          }
          if (/Invalid data found|moov atom not found/i.test(stderr)) {
            resolve({ ok: false, error: 'Tệp media bị hỏng hoặc định dạng không hợp lệ.' });
            return;
          }
          const hasAnyStream = /Stream #\d+:\d+/i.test(stderr);
          resolve({
            ok: false,
            error: hasAnyStream ? 'Không đọc được thời lượng media' : 'Tệp không có luồng âm thanh hoặc hình ảnh hợp lệ.'
          });
          return;
        }
        const hours = Number(match[1]);
        const mins = Number(match[2]);
        const secs = Number(match[3]);
        const durationSec = Number((hours * 3600 + mins * 60 + secs).toFixed(2));
        const hasAudio = /Stream #\d+:\d+.*Audio:/i.test(stderr);
        const hasVideo = stderr.split(/\r?\n/).some((line) => /Stream #\d+:\d+.*Video:/i.test(line) && !/\(attached pic\)/i.test(line));
        resolve({ ok: true, durationSec, hasAudio, hasVideo });
      });
      proc.on('error', (err) => resolve({ ok: false, error: err.message }));
    });
  }

  async inspectSampleVideo(target: string): Promise<{ ok: boolean; durationSec?: number; hasAudio?: boolean; cutsSec?: number[]; scannedSec?: number; frames?: SampleFrame[]; error?: string }> {
    const ffmpegBin = getFfmpegPath();
    if (!ffmpegBin || !fs.existsSync(ffmpegBin)) {
      return { ok: false, error: 'Không tìm thấy ffmpeg.exe' };
    }
    const probe = await this.probeDuration(target, true);
    if (!probe.ok || !probe.hasVideo || !probe.durationSec) {
      return { ok: false, error: 'Tệp mẫu không có luồng video đọc được.' };
    }

    const scannedSec = Math.min(probe.durationSec, 120);
    const result = await new Promise<{ ok: boolean; cutsSec?: number[]; error?: string }>((resolve) => {
      const proc = spawn(ffmpegBin, [
        '-hide_banner', '-loglevel', 'info', '-nostdin', '-protocol_whitelist', 'file',
        '-threads', '1', '-t', String(scannedSec), '-i', target, '-map', '0:v:0', '-an', '-sn', '-dn',
        '-vf', "scale=320:-2,select='gt(scene,0.30)',showinfo", '-f', 'null', '-'
      ], { cwd: this.workDir, timeout: 30000, windowsHide: true });
      let tail = '';
      const cutsSec: number[] = [];
      const readLine = (line: string) => {
        const match = line.match(/showinfo.*\bpts_time:(\d+(?:\.\d+)?)/);
        if (!match || cutsSec.length >= 100) return;
        const sec = Number(match[1]);
        if (sec > 0.1 && sec < scannedSec - 0.1) cutsSec.push(sec);
      };
      proc.stderr.setEncoding('utf8').on('data', (chunk: string) => {
        const lines = (tail + chunk).split(/\r?\n/);
        tail = lines.pop() || '';
        lines.forEach(readLine);
      });
      proc.on('error', () => resolve({ ok: false, error: 'Không chạy được FFmpeg để dò điểm cắt.' }));
      proc.on('close', (code) => {
        readLine(tail);
        resolve(code === 0 ? { ok: true, cutsSec } : { ok: false, error: 'FFmpeg không dò được điểm cắt của video mẫu.' });
      });
    });
    if (!result.ok || !result.cutsSec) return result;

    const bounds = [0, ...result.cutsSec.slice(0, 19), scannedSec];
    const frames: SampleFrame[] = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      const startSec = bounds[i];
      const endSec = bounds[i + 1];
      const atSec = (startSec + endSec) / 2;
      const imageDataUrl = await this.readSampleFrame(target, atSec);
      frames.push({ startSec, endSec, atSec, imageDataUrl });
    }
    return { ...result, durationSec: probe.durationSec, hasAudio: probe.hasAudio, scannedSec, frames };
  }

  private readSampleFrame(target: string, atSec: number): Promise<string | undefined> {
    const ffmpegBin = getFfmpegPath();
    if (!ffmpegBin || !fs.existsSync(ffmpegBin)) return Promise.resolve(undefined);
    return new Promise((resolve) => {
      execFile(ffmpegBin, [
        '-hide_banner', '-loglevel', 'error', '-nostdin', '-protocol_whitelist', 'file',
        '-threads', '1', '-ss', atSec.toFixed(3), '-i', target, '-map', '0:v:0',
        '-frames:v', '1', '-vf', 'scale=200:200:force_original_aspect_ratio=decrease:force_divisible_by=2',
        '-c:v', 'mjpeg', '-q:v', '5', '-f', 'image2pipe', 'pipe:1'
      ], { cwd: this.workDir, encoding: 'buffer', maxBuffer: 96 * 1024, timeout: 3000, windowsHide: true },
      (error, image) => resolve(!error && image.length ? 'data:image/jpeg;base64,' + image.toString('base64') : undefined));
    });
  }

  measureLoudness(
    target: string,
    targetLufs = -14
  ): Promise<{ ok: boolean; lufs?: number; truePeak?: number; compliant?: boolean; silent?: boolean; error?: string }> {
    const ffmpegBin = getFfmpegPath();
    if (!ffmpegBin || !fs.existsSync(ffmpegBin)) {
      return Promise.resolve({ ok: false, error: 'Không tìm thấy ffmpeg.exe' });
    }
    const resolved = target.startsWith('@work/') ? this.resolveSafe(target.slice(6)) : target;
    if (!fs.existsSync(resolved)) {
      return Promise.resolve({ ok: false, error: `Không tìm thấy file: ${resolved}` });
    }
    return new Promise((resolve) => {
      const proc = spawn(
        ffmpegBin,
        ['-i', resolved, '-af', `loudnorm=I=${targetLufs}:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-'],
        { cwd: this.workDir, timeout: 60000, windowsHide: true }
      );
      let stderr = '';
      proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      proc.on('close', (_code, signal) => {
        const jsonMatch = stderr.match(/\{[\s\S]*"input_i"\s*:[\s\S]*\}/);
        if (!jsonMatch) {
          resolve({
            ok: false,
            error: signal === 'SIGTERM' ? 'Đo âm lượng FFmpeg vượt quá thời gian chờ.' : 'Không đọc được số đo LUFS/TP từ FFmpeg'
          });
          return;
        }
        try {
          const parsed = JSON.parse(jsonMatch[0]);
          if (parsed.input_i === '-inf' && parsed.input_tp === '-inf') {
            resolve({ ok: true, silent: true });
            return;
          }
          const integrated = Number(parsed.input_i);
          const peak = Number(parsed.input_tp);
          if (parsed.input_i == null || parsed.input_tp == null || !Number.isFinite(integrated) || !Number.isFinite(peak)) {
            resolve({ ok: false, error: 'Không đủ tín hiệu để đo LUFS và đỉnh âm thanh.' });
            return;
          }
          const lufs = Number(integrated.toFixed(2));
          const truePeak = Number(peak.toFixed(2));
          const compliant = Math.abs(lufs - targetLufs) <= 1.5 && truePeak <= -1.0;
          resolve({ ok: true, lufs, truePeak, compliant });
        } catch (err: any) {
          resolve({ ok: false, error: err.message });
        }
      });
      proc.on('error', (err) => resolve({ ok: false, error: err.message }));
    });
  }

  exportToFolder(
    workName: string,
    folder: string,
    outName: string,
    extras?: ExportExtras
  ): { ok: boolean; path?: string; captionPath?: string; coverPath?: string; sceneClipWarning?: string; error?: string } {
    try {
      const src = this.resolveSafe(workName);
      if (!fs.existsSync(src)) return { ok: false, error: `Không tìm thấy file nguồn: ${workName}` };
      let coverBytes: Buffer | undefined;
      if (extras?.coverMediaId) {
        if (!/^[\w-]+\/cover-\d+-[\w.-]+\.png$/i.test(extras.coverMediaId)) {
          return { ok: false, error: 'Mã ảnh bìa không hợp lệ.' };
        }
        const cover = this.mediaStore.resolveMedia(extras.coverMediaId);
        if (!cover.exists) return { ok: false, error: 'Không tìm thấy ảnh bìa đã lưu. Hãy nạp lại ảnh.' };
        coverBytes = fs.readFileSync(cover.path);
      } else if (extras?.coverBase64?.trim()) {
        coverBytes = Buffer.from(extras.coverBase64.trim().replace(/^data:image\/png;base64,/i, ''), 'base64');
      }
      if (coverBytes && !coverBytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
        return { ok: false, error: 'Ảnh bìa phải là tệp PNG hợp lệ.' };
      }
      const safeSub = extras?.projectSubfolder
        ? extras.projectSubfolder.replace(/[<>:"/\\|?*]/g, '_').trim().replace(/[. ]+$/, '')
        : '';
      const destDir = safeSub ? path.join(folder, safeSub) : folder;
      fs.mkdirSync(destDir, { recursive: true });
      const safeOut = path.basename(outName || workName);
      const dest = path.join(destDir, safeOut);
      fs.copyFileSync(src, dest);
      const baseNoExt = safeOut.replace(/\.[^.]+$/, '');
      let captionPath: string | undefined;
      if (extras?.caption && extras.caption.trim()) {
        captionPath = path.join(destDir, `${baseNoExt}.caption.txt`);
        fs.writeFileSync(captionPath, extras.caption.trim(), 'utf8');
      }
      let coverPath: string | undefined;
      if (coverBytes) {
        coverPath = path.join(destDir, `${baseNoExt}-cover.png`);
        fs.writeFileSync(coverPath, coverBytes);
      }
      const failedScenes: number[] = [];
      for (const [index, clip] of (extras?.sceneClips ?? []).entries()) {
        try {
          const media = clip.mediaId && /^[\w-]+\/[\w.-]+\.(mp4|mov|webm|mkv|m4v)$/i.test(clip.mediaId)
            ? this.mediaStore.resolveMedia(clip.mediaId) : undefined;
          const source = media?.exists ? media.path : this.resolveSafe(clip.workName || '');
          const extension = path.extname(source).toLowerCase();
          if (!/^\.(mp4|mov|webm|mkv|m4v)$/.test(extension)) throw new Error('Định dạng clip không hợp lệ.');
          fs.copyFileSync(source, path.join(destDir, `${baseNoExt}-canh-${index + 1}${extension}`));
        } catch {
          failedScenes.push(index + 1);
        }
      }
      const sceneClipWarning = failedScenes.length
        ? `Đã lưu MP4. Chưa sao lưu được các clip ở vị trí ghép ${failedScenes.join(', ')}.`
        : undefined;
      return { ok: true, path: dest, captionPath, coverPath, sceneClipWarning };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }
}
