import fs from 'fs';
import path from 'path';
import { safeStorage, type IpcMain } from 'electron';
import type { ConfigStore } from './ConfigStore';

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface SecretSetResult {
  ok: boolean;
  error?: string;
}

export class SecretStore {
  private filePath: string;
  private secrets: Record<string, string>;
  private needsReentryKeys = new Set<string>();
  private crypto: SafeStorageLike;

  constructor(userDataDir: string, private store?: ConfigStore, cryptoProvider?: SafeStorageLike) {
    this.filePath = path.join(userDataDir, 'secrets.json');
    this.crypto = cryptoProvider || safeStorage;
    this.secrets = this._load();
    this.migrateLegacySecrets();
  }

  private _load(): Record<string, string> {
    try {
      if (fs.existsSync(this.filePath)) {
        return JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      }
    } catch {
      // Ignore corrupted secret file
    }
    return {};
  }

  private _saveMap(map: Record<string, string>): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(map, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  private _canEncrypt(): boolean {
    try {
      return Boolean(this.crypto?.isEncryptionAvailable?.());
    } catch {
      return false;
    }
  }

  private _tryEncrypt(plainValue: string): string | null {
    if (!this._canEncrypt()) return null;
    try {
      const enc = this.crypto.encryptString(plainValue);
      return `enc:${enc.toString('base64')}`;
    } catch {
      return null;
    }
  }

  migrateLegacySecrets(): void {
    const nextSecrets: Record<string, string> = { ...this.secrets };
    const nextNeedsReentry = new Set<string>(this.needsReentryKeys);
    const storeCleanups: Array<{ storeKey: string; cleanedObj: Record<string, any> }> = [];
    let secretsChanged = false;

    // 1. Migrate legacy b64: or plaintext entries inside secrets.json
    for (const [key, raw] of Object.entries(nextSecrets)) {
      if (!raw || raw.startsWith('enc:')) continue;
      const plain = raw.startsWith('b64:')
        ? Buffer.from(raw.slice(4), 'base64').toString('utf8')
        : raw;

      const encrypted = plain ? this._tryEncrypt(plain) : null;
      if (encrypted) {
        nextSecrets[key] = encrypted;
        nextNeedsReentry.delete(key);
      } else {
        delete nextSecrets[key];
        nextNeedsReentry.add(key);
      }
      secretsChanged = true;
    }

    // 2. Migrate legacy plaintext tokens & proxy passwords from config.json (ConfigStore)
    if (this.store) {
      const legacyRules: Array<{ storeKey: string; field: string; secretKey: string }> = [
        { storeKey: 'publish:facebook', field: 'accessToken', secretKey: 'publish.fb.pageToken' },
        { storeKey: 'publish:youtube', field: 'accessToken', secretKey: 'publish.yt.accessToken' },
        { storeKey: 'ttsCfg', field: 'elevenlabsKey', secretKey: 'tts.elevenlabs.apiKey' },
        { storeKey: 'ttsCfg', field: 'citKey', secretKey: 'tts.cit.apiKey' },
        { storeKey: 'proxy:global', field: 'password', secretKey: 'proxy.password.global' },
        { storeKey: 'proxy:shop', field: 'password', secretKey: 'proxy.password.shop' },
        { storeKey: 'proxy:lane-1', field: 'password', secretKey: 'proxy.password.lane-1' },
        { storeKey: 'proxy:lane-2', field: 'password', secretKey: 'proxy.password.lane-2' }
      ];

      for (const rule of legacyRules) {
        const obj = this.store.get<Record<string, any>>(rule.storeKey);
        const legacyVal = obj && typeof obj[rule.field] === 'string' ? obj[rule.field].trim() : '';
        if (!legacyVal) continue;

        const encrypted = this._tryEncrypt(legacyVal);
        if (encrypted) {
          nextSecrets[rule.secretKey] = encrypted;
          nextNeedsReentry.delete(rule.secretKey);
          secretsChanged = true;
          const cleaned = { ...obj };
          delete cleaned[rule.field];
          storeCleanups.push({ storeKey: rule.storeKey, cleanedObj: cleaned });
        } else {
          nextNeedsReentry.add(rule.secretKey);
        }
      }
    }

    // Commit disk FIRST; only mutate in-memory state and clean ConfigStore after disk write succeeds
    if (secretsChanged) {
      try {
        this._saveMap(nextSecrets);
      } catch {
        return;
      }
    }

    this.secrets = nextSecrets;
    this.needsReentryKeys = nextNeedsReentry;
    if (this.store) {
      for (const c of storeCleanups) {
        this.store.set(c.storeKey, c.cleanedObj);
      }
    }
  }

  setSecret(key: string, plainValue: string): SecretSetResult {
    const nextSecrets: Record<string, string> = { ...this.secrets };
    if (!plainValue) {
      delete nextSecrets[key];
      try {
        this._saveMap(nextSecrets);
        this.secrets = nextSecrets;
        this.needsReentryKeys.delete(key);
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: `Lỗi ghi tệp bí mật xuống đĩa: ${err?.message || 'I/O error'}` };
      }
    }
    if (!this._canEncrypt()) {
      return {
        ok: false,
        error: 'Kho mã hóa hệ điều hành (safeStorage) không khả dụng. Không thể lưu thông tin xác thực an toàn.'
      };
    }
    try {
      const enc = this.crypto.encryptString(plainValue);
      nextSecrets[key] = `enc:${enc.toString('base64')}`;
      this._saveMap(nextSecrets);
      this.secrets = nextSecrets;
      this.needsReentryKeys.delete(key);
      return { ok: true };
    } catch (err: any) {
      // Keep previous encrypted value intact both on disk and in memory on failure
      return {
        ok: false,
        error: `Lưu thông tin xác thực thất bại (${err?.message || 'lỗi không xác định'}). Giá trị cũ vẫn được giữ nguyên.`
      };
    }
  }

  getSecret(key: string): string {
    const raw = this.secrets[key];
    if (!raw || !raw.startsWith('enc:')) return '';
    if (!this._canEncrypt()) return '';
    try {
      return this.crypto.decryptString(Buffer.from(raw.slice(4), 'base64'));
    } catch {
      return '';
    }
  }

  hasSecret(key: string): boolean {
    const raw = this.secrets[key];
    return Boolean(raw && raw.startsWith('enc:'));
  }

  needsReentry(key: string): boolean {
    return this.needsReentryKeys.has(key);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('secret:set', (_e, key: string, val: string) => this.setSecret(key, val));
    ipcMain.handle('secret:has', (_e, key: string) => this.hasSecret(key));
    ipcMain.handle('secret:getMasked', (_e, key: string) => {
      const v = this.getSecret(key);
      if (!v) return '';
      if (v.length <= 8) return '********';
      return `${v.slice(0, 4)}****${v.slice(-4)}`;
    });
  }
}
