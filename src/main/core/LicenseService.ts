import crypto from 'crypto';
import type { ConfigStore } from './ConfigStore';

const DEFAULT_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA/BFhp/xvDLFY5vK2rjXeBSAn6DT97SnQlTts4W8s1KA=
-----END PUBLIC KEY-----`;

function fromBase64Url(str: string): Buffer {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  return Buffer.from(b64 + pad, 'base64');
}

export interface LicensePayload {
  kid: string;
  tier: string;
  customer: string;
  machineId: string;
  maxLanes: number;
  features: string[];
  issuedAt: string;
  expiresAt: string | null;
}

export interface LicenseStatus {
  activated: boolean;
  tier: string;
  customer?: string;
  maxLanes: number;
  features?: string[];
  expiresAt?: string | null;
  machineId: string;
  reason?: string;
}

export class LicenseService {
  private publicKeyPem: string;

  constructor(private store: ConfigStore, private getMachineId: () => string) {
    this.publicKeyPem = process.env.NEXUS_PUBLIC_KEY_PEM || DEFAULT_PUBLIC_KEY_PEM;
  }

  verifyKey(token: string): { valid: boolean; reason?: string; payload?: LicensePayload } {
    if (!token || typeof token !== 'string') {
      return { valid: false, reason: 'Chưa nhập License Key' };
    }

    const parts = token.trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'NVP1') {
      return { valid: false, reason: 'Định dạng key không hợp lệ (yêu cầu NVP1.<payload>.<sig>)' };
    }

    const [, payloadB64, sigB64] = parts;
    try {
      const dataBuf = Buffer.from(`NVP1.${payloadB64}`, 'utf8');
      const sigBuf = fromBase64Url(sigB64);
      const ok = crypto.verify(null, dataBuf, this.publicKeyPem, sigBuf);
      if (!ok) {
        return { valid: false, reason: 'Chữ ký Ed25519 không hợp lệ' };
      }

      const payload = JSON.parse(fromBase64Url(payloadB64).toString('utf8')) as LicensePayload;
      const currentMachine = this.getMachineId();

      if (payload.machineId && payload.machineId !== '*' && payload.machineId !== currentMachine) {
        return { valid: false, reason: `Key chỉ cấp cho máy ${payload.machineId}` };
      }

      const now = Date.now();
      const lastSeen = this.store.get<number>('license:lastSeenAt') || 0;
      if (now + 86400000 < lastSeen) {
        return { valid: false, reason: 'Phát hiện đồng hồ hệ thống bị chỉnh lùi' };
      }
      this.store.set('license:lastSeenAt', now);

      if (payload.expiresAt && new Date(payload.expiresAt).getTime() < now) {
        return { valid: false, reason: `Key đã hết hạn vào ${payload.expiresAt}`, payload };
      }

      return { valid: true, payload };
    } catch (err: any) {
      return { valid: false, reason: `Lỗi giải mã key: ${err.message}` };
    }
  }

  getStatus(): LicenseStatus {
    const token = this.store.get<string>('license:token') || '';
    const machineId = this.getMachineId();
    if (!token) {
      return {
        activated: false,
        tier: 'free',
        maxLanes: 2,
        machineId,
        reason: 'Đang dùng bản miễn phí (giới hạn 2 luồng)'
      };
    }
    const res = this.verifyKey(token);
    if (!res.valid || !res.payload) {
      return {
        activated: false,
        tier: 'free',
        maxLanes: 2,
        machineId,
        reason: res.reason
      };
    }
    return {
      activated: true,
      tier: res.payload.tier || 'pro',
      customer: res.payload.customer || 'User',
      maxLanes: res.payload.maxLanes || 8,
      features: res.payload.features || ['tts', 'tiktokMusic', 'youtube16x9', 'faceLock', 'autovideo', 'autopublish'],
      expiresAt: res.payload.expiresAt || null,
      machineId
    };
  }

  activate(token: string) {
    const res = this.verifyKey(token);
    if (!res.valid) return { ok: false, error: res.reason };
    this.store.set('license:token', token.trim());
    return { ok: true, status: this.getStatus() };
  }

  deactivate() {
    this.store.remove('license:token');
    return { ok: true, status: this.getStatus() };
  }
}
