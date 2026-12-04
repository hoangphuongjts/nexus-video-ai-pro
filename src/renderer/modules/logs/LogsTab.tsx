import React from 'react';
import { Download, Trash2 } from 'lucide-react';
import { useApp } from '../../core/AppContext';
import UnassignedClipTray from '../workflow/UnassignedClipTray';

export default function LogsTab() {
  const { logs, setLogs, addLog } = useApp();
  const api = (window as any).api;

  const handleExport = async () => {
    const saved = await api.saveReport({
      exportedAt: new Date().toISOString(),
      totalLogs: logs.length,
      logs
    });
    if (saved) addLog(`Đã xuất báo cáo JSON tại: ${saved}`);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Nhật ký & Báo cáo</h1>
          <div className="page-sub">Theo dõi hoạt động toàn hệ thống theo thời gian thực</div>
        </div>
        <div className="row">
          <button className="btn btn-primary" onClick={handleExport}><Download size={15} /> Xuất báo cáo JSON</button>
          <button className="btn btn-danger" onClick={() => setLogs([])}><Trash2 size={15} /> Xóa log</button>
        </div>
      </div>
      <UnassignedClipTray />
      <div className="card">
        <div className="log-box">
          {logs.length === 0 ? (
            <div style={{ color: 'var(--muted)' }}>Chưa có nhật ký nào.</div>
          ) : (
            logs.map((l) => (
              <div key={l.id} style={{ color: l.level === 'error' ? '#fca5a5' : l.level === 'warning' ? '#fcd34d' : '#cbd5e1' }}>
                [{l.time}] [{l.level.toUpperCase()}] {l.message}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
