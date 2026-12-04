// Google Drive — kho link làm nhanh (Google Sheet "Nexus — Kho link làm nhanh").
// Luồng: link dán/đọc xong → ghi local (link-archive.json) trước, rồi đồng
// bộ lên Sheet khi đã nối. Chưa nối thì link vẫn an toàn ở local và chờ
// đồng bộ sau (nút "Đồng bộ lại").
// OAuth2 desktop flow (PKCE + localhost redirect): cần Client ID/Secret của
// OAuth client loại "Desktop app" do anh tự tạo trong Google Cloud Console
// (xem docs/nexus-vanzo/huong-dan-noi-google-drive-20261202.md) — KHÔNG
// hardcode key nào trong code. Token lưu mã hóa qua SecretStore.
// Quyền xin: drive.file (chỉ file do app tạo) + spreadsheets.
import { app, type IpcMain } from 'electron';
import http from 'http';
import crypto from 'crypto';
import path from 'path';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { ConfigStore } from '../../core/ConfigStore';
import type { SecretStore } from '../../core/SecretStore';
import { buildLinkEntry, LINK_SHEET_TITLE, type LinkArchiveEntry } from '../../../shared/linkArchive';
import { openBrowserLogin } from '../../core/SysUtils';
import { LinkArchiveStore } from './linkArchiveStore';
import {
  appendLinkRow,
  createSpreadsheet,
  ensureSheetHeader,
  findSpreadsheet,
  updateLinkStatus
} from './googleSheetsApi';

const GOOGLE_CLIENT_ID_KEY = 'google.clientId';
const GOOGLE_CLIENT_SECRET_KEY = 'google.clientSecret';
const GOOGLE_TOKENS_KEY = 'google.tokens';
const DRIVE_SHEET_KEY = 'drive:sheet';
const SCOPES = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/spreadsheets';

interface GoogleTokens {
  access_token: string;
  refresh_token?: string;
  expiry_date?: number;
  email?: string;
}

export class GoogleDriveModule implements AppModule {
  id = 'googleDriveModule';
  version = '1.0.0';
  private store!: ConfigStore;
  private secrets!: SecretStore;
  private archive!: LinkArchiveStore;

  init(container: Container): void {
    this.store = container.resolve<ConfigStore>('store');
    this.secrets = container.resolve<SecretStore>('secrets');
    this.archive = new LinkArchiveStore(path.join(app.getPath('userData'), 'link-archive.json'));
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('drive:status', () => this.status());
    ipcMain.handle('drive:connect', () => this.connect());
    ipcMain.handle('drive:disconnect', () => this.disconnect());
    ipcMain.handle('drive:openSheet', () => this.openSheet());
    ipcMain.handle('drive:syncPending', () => this.syncPending());
    ipcMain.handle('drive:recordLink', (_e, input: Record<string, unknown>) => this.recordLink(input));
    ipcMain.handle('drive:markDone', (_e, sourceUrl: string, projectId?: string) => this.markDone(sourceUrl, projectId));
    ipcMain.handle('drive:listLinks', () => this.archive.load());
  }

  status(): {
    connected: boolean;
    email: string;
    sheetUrl: string;
    sheetTitle: string;
    pendingCount: number;
    clientConfigured: boolean;
  } {
    const tokens = this.readTokens();
    const sheet = this.store.get<{ id: string; webViewLink: string } | null>(DRIVE_SHEET_KEY) || null;
    return {
      connected: Boolean(tokens?.access_token),
      email: tokens?.email || '',
      sheetUrl: sheet?.webViewLink || '',
      sheetTitle: LINK_SHEET_TITLE,
      pendingCount: this.archive.pending().length,
      clientConfigured: Boolean(this.secrets.getSecret(GOOGLE_CLIENT_ID_KEY) && this.secrets.getSecret(GOOGLE_CLIENT_SECRET_KEY))
    };
  }

  async connect(): Promise<{ ok: boolean; email?: string; error?: string; needsCredentials?: boolean }> {
    const clientId = this.secrets.getSecret(GOOGLE_CLIENT_ID_KEY);
    if (!clientId || !this.secrets.getSecret(GOOGLE_CLIENT_SECRET_KEY)) {
      return {
        ok: false,
        needsCredentials: true,
        error: 'Chưa có đủ Client ID và Client secret Google. Tạo OAuth client loại "Desktop app" trong Google Cloud Console rồi dán Client ID + Client secret vào mục Kho link (hướng dẫn: docs/nexus-vanzo/huong-dan-noi-google-drive-20261202.md).'
      };
    }
    try {
      const flow = await this.runAuthFlow(clientId);
      const tokens = await this.exchangeCode(flow);
      const email = await this.fetchEmail(tokens.access_token);
      this.writeTokens({ ...tokens, email });
      return { ok: true, email };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Nối Google Drive thất bại.' };
    }
  }

  disconnect(): { ok: boolean } {
    this.secrets.setSecret(GOOGLE_TOKENS_KEY, '');
    return { ok: true };
  }

  async openSheet(): Promise<{ ok: boolean; error?: string }> {
    const sheet = this.store.get<{ id: string; webViewLink: string } | null>(DRIVE_SHEET_KEY) || null;
    if (!sheet?.webViewLink) return { ok: false, error: 'Chưa có Sheet kho link. Bấm "Nối Google Drive" trước.' };
    return openBrowserLogin(sheet.webViewLink);
  }

  /** Ghi 1 link: luôn ghi local trước; đồng bộ lên Sheet ngay nếu đã nối. */
  async recordLink(input: Record<string, unknown>): Promise<{ ok: boolean; synced: boolean; error?: string }> {
    const entry = this.archive.record(
      buildLinkEntry({
        sourceUrl: String(input.sourceUrl || ''),
        resolvedUrl: String(input.resolvedUrl || input.sourceUrl || ''),
        title: String(input.title || ''),
        price: String(input.price || ''),
        priceValue: typeof input.priceValue === 'number' ? input.priceValue : null,
        commission: String(input.commission || ''),
        projectId: String(input.projectId || ''),
        projectName: String(input.projectName || '')
      })
    );
    if (!entry.sourceUrl) return { ok: true, synced: false };
    if (!this.readTokens()?.access_token) return { ok: true, synced: false };
    const r = await this.syncEntry(entry);
    return { ok: true, synced: r.ok, error: r.error };
  }

  /** Đánh dấu 1 link đã làm video (local + ô Trạng thái trên Sheet nếu đã đồng bộ). */
  async markDone(sourceUrl: string, projectId?: string): Promise<{ ok: boolean; error?: string }> {
    const entry = this.archive.markDone(sourceUrl, projectId);
    if (!entry) return { ok: true };
    if (!entry.sheetRow || !this.readTokens()?.access_token) return { ok: true };
    try {
      const token = await this.getAccessToken();
      const sheet = await this.ensureSheet(token);
      await updateLinkStatus(fetch, token, sheet.id, entry.sheetRow, 'đã làm video');
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Cập nhật trạng thái trên Sheet thất bại.' };
    }
  }

  /** Đồng bộ tất cả link local chưa lên Sheet. */
  async syncPending(): Promise<{ ok: boolean; synced: number; failed: number; error?: string }> {
    const pending = this.archive.pending();
    let synced = 0;
    let failed = 0;
    let lastError = '';
    for (const entry of pending) {
      const r = await this.syncEntry(entry);
      if (r.ok) synced++;
      else {
        failed++;
        lastError = r.error || '';
      }
    }
    return { ok: failed === 0, synced, failed, error: failed ? lastError : undefined };
  }

  private async syncEntry(entry: LinkArchiveEntry): Promise<{ ok: boolean; error?: string }> {
    try {
      const token = await this.getAccessToken();
      const sheet = await this.ensureSheet(token);
      // appendLinkRow tự khử trùng theo link gốc — trùng thì trả về dòng cũ.
      const row = await appendLinkRow(fetch, token, sheet.id, entry);
      this.archive.markSynced(entry.sourceUrl, row);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Đồng bộ lên Sheet thất bại.' };
    }
  }

  private async ensureSheet(accessToken: string): Promise<{ id: string; webViewLink: string }> {
    const cached = this.store.get<{ id: string; webViewLink: string } | null>(DRIVE_SHEET_KEY) || null;
    if (cached?.id) return cached;
    let sheet = await findSpreadsheet(fetch, accessToken);
    if (!sheet) sheet = await createSpreadsheet(fetch, accessToken);
    await ensureSheetHeader(fetch, accessToken, sheet.id);
    this.store.set(DRIVE_SHEET_KEY, sheet);
    return sheet;
  }

  private readTokens(): GoogleTokens | null {
    try {
      const raw = this.secrets.getSecret(GOOGLE_TOKENS_KEY);
      return raw ? (JSON.parse(raw) as GoogleTokens) : null;
    } catch {
      return null;
    }
  }

  private writeTokens(tokens: GoogleTokens): void {
    const r = this.secrets.setSecret(GOOGLE_TOKENS_KEY, JSON.stringify(tokens));
    if (!r.ok) throw new Error(r.error || 'Không lưu được token Google.');
  }

  private async getAccessToken(): Promise<string> {
    const tokens = this.readTokens();
    if (!tokens?.access_token) {
      throw new Error('Chưa nối Google Drive. Bấm "Nối Google Drive" rồi đăng nhập tài khoản Google.');
    }
    if (tokens.expiry_date && Date.now() < tokens.expiry_date - 60_000) return tokens.access_token;
    if (!tokens.refresh_token) {
      throw new Error('Token Google đã hết hạn và không có refresh token. Hãy ngắt kết nối rồi nối lại.');
    }
    const params = new URLSearchParams({
      client_id: this.secrets.getSecret(GOOGLE_CLIENT_ID_KEY),
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token
    });
    const secret = this.secrets.getSecret(GOOGLE_CLIENT_SECRET_KEY);
    if (secret) params.set('client_secret', secret);
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error('Không làm mới được token Google. Hãy ngắt kết nối rồi nối lại.');
    }
    const next: GoogleTokens = {
      ...tokens,
      access_token: data.access_token,
      expiry_date: Date.now() + Number(data.expires_in || 3600) * 1000
    };
    this.writeTokens(next);
    return next.access_token;
  }

  private async fetchEmail(accessToken: string): Promise<string> {
    try {
      const res = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const data = await res.json().catch(() => ({}));
      return String(data?.email || '');
    } catch {
      return '';
    }
  }

  private runAuthFlow(clientId: string): Promise<{ code: string; verifier: string; redirectUri: string }> {
    return new Promise((resolve, reject) => {
      const verifier = crypto.randomBytes(32).toString('base64url');
      const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
      const state = crypto.randomBytes(16).toString('hex');
      const server = http.createServer((req, res) => {
        try {
          const url = new URL(req.url || '', 'http://127.0.0.1');
          if (url.pathname !== '/callback') {
            res.writeHead(404);
            res.end();
            return;
          }
          const code = url.searchParams.get('code') || '';
          const gotState = url.searchParams.get('state') || '';
          const err = url.searchParams.get('error') || '';
          if (gotState !== state) {
            res.writeHead(400);
            res.end('Invalid OAuth state');
            return;
          }
          const accepted = Boolean(code) && !err;
          res.writeHead(accepted ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(accepted
            ? '<h2>Nexus đã nhận mã xác nhận.</h2><p>Quay lại ứng dụng để xem kết quả kết nối.</p>'
            : '<h2>Google chưa cấp quyền cho Nexus.</h2><p>Quay lại ứng dụng để thử lại.</p>');
          if (!accepted) {
            fail(new Error(err === 'access_denied' ? 'Google chưa cấp quyền đồng bộ. Kiểm tra tài khoản và xác nhận quyền rồi thử lại.' : 'Google không trả mã xác nhận.'));
            return;
          }
          clearTimeout(timer);
          server.close();
          resolve({ code, verifier, redirectUri });
        } catch {
          fail(new Error('Không đọc được xác nhận đăng nhập Google.'));
        }
      });
      let redirectUri = '';
      const fail = (error: Error) => {
        clearTimeout(timer);
        server.close();
        reject(error);
      };
      const timer = setTimeout(() => fail(new Error('Hết thời gian chờ anh cấp quyền Google. Hãy thử lại.')), 5 * 60 * 1000);
      timer.unref?.();
      server.on('error', () => fail(new Error('Không mở được cổng nhận xác nhận Google trên máy này.')));
      server.listen(0, '127.0.0.1', () => {
        const port = (server.address() as { port?: number } | null)?.port;
        redirectUri = `http://127.0.0.1:${port}/callback`;
        const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        auth.searchParams.set('client_id', clientId);
        auth.searchParams.set('redirect_uri', redirectUri);
        auth.searchParams.set('response_type', 'code');
        auth.searchParams.set('scope', SCOPES);
        auth.searchParams.set('code_challenge', challenge);
        auth.searchParams.set('code_challenge_method', 'S256');
        auth.searchParams.set('access_type', 'offline');
        auth.searchParams.set('prompt', 'consent');
        auth.searchParams.set('state', state);
        void openBrowserLogin(auth.toString()).then((result) => {
          if (!result.ok) fail(new Error(result.error || 'Không mở được trình duyệt để cấp quyền Google.'));
        });
      });
    });
  }

  private async exchangeCode(flow: { code: string; verifier: string; redirectUri: string }): Promise<GoogleTokens> {
    const params = new URLSearchParams({
      client_id: this.secrets.getSecret(GOOGLE_CLIENT_ID_KEY),
      code: flow.code,
      code_verifier: flow.verifier,
      grant_type: 'authorization_code',
      redirect_uri: flow.redirectUri
    });
    const secret = this.secrets.getSecret(GOOGLE_CLIENT_SECRET_KEY);
    if (secret) params.set('client_secret', secret);
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error(`Google từ chối đổi mã đăng nhập: ${data?.error_description || data?.error || `HTTP ${res.status}`}. Kiểm tra lại Client ID/Secret.`);
    }
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expiry_date: Date.now() + Number(data.expires_in || 3600) * 1000
    };
  }
}
