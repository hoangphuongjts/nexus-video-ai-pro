import React, { useEffect, useState } from 'react';
import { Send, Plus, Trash2, RefreshCw, Save, BarChart3 } from 'lucide-react';
import { useApp } from '../../core/AppContext';

export default function AutoPublishTab() {
  const { publishDraftSeed, setPublishDraftSeed, addLog } = useApp();
  const api = (window as any).api;

  const [queue, setQueue] = useState<any[]>([]);
  const [fbCfg, setFbCfg] = useState({ pageId: '', accessToken: '' });
  const [ytCfg, setYtCfg] = useState({ accessToken: '', privacyStatus: 'public' });
  const [secretError, setSecretError] = useState('');
  const [form, setForm] = useState({
    title: '',
    description: '',
    hashtags: '#review #xuhuong',
    videoPath: '',
    platform: 'facebook' as 'facebook' | 'tiktok' | 'youtube',
    scheduledAt: ''
  });

  useEffect(() => {
    if (publishDraftSeed) {
      setForm((prev) => ({
        ...prev,
        title: publishDraftSeed.title || prev.title,
        description: publishDraftSeed.description || prev.description,
        videoPath: publishDraftSeed.videoPath || prev.videoPath
      }));
      setPublishDraftSeed(null);
    }
  }, [publishDraftSeed, setPublishDraftSeed]);

  const refresh = async () => {
    const list = await api?.publish?.list();
    if (Array.isArray(list)) setQueue(list);
  };

  useEffect(() => {
    refresh();
    api?.store?.get('publish:facebook').then((cfg: any) => cfg && setFbCfg((p) => ({ ...p, pageId: cfg.pageId || '' })));
    api?.store?.get('publish:youtube').then((cfg: any) => cfg && setYtCfg((p) => ({ ...p, privacyStatus: cfg.privacyStatus || 'public' })));
    api?.secret?.getMasked?.('publish.fb.pageToken').then((m: string) => m && setFbCfg((p) => ({ ...p, accessToken: '' })));
  }, []);

  const handleSaveFb = async () => {
    setSecretError('');
    await api.store.set('publish:facebook', { pageId: fbCfg.pageId });
    if (fbCfg.accessToken.trim()) {
      const res = await api.secret.set('publish.fb.pageToken', fbCfg.accessToken.trim());
      if (!res?.ok) {
        const msg = res?.error || 'Lưu Facebook Page Token thất bại. Vui lòng thử lại.';
        setSecretError(msg);
        addLog(msg, 'error');
        return;
      }
    }
    addLog('Đã lưu cấu hình Facebook Page Graph API (Token bảo mật bằng safeStorage).');
  };

  const handleSaveYt = async () => {
    setSecretError('');
    await api.store.set('publish:youtube', { privacyStatus: ytCfg.privacyStatus });
    if (ytCfg.accessToken.trim()) {
      const res = await api.secret.set('publish.yt.accessToken', ytCfg.accessToken.trim());
      if (!res?.ok) {
        const msg = res?.error || 'Lưu YouTube Token thất bại. Vui lòng thử lại.';
        setSecretError(msg);
        addLog(msg, 'error');
        return;
      }
    }
    addLog('Đã lưu cấu hình YouTube Data API v3 (Token bảo mật bằng safeStorage).');
  };

  const handleAdd = async () => {
    if (!form.title.trim() || !form.videoPath.trim()) {
      return addLog('Vui lòng nhập tiêu đề và đường dẫn file video.', 'warning');
    }
    await api.publish.add(form);
    setForm((p) => ({ ...p, title: '', description: '', videoPath: '' }));
    await refresh();
    addLog(`[TOOL 2] Đã thêm bài vào hàng đợi (${form.platform.toUpperCase()}).`);
  };

  const handleRunNow = async (id: string) => {
    const res = await api.publish.runNow(id);
    await refresh();
    if (res?.ok) {
      addLog(
        res.mode === 'semi_auto_1tap'
          ? '[TikTok 1-Chạm] Đã chuẩn bị trọn gói! Hãy bấm đăng trên TikTok.'
          : `[Facebook] Đã đăng thành công! Post ID: ${res.item?.externalPostId}`
      );
    } else {
      addLog(`Lỗi đăng bài: ${res?.error}`, 'error');
    }
  };

  const handleSync = async (id: string) => {
    const res = await api.publish.syncMetrics(id);
    await refresh();
    if (res?.ok) addLog(`Đã đồng bộ chỉ số: ${res.metrics.views} views, ${res.metrics.likes} likes`);
    else addLog(`Lỗi đồng bộ: ${res?.error}`, 'error');
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">TOOL 2 — Tự Động Đăng Bài (Facebook + YouTube + TikTok)</h1>
          <div className="page-sub">Kho video chờ duyệt, lịch đăng định kỳ, Facebook Graph API, YouTube Data API v3 & TikTok 1-chạm an toàn</div>
        </div>
      </div>

      <div className="card" style={{ borderColor: 'var(--accent)' }}>
        <span style={{ fontSize: 12.5 }}>
          ℹ Lịch đăng tự động chạy trong tiến trình ứng dụng desktop — vui lòng <strong>giữ ứng dụng mở</strong> đến giờ hẹn đăng. Token được mã hóa bằng OS safeStorage.
        </span>
      </div>

      {secretError && (
        <div className="card" style={{ borderColor: 'var(--danger)' }}>
          <span style={{ color: 'var(--danger)', fontSize: 12.5 }}>⚠ {secretError}</span>
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="card-title">Facebook Page (Graph API)</div>
          <div style={{ marginBottom: 8 }}>
            <label className="label">Facebook Page ID</label>
            <input className="input" value={fbCfg.pageId} onChange={(e) => setFbCfg((p) => ({ ...p, pageId: e.target.value }))} />
          </div>
          <div style={{ marginBottom: 10 }}>
            <label className="label">Page Access Token</label>
            <input type="password" className="input" value={fbCfg.accessToken} onChange={(e) => setFbCfg((p) => ({ ...p, accessToken: e.target.value }))} />
          </div>
          <button className="btn btn-primary" onClick={handleSaveFb}><Save size={14} /> Lưu Facebook</button>
        </div>

        <div className="card">
          <div className="card-title">YouTube (Data API v3)</div>
          <div style={{ marginBottom: 8 }}>
            <label className="label">YouTube OAuth2 Access Token</label>
            <input type="password" className="input" value={ytCfg.accessToken} onChange={(e) => setYtCfg((p) => ({ ...p, accessToken: e.target.value }))} />
          </div>
          <div style={{ marginBottom: 10 }}>
            <label className="label">Chế độ hiển thị</label>
            <select className="select" value={ytCfg.privacyStatus} onChange={(e) => setYtCfg((p) => ({ ...p, privacyStatus: e.target.value }))}>
              <option value="public">Công khai (Public)</option>
              <option value="unlisted">Không công khai (Unlisted)</option>
              <option value="private">Riêng tư (Private)</option>
            </select>
          </div>
          <button className="btn btn-primary" onClick={handleSaveYt}><Save size={14} /> Lưu YouTube</button>
        </div>
      </div>

      <div className="card">
        <div className="card-title"><Plus size={16} /> Thêm video vào hàng đợi đăng</div>
        <div className="grid-3" style={{ marginBottom: 10 }}>
          <div>
            <label className="label">Nền tảng</label>
            <select className="select" value={form.platform} onChange={(e) => setForm((p) => ({ ...p, platform: e.target.value as any }))}>
              <option value="facebook">Facebook Page (Graph API)</option>
              <option value="youtube">YouTube (Data API v3)</option>
              <option value="tiktok">TikTok (Bán tự động 1-chạm an toàn)</option>
            </select>
          </div>
          <div>
            <label className="label">Tiêu đề</label>
            <input className="input" value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
          </div>
          <div>
            <label className="label">Lịch đăng (tùy chọn)</label>
            <input type="datetime-local" className="input" value={form.scheduledAt} onChange={(e) => setForm((p) => ({ ...p, scheduledAt: e.target.value }))} />
          </div>
        </div>
        <div className="grid-2" style={{ marginBottom: 10 }}>
          <div>
            <label className="label">Đường dẫn file MP4 trên máy</label>
            <input className="input" placeholder="C:\Users\...\video.mp4" value={form.videoPath} onChange={(e) => setForm((p) => ({ ...p, videoPath: e.target.value }))} />
          </div>
          <div>
            <label className="label">Hashtags theo ngách</label>
            <input className="input" value={form.hashtags} onChange={(e) => setForm((p) => ({ ...p, hashtags: e.target.value }))} />
          </div>
        </div>
        <textarea className="textarea" style={{ minHeight: 54, marginBottom: 10 }} placeholder="Mô tả bài đăng..." value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
        <button className="btn btn-success" onClick={handleAdd}><Plus size={14} /> Đưa vào kho chờ</button>
      </div>

      <div className="card">
        <div className="card-title"><BarChart3 size={16} /> Hàng đợi & Báo cáo sau đăng ({queue.length})</div>
        {queue.length === 0 ? (
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>Chưa có video nào trong kho chờ.</div>
        ) : (
          queue.map((item) => (
            <div key={item.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginBottom: 8, background: '#020617' }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <strong>[{item.platform.toUpperCase()}] {item.title}</strong>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    Trạng thái: {item.status} • Views: {item.metrics?.views || 0} • Likes: {item.metrics?.likes || 0} • Comments: {item.metrics?.comments || 0}
                  </div>
                </div>
                <div className="row">
                  <button className="btn btn-primary" onClick={() => handleRunNow(item.id)}><Send size={13} /> Đăng / Chuẩn bị</button>
                  {(item.platform === 'facebook' || item.platform === 'youtube') && item.externalPostId && (
                    <button className="btn" onClick={() => handleSync(item.id)}><RefreshCw size={13} /> Kéo chỉ số</button>
                  )}
                  <button className="btn btn-danger" onClick={() => api.publish.remove(item.id).then(refresh)}><Trash2 size={13} /></button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
