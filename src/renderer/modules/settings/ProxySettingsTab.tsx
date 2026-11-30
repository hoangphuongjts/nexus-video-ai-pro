import React, { useEffect, useState } from 'react';
import { FolderOpen, ShieldCheck, Save, Gauge, KeyRound } from 'lucide-react';
import { useApp } from '../../core/AppContext';

const PROXY_SCOPES = ['global', 'shop', 'lane-1', 'lane-2'];

export default function ProxySettingsTab() {
  const { outputFolder, setOutputFolder, addLog } = useApp();
  const api = (window as any).api;

  const [scope, setScope] = useState('global');
  const [proxy, setProxy] = useState({ mode: 'direct', host: '', port: '', username: '', password: '' });
  const [checkResult, setCheckResult] = useState<any>(null);
  const [perf, setPerf] = useState({ maxLanes: 2, videoResolution: '1080x1920', fps: 30 });
  const [licenseStatus, setLicenseStatus] = useState<any>(null);
  const [licenseKeyInput, setLicenseKeyInput] = useState('');

  useEffect(() => {
    api?.proxyGet(scope).then((cfg: any) => cfg && setProxy(cfg));
  }, [scope]);

  useEffect(() => {
    api?.perfGet().then((cfg: any) => cfg && setPerf(cfg));
    api?.license?.status().then((st: any) => st && setLicenseStatus(st));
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
        <button className="btn btn-primary" onClick={() => { api.perfSet(perf); addLog('Đã lưu cấu hình hiệu năng.'); }}>
          <Save size={14} /> Lưu cấu hình
        </button>
      </div>
    </div>
  );
}
