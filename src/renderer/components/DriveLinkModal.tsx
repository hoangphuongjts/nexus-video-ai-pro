import React, { useEffect, useState } from 'react';
import { AI_BROWSER_LOGIN_LINKS } from '../../shared/browserLogin';

const GOOGLE_DRIVE_URL = 'https://drive.google.com/drive/my-drive';

interface DriveStatus {
  connected: boolean;
  email: string;
  sheetUrl: string;
  pendingCount: number;
  clientConfigured: boolean;
}

export default function DriveLinkModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const api = (window as any).api;
  const [status, setStatus] = useState<DriveStatus>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [manualUrl, setManualUrl] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');

  const refresh = async () => {
    const state = await api?.driveStatus?.();
    if (!state) throw new Error('Không đọc được trạng thái Google Drive.');
    setStatus(state);
  };

  useEffect(() => {
    if (open) void refresh().catch(() => setMessage('Không đọc được trạng thái Google Drive. Hãy mở lại Nexus.'));
  }, [open]);

  if (!open) return null;

  const openInBrowser = async (url: string) => {
    setManualUrl('');
    setMessage('');
    const result = await api?.openBrowserLogin?.(url).catch(() => null);
    if (!result?.ok) {
      setManualUrl(url);
      setMessage('Nexus không mở được trình duyệt. Anh có thể sao chép địa chỉ bên dưới để mở thủ công.');
    }
  };

  const run = async (action: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      setMessage(await action());
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Không thực hiện được thao tác với Google Drive.');
    } finally {
      setBusy(false);
    }
  };

  const connect = () => run(async () => {
    if (!status?.clientConfigured || clientId.trim() || clientSecret.trim()) {
      if (!/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId.trim()) || !clientSecret.trim()) {
        throw new Error('Nhập Client ID và Client secret của ứng dụng Desktop để đồng bộ tự động.');
      }
      const savedSecret = await api.secret.set('google.clientSecret', clientSecret.trim());
      if (!savedSecret.ok) throw new Error(savedSecret.error || 'Không lưu được Client secret.');
      const savedId = await api.secret.set('google.clientId', clientId.trim());
      if (!savedId.ok) throw new Error(savedId.error || 'Không lưu được Client ID.');
      setClientId('');
      setClientSecret('');
    }
    const result = await api.driveConnect();
    if (!result?.ok) throw new Error(result?.error || 'Không nối được Google Drive.');
    return 'Đã cấp quyền đồng bộ Google Drive. Bấm Đồng bộ lại để đưa link đã lưu lên Sheet.';
  });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Kho link Google Drive"
        onClick={(event) => event.stopPropagation()} style={{ maxHeight: 'calc(100vh - 32px)', overflowY: 'auto' }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Kho link Google Drive</h2>
          <button className="btn" onClick={onClose}>Đóng</button>
        </div>
        <p className="muted">
          {status?.connected ? 'Đã cấp quyền đồng bộ' + (status.email ? ' · ' + status.email : '') + '.' :
            'Link được lưu trên máy. Anh có thể đăng nhập Google để mở Drive trong trình duyệt.'}
          {status && ' ' + status.pendingCount + ' link chờ đồng bộ.'}
        </p>
        <div className="row">
          <button className="btn btn-yellow" onClick={() => void openInBrowser(GOOGLE_DRIVE_URL)}>Đăng nhập Google</button>
          {status?.sheetUrl && <button className="btn" onClick={() => void openInBrowser(status.sheetUrl)}>Mở Sheet kho link</button>}
          {status?.connected && (
            <>
              <button className="btn" disabled={busy || !status.pendingCount} onClick={() => void run(async () => {
                const result = await api.driveSyncPending();
                return result.ok ? 'Đã đồng bộ ' + result.synced + ' link.' :
                  'Đã đồng bộ ' + result.synced + ' link, ' + result.failed + ' link lỗi. ' + (result.error || '');
              })}>Đồng bộ lại</button>
              <button className="btn" disabled={busy} onClick={() => void run(async () => {
                const result = await api.driveDisconnect();
                if (!result?.ok) throw new Error(result?.error || 'Không ngắt được kết nối.');
                return 'Đã ngắt đồng bộ. Link đã lưu trên máy vẫn còn.';
              })}>Ngắt đồng bộ</button>
            </>
          )}
        </div>
        <details style={{ marginTop: 16 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Cho phép Nexus tự ghi link vào Google Sheet</summary>
          <p className="muted">Đăng nhập Google để mở Drive. Để Nexus tự ghi link, Google yêu cầu cấu hình một ứng dụng OAuth loại Desktop và cấp quyền đồng bộ.</p>
          <div className="row">
            <button className="btn" onClick={() => void openInBrowser(AI_BROWSER_LOGIN_LINKS.googleCloud)}>Mở cấu hình ứng dụng Google</button>
            <button className="btn" onClick={() => void openInBrowser('https://developers.google.com/workspace/drive/api/quickstart/nodejs')}>Hướng dẫn Google</button>
          </div>
          <label className="label" style={{ marginTop: 8 }} htmlFor="drive-client-id">Client ID</label>
          <input id="drive-client-id" className="input" value={clientId} disabled={busy}
            placeholder={status?.clientConfigured ? 'Đã lưu · chỉ nhập khi đổi cấu hình' : 'Dán Client ID ứng dụng Desktop'}
            onChange={(event) => setClientId(event.target.value)} />
          <label className="label" style={{ marginTop: 8 }} htmlFor="drive-client-secret">Client secret</label>
          <input id="drive-client-secret" className="input" type="password" value={clientSecret} disabled={busy}
            placeholder="Dán Client secret khi cấu hình lần đầu hoặc khi đổi"
            onChange={(event) => setClientSecret(event.target.value)} />
          <button className="btn" style={{ marginTop: 10 }} disabled={busy || !status} onClick={() => void connect()}>
            {busy ? 'Đang chờ…' : status?.connected ? 'Cấp quyền lại' : 'Cấp quyền đồng bộ'}
          </button>
        </details>
        {message && <p role="status">{message}</p>}
        {manualUrl && (
          <div className="row">
            <input className="input" style={{ flex: 1 }} aria-label="Địa chỉ mở thủ công" readOnly value={manualUrl} onFocus={(event) => event.target.select()} />
            <button className="btn" onClick={() => void navigator.clipboard.writeText(manualUrl).then(
              () => setMessage('Đã sao chép địa chỉ. Dán vào trình duyệt để mở.'),
              () => setMessage('Anh chọn và sao chép địa chỉ trong ô bên cạnh.')
            )}>Sao chép địa chỉ</button>
          </div>
        )}
      </div>
    </div>
  );
}
