import React, { useState } from 'react';
import { X, Plus, Trash2, CheckCircle2, Search, Upload, Sparkles } from 'lucide-react';
import { useApp, type BackgroundRef, type PresetTemplate } from '../core/AppContext';

export function BackgroundLibraryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { activeProject, updateProjectById, backgrounds, setBackgrounds, addLog } = useApp();
  const api = (window as any).api;
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [imgUrl, setImgUrl] = useState('');
  const [mediaId, setMediaId] = useState('');
  const [loadingImage, setLoadingImage] = useState(false);

  if (!open) return null;

  const filtered = backgrounds.filter(
    (b) =>
      b.name.toLowerCase().includes(query.trim().toLowerCase()) ||
      b.description.toLowerCase().includes(query.trim().toLowerCase())
  );

  const handleUploadBgImg = async (f?: File) => {
    if (!f) return;
    setLoadingImage(true);
    setMediaId('');
    const r = new FileReader();
    r.onerror = () => { setLoadingImage(false); addLog('Không đọc được ảnh bối cảnh.', 'error'); };
    r.onload = async () => {
      const dataUrl = String(r.result || '');
      setImgUrl(dataUrl);
      try {
        const saved = await api?.media?.save?.('shared-backgrounds', 'image', f.name, dataUrl);
        if (saved?.ok) {
          setMediaId(saved.mediaId || '');
          setImgUrl(saved.mediaUrl || dataUrl);
        }
      } catch {
        addLog('Ảnh bối cảnh sẽ được lưu cùng cấu hình thư viện.', 'warning');
      } finally {
        setLoadingImage(false);
      }
    };
    r.readAsDataURL(f);
  };

  const handleAdd = () => {
    if (!name.trim() || loadingImage) return;
    const item: BackgroundRef = {
      id: `bg-${Date.now()}`,
      name: name.trim(),
      description: desc.trim() || name.trim(),
      imageUrl: imgUrl,
      mediaId
    };
    setBackgrounds([item, ...backgrounds]);
    setName('');
    setDesc('');
    setImgUrl('');
    setMediaId('');
    addLog(`Đã thêm bối cảnh mới: ${item.name}`);
  };

  const handleUse = (b: BackgroundRef) => {
    updateProjectById(activeProject.id, (p) => ({
      ...p,
      bgMode: 'reference',
      bgId: b.id,
      bgName: b.name,
      bgDescription: b.description,
      bgImage: b.imageUrl || '',
      bgMediaId: b.mediaId || ''
    }));
    addLog(`Đã chọn bối cảnh "${b.name}" cho dự án ${activeProject.name}.`);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 780, maxHeight: '85vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#facc15' }}>THƯ VIỆN BỐI CẢNH ({backgrounds.length})</div>
          <button className="btn" style={{ padding: 4 }} onClick={onClose}><X size={15} /></button>
        </div>

        <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
          Mô tả bối cảnh đi vào prompt. Nexus chuẩn bị ảnh đã chọn để đính kèm khi mở tác vụ Muse.
        </div>

        <div className="row" style={{ marginBottom: 12 }}>
          <Search size={14} color="var(--muted)" />
          <input className="input" style={{ flex: 1 }} placeholder="Tìm kiếm bối cảnh..." value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>

        <div className="card" style={{ padding: 10, marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>+ Thêm bối cảnh mới</div>
          <div className="row" style={{ marginBottom: 8 }}>
            <input className="input" style={{ width: 220 }} placeholder="Tên bối cảnh..." value={name} onChange={(e) => setName(e.target.value)} />
            <input className="input" style={{ flex: 1 }} placeholder="Mô tả ánh sáng, không gian..." value={desc} onChange={(e) => setDesc(e.target.value)} />
          </div>
          <div className="row">
            <label className="btn" style={{ cursor: 'pointer' }}>
              <Upload size={13} /> {imgUrl ? 'Đổi ảnh mẫu' : 'Nạp ảnh bối cảnh'}
              <input type="file" disabled={loadingImage} accept="image/*" hidden onChange={(e) => handleUploadBgImg(e.target.files?.[0])} />
            </label>
            <button className="btn btn-success" onClick={handleAdd}><Plus size={13} /> Lưu vào thư viện</button>
          </div>
        </div>

        {filtered.map((b) => {
          const isActive = activeProject.bgId === b.id;
          return (
            <div key={b.id} style={{ border: `1px solid ${isActive ? '#eab308' : 'var(--border)'}`, borderRadius: 8, padding: 10, marginBottom: 8, background: 'var(--bg)' }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="row" style={{ flex: 1 }}>
                  {b.imageUrl && <img src={b.imageUrl} alt={b.name} style={{ width: 52, height: 52, objectFit: 'cover', borderRadius: 6 }} />}
                  <div>
                    <strong>{b.name}</strong>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{b.description}</div>
                  </div>
                </div>
                <div className="row">
                  <button className="btn btn-yellow" onClick={() => handleUse(b)}>
                    <CheckCircle2 size={13} /> {isActive ? 'Đang dùng' : 'Dùng cho dự án'}
                  </button>
                  <button className="btn btn-danger" onClick={() => setBackgrounds(backgrounds.filter((x) => x.id !== b.id))}>
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PresetLibraryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { activeProject, updateProjectById, presets, setPresets, addLog } = useApp();
  const [presetName, setPresetName] = useState('');
  const [previewPreset, setPreviewPreset] = useState<PresetTemplate | null>(null);

  if (!open) return null;

  const handleSaveCurrent = () => {
    const label = presetName.trim() || `Mẫu ${activeProject.scriptCfg.aspectRatio} (${presets.length + 1})`;
    const item: PresetTemplate = {
      id: `preset-${Date.now()}`,
      name: label,
      scriptCfgPatch: {
        visualStyle: activeProject.scriptCfg.visualStyle,
        mood: activeProject.scriptCfg.mood,
        sceneCount: activeProject.scriptCfg.sceneCount,
        aspectRatio: activeProject.scriptCfg.aspectRatio,
        ttsProvider: activeProject.scriptCfg.ttsProvider,
        voiceId: activeProject.scriptCfg.voiceId,
        voiceName: activeProject.scriptCfg.voiceName
      },
      mergeCfgPatch: activeProject.mergeCfg
        ? {
            subEnabled: activeProject.mergeCfg.subEnabled,
            subStyle: activeProject.mergeCfg.subStyle,
            subColor: activeProject.mergeCfg.subColor,
            audioProfile: activeProject.mergeCfg.audioProfile
          }
        : undefined
    };
    setPresets([item, ...presets]);
    setPresetName('');
    addLog(`Đã lưu mẫu cài đặt mới: ${item.name}`);
  };

  const handleConfirmApply = () => {
    if (!previewPreset) return;
    updateProjectById(activeProject.id, (p) => ({
      ...p,
      scriptCfg: { ...p.scriptCfg, ...previewPreset.scriptCfgPatch },
      mergeCfg: previewPreset.mergeCfgPatch
        ? { ...(p.mergeCfg || ({} as any)), ...previewPreset.mergeCfgPatch }
        : p.mergeCfg
    }));
    addLog(`Đã áp dụng mẫu "${previewPreset.name}" (giữ nguyên cảnh & tư liệu của dự án).`);
    setPreviewPreset(null);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 740, maxHeight: '85vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#facc15' }}>MẪU CÀI ĐẶT DỰ ÁN ({presets.length})</div>
          <button className="btn" style={{ padding: 4 }} onClick={onClose}><X size={15} /></button>
        </div>

        <div className="card" style={{ padding: 10, marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Lưu cấu hình hiện tại thành mẫu mới</div>
          <div className="row">
            <input className="input" style={{ flex: 1 }} placeholder="Tên mẫu (VD: Review TikTok Mỹ Phẩm)..." value={presetName} onChange={(e) => setPresetName(e.target.value)} />
            <button className="btn btn-success" onClick={handleSaveCurrent}><Plus size={13} /> Lưu mẫu</button>
          </div>
        </div>

        {previewPreset && (
          <div className="card" style={{ borderColor: '#eab308', background: 'rgba(234, 179, 8, 0.08)', marginBottom: 12 }}>
            <div style={{ fontWeight: 700, color: '#facc15', marginBottom: 6 }}>
              <Sparkles size={13} /> Xem trước thay đổi khi áp dụng "{previewPreset.name}" (giữ nguyên cảnh & tư liệu):
            </div>
            <pre style={{ fontSize: 11.5, margin: '0 0 8px 0', whiteSpace: 'pre-wrap' }}>
              {JSON.stringify({ scriptCfg: previewPreset.scriptCfgPatch, mergeCfg: previewPreset.mergeCfgPatch }, null, 2)}
            </pre>
            <div className="row">
              <button className="btn btn-yellow" onClick={handleConfirmApply}>Xác nhận áp dụng</button>
              <button className="btn" onClick={() => setPreviewPreset(null)}>Hủy</button>
            </div>
          </div>
        )}

        {presets.map((pr) => (
          <div key={pr.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginBottom: 8, background: 'var(--bg)' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <strong>{pr.name}</strong>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  {pr.scriptCfgPatch.aspectRatio || '9:16'} • {pr.scriptCfgPatch.sceneCount || 6} cảnh • {pr.scriptCfgPatch.visualStyle || 'Mặc định'}
                </div>
              </div>
              <div className="row">
                <button className="btn btn-yellow" onClick={() => setPreviewPreset(pr)}>Xem trước & Áp dụng</button>
                <button className="btn btn-danger" onClick={() => setPresets(presets.filter((x) => x.id !== pr.id))}><Trash2 size={13} /></button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
