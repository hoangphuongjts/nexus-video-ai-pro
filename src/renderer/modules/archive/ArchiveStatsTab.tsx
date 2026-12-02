import React, { useEffect, useState } from 'react';
import { Film, FolderOpen, BarChart3 } from 'lucide-react';
import { useApp } from '../../core/AppContext';

export default function ArchiveStatsTab() {
  const { completedVideos, outputFolder, addLog } = useApp();
  const api = (window as any).api;
  const [existsMap, setExistsMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next: Record<string, boolean> = {};
      for (const v of completedVideos) {
        if (v.path) {
          next[v.id] = Boolean(await api?.fileExists?.(v.path));
        }
      }
      if (!cancelled) setExistsMap(next);
    })();
    return () => { cancelled = true; };
  }, [completedVideos]);

  const openCompanionFile = async (file: string) => {
    if (await api?.fileExists?.(file)) {
      await api.openPath(file);
    } else {
      addLog('Không tìm thấy tệp đi kèm: ' + file, 'warning');
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);
  const todayCount = completedVideos.filter((v) => v.createdAt.startsWith(todayStr)).length;
  const totalSec = completedVideos.reduce((acc, v) => acc + (v.durationSec || 0), 0);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Video đã làm & Thống kê</h1>
          <div className="page-sub">Kho lưu trữ video hoàn tất và tổng hợp sản lượng theo ngày</div>
        </div>
        <button className="btn btn-primary" onClick={() => api.openPath(outputFolder)}>
          <FolderOpen size={15} /> Mở thư mục lưu trữ
        </button>
      </div>

      <div className="grid-3" style={{ marginBottom: 16 }}>
        <div className="card">
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Hôm nay</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#60a5fa' }}>{todayCount} video</div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Tổng số video</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#4ade80' }}>{completedVideos.length} video</div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Tổng thời lượng</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#facc15' }}>{Math.round(totalSec / 60)} phút</div>
        </div>
      </div>

      <div className="card">
        <div className="card-title"><BarChart3 size={16} /> Danh sách Video đã xuất ({completedVideos.length})</div>
        {completedVideos.length === 0 ? (
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>Chưa có video nào được xuất.</div>
        ) : (
          completedVideos.map((v) => {
            const exists = existsMap[v.id] !== false;
            return (
              <div key={v.id} style={{ border: `1px solid ${exists ? 'var(--border)' : 'var(--warning)'}`, borderRadius: 8, padding: 10, marginBottom: 8, background: 'var(--bg)' }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <div className="row">
                    <Film size={15} />
                    <div>
                      <div className="row" style={{ gap: 8 }}>
                        <strong>{v.title}</strong>
                        <span className={`badge ${exists ? 'badge-green' : 'badge-amber'}`}>
                          {exists ? 'Tệp sẵn sàng' : 'Tệp đã di chuyển / thiếu'}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {v.aspectRatio} • {v.durationSec || 0}s{typeof v.lufs === 'number' ? ` • ${v.lufs} LUFS (TP ${v.truePeak ?? '-'} dBTP)` : ''} • {v.createdAt?.slice(0, 19).replace('T', ' ')} • {v.path}
                      </div>
                    </div>
                  </div>
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    {v.captionPath && <button className="btn" onClick={() => openCompanionFile(v.captionPath!)}>Mở caption</button>}
                    {v.coverPath && <button className="btn" onClick={() => openCompanionFile(v.coverPath!)}>Mở ảnh bìa</button>}
                    <button
                      className="btn"
                      onClick={async () => {
                        const ok = await api?.fileExists?.(v.path);
                        setExistsMap((p) => ({ ...p, [v.id]: Boolean(ok) }));
                        if (!ok) {
                          addLog(`Không tìm thấy tệp video (có thể đã bị di chuyển hoặc xóa): ${v.path}`, 'warning');
                          return;
                        }
                        api.openPath(v.path);
                      }}
                    >
                      Mở MP4
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
