import React from 'react';
import {
  Image as ImageIcon,
  Video,
  CheckCircle2,
  Trash2,
  ArrowUp,
  ArrowDown,
  Upload,
  Play,
  ArrowRight
} from 'lucide-react';
import { useApp, type SceneItem } from '../../core/AppContext';

export default function Step3ScenesTab() {
  const { scenes, setScenes, product, characters, castCharacterIds, scriptCfg, capturedClips, setActiveTab, addLog } = useApp();
  const api = (window as any).api;

  const updateScene = (id: string, patch: Partial<SceneItem>) => {
    setScenes((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const moveScene = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= scenes.length) return;
    const copy = [...scenes];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    setScenes(copy.map((s, i) => ({ ...s, index: i + 1 })));
  };

  const removeScene = (id: string) => {
    setScenes((prev) => prev.filter((s) => s.id !== id).map((s, i) => ({ ...s, index: i + 1 })));
  };

  const handleUploadSceneImage = (id: string, file?: File) => {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => updateScene(id, { imageUrl: String(r.result || ''), status: 'image_done', imageApproved: true });
    r.readAsDataURL(file);
  };

  const handleUploadSceneVideo = async (id: string, file?: File) => {
    if (!file) return;
    const r = new FileReader();
    r.onload = async () => {
      const workName = `scene-${id}-${Date.now()}.mp4`;
      await api.ffmpeg.write(workName, String(r.result || ''));
      updateScene(id, { videoWorkName: workName, status: 'video_done' });
      addLog(`Đã nạp clip video cho cảnh (${workName}).`);
    };
    r.readAsDataURL(file);
  };

  const handleSendToMuse = async (scene: SceneItem, kind: 'image' | 'video') => {
    // Dàn nhân vật của cảnh (không giới hạn số lượng): ưu tiên characterIds
    // riêng của cảnh, rồi dàn nhân vật của dự án; rỗng = POV.
    const castIds = scene.characterIds?.length ? scene.characterIds : castCharacterIds;
    const locked = characters.filter((c) => castIds.includes(c.id));
    await api.museEnsure('lane-1');
    await api.museShow('lane-1', true);
    api.museSend('lane-1', {
      slotId: `${kind}-${scene.id}`,
      aspectRatio: scriptCfg.aspectRatio,
      prompt: `${scene.visualPrompt}\n${scene.dialogue ? `Lời thoại: "${scene.dialogue}"` : ''}`,
      lockedCharacters: locked,
      lockedProductImages: scene.hasProduct ? product.lockedImages : []
    });
    addLog(`Đã gửi yêu cầu tạo ${kind === 'image' ? 'ảnh' : 'video'} Cảnh ${scene.index} tới Muse Lane-1.`);
  };

  const wordCount = (txt: string) => (txt.trim() ? txt.trim().split(/\s+/).length : 0);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Bước 3: Lập & Duyệt từng cảnh ({scenes.filter((s) => s.status === 'video_done').length}/{scenes.length})</h1>
          <div className="page-sub">Kiểm tra mô tả hình ảnh, lời thoại riêng, duyệt ảnh từng cảnh rồi mới tạo video</div>
        </div>
        <button className="btn btn-primary" onClick={() => setActiveTab('step4')}>
          Sang Bước 4: Ghép phim & Xuất <ArrowRight size={15} />
        </button>
      </div>

      {capturedClips.length > 0 && (
        <div className="card" style={{ borderColor: 'var(--success)' }}>
          <div className="card-title"><Video size={15} /> Video đã tự động bắt từ Muse/Veo ({capturedClips.length})</div>
          <div className="row">
            {capturedClips.map((c) => (
              <span key={c.id} className="badge badge-green">{c.name}</span>
            ))}
          </div>
        </div>
      )}

      <div className="grid-2">
        {scenes.map((scene, idx) => (
          <div key={scene.id} className="card" style={{ marginBottom: 0 }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <div className="row">
                <span className="badge" style={{ background: '#eab308', color: '#000', fontWeight: 700 }}>{scene.index}</span>
                <strong>Cảnh {scene.index}</strong>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>~10s</span>
              </div>
              <div className="row">
                <button className="btn" onClick={() => moveScene(idx, -1)} title="Lên"><ArrowUp size={13} /></button>
                <button className="btn" onClick={() => moveScene(idx, 1)} title="Xuống"><ArrowDown size={13} /></button>
                <button className="btn btn-danger" onClick={() => removeScene(scene.id)} title="Xóa cảnh"><Trash2 size={13} /></button>
              </div>
            </div>

            {/* Preview Ảnh & Video */}
            <div className="grid-2" style={{ marginBottom: 10 }}>
              <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 8, background: 'var(--bg)' }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 700 }}>ẢNH</span>
                  <span className={`badge ${scene.imageApproved ? 'badge-green' : ''}`}>
                    {scene.imageApproved ? 'Ảnh xong' : 'Chờ ảnh'}
                  </span>
                </div>
                <div style={{ height: 140, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 6, background: '#05070e' }}>
                  {scene.imageUrl ? (
                    <img src={scene.imageUrl} alt={`c-${scene.index}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <ImageIcon size={28} color="#4b5563" />
                  )}
                </div>
              </div>

              <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 8, background: 'var(--bg)' }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 700 }}>VIDEO</span>
                  <span className={`badge ${scene.videoWorkName ? 'badge-green' : ''}`}>
                    {scene.videoWorkName ? 'Video xong' : 'Chờ video'}
                  </span>
                </div>
                <div style={{ height: 140, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6, background: '#05070e', flexDirection: 'column', gap: 6 }}>
                  <Video size={26} color={scene.videoWorkName ? '#22c55e' : '#4b5563'} />
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                    {scene.videoWorkName || 'Chưa có clip'}
                  </span>
                </div>
              </div>
            </div>

            <label className="label">Mô tả hình ảnh & hành động</label>
            <textarea
              className="textarea"
              style={{ minHeight: 64, marginBottom: 8 }}
              value={scene.visualPrompt}
              onChange={(e) => updateScene(scene.id, { visualPrompt: e.target.value })}
            />

            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
              <label className="label" style={{ margin: 0 }}>Lời thoại cảnh {scene.index}</label>
              <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{wordCount(scene.dialogue)} từ (gợi ý 32–38 từ)</span>
            </div>
            <textarea
              className="textarea"
              style={{ minHeight: 54, marginBottom: 8 }}
              value={scene.dialogue}
              onChange={(e) => updateScene(scene.id, { dialogue: e.target.value })}
            />

            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <label className="row" style={{ cursor: 'pointer', fontSize: 12.5 }}>
                <input type="checkbox" checked={scene.hasProduct} onChange={(e) => updateScene(scene.id, { hasProduct: e.target.checked })} />
                <span>Có sản phẩm</span>
              </label>
              <label className="row" style={{ cursor: 'pointer', fontSize: 12.5 }}>
                <input type="checkbox" checked={scene.muteOnMerge} onChange={(e) => updateScene(scene.id, { muteOnMerge: e.target.checked })} />
                <span>Tắt tiếng khi ghép</span>
              </label>
            </div>

            <div className="row">
              <button className="btn btn-warning" onClick={() => handleSendToMuse(scene, 'image')}>Tạo ảnh (Muse)</button>
              <label className="btn" style={{ cursor: 'pointer' }}>
                <Upload size={13} /> Nạp ảnh
                <input type="file" accept="image/*" hidden onChange={(e) => handleUploadSceneImage(scene.id, e.target.files?.[0])} />
              </label>
              <button className="btn btn-success" onClick={() => updateScene(scene.id, { imageApproved: true, status: 'image_done' })}>
                <CheckCircle2 size={13} /> Duyệt ảnh
              </button>
              <button className="btn btn-primary" disabled={!scene.imageApproved} onClick={() => handleSendToMuse(scene, 'video')}>
                <Play size={13} /> Tạo video
              </button>
              <label className="btn" style={{ cursor: 'pointer' }}>
                <Upload size={13} /> Nạp video
                <input type="file" accept="video/*" hidden onChange={(e) => handleUploadSceneVideo(scene.id, e.target.files?.[0])} />
              </label>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
