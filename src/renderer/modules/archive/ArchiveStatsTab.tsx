import React, { useEffect, useState } from 'react';
import { Film, FolderOpen, BarChart3 } from 'lucide-react';
import { useApp } from '../../core/AppContext';
import { summarizeArchive } from './archiveStats';

export default function ArchiveStatsTab() {
  const { completedVideos, outputFolder, addLog, projects } = useApp();
  const api = (window as any).api;
  const [openError, setOpenError] = useState('');
  const [existsMap, setExistsMap] = useState<Record<string, boolean>>({});
  const [accountNames, setAccountNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    const updateAccounts = (state?: { accounts?: Array<{ id: string; name: string }> }) => {
      if (active && Array.isArray(state?.accounts)) {
        setAccountNames(Object.fromEntries(state.accounts.map(({ id, name }) => [id, name])));
      }
    };
    api.museAccounts?.getState().then(updateAccounts).catch(() => {});
    const unsubscribe = api.museAccounts?.onChanged(updateAccounts);
    return () => { active = false; unsubscribe?.(); };
  }, [api]);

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

  const openExportFile = async (file: string, label: string, videoId?: string) => {
    setOpenError('');
    try {
      const exists = Boolean(await api?.fileExists?.(file));
      if (videoId) setExistsMap((previous) => ({ ...previous, [videoId]: exists }));
      if (!exists) throw new Error('Không tìm thấy ' + label + '. Có thể tệp đã được di chuyển hoặc đổi tên.');
      if (!(await api.openPath(file))) throw new Error('Windows không mở được ' + label + '.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không mở được ' + label + '.';
      setOpenError(message);
      addLog(message, 'warning');
    }
  };

  const stats = summarizeArchive(completedVideos, projects);
  const peakDay = Math.max(1, ...stats.days.map((day) => day.count));
  const totalSec = Math.round(completedVideos.reduce((acc, v) => acc + (v.durationSec || 0), 0));
  const totalTime = totalSec < 60 ? totalSec + ' giây' : Math.floor(totalSec / 60) + ' phút ' + totalSec % 60 + ' giây';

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

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, marginBottom: 16 }}>
        <div className="card">
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Hôm nay</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#60a5fa' }}>{stats.today} video</div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>7 ngày gần đây</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#a5b4fc' }}>{stats.lastSevenDays} video</div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Tổng số video</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#4ade80' }}>{completedVideos.length} video</div>
        </div>
        <div className="card">
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Tổng thời lượng</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#facc15' }}>{totalTime}</div>
        </div>
      </div>

      <section className="card" aria-label="Video xuất trong 14 ngày">
        <div className="card-title"><BarChart3 size={16} /> Video xuất trong 14 ngày</div>
        <div style={{ overflowX: 'auto' }}>
          <div role="list" style={{ display: 'grid', gridTemplateColumns: 'repeat(14, 1fr)', gap: 8, minWidth: 570 }}>
            {stats.days.map((day) => <div key={day.key} role="listitem" aria-label={day.label + ', ' + day.count + ' video'}
              style={{ display: 'grid', gridTemplateRows: '104px auto', minWidth: 32, textAlign: 'center', gap: 5 }}>
              <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'end', flexDirection: 'column', gap: 4 }}>
                <strong>{day.count}</strong>
                <div style={{ height: day.count ? Math.max(4, Math.round(day.count / peakDay * 78)) : 1, background: 'var(--accent)', borderRadius: '3px 3px 0 0' }} />
              </div>
              <span aria-hidden="true" style={{ fontSize: 11, color: 'var(--muted)' }}>{day.label}</span>
            </div>)}
          </div>
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
        <section className="card">
          <div className="card-title">Công việc theo tài khoản Muse</div>
          {stats.accounts.length ? <ul style={{ paddingLeft: 16 }}>
            {stats.accounts.map((account) => <li key={account.id} style={{ marginBottom: 8 }}>
              <strong>{accountNames[account.id] || account.id}</strong>
              <div>Hoàn tất {account.done} · Đang chạy {account.active} · Lỗi {account.failed} · Hủy hoặc gián đoạn {account.other}</div>
            </li>)}
          </ul> : <p>Chưa có việc Muse gắn với tài khoản trong các dự án đang lưu.</p>}
        </section>
        <section className="card">
          <div className="card-title">Thời gian trung bình</div>
          <dl style={{ margin: 0 }}>
            {stats.stages.map((stage) => <div key={stage.label} className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <dt>{stage.label}</dt>
              <dd style={{ margin: 0 }}>{stage.seconds === undefined ? 'Chưa có số liệu' : `${stage.seconds.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giây · ${stage.count} lượt`}</dd>
            </div>)}
          </dl>
          <small style={{ color: 'var(--muted)' }}>Số đo AI và Muse tính từ lúc giao việc đến lúc nhận kết quả, gồm thời gian chờ thao tác.</small>
        </section>
      </div>

      {openError && <p role="alert" style={{ color: 'var(--danger)' }}>{openError}</p>}
      <div className="card">
        <div className="card-title"><BarChart3 size={16} /> Danh sách Video đã xuất ({completedVideos.length})</div>
        {completedVideos.length === 0 ? (
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>Chưa có video nào được xuất.</div>
        ) : (
          completedVideos.map((v) => {
            const exists = existsMap[v.id] !== false;
            const createdAt = new Date(v.createdAt);
            const localTime = Number.isFinite(createdAt.getTime()) ? createdAt.toLocaleString('vi-VN') : 'Không rõ ngày';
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
                        {v.aspectRatio} • {v.durationSec || 0}s{v.silentAudio ? ' • Không có tiếng' : Number.isFinite(v.lufs) && Number.isFinite(v.truePeak) ? ` • ${v.lufs} LUFS (TP ${v.truePeak} dBTP)` : ''} • {localTime} • {v.path}
                      </div>
                    </div>
                  </div>
                  <div className="row" style={{ flexWrap: 'wrap' }}>
                    {v.captionPath && <button className="btn" onClick={() => openExportFile(v.captionPath!, 'tệp caption')}>Mở caption</button>}
                    {v.coverPath && <button className="btn" onClick={() => openExportFile(v.coverPath!, 'ảnh bìa')}>Mở ảnh bìa</button>}
                    <button
                      className="btn"
                      onClick={() => openExportFile(v.path, 'tệp MP4', v.id)}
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
