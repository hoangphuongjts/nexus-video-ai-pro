import React, { useEffect, useState } from 'react';
import { FolderOpen, ShieldCheck, Save, Gauge, KeyRound, Volume2, RefreshCw } from 'lucide-react';
import { useApp } from '../../core/AppContext';
import { CIT_DEFAULT_ENDPOINT, CIT_WRONG_ENDPOINT, VIENEU_DEFAULT_ENDPOINT } from '../../../shared/voiceNameMap';

const PROXY_SCOPES = ['global', 'shop', 'lane-1', 'lane-2'];

export default function ProxySettingsTab() {
  const { outputFolder, setOutputFolder, addLog } = useApp();
  const api = (window as any).api;

  const [scope, setScope] = useState('global');
  const [proxy, setProxy] = useState({ mode: 'direct', host: '', port: '', username: '', password: '' });
  const [checkResult, setCheckResult] = useState<any>(null);
  const [perf, setPerf] = useState({ maxLanes: 2, videoResolution: '1080x1920', fps: 30, disableHardwareAcceleration: false });
  const [saveCapturedSceneClips, setSaveCapturedSceneClips] = useState(false);
  const [savingClipSetting, setSavingClipSetting] = useState(false);
  const [licenseStatus, setLicenseStatus] = useState<any>(null);
  const [licenseKeyInput, setLicenseKeyInput] = useState('');

  const [elevenlabsKeyInput, setElevenlabsKeyInput] = useState('');
  const [elevenlabsMasked, setElevenlabsMasked] = useState('');
  const [citKeyInput, setCitKeyInput] = useState('');
  const [citKeyMasked, setCitKeyMasked] = useState('');
  const [citEndpoint, setCitEndpoint] = useState(CIT_DEFAULT_ENDPOINT);
  const [vieneuEndpoint, setVieneuEndpoint] = useState(VIENEU_DEFAULT_ENDPOINT);
  const [ttsStatus, setTtsStatus] = useState<Record<string, { configured: boolean; ready?: boolean; detail: string }>>({});
  const [voiceServers, setVoiceServers] = useState<Array<{ id: string; label: string; running: boolean; detail: string }>>([]);
  const [ttsChecking, setTtsChecking] = useState(false);
  const [ttsNotice, setTtsNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const refreshTtsConfig = async () => {
    setTtsChecking(true);
    try {
      const [elMask, citMask, savedCitEp, savedViEp, st, srvs] = await Promise.all([
        api?.secret?.getMasked?.('tts.elevenlabs.apiKey').catch(() => ''),
        api?.secret?.getMasked?.('tts.cit.apiKey').catch(() => ''),
        api?.store?.get?.('tts.cit.endpoint').catch(() => ''),
        api?.store?.get?.('tts.vieneu.endpoint').catch(() => ''),
        api?.ttsStatus?.().catch(() => null),
        api?.voiceServers?.check?.().catch(() => null)
      ]);
      setElevenlabsMasked(typeof elMask === 'string' ? elMask : '');
      setCitKeyMasked(typeof citMask === 'string' ? citMask : '');
      const cleanCitEp = typeof savedCitEp === 'string' && savedCitEp && savedCitEp !== CIT_WRONG_ENDPOINT
        ? savedCitEp : CIT_DEFAULT_ENDPOINT;
      setCitEndpoint(cleanCitEp);
      setVieneuEndpoint(typeof savedViEp === 'string' && savedViEp ? savedViEp : VIENEU_DEFAULT_ENDPOINT);
      if (st) setTtsStatus(st);
      if (Array.isArray(srvs)) setVoiceServers(srvs);
    } finally {
      setTtsChecking(false);
    }
  };

  useEffect(() => {
    api?.proxyGet(scope).then((cfg: any) => cfg && setProxy(cfg));
  }, [scope]);

  useEffect(() => {
    api?.perfGet().then((cfg: any) => cfg && setPerf(cfg));
    api?.store?.get('saveCapturedSceneClips').then((value: unknown) => setSaveCapturedSceneClips(value === true));
    api?.license?.status().then((st: any) => st && setLicenseStatus(st));
    void refreshTtsConfig();
  }, []);

  const handleActivateLicense = async () => {
    const res = await api.license.activate(licenseKeyInput);
    if (res?.ok) {
      setLicenseStatus(res.status);
      setLicenseKeyInput('');
      addLog(`Kích hoạt License thành công (${res.status.tier.toUpperCase()})`);
    } else {
      addLog(`Kích hoạt License thất bại: ${res?.error}`, 'error');
    }
  };

  const handleDeactivateLicense = async () => {
    const res = await api.license.deactivate();
    if (res?.ok) {
      setLicenseStatus(res.status);
      addLog('Đã hủy kích hoạt License.', 'warning');
    }
  };

  const handleSaveProxy = async () => {
    const partition = scope === 'shop' ? 'persist:shop' : scope.startsWith('lane-') ? `persist:muse-${scope}` : undefined;
    await api.proxySet(scope, proxy, partition);
    addLog(`Đã lưu cấu hình proxy cho [${scope}]`);
  };

  const handleCheckProxy = async () => {
    setCheckResult({ loading: true });
    const res = await api.proxyCheck(proxy);
    setCheckResult(res);
    addLog(res.ok ? `Proxy OK: IP ${res.ip} (${res.latencyMs}ms)` : `Proxy lỗi: ${res.error}`, res.ok ? 'info' : 'error');
  };

  const handlePickFolder = async () => {
    const picked = await api.pickFolder(outputFolder);
    if (picked) {
      setOutputFolder(picked);
      await api.store.set('outputFolder', picked);
      addLog(`Đổi thư mục xuất video: ${picked}`);
    }
  };

  const handleSaveTtsSettings = async () => {
    const nextCitEp = citEndpoint.trim() || CIT_DEFAULT_ENDPOINT;
    const nextViEp = vieneuEndpoint.trim() || VIENEU_DEFAULT_ENDPOINT;
    if (!/^https?:\/\//i.test(nextCitEp) || !/^https?:\/\//i.test(nextViEp)) {
      setTtsNotice({ ok: false, text: 'Endpoint CIT và VieNeu phải bắt đầu bằng http:// hoặc https://.' });
      return;
    }
    try {
      await api?.store?.set?.('tts.cit.endpoint', nextCitEp);
      await api?.store?.set?.('tts.vieneu.endpoint', nextViEp);
      if (elevenlabsKeyInput.trim()) {
        const res = await api?.secret?.set?.('tts.elevenlabs.apiKey', elevenlabsKeyInput.trim());
        if (!res?.ok) {
          setTtsNotice({ ok: false, text: res?.error || 'Không lưu được ElevenLabs API key.' });
          return;
        }
        setElevenlabsKeyInput('');
      }
      if (citKeyInput.trim()) {
        const res = await api?.secret?.set?.('tts.cit.apiKey', citKeyInput.trim());
        if (!res?.ok) {
          setTtsNotice({ ok: false, text: res?.error || 'Không lưu được CIT API key.' });
          return;
        }
        setCitKeyInput('');
      }
      setTtsNotice({ ok: true, text: 'Đã lưu cấu hình giọng nói (TTS) an toàn.' });
      addLog('Đã lưu cấu hình TTS (endpoint và khóa bảo mật).');
      await refreshTtsConfig();
    } catch (err: any) {
      setTtsNotice({ ok: false, text: err?.message || 'Lỗi lưu cấu hình TTS.' });
    }
  };

  const handleClearSecretKey = async (secretKey: 'tts.elevenlabs.apiKey' | 'tts.cit.apiKey', label: string) => {
    const res = await api?.secret?.set?.(secretKey, '');
    if (res?.ok) {
      setTtsNotice({ ok: true, text: `Đã xóa ${label}.` });
      addLog(`Đã xóa ${label}.`, 'warning');
      await refreshTtsConfig();
    } else {
      setTtsNotice({ ok: false, text: res?.error || `Không xóa được ${label}.` });
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Proxy, License & Cấu hình</h1>
          <div className="page-sub">Kích hoạt bản quyền Ed25519, cấu hình proxy từng luồng và thư mục lưu video</div>
        </div>
      </div>

      <div className="card">
        <div className="card-title"><KeyRound size={16} /> Bản quyền & License Key (Ed25519 — NVP1)</div>
        {licenseStatus && (
          <div className="row" style={{ marginBottom: 10 }}>
            <span className={`badge ${licenseStatus.activated ? 'badge-green' : 'badge-amber'}`}>
              {licenseStatus.activated ? `ĐÃ KÍCH HOẠT: ${licenseStatus.tier.toUpperCase()}` : 'CHƯA KÍCH HOẠT (FREE)'}
            </span>
            <span className="badge">Machine ID: {licenseStatus.machineId}</span>
            <span className="badge">Giới hạn: {licenseStatus.maxLanes} luồng</span>
            {licenseStatus.expiresAt && <span className="badge">Hết hạn: {licenseStatus.expiresAt.slice(0, 10)}</span>}
          </div>
        )}
        <div className="row">
          <input className="input" style={{ flex: 1 }} placeholder="Dán License Key (NVP1.<payload>.<signature>)" value={licenseKeyInput} onChange={(e) => setLicenseKeyInput(e.target.value)} />
          <button className="btn btn-primary" onClick={handleActivateLicense}>Kích hoạt Key</button>
          {licenseStatus?.activated && <button className="btn btn-danger" onClick={handleDeactivateLicense}>Gỡ Key</button>}
        </div>
      </div>

      <div className="card">
        <div className="card-title"><ShieldCheck size={16} /> Cấu hình Proxy</div>
        <div className="grid-3" style={{ marginBottom: 12 }}>
          <div>
            <label className="label">Phạm vi áp dụng</label>
            <select className="select" value={scope} onChange={(e) => setScope(e.target.value)}>
              {PROXY_SCOPES.map((s) => <option key={s} value={s}>{s.toUpperCase()}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Giao thức</label>
            <select className="select" value={proxy.mode} onChange={(e) => setProxy((p) => ({ ...p, mode: e.target.value }))}>
              <option value="direct">Trực tiếp</option>
              <option value="http">HTTP / HTTPS</option>
              <option value="socks5">SOCKS5</option>
            </select>
          </div>
          <div>
            <label className="label">Host : Port</label>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input className="input" placeholder="127.0.0.1" value={proxy.host} onChange={(e) => setProxy((p) => ({ ...p, host: e.target.value }))} />
              <input className="input" style={{ width: 90 }} placeholder="8080" value={proxy.port} onChange={(e) => setProxy((p) => ({ ...p, port: e.target.value }))} />
            </div>
          </div>
        </div>
        <div className="row">
          <button className="btn btn-primary" onClick={handleSaveProxy}><Save size={14} /> Lưu Proxy</button>
          <button className="btn" onClick={handleCheckProxy}>Kiểm tra kết nối</button>
          {checkResult && !checkResult.loading && (
            <span className={`badge ${checkResult.ok ? 'badge-green' : 'badge-amber'}`}>
              {checkResult.ok ? `IP: ${checkResult.ip} (${checkResult.latencyMs}ms)` : `Lỗi: ${checkResult.error}`}
            </span>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-title"><FolderOpen size={16} /> Thư mục lưu video</div>
        <div className="row">
          <input className="input" style={{ flex: 1 }} value={outputFolder} readOnly />
          <button className="btn btn-primary" onClick={handlePickFolder}>Chọn thư mục</button>
          <button className="btn" onClick={() => api.openPath(outputFolder)}>Mở Explorer</button>
        </div>
        <label className="row" style={{ marginTop: 10 }}>
          <input type="checkbox" checked={saveCapturedSceneClips} disabled={savingClipSetting} onChange={async (event) => {
            const next = event.target.checked;
            setSavingClipSetting(true);
            try {
              if (!(await api.store.set('saveCapturedSceneClips', next))) throw new Error();
              setSaveCapturedSceneClips(next);
            } catch {
              addLog('Không lưu được tùy chọn sao lưu clip cảnh.', 'warning');
            } finally {
              setSavingClipSetting(false);
            }
          }} /> Lưu bản sao clip cảnh ngay khi Muse trả clip
        </label>
      </div>

      <div className="card">
        <div className="card-title"><Gauge size={16} /> Thông số xuất mặc định</div>
        <div className="grid-3" style={{ marginBottom: 12 }}>
          <div>
            <label className="label">Số luồng tối đa</label>
            <input type="number" min={1} max={8} className="input" value={perf.maxLanes} onChange={(e) => setPerf((p) => ({ ...p, maxLanes: Number(e.target.value) || 2 }))} />
          </div>
          <div>
            <label className="label">Độ phân giải mặc định</label>
            <select className="select" value={perf.videoResolution} onChange={(e) => setPerf((p) => ({ ...p, videoResolution: e.target.value }))}>
              <option value="1080x1920">1080x1920 (9:16 Dọc)</option>
              <option value="1920x1080">1920x1080 (16:9 Ngang YouTube)</option>
            </select>
          </div>
          <div>
            <label className="label">FPS</label>
            <select className="select" value={perf.fps} onChange={(e) => setPerf((p) => ({ ...p, fps: Number(e.target.value) }))}>
              <option value={30}>30 FPS</option>
              <option value={60}>60 FPS</option>
            </select>
          </div>
        </div>
        <label className="row" style={{ marginBottom: 12 }}>
          <input type="checkbox" checked={perf.disableHardwareAcceleration === true}
            onChange={(e) => setPerf((p) => ({ ...p, disableHardwareAcceleration: e.target.checked }))} />
          Tắt tăng tốc đồ họa sau khi mở lại ứng dụng
        </label>
        <button className="btn btn-primary" onClick={async () => {
          if (await api.perfSet(perf)) addLog('Đã lưu cấu hình hiệu năng.');
          else addLog('Không lưu được cấu hình hiệu năng.', 'warning');
        }}>
          <Save size={14} /> Lưu cấu hình
        </button>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <div className="card-title" style={{ margin: 0 }}><Volume2 size={16} /> Giọng đọc & TTS (ElevenLabs • CIT Voice Studio • VieNeu)</div>
          <button className="btn" disabled={ttsChecking} onClick={() => void refreshTtsConfig()}>
            <RefreshCw size={13} /> {ttsChecking ? 'Đang kiểm tra...' : 'Kiểm tra kết nối TTS'}
          </button>
        </div>

        {(Object.keys(ttsStatus).length > 0 || voiceServers.length > 0) && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            {Object.entries(ttsStatus).map(([id, st]) => {
              const ok = id === 'cit' ? Boolean(st.ready) : Boolean(st.configured);
              return (
                <span key={id} className={`badge ${ok ? 'badge-green' : 'badge-amber'}`} title={st.detail}>
                  {id.toUpperCase()}: {st.detail}
                </span>
              );
            })}
            {voiceServers.map((s) => (
              <span key={`srv-${s.id}`} className={`badge ${s.running ? 'badge-green' : 'badge-amber'}`} title={s.detail}>
                {s.label}: {s.running ? 'Đang chạy' : 'Chưa mở'}
              </span>
            ))}
          </div>
        )}

        <div className="grid-2" style={{ gap: 12, marginBottom: 10 }}>
          <div>
            <label className="label">
              ElevenLabs API Key {elevenlabsMasked ? <span className="badge badge-green">Đã lưu: {elevenlabsMasked}</span> : <span className="badge">Chưa cấu hình</span>}
            </label>
            <div className="row">
              <input
                type="password"
                className="input"
                style={{ flex: 1 }}
                placeholder="Dán ElevenLabs API key mới (lưu mã hóa safeStorage)..."
                value={elevenlabsKeyInput}
                onChange={(e) => setElevenlabsKeyInput(e.target.value)}
              />
              {elevenlabsMasked && (
                <button className="btn btn-danger" onClick={() => void handleClearSecretKey('tts.elevenlabs.apiKey', 'ElevenLabs API key')}>
                  Xóa key
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="label">
              CIT API Key (tùy chọn khi gọi từ máy khác) {citKeyMasked ? <span className="badge badge-green">Đã lưu: {citKeyMasked}</span> : <span className="badge">Không cần trên cùng máy</span>}
            </label>
            <div className="row">
              <input
                type="password"
                className="input"
                style={{ flex: 1 }}
                placeholder="Để trống nếu chạy CIT cùng máy (127.0.0.1)..."
                value={citKeyInput}
                onChange={(e) => setCitKeyInput(e.target.value)}
              />
              {citKeyMasked && (
                <button className="btn btn-danger" onClick={() => void handleClearSecretKey('tts.cit.apiKey', 'CIT API key')}>
                  Xóa key
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid-2" style={{ gap: 12, marginBottom: 12 }}>
          <div>
            <label className="label">Endpoint CIT Voice Studio (mặc định: {CIT_DEFAULT_ENDPOINT})</label>
            <input
              className="input"
              placeholder={CIT_DEFAULT_ENDPOINT}
              value={citEndpoint}
              onChange={(e) => setCitEndpoint(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Endpoint VieNeu-TTS (mặc định: {VIENEU_DEFAULT_ENDPOINT})</label>
            <input
              className="input"
              placeholder={VIENEU_DEFAULT_ENDPOINT}
              value={vieneuEndpoint}
              onChange={(e) => setVieneuEndpoint(e.target.value)}
            />
            <button type="button" className="btn" onClick={() => setVieneuEndpoint('http://127.0.0.1:8000/v1/audio/speech')}>
              Điền địa chỉ server VieNeu V3 cục bộ
            </button>
          </div>
        </div>

        {ttsNotice && (
          <div style={{ fontSize: 12, color: ttsNotice.ok ? '#4ade80' : 'var(--danger)', marginBottom: 8 }}>
            {ttsNotice.text}
          </div>
        )}

        <div className="row">
          <button className="btn btn-primary" onClick={() => void handleSaveTtsSettings()}>
            <Save size={14} /> Lưu cấu hình TTS
          </button>
          <button
            className="btn"
            onClick={() => {
              setCitEndpoint(CIT_DEFAULT_ENDPOINT);
              setVieneuEndpoint(VIENEU_DEFAULT_ENDPOINT);
              setTtsNotice({ ok: true, text: 'Đã điền lại endpoint mặc định — bấm Lưu cấu hình TTS để ghi nhận.' });
            }}
          >
            Khôi phục endpoint mặc định
          </button>
        </div>
      </div>
    </div>
  );
}
