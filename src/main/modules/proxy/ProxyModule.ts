import { session, net, type IpcMain, type Session } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { ConfigStore } from '../../core/ConfigStore';
import type { SecretStore } from '../../core/SecretStore';

export interface ProxyConfig {
  mode: 'direct' | 'http' | 'socks5';
  host: string;
  port: string;
  username?: string;
  password?: string;
}

export class ProxyModule implements AppModule {
  id = 'proxy';
  version = '1.0.0';
  private store!: ConfigStore;
  private secrets?: SecretStore;

  init(container: Container): void {
    this.store = container.resolve<ConfigStore>('store');
    try { this.secrets = container.resolve<SecretStore>('secretStore'); } catch {}
    container.register('proxyModule', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('proxy:get', (_e, laneId: string) => this.getProxy(laneId));
    ipcMain.handle('proxy:set', (_e, laneId: string, cfg: ProxyConfig, partition?: string) =>
      this.setProxy(laneId, cfg, partition)
    );
    ipcMain.handle('proxy:check', (_e, cfg: ProxyConfig) => this.checkProxy(cfg));
    ipcMain.handle('proxy:getPool', () => this.getProxyPool());
    ipcMain.handle('proxy:savePool', (_e, lines: string[]) => this.saveProxyPool(lines));
  }

  getProxyPool(): string[] {
    const saved = this.store.get<string[]>('proxy:pool');
    return Array.isArray(saved) ? saved.filter((x) => typeof x === 'string' && x.trim().length > 0) : [];
  }

  saveProxyPool(lines: string[]): string[] {
    const clean = (Array.isArray(lines) ? lines : [])
      .map((x) => String(x || '').trim())
      .filter(Boolean);
    this.store.set('proxy:pool', clean);
    return clean;
  }

  private _key(laneId?: string): string {
    return `proxy:${laneId || 'global'}`;
  }

  getProxy(laneId?: string): ProxyConfig {
    const scope = laneId || 'global';
    const base = this.store.get<ProxyConfig>(this._key(scope)) || {
      mode: 'direct',
      host: '',
      port: '',
      username: ''
    };
    const password = this.secrets?.getSecret(`proxy.password.${scope}`) || '';
    return { ...base, password };
  }

  async setProxy(laneId: string, config: ProxyConfig, partitionName?: string): Promise<ProxyConfig> {
    const scope = laneId || 'global';
    const cleanForStore: ProxyConfig = {
      mode: config?.mode || 'direct',
      host: (config?.host || '').trim(),
      port: String(config?.port || '').trim(),
      username: (config?.username || '').trim()
    };
    this.store.set(this._key(scope), cleanForStore);
    const pwd = config?.password || '';
    if (this.secrets && pwd) {
      const res = this.secrets.setSecret(`proxy.password.${scope}`, pwd);
      if (!res.ok) throw new Error(res.error || 'Không lưu được mật khẩu proxy an toàn');
    } else if (this.secrets && !pwd) {
      this.secrets.setSecret(`proxy.password.${scope}`, '');
    }
    const full = { ...cleanForStore, password: pwd };
    if (partitionName) {
      await this.applyToSession(session.fromPartition(partitionName), full);
    }
    return full;
  }

  async applyToSession(ses: Session, config?: ProxyConfig): Promise<void> {
    if (!ses) return;
    if (!config || config.mode === 'direct' || !config.host || !config.port) {
      await ses.setProxy({ mode: 'direct' });
      return;
    }
    const scheme = config.mode === 'socks5' ? 'socks5' : 'http';
    await ses.setProxy({
      proxyRules: `${scheme}=${config.host}:${config.port}`,
      proxyBypassRules: 'localhost,127.0.0.1'
    });
  }

  async checkProxy(config: ProxyConfig): Promise<{ ok: boolean; ip?: string; latencyMs?: number; error?: string }> {
    const start = Date.now();
    const tempSes = session.fromPartition(`proxy-check-${Date.now()}`);
    await this.applyToSession(tempSes, config);

    return new Promise((resolve) => {
      try {
        const req = net.request({ method: 'GET', url: 'https://api.ipify.org?format=json', session: tempSes });
        const timer = setTimeout(() => {
          req.abort();
          resolve({ ok: false, error: 'Timeout sau 8s' });
        }, 8000);

        req.on('response', (res) => {
          let body = '';
          res.on('data', (c) => { body += c.toString(); });
          res.on('end', () => {
            clearTimeout(timer);
            try {
              const parsed = JSON.parse(body);
              resolve({ ok: true, ip: parsed.ip, latencyMs: Date.now() - start });
            } catch {
              resolve({ ok: res.statusCode === 200, latencyMs: Date.now() - start });
            }
          });
        });

        req.on('error', (err) => {
          clearTimeout(timer);
          resolve({ ok: false, error: err.message });
        });
        req.end();
      } catch (err: any) {
        resolve({ ok: false, error: err.message });
      }
    });
  }
}
