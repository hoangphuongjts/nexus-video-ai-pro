import React from 'react';

// Khung kiểm tra bản mới dùng chung cho wizard lần đầu và nút kiểm tra ở TopBar.
// Chỉ kiểm tra từ GitHub Releases rồi dẫn link tải — không tự tải, không tự cài.
export function UpdateCheckView({ autoCheck = false }: { autoCheck?: boolean }) {
  const api = (window as any).api;
  const [phase, setPhase] = React.useState<'idle' | 'checking' | 'done'>('idle');
  const [result, setResult] = React.useState<any>(null);

  const runCheck = React.useCallback(async () => {
    setPhase('checking');
    try {
      const res = await api?.update?.check?.();
      setResult(res || { ok: false, error: 'Không gọi được chức năng kiểm tra cập nhật.' });
    } catch {
      setResult({ ok: false, error: 'Không kiểm tra được bản mới. Kiểm tra mạng rồi thử lại.' });
    } finally {
      setPhase('done');
    }
  }, [api]);

  React.useEffect(() => {
    if (autoCheck) void runCheck();
  }, [autoCheck, runCheck]);

  if (phase === 'checking') {
    return <div style={{ fontSize: 13, color: 'var(--muted)' }}>Đang kiểm tra bản mới…</div>;
  }
  if (phase === 'idle' || !result) {
    return (
      <button className="btn" onClick={() => void runCheck()}>
        Kiểm tra bản mới
      </button>
    );
  }
  if (!result.ok) {
    return (
      <div>
        <div style={{ fontSize: 13, color: '#fda4af', marginBottom: 8 }}>{result.error || 'Không kiểm tra được bản mới.'}</div>
        <button className="btn" onClick={() => void runCheck()}>
          Thử lại
        </button>
      </div>
    );
  }
  if (result.updateAvailable) {
    return (
      <div>
        <div style={{ fontSize: 13, marginBottom: 6 }}>
          <strong style={{ color: '#facc15' }}>Có bản mới v{result.latestVersion}</strong>
          <span style={{ color: 'var(--muted)' }}> (bạn đang dùng v{result.currentVersion})</span>
        </div>
        {result.notes ? (
          <div style={{ fontSize: 12, color: 'var(--muted)', whiteSpace: 'pre-wrap', maxHeight: 90, overflow: 'auto', marginBottom: 8 }}>
            {result.notes}
          </div>
        ) : null}
        <button
          className="btn btn-ruby"
          onClick={() => void api?.update?.openDownload?.(result.downloadUrl || result.releaseUrl)}
        >
          Mở trang tải bản mới
        </button>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
          App chưa tự cập nhật được — tải bộ cài mới về rồi cài đè lên bản cũ.
        </div>
      </div>
    );
  }
  return (
    <div style={{ fontSize: 13 }}>
      <span className="badge badge-green">Đang dùng bản mới nhất (v{result.currentVersion})</span>
    </div>
  );
}
