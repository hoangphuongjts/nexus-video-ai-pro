import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, Plus, RefreshCw, Eye, Trash2 } from 'lucide-react';
import { useApp } from '../core/AppContext';

export interface MuseAccountItem {
  id: string;
  name: string;
  partition: string;
  enabled: boolean;
  maxConcurrent: number | null;
  activeJobCount?: number;
  awaitingReconcileCount?: number;
  nextRecoveryAt?: number;
  cooldownUntil?: number;
  status: 'unchecked' | 'need_login' | 'ready' | 'busy' | 'quota' | 'error' | 'paused';
  todayCount: number;
  lastError?: string;
  isOpen?: boolean;
  activeJobId?: string | null;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  ready: { label: 'Sẵn sàng', cls: 'badge-green' },
  busy: { label: 'Đang chạy', cls: 'badge-amber' },
  need_login: { label: 'Cần đăng nhập', cls: 'badge-red' },
  quota: { label: 'Hết lượt', cls: 'badge-red' },
  error: { label: 'Lỗi', cls: 'badge-red' },
  paused: { label: 'Tạm ngưng', cls: '' },
  unchecked: { label: 'Chưa kiểm tra', cls: '' }
};

const PANEL_ID = 'muse-account-panel';

export function MuseAccountTrigger(props: Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'className' | 'style' | 'title'>) {
  const { museAccountAnchor, setMuseAccountAnchor } = useApp();
  const button = useRef<HTMLButtonElement>(null);
  return <button {...props} ref={button} type="button" data-muse-account-trigger
    aria-haspopup="dialog" aria-expanded={museAccountAnchor !== null && museAccountAnchor === button.current}
    aria-controls={museAccountAnchor ? PANEL_ID : undefined}
    onClick={(event) => setMuseAccountAnchor(museAccountAnchor === event.currentTarget ? null : event.currentTarget)} />;
}

export default function MuseAccountDrawer() {
  const { showMuseAccountDrawer, museAccountAnchor, setMuseAccountAnchor, setActiveTab, addLog } = useApp();
  const api = (window as any).api;

  const [accounts, setAccounts] = useState<MuseAccountItem[]>([]);
  const [globalConc, setGlobalConc] = useState<number | null>(2);
  const [activeRunning, setActiveRunning] = useState(0);
  const [queuedCount, setQueuedCount] = useState(0);
  const [awaitingReconcileCount, setAwaitingReconcileCount] = useState(0);
  const [search, setSearch] = useState('');
  const [newAccName, setNewAccName] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editingName, setEditingName] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState('');
  const [checkingId, setCheckingId] = useState('');
  const [proxyInputs, setProxyInputs] = useState<Record<string, string>>({});
  const [antiSpam, setAntiSpam] = useState({
    cooldownMinSec: 0,
    cooldownMaxSec: 0,
    autoRotate: true,
    maxAutoRetries: 2
  });
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [proxyCheckResults, setProxyCheckResults] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [checkingProxyId, setCheckingProxyId] = useState('');
  const [showBatchImport, setShowBatchImport] = useState(false);
  const [batchAccountsText, setBatchAccountsText] = useState('');
  const [showProxyPool, setShowProxyPool] = useState(false);
  const [proxyPoolText, setProxyPoolText] = useState('');

  React.useEffect(() => {
    if (!showMuseAccountDrawer) return;
    void api?.proxyGetPool?.().then((pool: string[]) => {
      if (Array.isArray(pool) && pool.length) setProxyPoolText(pool.join('\n'));
    }).catch(() => {});
  }, [showMuseAccountDrawer, api]);

  const applyState = (st: any) => {
    if (!st) return;
    if (Array.isArray(st.accounts)) setAccounts(st.accounts);
    if (st.globalConcurrency === null || typeof st.globalConcurrency === 'number') setGlobalConc(st.globalConcurrency);
    if (typeof st.activeRunningCount === 'number') setActiveRunning(st.activeRunningCount);
    if (typeof st.queuedCount === 'number') setQueuedCount(st.queuedCount);
    if (typeof st.awaitingReconcileCount === 'number') setAwaitingReconcileCount(st.awaitingReconcileCount);
    if (st.antiSpam && typeof st.antiSpam === 'object') {
      setAntiSpam({
        cooldownMinSec: Number(st.antiSpam.cooldownMinSec) || 0,
        cooldownMaxSec: Number(st.antiSpam.cooldownMaxSec) || 0,
        autoRotate: st.antiSpam.autoRotate !== false,
        maxAutoRetries: Number.isFinite(Number(st.antiSpam.maxAutoRetries)) ? Number(st.antiSpam.maxAutoRetries) : 2
      });
    }
  };

  const hasActiveCooldown = showMuseAccountDrawer && accounts.some((a) => (a.cooldownUntil ?? 0) > nowTick);
  useEffect(() => {
    if (!hasActiveCooldown) return;
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasActiveCooldown]);

  const saveAntiSpam = async (patch: Partial<typeof antiSpam>) => {
    const optimistic = { ...antiSpam, ...patch };
    setAntiSpam(optimistic);
    const res = await api?.museAccounts?.setAntiSpam?.(patch);
    if (res?.antiSpam) setAntiSpam(res.antiSpam);
  };

  useEffect(() => {
    if (!showMuseAccountDrawer) return;
    api?.museAccounts?.getState?.().then(applyState).catch(() => {});
    const unsub = api?.museAccounts?.onChanged?.(applyState);
    return () => { unsub?.(); };
  }, [showMuseAccountDrawer]);

  useEffect(() => {
    if (!showMuseAccountDrawer) {
      setProxyInputs({});
      return;
    }
    if (accounts.length === 0 || !api?.proxyGet) return;
    let cancelled = false;
    Promise.all(
      accounts.map(async (acc) => {
        try {
          const cfg = await api.proxyGet(acc.id);
          if (!cfg || cfg.mode === 'direct' || !cfg.host) return [acc.id, ''] as const;
          const scheme = cfg.mode === 'socks5' ? 'socks5://' : '';
          const auth = cfg.username ? `${cfg.username}${cfg.password ? `:${cfg.password}` : ''}@` : '';
          const port = cfg.port ? `:${cfg.port}` : '';
          return [acc.id, `${scheme}${auth}${cfg.host}${port}`] as const;
        } catch {
          return [acc.id, ''] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      setProxyInputs((prev) => {
        const next = { ...prev };
        for (const [id, val] of entries) {
          if (next[id] === undefined && val) next[id] = val;
        }
        return next;
      });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [showMuseAccountDrawer, accounts]);

  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = panel.current;
    if (!museAccountAnchor || !element) return;

    const position = () => {
      const anchor = museAccountAnchor.getBoundingClientRect();
      const gap = 8;
      const width = Math.min(740, window.innerWidth - gap * 2);
      const top = anchor.bottom + gap;
      const availableBelow = window.innerHeight - top - gap;
      const availableAbove = anchor.top - gap * 2;
      const openAbove = availableBelow < 280 && availableAbove > availableBelow;
      element.style.width = `${width}px`;
      element.style.left = `${Math.max(gap, Math.min(anchor.right - width, window.innerWidth - width - gap))}px`;
      element.style.top = openAbove ? 'auto' : `${top}px`;
      element.style.bottom = openAbove ? `${window.innerHeight - anchor.top + gap}px` : 'auto';
      element.style.maxHeight = `${Math.max(0, openAbove ? availableAbove : availableBelow)}px`;
    };

    const dismissOnOutside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && !element.contains(target) && !target.closest('[data-muse-account-trigger]')) {
        setMuseAccountAnchor(null);
      }
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setMuseAccountAnchor(null);
      museAccountAnchor.focus();
    };

    position();
    closeButton.current?.focus({ preventScroll: true });
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    document.addEventListener('pointerdown', dismissOnOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      document.removeEventListener('pointerdown', dismissOnOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [museAccountAnchor, setMuseAccountAnchor]);

  if (!showMuseAccountDrawer) return null;

  const readyCount = accounts.filter((a) => a.enabled && (a.status === 'ready' || a.status === 'busy')).length;
  const filtered = accounts.filter((a) => !search.trim() || a.name.toLowerCase().includes(search.toLowerCase()));

  const handleAdd = async () => {
    const res = await api?.museAccounts?.add?.(newAccName.trim() || undefined);
    if (res?.state) applyState(res.state);
    setNewAccName('');
    addLog(`Đã thêm hồ sơ Muse: ${res?.account?.name || 'Mới'}`);
  };

  const handleCheck = async (account: MuseAccountItem, confirmQuota = false) => {
    const { id, name } = account;
    setCheckingId(id);
    try {
      const res = await api.museAccounts.check(id, confirmQuota);
      const st = await api?.museAccounts?.getState?.();
      applyState(st);
      const result = res?.error || STATUS_BADGE[res?.status]?.label || 'Không nhận được kết quả kiểm tra';
      addLog(`Kiểm tra ${name} — ${result}`, res?.ok ? 'info' : 'warning');
    } catch {
      addLog(`Không kiểm tra được ${name}. Hãy thử lại.`, 'warning');
    } finally {
      setCheckingId('');
    }
  };

  const saveLimit = async (id: string | null, value: string) => {
    const limit = value.trim() ? Number(value) : null;
    const result = id ? await api.museAccounts.update(id, { maxConcurrent: limit }) : await api.museAccounts.setConcurrency(limit);
    if (!result.ok) addLog(result.error || 'Không lưu được cấu hình chạy.', 'error');
    if (result.state) applyState(result.state);
  };

  async function recheckPaused() {
    for (const account of accounts.filter((item) => item.enabled && ['error', 'quota', 'need_login'].includes(item.status))) {
      await handleCheck(account);
    }
  }

  const handleOpenSession = async (acc: MuseAccountItem) => {
    try {
      const hideAfterLogin = acc.status !== 'ready' && acc.status !== 'busy';
      const result = await api.museShow(acc.id, true, hideAfterLogin);
      if (!result?.ok) throw new Error();
      applyState(await api.museAccounts.getState());
      setMuseAccountAnchor(null);
      addLog(`Đã mở phiên trình duyệt cho ${acc.name}`);
    } catch {
      addLog(`Không mở được phiên của ${acc.name}. Hãy kiểm tra lại tài khoản.`, 'warning');
    }
  };

  const parseProxyInput = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return { mode: 'direct' as const, host: '', port: '', username: '', password: '' };
    const mode: 'http' | 'socks5' = /^socks5:\/\//i.test(trimmed) ? 'socks5' : 'http';
    const cleaned = trimmed.replace(/^(?:socks5|https?):\/\//i, '');
    if (cleaned.includes('@')) {
      const [auth, hostPort] = cleaned.split('@');
      const [host, portStr] = (hostPort || '').split(':');
      const [username, password] = (auth || '').split(':');
      return { mode, host: (host || '').trim(), port: String(Number(portStr) || 8080), username: username || '', password: password || '' };
    }
    const parts = cleaned.split(':');
    if (parts.length >= 4) {
      return { mode, host: parts[0].trim(), port: String(Number(parts[1]) || 8080), username: parts[2] || '', password: parts.slice(3).join(':') || '' };
    }
    return { mode, host: (parts[0] || '').trim(), port: String(Number(parts[1]) || 8080), username: '', password: '' };
  };

  const handleSaveProxy = async (acc: MuseAccountItem) => {
    const raw = (proxyInputs[acc.id] || '').trim();
    if (!raw) {
      await api?.proxySet?.(acc.id, { mode: 'direct', host: '', port: '' }, acc.partition);
      setProxyCheckResults((prev) => { const n = { ...prev }; delete n[acc.id]; return n; });
      addLog(`Đã tắt proxy riêng cho ${acc.name}`);
      return;
    }
    const cfg = parseProxyInput(raw);
    await api?.proxySet?.(acc.id, cfg, acc.partition);
    addLog(`Đã lưu proxy cho ${acc.name} (mật khẩu không ghi vào log)`);
  };

  const handleCheckProxy = async (acc: MuseAccountItem) => {
    const raw = (proxyInputs[acc.id] || '').trim();
    const cfg = raw ? parseProxyInput(raw) : await api?.proxyGet?.(acc.id);
    if (!cfg?.host) {
      setProxyCheckResults((prev) => ({ ...prev, [acc.id]: { ok: false, text: 'Chưa nhập proxy.' } }));
      return;
    }
    setCheckingProxyId(acc.id);
    try {
      const res = await api?.proxyCheck?.(cfg);
      if (res?.ok) {
        setProxyCheckResults((prev) => ({
          ...prev,
          [acc.id]: { ok: true, text: `Sống • IP: ${res.ip || cfg.host} (${res.latencyMs ?? '?'}ms)` }
        }));
      } else {
        setProxyCheckResults((prev) => ({
          ...prev,
          [acc.id]: { ok: false, text: `Lỗi: ${res?.error || 'Không kết nối được'}` }
        }));
      }
    } finally {
      setCheckingProxyId('');
    }
  };

  const handleBatchImport = async () => {
    const lines = batchAccountsText
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:\d+[.):\-\s]+|[-*•]\s*)/, '').trim())
      .filter(Boolean);
    if (!lines.length) return;
    let latestState: any = null;
    for (const line of lines) {
      const label = line.split(/[|,\t]/)[0].trim();
      if (!label) continue;
      const res = await api?.museAccounts?.add?.(label);
      if (res?.state) latestState = res.state;
    }
    if (latestState) applyState(latestState);
    setBatchAccountsText('');
    setShowBatchImport(false);
    addLog(`Đã nhập hàng loạt ${lines.length} hồ sơ Muse.`);
  };

  const handleAssignProxyPool = async () => {
    const lines = proxyPoolText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    await api?.proxySavePool?.(lines);
    if (!lines.length || !accounts.length) {
      addLog(lines.length ? 'Đã lưu kho proxy.' : 'Đã xóa kho proxy.', 'info');
      return;
    }
    const nextInputs: Record<string, string> = { ...proxyInputs };
    for (let idx = 0; idx < accounts.length; idx++) {
      const acc = accounts[idx];
      const proxyStr = lines[idx % lines.length];
      nextInputs[acc.id] = proxyStr;
      await api?.proxySet?.(acc.id, parseProxyInput(proxyStr), acc.partition);
    }
    setProxyInputs(nextInputs);
    addLog(`Đã chia xoay vòng ${lines.length} proxy cho ${accounts.length} tài khoản.`);
  };

  return (
    <section ref={panel} id={PANEL_ID} className="muse-account-panel" role="dialog" aria-labelledby="muse-account-title">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <div>
          <div id="muse-account-title" style={{ fontSize: 15, fontWeight: 800, color: '#fda4af' }}>
            TÀI KHOẢN MUSE ({readyCount}/{accounts.length}) • Đang chạy {activeRunning}/{globalConc ?? '∞'} • Chờ {queuedCount}{awaitingReconcileCount > 0 && ` • Đối soát ${awaitingReconcileCount}`}
          </div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn" style={{ fontSize: 11.5 }} onClick={() => { setMuseAccountAnchor(null); setActiveTab('proxy'); }}>
            Proxy & Key nâng cao
          </button>
          <button ref={closeButton} className="btn" style={{ padding: 4 }} aria-label="Đóng bảng tài khoản Muse"
            onClick={() => { setMuseAccountAnchor(null); museAccountAnchor?.focus(); }}>
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="card" style={{ padding: 10, marginBottom: 10 }}>
        <div className="grid-2" style={{ gap: 10, marginBottom: 8 }}>
          <div>
            <label className="label" style={{ fontSize: 11 }}>Tổng việc chạy cùng lúc (toàn hệ thống)</label>
            <input key={String(globalConc)} className="input" type="text" inputMode="numeric" aria-label="Tổng việc chạy cùng lúc"
              defaultValue={globalConc ?? ''} placeholder="Không giới hạn" onBlur={(event) => void saveLimit(null, event.target.value)} />
            <small>Để trống nếu không giới hạn.</small>
          </div>
          <div>
            <label className="label" style={{ fontSize: 11 }}>Tìm hồ sơ</label>
            <input className="input" placeholder="Tìm theo tên tài khoản..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <button className="btn" disabled={!!checkingId} onClick={() => void recheckPaused()}>Rà soát tài khoản tạm dừng</button>
          </div>
        </div>
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8, marginBottom: 8 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#fbbf24', marginBottom: 6 }}>
            Bảo vệ tài khoản & Xoay vòng (Chống Spam)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 6 }}>
            <div>
              <label className="label" style={{ fontSize: 10.5 }}>Nghỉ tối thiểu (giây)</label>
              <input
                key={`cd-min-${antiSpam.cooldownMinSec}`}
                className="input"
                type="number"
                min={0}
                max={600}
                aria-label="Nghỉ Cooldown tối thiểu (giây)"
                defaultValue={antiSpam.cooldownMinSec}
                onBlur={(e) => void saveAntiSpam({ cooldownMinSec: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              />
            </div>
            <div>
              <label className="label" style={{ fontSize: 10.5 }}>Nghỉ tối đa (giây)</label>
              <input
                key={`cd-max-${antiSpam.cooldownMaxSec}`}
                className="input"
                type="number"
                min={0}
                max={600}
                aria-label="Nghỉ Cooldown tối đa (giây)"
                defaultValue={antiSpam.cooldownMaxSec}
                onBlur={(e) => void saveAntiSpam({ cooldownMaxSec: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              />
            </div>
            <div>
              <label className="label" style={{ fontSize: 10.5 }}>Tự thử lại khi lỗi</label>
              <input
                key={`retries-${antiSpam.maxAutoRetries}`}
                className="input"
                type="number"
                min={0}
                max={5}
                aria-label="Số lần tự động thử lại khi lỗi"
                defaultValue={antiSpam.maxAutoRetries}
                onBlur={(e) => void saveAntiSpam({ maxAutoRetries: Math.max(0, Math.min(5, Math.round(Number(e.target.value) || 0))) })}
              />
            </div>
          </div>
          <label className="row" style={{ fontSize: 11.5, cursor: 'pointer', gap: 6 }}>
            <input
              type="checkbox"
              checked={antiSpam.autoRotate}
              onChange={(e) => void saveAntiSpam({ autoRotate: e.target.checked })}
            />
            <span>Tự động xoay vòng tài khoản (Round-Robin — luôn ưu tiên tài khoản nghỉ lâu nhất nhận task tiếp theo)</span>
          </label>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Tên tài khoản mới (VD: Tài khoản 3 - TikTok Shop)"
            value={newAccName}
            onChange={(e) => setNewAccName(e.target.value)}
          />
          <button className="btn btn-ruby" onClick={handleAdd}>
            <Plus size={14} /> Thêm tài khoản Muse
          </button>
          <button className="btn" onClick={() => setShowBatchImport((v) => !v)}>
            Nhập hàng loạt
          </button>
          <button className="btn" onClick={() => setShowProxyPool((v) => !v)}>
            Kho Proxy
          </button>
        </div>
        {showBatchImport && (
          <div style={{ marginTop: 8, padding: 8, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg)' }}>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 4 }}>
              Dán danh sách tên tài khoản (mỗi dòng 1 tài khoản, tự bỏ số thứ tự đầu dòng):
            </div>
            <textarea
              className="textarea"
              style={{ minHeight: 68, fontSize: 12, marginBottom: 6 }}
              placeholder={"1. Tài khoản 3 - TikTok\n2. Tài khoản 4 - Shopee"}
              value={batchAccountsText}
              onChange={(e) => setBatchAccountsText(e.target.value)}
            />
            <button className="btn btn-primary" style={{ fontSize: 11.5 }} onClick={() => void handleBatchImport()}>
              Nhập tất cả tài khoản
            </button>
          </div>
        )}
        {showProxyPool && (
          <div style={{ marginTop: 8, padding: 8, border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg)' }}>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 4 }}>
              Kho Proxy xoay vòng (mỗi dòng 1 proxy: host:port, host:port:user:pass hoặc user:pass@host:port):
            </div>
            <textarea
              className="textarea"
              style={{ minHeight: 68, fontSize: 12, marginBottom: 6 }}
              placeholder={"103.1.2.3:8080:user:pass\nsocks5://user:pass@103.1.2.4:1080"}
              value={proxyPoolText}
              onChange={(e) => setProxyPoolText(e.target.value)}
            />
            <button className="btn btn-primary" style={{ fontSize: 11.5 }} onClick={() => void handleAssignProxyPool()}>
              Lưu &amp; Chia đều cho {accounts.length} tài khoản
            </button>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {filtered.map((acc, i) => {
          const badge = STATUS_BADGE[acc.activeJobId ? 'busy' : acc.status] || STATUS_BADGE.unchecked;
          return (
            <div key={acc.id} className="card" style={{ padding: 10, marginBottom: 0 }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <div className="row" style={{ gap: 8 }}>
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>#{i + 1}</span>
                  {editingId === acc.id ? (
                    <div className="row" style={{ gap: 4 }}>
                      <input className="input" style={{ width: 180, padding: '4px 8px' }} value={editingName} onChange={(e) => setEditingName(e.target.value)} />
                      <button
                        className="btn btn-success"
                        style={{ padding: '4px 8px', fontSize: 11 }}
                        onClick={async () => {
                          const res = await api?.museAccounts?.update?.(acc.id, { name: editingName });
                          if (res?.state) applyState(res.state);
                          setEditingId('');
                        }}
                      >
                        Lưu
                      </button>
                    </div>
                  ) : (
                    <strong style={{ cursor: 'pointer' }} onClick={() => { setEditingId(acc.id); setEditingName(acc.name); }} title="Bấm để đổi tên">
                      {acc.name}
                    </strong>
                  )}
                  <span className={`badge ${badge.cls}`}>{badge.label}</span>
                  {acc.cooldownUntil && acc.cooldownUntil > nowTick && (
                    <span className="badge badge-amber">
                      Đang nghỉ ({Math.max(1, Math.ceil((acc.cooldownUntil - nowTick) / 1000))}s)
                    </span>
                  )}
                  {acc.status === 'error' && acc.nextRecoveryAt && <small>Rà soát lại lúc {new Date(acc.nextRecoveryAt).toLocaleTimeString('vi-VN')}</small>}
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>• đang chạy {acc.activeJobCount || 0}{!!acc.awaitingReconcileCount && ` • đối soát ${acc.awaitingReconcileCount}`}</span>
                  <label>Mỗi tài khoản tối đa <input key={String(acc.maxConcurrent)} className="input" type="text"
                    inputMode="numeric" style={{ width: 120 }} aria-label={'Số việc tối đa của ' + acc.name}
                    defaultValue={acc.maxConcurrent ?? ''} placeholder="Không giới hạn" onBlur={(event) => void saveLimit(acc.id, event.target.value)} /></label>
                </div>

                <div className="row" style={{ gap: 6 }}>
                  <label className="row" style={{ fontSize: 11.5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={acc.enabled}
                      onChange={async (e) => {
                        const res = await api?.museAccounts?.update?.(acc.id, { enabled: e.target.checked });
                        if (res?.state) applyState(res.state);
                      }}
                    />
                    <span>Nhận việc</span>
                  </label>
                  <button className="btn" style={{ padding: '4px 8px', fontSize: 11.5 }} disabled={!acc.enabled || !!checkingId} onClick={() => void handleCheck(acc)}>
                    <RefreshCw size={12} /> {checkingId === acc.id ? 'Đang kiểm tra...' : 'Kiểm tra'}
                  </button>
                  {acc.status !== 'quota' && <button className="btn" onClick={async () => {
                    const result = await api.museAccounts.update(acc.id, { status: 'quota', lastError: 'Người dùng báo tài khoản hết lượt.' });
                    if (result.state) applyState(result.state);
                  }}>Báo hết lượt</button>}
                  {acc.status === 'quota' && <button className="btn" disabled={!acc.enabled || !!checkingId}
                    onClick={() => void handleCheck(acc, true)}>Đã có lượt, nhận lại việc</button>}
                  <button className="btn btn-primary" style={{ padding: '4px 8px', fontSize: 11.5 }} onClick={() => handleOpenSession(acc)}>
                    <Eye size={12} /> Mở phiên
                  </button>
                  {accounts.length > 1 && (
                    confirmRemoveId === acc.id ? (
                      <div className="row" style={{ gap: 4 }}>
                        <button
                          className="btn btn-danger"
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          onClick={async () => {
                            const res = await api?.museAccounts?.remove?.(acc.id);
                            if (res?.state) applyState(res.state);
                            if (!res?.ok && res?.error) addLog(res.error, 'warning');
                          setConfirmRemoveId('');
                          }}
                        >
                          Xác nhận gỡ
                        </button>
                        <button className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => setConfirmRemoveId('')}>Hủy</button>
                      </div>
                    ) : (
                      <button className="btn btn-danger" style={{ padding: '4px 7px' }} title="Gỡ hồ sơ" onClick={() => setConfirmRemoveId(acc.id)}>
                        <Trash2 size={12} />
                      </button>
                    )
                  )}
                </div>
              </div>

              {acc.lastError && (
                <div style={{ fontSize: 11, color: '#fca5a5', marginBottom: 4 }}>⚠ {acc.lastError}</div>
              )}

              <div className="row" style={{ gap: 6 }}>
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>Partition: <code>{acc.partition}</code></span>
                <input
                  className="input"
                  style={{ flex: 1, padding: '4px 8px', fontSize: 11.5 }}
                  placeholder="Proxy riêng (host:port hoặc user:pass@host:port) — để trống nếu dùng chung"
                  value={proxyInputs[acc.id] || ''}
                  onChange={(e) => setProxyInputs((p) => ({ ...p, [acc.id]: e.target.value }))}
                />
                <button className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => handleSaveProxy(acc)}>
                  Lưu Proxy
                </button>
                <button
                  className="btn"
                  style={{ padding: '4px 8px', fontSize: 11 }}
                  disabled={checkingProxyId === acc.id}
                  onClick={() => void handleCheckProxy(acc)}
                >
                  {checkingProxyId === acc.id ? 'Đang đo...' : 'Kiểm tra Proxy'}
                </button>
              </div>
              {proxyCheckResults[acc.id] && (
                <div style={{ fontSize: 11, marginTop: 4, color: proxyCheckResults[acc.id].ok ? '#4ade80' : '#fca5a5' }}>
                  {proxyCheckResults[acc.id].text}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
