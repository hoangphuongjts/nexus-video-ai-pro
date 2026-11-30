import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { app, dialog, BrowserWindow, type IpcMain } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { ConfigStore } from '../../core/ConfigStore';
import type { FfmpegModule } from '../media/FfmpegModule';

export type CopyrightStatus = 'pending' | 'owned' | 'licensed' | 'transformative_allowed' | 'rejected';

export interface AutoVideoJob {
  id: string;
  sourceType?: 'video_url' | 'local_video' | 'article_url';
  sourceUrl: string;
  platform: 'douyin' | 'bilibili' | 'kuaishou' | 'tiktok' | 'local' | 'article' | 'other';
  title: string;
  author: string;
  videoPath: string;
  images?: string[];
  copyrightStatus: CopyrightStatus;
  copyrightNote: string;
  transcript: Array<{ start: string; end: string; zh: string; vi: string }>;
  draftPath?: string;
  createdAt: string;
}

export class AutoVideoModule implements AppModule {
  id = 'autovideo';
  version = '1.0.0';
  private store!: ConfigStore;
  private ffmpeg!: FfmpegModule;
  private baseDir!: string;

  init(container: Container): void {
    this.store = container.resolve<ConfigStore>('store');
    this.ffmpeg = container.resolve<FfmpegModule>('ffmpegModule');
    this.baseDir = path.join(app.getPath('videos'), 'NexusVideoAIPro', 'AutoVideo');
    fs.mkdirSync(this.baseDir, { recursive: true });
    container.register('autoVideoModule', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('autovideo:list', () => this.listJobs());
    ipcMain.handle('autovideo:checkEnv', () => this.checkEnv());
    ipcMain.handle('autovideo:download', (_e, url: string) => this.downloadWithYtDlp(url));
    ipcMain.handle('autovideo:importLocal', () => this.importLocalVideo());
    ipcMain.handle('autovideo:importArticle', (_e, url: string) => this.importArticle(url));
    ipcMain.handle('autovideo:setCopyright', (_e, jobId: string, status: CopyrightStatus, note: string) =>
      this.setCopyrightStatus(jobId, status, note)
    );
    ipcMain.handle('autovideo:transcribe', (_e, jobId: string, model?: string) => this.transcribeWhisper(jobId, model));
    ipcMain.handle('autovideo:saveTranscript', (_e, jobId: string, transcript: AutoVideoJob['transcript']) =>
      this.saveTranscript(jobId, transcript)
    );
    ipcMain.handle('autovideo:renderDraft', (_e, opts: any) => this.renderDraft(opts));
  }

  listJobs(): AutoVideoJob[] {
    return this.store.get<AutoVideoJob[]>('autovideo:jobs') || [];
  }

  private _checkCmd(cmd: string, args: string[]): Promise<{ ok: boolean; version?: string }> {
    return new Promise((resolve) => {
      execFile(cmd, args, { timeout: 6000 }, (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false });
          return;
        }
        const out = String(stdout || stderr || '').trim().split(/\r?\n/)[0] || 'OK';
        resolve({ ok: true, version: out });
      });
    });
  }

  async checkEnv() {
    const [ytdlp, python, whisper] = await Promise.all([
      this._checkCmd('yt-dlp', ['--version']),
      this._checkCmd('python', ['--version']),
      this._checkCmd('python', ['-c', 'import faster_whisper; print("ok")'])
    ]);
    return {
      ytdlp,
      python,
      fasterWhisper: whisper,
      guidance: [
        !ytdlp.ok ? 'Thiếu yt-dlp: Cài đặt bằng `winget install yt-dlp` hoặc `pip install yt-dlp`.' : '',
        !python.ok ? 'Thiếu Python: Cài đặt Python 3.10+ từ python.org hoặc `winget install Python.Python.3.11`.' : '',
        !whisper.ok ? 'Thiếu faster-whisper: Chạy `pip install faster-whisper` sau khi có Python.' : ''
      ].filter(Boolean)
    };
  }

  private _saveJobs(jobs: AutoVideoJob[]): void {
    this.store.set('autovideo:jobs', jobs);
  }

  private _detectPlatform(url: string): AutoVideoJob['platform'] {
    if (url.includes('douyin')) return 'douyin';
    if (url.includes('bilibili')) return 'bilibili';
    if (url.includes('kuaishou')) return 'kuaishou';
    if (url.includes('tiktok')) return 'tiktok';
    return 'other';
  }

  async downloadWithYtDlp(url: string) {
    if (!url || !/^https?:\/\//i.test(url)) {
      return { ok: false, error: 'URL nguồn video không hợp lệ' };
    }
    const id = `av-${Date.now()}`;
    const outTemplate = path.join(this.baseDir, `${id}.%(ext)s`);

    return new Promise((resolve) => {
      execFile(
        'yt-dlp',
        ['--write-info-json', '--no-playlist', '-f', 'mp4/best', '-o', outTemplate, url],
        { timeout: 180000 },
        (err, _stdout, stderr) => {
          if (err) {
            return resolve({
              ok: false,
              error: `yt-dlp lỗi (kiểm tra yt-dlp đã có trong PATH chưa): ${stderr || err.message}`
            });
          }
          const files = fs.readdirSync(this.baseDir).filter((f) => f.startsWith(id));
          const videoFile = files.find((f) => /\.(mp4|mkv|webm|mov)$/i.test(f));
          const infoFile = files.find((f) => f.endsWith('.info.json'));
          let meta: any = {};
          if (infoFile) {
            try {
              meta = JSON.parse(fs.readFileSync(path.join(this.baseDir, infoFile), 'utf8'));
            } catch {}
          }
          if (!videoFile) {
            return resolve({ ok: false, error: 'yt-dlp chạy xong nhưng không tìm thấy file video' });
          }

          const job: AutoVideoJob = {
            id,
            sourceUrl: url,
            platform: this._detectPlatform(url),
            title: meta.title || `Video ${id}`,
            author: meta.uploader || meta.channel || 'Unknown',
            videoPath: path.join(this.baseDir, videoFile),
            copyrightStatus: 'pending',
            copyrightNote: '',
            transcript: [],
            createdAt: new Date().toISOString()
          };
          const jobs = [job, ...this.listJobs()];
          this._saveJobs(jobs);
          resolve({ ok: true, job });
        }
      );
    });
  }

  async importLocalVideo() {
    const res = await dialog.showOpenDialog({
      title: 'Chọn video có sẵn trên máy để dịch ngược',
      properties: ['openFile'],
      filters: [{ name: 'Video', extensions: ['mp4', 'mkv', 'mov', 'webm', 'avi'] }]
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };

    const filePath = res.filePaths[0];
    const id = `av-local-${Date.now()}`;
    const job: AutoVideoJob = {
      id,
      sourceType: 'local_video',
      sourceUrl: filePath,
      platform: 'local',
      title: path.basename(filePath),
      author: 'Local File',
      videoPath: filePath,
      copyrightStatus: 'pending',
      copyrightNote: '',
      transcript: [],
      createdAt: new Date().toISOString()
    };
    this._saveJobs([job, ...this.listJobs()]);
    return { ok: true, job };
  }

  async importArticle(url: string) {
    if (!url || !/^https?:\/\//i.test(url)) {
      return { ok: false, error: 'URL bài viết không hợp lệ' };
    }

    const win = new BrowserWindow({
      width: 1000,
      height: 700,
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false }
    });

    try {
      await win.loadURL(url);
      await new Promise((r) => setTimeout(r, 2000));
      const extracted = await win.webContents.executeJavaScript(`
        (() => {
          const title =
            document.querySelector('h1')?.innerText?.trim() ||
            document.querySelector('meta[property="og:title"]')?.content?.trim() ||
            document.title || 'Bài viết';
          const author =
            document.querySelector('meta[name="author"]')?.content?.trim() ||
            location.hostname;
          const paragraphs = Array.from(document.querySelectorAll('article p, main p, p'))
            .map((p) => p.innerText?.trim())
            .filter((t) => t && t.length > 25);
          const uniqueParas = [...new Set(paragraphs)].slice(0, 25);
          const imgs = Array.from(document.querySelectorAll('article img, main img, img'))
            .map((i) => i.currentSrc || i.src)
            .filter((s) => s && /^https?:\\/\\//i.test(s) && !s.includes('avatar') && !s.includes('icon'));
          return { title, author, paragraphs: uniqueParas, images: [...new Set(imgs)].slice(0, 10) };
        })();
      `);

      const id = `av-art-${Date.now()}`;
      const transcript = (extracted.paragraphs || []).map((p: string, idx: number) => {
        const s0 = idx * 5;
        const s1 = s0 + 5;
        const fmt = (sec: number) => `00:${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')},000`;
        return { start: fmt(s0), end: fmt(s1), zh: p, vi: p };
      });

      const job: AutoVideoJob = {
        id,
        sourceType: 'article_url',
        sourceUrl: url,
        platform: 'article',
        title: extracted.title,
        author: extracted.author,
        videoPath: '',
        images: extracted.images || [],
        copyrightStatus: 'pending',
        copyrightNote: '',
        transcript,
        createdAt: new Date().toISOString()
      };
      this._saveJobs([job, ...this.listJobs()]);
      return { ok: true, job };
    } catch (err: any) {
      return { ok: false, error: `Không đọc được bài viết: ${err.message}` };
    } finally {
      if (!win.isDestroyed()) win.destroy();
    }
  }

  setCopyrightStatus(jobId: string, status: CopyrightStatus, note = '') {
    const jobs = this.listJobs();
    const job = jobs.find((j) => j.id === jobId);
    if (!job) return { ok: false, error: 'Không tìm thấy job' };
    job.copyrightStatus = status;
    job.copyrightNote = note;
    this._saveJobs(jobs);
    return { ok: true, job };
  }

  private _isCopyrightCleared(job: AutoVideoJob): boolean {
    return ['owned', 'licensed', 'transformative_allowed'].includes(job.copyrightStatus);
  }

  async transcribeWhisper(jobId: string, modelSize = 'small') {
    const jobs = this.listJobs();
    const job = jobs.find((j) => j.id === jobId);
    if (!job) return { ok: false, error: 'Không tìm thấy job' };

    if (!this._isCopyrightCleared(job)) {
      return {
        ok: false,
        error: 'CỔNG BẢN QUYỀN: Phải xác nhận quyền sử dụng (Chính chủ / Cấp phép / Được chuyển thể) trước khi tách lời!'
      };
    }

    const audioName = `${job.id}-audio.wav`;
    const audioPath = this.ffmpeg.resolveSafe(audioName);
    const extract = await this.ffmpeg.run(
      ['-i', job.videoPath, '-vn', '-ac', '1', '-ar', '16000', audioPath],
      `whisper-extract-${job.id}`
    );
    if (!extract.ok) return { ok: false, error: 'Tách audio thất bại: ' + extract.error };

    const pyScript = `
import json, sys
from faster_whisper import WhisperModel
model = WhisperModel("${modelSize}", device="cpu", compute_type="int8")
segments, _ = model.transcribe(sys.argv[1], language="zh")
out = []
for s in segments:
    def fmt(t):
        h = int(t // 3600); m = int((t % 3600) // 60); sec = t % 60
        return f"{h:02d}:{m:02d}:{sec:06.3f}".replace(".", ",")
    out.append({"start": fmt(s.start), "end": fmt(s.end), "zh": s.text.strip(), "vi": ""})
print(json.dumps(out, ensure_ascii=False))
`.trim();

    return new Promise((resolve) => {
      execFile('python', ['-c', pyScript, audioPath], { timeout: 240000 }, (err, stdout, stderr) => {
        if (err) {
          return resolve({
            ok: false,
            error: `faster-whisper lỗi (kiểm tra python + faster-whisper đã cài chưa): ${stderr || err.message}`
          });
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          job.transcript = parsed;
          this._saveJobs(jobs);
          resolve({ ok: true, transcript: parsed, job });
        } catch (parseErr: any) {
          resolve({ ok: false, error: 'Không parse được JSON từ faster-whisper: ' + parseErr.message });
        }
      });
    });
  }

  saveTranscript(jobId: string, transcript: AutoVideoJob['transcript']) {
    const jobs = this.listJobs();
    const job = jobs.find((j) => j.id === jobId);
    if (!job) return { ok: false, error: 'Không tìm thấy job' };
    job.transcript = transcript;
    this._saveJobs(jobs);
    return { ok: true, job };
  }

  async renderDraft(opts: {
    jobId: string;
    mode: 'dub' | 'sub';
    dubAudioWorkName?: string;
    cropWatermark?: boolean;
    aspect?: '9:16' | '16:9';
  }) {
    const jobs = this.listJobs();
    const job = jobs.find((j) => j.id === opts.jobId);
    if (!job) return { ok: false, error: 'Không tìm thấy job' };
    if (!this._isCopyrightCleared(job)) {
      return { ok: false, error: 'Video chưa vượt qua Cổng bản quyền!' };
    }

    const [w, h] = opts.aspect === '16:9' ? [1920, 1080] : [1080, 1920];
    const filters: string[] = [];
    if (opts.cropWatermark) {
      filters.push('crop=iw*0.92:ih*0.92:iw*0.04:ih*0.04');
    }
    filters.push(`scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`);

    if (opts.mode === 'sub' && job.transcript.length > 0) {
      const srtName = `${job.id}.srt`;
      const srtBody = job.transcript
        .map((seg, i) => `${i + 1}\n${seg.start} --> ${seg.end}\n${seg.vi || seg.zh}\n`)
        .join('\n');
      fs.writeFileSync(this.ffmpeg.resolveSafe(srtName), srtBody, 'utf8');
      const escPath = this.ffmpeg.resolveSafe(srtName).replace(/\\/g, '/').replace(/:/g, '\\:');
      filters.push(`subtitles='${escPath}':force_style='FontSize=20,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2'`);
    }

    const outPath = path.join(this.baseDir, `${job.id}-draft.mp4`);
    const args: string[] = ['-i', job.videoPath];

    if (opts.mode === 'dub' && opts.dubAudioWorkName) {
      args.push('-i', `@work/${opts.dubAudioWorkName}`);
      args.push('-vf', filters.join(','));
      args.push('-filter_complex', '[1:a]loudnorm=I=-14:TP=-1.5:LRA=11[aout]');
      args.push('-map', '0:v', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'fast', '-c:a', 'aac', '-shortest', outPath);
    } else {
      args.push('-vf', filters.join(','));
      args.push('-af', 'loudnorm=I=-14:TP=-1.5:LRA=11');
      args.push('-c:v', 'libx264', '-preset', 'fast', '-c:a', 'aac', outPath);
    }

    const res = await this.ffmpeg.run(args, `autovideo-${job.id}`);
    if (!res.ok) return res;

    job.draftPath = outPath;
    this._saveJobs(jobs);
    return { ok: true, draftPath: outPath, job };
  }
}
