import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, Plus, RefreshCw, Eye, Trash2, Shield, Wifi, CheckCircle2, AlertCircle, Maximize2, Minimize2, Move } from 'lucide-react';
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
  const [statusFilter, setStatusFilter] = useState<'all' | 'ready' | 'issue'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkChecking, setBulkChecking] = useState(false);
  const [checkSummary, setCheckSummary] = useState<{ total: number; alive: number; error: number; quota: number } | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const customRectRef = useRef<{ left: number; top: number; width: number; height?: number } | null>(null);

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
      const gap = 8;
      if (isMaximized) {
        element.style.left = '12px';
        element.style.top = '12px';
        element.style.bottom = 'auto';
        element.style.width = `${Math.max(520, window.innerWidth - 24)}px`;
        element.style.height = `${Math.max(320, window.innerHeight - 24)}px`;
        element.style.maxHeight = `${Math.max(320, window.innerHeight - 24)}px`;
        return;
      }
      if (customRectRef.current) {
        const cur = customRectRef.current;
        const w = Math.min(cur.width, window.innerWidth - gap * 2);
        const left = Math.max(gap, Math.min(cur.left, window.innerWidth - w - gap));
        const top = Math.max(gap, Math.min(cur.top, window.innerHeight - 120));
        element.style.left = `${left}px`;
        element.style.top = `${top}px`;
        element.style.bottom = 'auto';
        element.style.width = `${w}px`;
        element.style.height = cur.height ? `${Math.min(cur.height, window.innerHeight - top - gap)}px` : 'auto';
        element.style.maxHeight = `${Math.max(260, window.innerHeight - top - gap)}px`;
        return;
      }
      const anchor = museAccountAnchor.getBoundingClientRect();
      const width = Math.min(1040, window.innerWidth - gap * 2);
      const top = anchor.bottom + gap;
      const availableBelow = window.innerHeight - top - gap;
      const availableAbove = anchor.top - gap * 2;
      const openAbove = availableBelow < 280 && availableAbove > availableBelow;
      element.style.width = `${width}px`;
      element.style.height = 'auto';
      element.style.left = `${Math.max(gap, Math.min(anchor.right - width, window.innerWidth - width - gap))}px`;
      element.style.top = openAbove ? 'auto' : `${top}px`;
      element.style.bottom = openAbove ? `${window.innerHeight - anchor.top + gap}px` : 'auto';
      element.style.maxHeight = `${Math.max(240, openAbove ? availableAbove : availableBelow)}px`;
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
    document.addEventListener('pointerdown', dismissOnOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      window.removeEventListener('resize', position);
      document.removeEventListener('pointerdown', dismissOnOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [museAccountAnchor, setMuseAccountAnchor, isMaximized]);

  if (!showMuseAccountDrawer) return null;

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (isMaximized || event.button !== 0) return;
    if ((event.target as Element)?.closest('button, input, textarea, select, label, a')) return;
    const element = panel.current;
    if (!element) return;
    event.preventDefault();
    const rect = element.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const origLeft = rect.left;
    const origTop = rect.top;
    const width = rect.width;
    const height = customRectRef.current?.height;

    const onMove = (ev: PointerEvent) => {
      const gap = 8;
      const nextLeft = Math.max(gap, Math.min(origLeft + (ev.clientX - startX), window.innerWidth - width - gap));
      const nextTop = Math.max(gap, Math.min(origTop + (ev.clientY - startY), window.innerHeight - 100));
      customRectRef.current = { left: nextLeft, top: nextTop, width, height };
      element.style.left = `${nextLeft}px`;
      element.style.top = `${nextTop}px`;
      element.style.bottom = 'auto';
      element.style.maxHeight = `${Math.max(260, window.innerHeight - nextTop - gap)}px`;
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (isMaximized || event.button !== 0) return;
    const element = panel.current;
    if (!element) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = element.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const origW = rect.width;
    const origH = rect.height;

    const onMove = (ev: PointerEvent) => {
      const gap = 8;
      const nextW = Math.max(520, Math.min(origW + (ev.clientX - startX), window.innerWidth - rect.left - gap));
      const nextH = Math.max(300, Math.min(origH + (ev.clientY - startY), window.innerHeight - rect.top - gap));
      customRectRef.current = { left: rect.left, top: rect.top, width: nextW, height: nextH };
      element.style.left = `${rect.left}px`;
      element.style.top = `${rect.top}px`;
      element.style.bottom = 'auto';
      element.style.width = `${nextW}px`;
      element.style.height = `${nextH}px`;
      element.style.maxHeight = `${nextH}px`;
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const readyCount = accounts.filter((a) => a.enabled && (a.status === 'ready' || a.status === 'busy')).length;
  const issueCount = accounts.filter((a) => ['error', 'quota', 'need_login'].includes(a.status)).length;
  const filtered = accounts.filter((a) => {
    if (statusFilter === 'ready' && !(a.enabled && (a.status === 'ready' || a.status === 'busy'))) return false;
    if (statusFilter === 'issue' && !['error', 'quota', 'need_login'].includes(a.status)) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return a.name.toLowerCase().includes(q)
      || a.partition.toLowerCase().includes(q)
      || (proxyInputs[a.id] || '').toLowerCase().includes(q);
  });

  const selectedSet = new Set(selectedIds);
  const allFilteredSelected = filtered.length > 0 && filtered.every((a) => selectedSet.has(a.id));
  const toggleSelect = (id: string) => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  };
  const toggleSelectAll = () => {
    setConfirmBulkDelete(false);
    if (allFilteredSelected) {
      const filteredSet = new Set(filtered.map((a) => a.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const a of filtered) next.add(a.id);
      setSelectedIds([...next]);
    }
  };
  const selectIssueAccounts = () => {
    setConfirmBulkDelete(false);
    setSelectedIds(accounts.filter((a) => ['error', 'quota', 'need_login'].includes(a.status)).map((a) => a.id));
  };

  const handleBulkCheck = async (targetAccounts: MuseAccountItem[]) => {
    if (!targetAccounts.length || bulkChecking) return;
    setBulkChecking(true);
    let alive = 0;
    let error = 0;
    let quota = 0;
    try {
      for (const acc of targetAccounts) {
        setCheckingId(acc.id);
        try {
          const res = await api.museAccounts.check(acc.id, false);
          if (res?.status === 'ready' || res?.status === 'busy' || res?.ok) alive += 1;
          else if (res?.status === 'quota') quota += 1;
          else error += 1;
        } catch {
          error += 1;
        }
      }
      const st = await api?.museAccounts?.getState?.();
      applyState(st);
      setCheckSummary({ total: targetAccounts.length, alive, error, quota });
      addLog(`Đã kiểm tra ${targetAccounts.length} TK: ${alive} Sống • ${error} Lỗi/Chưa đăng nhập • ${quota} Hết lượt`);
    } finally {
      setCheckingId('');
      setBulkChecking(false);
    }
  };

  const handleBulkDelete = async () => {
    if (!selectedIds.length) return;
    const maxRemovable = Math.max(0, accounts.length - 1);
    const toDelete = selectedIds.slice(0, maxRemovable);
    if (!toDelete.length) {
      addLog('Phải giữ lại ít nhất 1 tài khoản Muse.', 'warning');
      setConfirmBulkDelete(false);
      return;
    }
    let latestState: any = null;
    for (const id of toDelete) {
      const res = await api?.museAccounts?.remove?.(id);
      if (res?.state) latestState = res.state;
    }
    if (latestState) applyState(latestState);
    setSelectedIds((prev) => prev.filter((id) => !toDelete.includes(id)));
    setConfirmBulkDelete(false);
    addLog(`Đã gỡ ${toDelete.length} tài khoản Muse đã chọn.`);
  };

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
      {/* Header Bar (Kéo để di chuyển) */}
      <div
        className="row"
        onPointerDown={startDrag}
        style={{
          justifyContent: 'space-between',
          marginBottom: 10,
          flexWrap: 'wrap',
          gap: 8,
          cursor: isMaximized ? 'default' : 'grab',
          userSelect: 'none'
        }}
        title={isMaximized ? undefined : 'Kéo thanh tiêu đề để di chuyển khung'}
      >
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {!isMaximized && <Move size={13} color="var(--muted)" />}
          <div id="muse-account-title" style={{ fontSize: 15, fontWeight: 800, color: '#fda4af' }}>
            Quản lý Tài khoản &amp; Proxy
          </div>
          <span className="badge badge-green">TK rảnh: {readyCount}/{accounts.length}</span>
          <span className="badge">Đang chạy {activeRunning}/{globalConc ?? '∞'}</span>
          {queuedCount > 0 && <span className="badge badge-amber">Chờ {queuedCount}</span>}
          {awaitingReconcileCount > 0 && <span className="badge badge-amber">Đối soát {awaitingReconcileCount}</span>}
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button
            className="btn"
            style={{ fontSize: 11.5 }}
            onClick={() => void api?.museAccounts?.getState?.().then(applyState)}
            title="Làm mới trạng thái"
          >
            <RefreshCw size={12} /> Làm mới
          </button>
          <button
            className={`btn ${showProxyPool ? 'btn-primary' : ''}`}
            style={{ fontSize: 11.5 }}
            onClick={() => setShowProxyPool((v) => !v)}
          >
            <Wifi size={12} /> Mạng &amp; Proxy Pool
          </button>
          <button
            className={`btn ${showBatchImport ? 'btn-primary' : ''}`}
            style={{ fontSize: 11.5 }}
            onClick={() => setShowBatchImport((v) => !v)}
          >
            Nhập hàng loạt
          </button>
          <button className="btn" style={{ fontSize: 11.5 }} onClick={() => { setMuseAccountAnchor(null); setActiveTab('proxy'); }}>
            Proxy &amp; Key nâng cao
          </button>
          <button
            className="btn"
            style={{ padding: 5 }}
            aria-label={isMaximized ? 'Thu gọn khung' : 'Phóng to toàn màn hình'}
            title={isMaximized ? 'Thu gọn khung' : 'Phóng to toàn màn hình'}
            onClick={() => setIsMaximized((v) => !v)}
          >
            {isMaximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button ref={closeButton} className="btn" style={{ padding: 5 }} aria-label="Đóng bảng tài khoản Muse"
            onClick={() => { setMuseAccountAnchor(null); museAccountAnchor?.focus(); }}>
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Filter Tabs + Quick Add Row */}
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
        <div className="row" style={{ gap: 4 }}>
          <button
            className={`btn ${statusFilter === 'all' ? 'btn-primary' : ''}`}
            style={{ fontSize: 11.5, padding: '4px 10px' }}
            onClick={() => setStatusFilter('all')}
          >
            Tất cả ({accounts.length})
          </button>
          <button
            className={`btn ${statusFilter === 'ready' ? 'btn-primary' : ''}`}
            style={{ fontSize: 11.5, padding: '4px 10px' }}
            onClick={() => setStatusFilter('ready')}
          >
            Sẵn sàng ({readyCount})
          </button>
          <button
            className={`btn ${statusFilter === 'issue' ? 'btn-primary' : ''}`}
            style={{ fontSize: 11.5, padding: '4px 10px' }}
            onClick={() => setStatusFilter('issue')}
          >
            Cần xử lý ({issueCount})
          </button>
        </div>
        <div className="row" style={{ gap: 6, flex: 1, maxWidth: 420 }}>
          <input
            className="input"
            style={{ flex: 1, fontSize: 12, padding: '5px 8px' }}
            placeholder="Tên tài khoản mới (VD: TK 3 - TikTok)"
            value={newAccName}
            onChange={(e) => setNewAccName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void handleAdd(); }}
          />
          <button className="btn btn-ruby" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }} onClick={handleAdd}>
            <Plus size={13} /> Thêm tài khoản
          </button>
        </div>
      </div>

      {/* Collapsible Batch Import / Proxy Pool */}
      {showBatchImport && (
        <div className="card" style={{ padding: 10, marginBottom: 8, background: 'var(--bg)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 4 }}>
            Dán danh sách tên tài khoản (mỗi dòng 1 tài khoản, tự bỏ số thứ tự đầu dòng):
          </div>
          <textarea
            className="textarea"
            style={{ minHeight: 64, fontSize: 12, marginBottom: 6 }}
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
        <div className="card" style={{ padding: 10, marginBottom: 8, background: 'var(--bg)' }}>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 4 }}>
            Kho Proxy xoay vòng (mỗi dòng 1 proxy: host:port, host:port:user:pass hoặc user:pass@host:port):
          </div>
          <textarea
            className="textarea"
            style={{ minHeight: 64, fontSize: 12, marginBottom: 6 }}
            placeholder={"103.1.2.3:8080:user:pass\nsocks5://user:pass@103.1.2.4:1080"}
            value={proxyPoolText}
            onChange={(e) => setProxyPoolText(e.target.value)}
          />
          <button className="btn btn-primary" style={{ fontSize: 11.5 }} onClick={() => void handleAssignProxyPool()}>
            Lưu &amp; Chia đều cho {accounts.length} tài khoản
          </button>
        </div>
      )}

      {/* Concurrency & Anti-Spam Settings Strip */}
      <div className="card" style={{ padding: 10, marginBottom: 8 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 6 }}>
          <div>
            <label className="label" style={{ fontSize: 10.5 }}>Tổng việc chạy cùng lúc</label>
            <input key={String(globalConc)} className="input" type="text" inputMode="numeric" aria-label="Tổng việc chạy cùng lúc"
              defaultValue={globalConc ?? ''} placeholder="Không giới hạn" onBlur={(event) => void saveLimit(null, event.target.value)} />
          </div>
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
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
          <label className="row" style={{ fontSize: 11.5, cursor: 'pointer', gap: 6 }}>
            <input
              type="checkbox"
              checked={antiSpam.autoRotate}
              onChange={(e) => void saveAntiSpam({ autoRotate: e.target.checked })}
            />
            <Shield size={12} color="#fbbf24" />
            <span>Tự động xoay vòng tài khoản (Round-Robin — ưu tiên tài khoản nghỉ lâu nhất)</span>
          </label>
          <button className="btn" style={{ fontSize: 11 }} disabled={!!checkingId || bulkChecking} onClick={() => void recheckPaused()}>
            Rà soát tài khoản tạm dừng
          </button>
        </div>
      </div>

      {/* Search & Bulk Action Toolbar */}
      <div className="card" style={{ padding: 8, marginBottom: 8 }}>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
          <div className="row" style={{ gap: 6, flex: 1, minWidth: 240 }}>
            <input
              className="input"
              style={{ flex: 1, fontSize: 12, padding: '5px 8px' }}
              placeholder="Tìm tên tài khoản, partition, proxy..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button className="btn" style={{ fontSize: 11 }} onClick={toggleSelectAll}>
              {allFilteredSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
            </button>
            <button className="btn" style={{ fontSize: 11, color: issueCount ? '#fca5a5' : undefined }} onClick={selectIssueAccounts}>
              <AlertCircle size={12} /> Chọn TK lỗi ({issueCount})
            </button>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button
              className="btn btn-primary"
              style={{ fontSize: 11 }}
              disabled={bulkChecking || (!selectedIds.length && !filtered.length)}
              onClick={() => void handleBulkCheck(selectedIds.length ? accounts.filter((a) => selectedSet.has(a.id)) : filtered)}
            >
              <CheckCircle2 size={12} /> {bulkChecking ? 'Đang kiểm tra...' : `Kiểm tra tình trạng (${selectedIds.length || filtered.length})`}
            </button>
            {selectedIds.length > 0 && accounts.length > 1 && (
              confirmBulkDelete ? (
                <div className="row" style={{ gap: 4 }}>
                  <button className="btn btn-danger" style={{ fontSize: 11 }} onClick={() => void handleBulkDelete()}>
                    Xác nhận xóa ({Math.min(selectedIds.length, accounts.length - 1)})
                  </button>
                  <button className="btn" style={{ fontSize: 11 }} onClick={() => setConfirmBulkDelete(false)}>Hủy</button>
                </div>
              ) : (
                <button className="btn btn-danger" style={{ fontSize: 11 }} onClick={() => setConfirmBulkDelete(true)}>
                  <Trash2 size={12} /> Xóa đã chọn ({selectedIds.length})
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* Bulk Check Summary Banner */}
      {checkSummary && (
        <div
          className="row"
          style={{
            justifyContent: 'space-between',
            padding: '7px 10px',
            marginBottom: 8,
            borderRadius: 8,
            border: '1px solid #166534',
            background: 'rgba(22, 101, 52, 0.22)',
            fontSize: 12
          }}
        >
          <span style={{ color: '#86efac' }}>
            ✓ Đã kiểm tra {checkSummary.total} TK: <strong>{checkSummary.alive} Sống</strong> •{' '}
            <strong>{checkSummary.error} Cần đăng nhập/Lỗi</strong> • <strong>{checkSummary.quota} Hết lượt</strong>
          </span>
          <button className="btn" style={{ fontSize: 11, padding: '2px 8px' }} onClick={() => setCheckSummary(null)}>
            Ẩn báo cáo
          </button>
        </div>
      )}

      {/* Structured Account Table */}
      <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--muted)', fontSize: 11 }}>
              <th style={{ padding: '8px 8px', width: 30 }}>
                <input type="checkbox" checked={allFilteredSelected} onChange={toggleSelectAll} aria-label="Chọn tất cả tài khoản" />
              </th>
              <th style={{ padding: '8px 6px' }}>Tài khoản</th>
              <th style={{ padding: '8px 6px' }}>Mạng / Proxy</th>
              <th style={{ padding: '8px 6px' }}>Luồng &amp; Giới hạn</th>
              <th style={{ padding: '8px 6px' }}>Trạng thái</th>
              <th style={{ padding: '8px 8px', textAlign: 'right' }}>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((acc, i) => {
              const badge = STATUS_BADGE[acc.activeJobId ? 'busy' : acc.status] || STATUS_BADGE.unchecked;
              const isSelected = selectedSet.has(acc.id);
              const proxyVal = proxyInputs[acc.id] || '';
              return (
                <tr key={acc.id} style={{ borderBottom: '1px solid var(--border)', background: isSelected ? 'rgba(255,255,255,0.03)' : undefined }}>
                  <td style={{ padding: '8px 8px', verticalAlign: 'top' }}>
                    <input type="checkbox" checked={isSelected} onChange={() => toggleSelect(acc.id)} aria-label={`Chọn ${acc.name}`} />
                  </td>
                  <td style={{ padding: '8px 6px', verticalAlign: 'top', minWidth: 165 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>#{i + 1}</span>
                      {editingId === acc.id ? (
                        <div className="row" style={{ gap: 4 }}>
                          <input className="input" style={{ width: 140, padding: '3px 6px', fontSize: 12 }} value={editingName} onChange={(e) => setEditingName(e.target.value)} />
                          <button
                            className="btn btn-success"
                            style={{ padding: '3px 7px', fontSize: 11 }}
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
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2 }}>
                      <code>{acc.partition}</code>
                    </div>
                    {acc.lastError && (
                      <div style={{ fontSize: 10.5, color: '#fca5a5', marginTop: 2 }}>⚠ {acc.lastError}</div>
                    )}
                  </td>
                  <td style={{ padding: '8px 6px', verticalAlign: 'top', minWidth: 210 }}>
                    <div className="row" style={{ gap: 4 }}>
                      <input
                        className="input"
                        style={{ flex: 1, padding: '3px 6px', fontSize: 11, minWidth: 110 }}
                        placeholder="Mạng nhà (để trống)"
                        value={proxyVal}
                        onChange={(e) => setProxyInputs((p) => ({ ...p, [acc.id]: e.target.value }))}
                      />
                      <button className="btn" style={{ padding: '3px 7px', fontSize: 10.5 }} onClick={() => handleSaveProxy(acc)}>
                        Lưu
                      </button>
                      <button
                        className="btn"
                        style={{ padding: '3px 7px', fontSize: 10.5 }}
                        disabled={checkingProxyId === acc.id}
                        onClick={() => void handleCheckProxy(acc)}
                      >
                        {checkingProxyId === acc.id ? 'Đo...' : 'Test'}
                      </button>
                    </div>
                    {proxyCheckResults[acc.id] && (
                      <div style={{ fontSize: 10.5, marginTop: 3, color: proxyCheckResults[acc.id].ok ? '#4ade80' : '#fca5a5' }}>
                        {proxyCheckResults[acc.id].text}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '8px 6px', verticalAlign: 'top', minWidth: 120 }}>
                    <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 3 }}>
                      Đang chạy: <strong>{acc.activeJobCount || 0}</strong>{!!acc.awaitingReconcileCount && ` • đối soát ${acc.awaitingReconcileCount}`}
                    </div>
                    <label className="row" style={{ gap: 4, fontSize: 10.5, color: 'var(--muted)' }}>
                      <span>Tối đa:</span>
                      <input
                        key={String(acc.maxConcurrent)}
                        className="input"
                        type="text"
                        inputMode="numeric"
                        style={{ width: 64, padding: '2px 6px', fontSize: 11 }}
                        aria-label={'Số việc tối đa của ' + acc.name}
                        defaultValue={acc.maxConcurrent ?? ''}
                        placeholder="∞"
                        onBlur={(event) => void saveLimit(acc.id, event.target.value)}
                      />
                    </label>
                  </td>
                  <td style={{ padding: '8px 6px', verticalAlign: 'top', minWidth: 115 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                      <span className={`badge ${badge.cls}`}>{badge.label}</span>
                      {acc.cooldownUntil && acc.cooldownUntil > nowTick && (
                        <span className="badge badge-amber">
                          Đang nghỉ ({Math.max(1, Math.ceil((acc.cooldownUntil - nowTick) / 1000))}s)
                        </span>
                      )}
                      {acc.status === 'error' && acc.nextRecoveryAt && (
                        <small style={{ fontSize: 10 }}>Rà soát {new Date(acc.nextRecoveryAt).toLocaleTimeString('vi-VN')}</small>
                      )}
                    </div>
                  </td>
                  <td style={{ padding: '8px 8px', verticalAlign: 'top', textAlign: 'right' }}>
                    <div className="row" style={{ gap: 4, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      <label className="row" style={{ fontSize: 11, cursor: 'pointer', gap: 3, marginRight: 2 }} title="Tự động nhận việc">
                        <input
                          type="checkbox"
                          checked={acc.enabled}
                          onChange={async (e) => {
                            const res = await api?.museAccounts?.update?.(acc.id, { enabled: e.target.checked });
                            if (res?.state) applyState(res.state);
                          }}
                        />
                        <span>Auto</span>
                      </label>
                      <button className="btn" style={{ padding: '3px 7px', fontSize: 11 }} disabled={!acc.enabled || !!checkingId || bulkChecking} onClick={() => void handleCheck(acc)}>
                        <RefreshCw size={11} /> {checkingId === acc.id ? 'Đang kiểm tra...' : 'Kiểm tra'}
                      </button>
                      {acc.status !== 'quota' && (
                        <button className="btn" style={{ padding: '3px 7px', fontSize: 11 }} onClick={async () => {
                          const result = await api.museAccounts.update(acc.id, { status: 'quota', lastError: 'Người dùng báo tài khoản hết lượt.' });
                          if (result.state) applyState(result.state);
                        }}>Báo hết lượt</button>
                      )}
                      {acc.status === 'quota' && (
                        <button className="btn" style={{ padding: '3px 7px', fontSize: 11 }} disabled={!acc.enabled || !!checkingId || bulkChecking}
                          onClick={() => void handleCheck(acc, true)}>Nhận lại việc</button>
                      )}
                      <button className="btn btn-primary" style={{ padding: '3px 7px', fontSize: 11 }} onClick={() => handleOpenSession(acc)}>
                        <Eye size={11} /> Mở phiên
                      </button>
                      {accounts.length > 1 && (
                        confirmRemoveId === acc.id ? (
                          <div className="row" style={{ gap: 3 }}>
                            <button
                              className="btn btn-danger"
                              style={{ padding: '3px 7px', fontSize: 10.5 }}
                              onClick={async () => {
                                const res = await api?.museAccounts?.remove?.(acc.id);
                                if (res?.state) applyState(res.state);
                                if (!res?.ok && res?.error) addLog(res.error, 'warning');
                                setConfirmRemoveId('');
                              }}
                            >
                              Xác nhận gỡ
                            </button>
                            <button className="btn" style={{ padding: '3px 7px', fontSize: 10.5 }} onClick={() => setConfirmRemoveId('')}>Hủy</button>
                          </div>
                        ) : (
                          <button className="btn btn-danger" style={{ padding: '3px 6px' }} title="Gỡ hồ sơ" onClick={() => setConfirmRemoveId(acc.id)}>
                            <Trash2 size={11} />
                          </button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} style={{ padding: 16, textAlign: 'center', color: 'var(--muted)' }}>
                  Không có tài khoản nào khớp bộ lọc hiện tại.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Bottom-right resize grip */}
      {!isMaximized && (
        <div
          onPointerDown={startResize}
          title="Kéo góc để thay đổi kích thước khung"
          style={{
            position: 'sticky',
            bottom: -12,
            marginLeft: 'auto',
            width: 18,
            height: 18,
            cursor: 'nwse-resize',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'flex-end',
            color: 'var(--muted)',
            fontSize: 12,
            userSelect: 'none'
          }}
        >
          ◢
        </div>
      )}
    </section>
  );
}
