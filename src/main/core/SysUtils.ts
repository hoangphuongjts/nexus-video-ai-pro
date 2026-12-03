import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { app, dialog, shell, Notification } from 'electron';

import { browserLoginUrl } from '../../shared/browserLogin';

export async function openBrowserLogin(raw: unknown): Promise<{ ok: boolean; error?: string }> {
  const url = browserLoginUrl(raw);
  if (!url) return { ok: false, error: 'Nhập địa chỉ đăng nhập HTTPS hợp lệ.' };
  try {
    await shell.openExternal(url);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Không mở được trình duyệt mặc định.' };
  }
}

export function getDefaultOutputFolder(): string {
  const dir = path.join(app.getPath('videos'), 'NexusVideoAIPro');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getSysInfo() {
  return {
    platform: process.platform,
    arch: process.arch,
    cpus: os.cpus().length,
    totalMemGB: +(os.totalmem() / 1024 ** 3).toFixed(1),
    freeMemGB: +(os.freemem() / 1024 ** 3).toFixed(1),
    hostname: os.hostname(),
    appVersion: app.getVersion()
  };
}

export function getMachineTraits(): string {
  const raw = `${os.hostname()}-${os.platform()}-${os.arch()}-${os.cpus()[0]?.model || ''}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

export async function pickFolder(defaultPath?: string): Promise<string | null> {
  const res = await dialog.showOpenDialog({
    defaultPath: defaultPath || getDefaultOutputFolder(),
    properties: ['openDirectory', 'createDirectory']
  });
  if (res.canceled || !res.filePaths.length) return null;
  return res.filePaths[0];
}

export function saveToFolder(folder: string, fileName: string, data: string | Buffer, isBase64 = false): string {
  const targetDir = folder || getDefaultOutputFolder();
  fs.mkdirSync(targetDir, { recursive: true });
  const safeName = path.basename(fileName || `output-${Date.now()}.mp4`);
  const fullPath = path.join(targetDir, safeName);
  const buf = isBase64
    ? Buffer.from(String(data).replace(/^data:.*;base64,/, ''), 'base64')
    : Buffer.isBuffer(data)
      ? data
      : Buffer.from(data);
  fs.writeFileSync(fullPath, buf);
  return fullPath;
}

export async function openPathInExplorer(targetPath: string): Promise<boolean> {
  if (!targetPath) return false;
  const err = await shell.openPath(targetPath);
  return !err;
}

export function fileExists(targetPath: string): boolean {
  return Boolean(targetPath && fs.existsSync(targetPath));
}

export function getSystemFont(): string {
  const bundled = path.join(__dirname, '..', 'resources', 'fonts', 'BeVietnamPro-Bold.ttf');
  if (fs.existsSync(bundled)) return bundled;
  const winFont = 'C:\\Windows\\Fonts\\arial.ttf';
  return fs.existsSync(winFont) ? winFont : '';
}

export class MediaStore {
  private mediaDir: string;

  constructor(userDataDir: string) {
    this.mediaDir = path.join(userDataDir, 'media');
    fs.mkdirSync(this.mediaDir, { recursive: true });
  }

  getMediaDir(): string {
    return this.mediaDir;
  }

  saveMedia(projectId: string, kind: string, fileName: string, data: string | Buffer): { ok: boolean; mediaId?: string; path?: string; mediaUrl?: string; error?: string } {
    try {
      const safeProj = String(projectId || 'shared').replace(/[^a-zA-Z0-9_-]/g, '_');
      const dir = path.join(this.mediaDir, safeProj);
      fs.mkdirSync(dir, { recursive: true });
      const ext = path.extname(fileName || '.bin') || '.bin';
      const base = path.basename(fileName || 'file', ext).replace(/[^a-zA-Z0-9._-]/g, '_');
      const mediaId = `${safeProj}/${kind}-${Date.now()}-${base}${ext}`;
      const fullPath = path.join(this.mediaDir, mediaId);
      const buf = typeof data === 'string'
        ? Buffer.from(data.replace(/^data:.*;base64,/, ''), 'base64')
        : Buffer.from(data);
      fs.writeFileSync(fullPath, buf);
      return { ok: true, mediaId, path: fullPath, mediaUrl: `nexus-media://media/${encodeURIComponent(mediaId)}` };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  resolveMedia(mediaIdOrPath: string): { ok: boolean; exists: boolean; path: string; mediaUrl?: string; error?: string } {
    if (!mediaIdOrPath) return { ok: false, exists: false, path: '', error: 'Thiếu mã tham chiếu tệp media' };
    const candidate = path.isAbsolute(mediaIdOrPath)
      ? path.resolve(mediaIdOrPath)
      : path.resolve(this.mediaDir, mediaIdOrPath);
    if (!path.isAbsolute(mediaIdOrPath) && !candidate.startsWith(path.resolve(this.mediaDir))) {
      return { ok: false, exists: false, path: '', error: 'Đường dẫn media không hợp lệ' };
    }
    const exists = fs.existsSync(candidate);
    const mediaUrl = exists && !path.isAbsolute(mediaIdOrPath)
      ? `nexus-media://media/${encodeURIComponent(mediaIdOrPath)}`
      : '';
    return {
      ok: exists,
      exists,
      path: candidate,
      mediaUrl,
      error: exists ? undefined : `Tệp media không tồn tại trên đĩa: ${mediaIdOrPath}`
    };
  }
}

export function showNotification(title: string, body: string): boolean {
  if (Notification.isSupported()) {
    new Notification({ title: title || 'Nexus Video AI Pro', body: body || '' }).show();
    return true;
  }
  return false;
}

export class Logger {
  private logDir: string;

  constructor(userDataDir: string) {
    this.logDir = path.join(userDataDir, 'logs');
    fs.mkdirSync(this.logDir, { recursive: true });
  }

  append(line: string): string {
    const logFile = path.join(this.logDir, `app-${new Date().toISOString().slice(0, 10)}.log`);
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
    return logFile;
  }

  async saveReport(reportData: unknown): Promise<string | null> {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Lưu báo cáo chạy',
      defaultPath: path.join(getDefaultOutputFolder(), `nexus-report-${Date.now()}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (canceled || !filePath) return null;
    fs.writeFileSync(filePath, JSON.stringify(reportData, null, 2), 'utf8');
    return filePath;
  }
}
