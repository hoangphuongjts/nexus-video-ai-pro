import React, { useEffect, useState } from 'react';
import { Upload, Search, Plus, Trash2, Play, Sparkles, Video } from 'lucide-react';
import { useApp, type CloneProduct } from '../../core/AppContext';
import { queueCloneProducts } from './cloneMuseJobs';
import CharacterLibraryModal from '../../components/CharacterLibraryModal';

export default function CloneIdeaTab() {
  const {
    activeProject,
    updateProjectById,
    characters,
    castCharacterIds,
    addCharacterToCast,
    removeCharacterFromCast,
    scriptCfg,
    setScriptCfg,
    setProjectMode,
    setScenes,
    setStudioStep,
    addLog
  } = useApp();
  const api = (window as any).api;

  const sampleVideoName = activeProject.cloneSampleVideo?.name || '';
  const sampleMediaId = activeProject.cloneSampleVideo?.mediaId || '';
  const [resolvedSampleUrl, setResolvedSampleUrl] = useState('');
  const [sampleMissing, setSampleMissing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!sampleMediaId) {
        setResolvedSampleUrl('');
        setSampleMissing(false);
        return;
      }
      const res = await api?.media?.resolve?.(sampleMediaId);
      if (!cancelled) {
        if (res?.exists && res.path) {
          setResolvedSampleUrl(`file://${res.path.replace(/\\/g, '/')}`);
          setSampleMissing(false);
        } else {
          setResolvedSampleUrl('');
          setSampleMissing(true);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [sampleMediaId, activeProject.id]);

  const products = activeProject.cloneProducts || [];
  const setProducts = (updater: (prev: CloneProduct[]) => CloneProduct[]) =>
    updateProjectById(activeProject.id, (p) => ({ ...p, cloneProducts: updater(p.cloneProducts || []) }));

  const [linksText, setLinksText] = useState('');
  const [charMode, setCharMode] = useState<'Giống video mẫu' | 'Lộ mặt' | 'POV (chỉ tay)'>('Giống video mẫu');
  const [bgList, setBgList] = useState<string[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [tiktokSub, setTiktokSub] = useState(true);
  const [showCharModal, setShowCharModal] = useState(false);

  const handleUploadSampleVideo = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const saved = await api.media?.save(activeProject.id, 'sample', file.name, String(reader.result || ''));
      const label = `${file.name} • ${(file.size / 1024 / 1024).toFixed(1)} MB`;
      updateProjectById(activeProject.id, (p) => ({
        ...p,
        cloneSampleVideo: {
          name: label,
          mediaId: saved?.ok ? saved.mediaId : undefined
        }
      }));
      if (saved?.ok && saved.path) {
        setResolvedSampleUrl(`file://${saved.path.replace(/\\/g, '/')}`);
        setSampleMissing(false);
      }
      addLog(`[Sao chép ý tưởng] Đã lưu video mẫu vào dự án: ${file.name}`);
    };
    reader.readAsDataURL(file);
  };

  const handleReadLinks = async () => {
    const urls = linksText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^https?:\/\//i.test(l))
      .slice(0, 10);
    for (const url of urls) {
      const res = await api.shopRead(url);
      if (res?.ok && res.product) {
        const p = res.product;
        setProducts((prev) => [
          ...prev,
          {
            id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            title: p.title || 'Sản phẩm mới',
            price: p.price || '',
            images: p.images || [],
            selectedImages: (p.images || []).slice(0, 5),
            scriptText: ''
          }
        ]);
      }
    }
  };

  const handleAddManual = () => {
    if (products.length >= 10) return;
    setProducts((prev) => [
      ...prev,
      { id: `cp-${Date.now()}`, title: '', price: '', images: [], selectedImages: [], scriptText: '' }
    ]);
  };

  const handleAnalyzeSample = async () => {
    if (!products.length || analyzing) return;
    setAnalyzing(true);
    const cast = characters.filter((c) => castCharacterIds.includes(c.id));
    const castLine = charMode === 'Lộ mặt' && cast.length > 0
      ? cast.map((c) => `ID "${c.id}": ${c.name} (${c.appearance}${c.faceLocked ? `, FACE-LOCK seed:${c.seed}` : ''})`).join(' + ')
      : charMode;
    try {
      let updatedCount = 0;
      for (const prod of products) {
        const title = prod.title.trim() || 'Sản phẩm mới';
        if (typeof api?.ai?.generateScript === 'function') {
          const prompt = [
            `Chuyển thể kịch bản từ video mẫu "${sampleVideoName || 'video tham chiếu'}" sang sản phẩm mới "${title}"${prod.price ? ` (giá ${prod.price})` : ''}.`,
            `Mẫu kịch bản: ${scriptCfg.template} | Tỷ lệ: ${scriptCfg.aspectRatio} | Số cảnh: ${scriptCfg.sceneCount || 6}.`,
            `Nhân vật: ${castLine}.`,
            bgList.length ? `Bối cảnh tham khảo: ${bgList.join(', ')}.` : '',
            scriptCfg.hasDialogue ? `Có thoại (${scriptCfg.language}, vùng ${scriptCfg.region}).` : 'Không thoại.',
            `Trả về DUY NHẤT 1 khối JSON {"action":"create_scenes","aspectRatio":"${scriptCfg.aspectRatio}","scenes":[{"visualPrompt":"...","dialogue":"...","hasProduct":true}]}`
          ].filter(Boolean).join('\n');
          const res = await api.ai.generateScript({ prompt, includeSkills: true, projectId: activeProject.id, previewInStudio: true });
          if (res?.ok && res?.text) {
            try {
              const parsed = JSON.parse(res.text);
              if (Array.isArray(parsed?.scenes) && parsed.scenes.length > 0) {
                const formatted = parsed.scenes.map((sc: any, i: number) =>
                  `Cảnh ${i + 1} (hình): ${sc.visualPrompt || ''}${sc.dialogue ? `\nCảnh ${i + 1}: "${sc.dialogue}"` : ''}`
                ).join('\n');
                setProducts((prev) => prev.map((x) => (x.id === prod.id ? { ...x, scriptText: formatted } : x)));
                updatedCount++;
                continue;
              }
            } catch {
              // fallback below
            }
          }
        }
        const fallbackText = [
          `Video giới thiệu ${title} theo cấu trúc video mẫu (${scriptCfg.template}).`,
          `Cảnh 1 (hình): Mở đầu cận cảnh ${title}, ánh sáng tự nhiên, ${castLine}.`,
          scriptCfg.hasDialogue ? `Cảnh 1: "Mọi người ơi, nhìn thiết kế của ${title} là thấy mê rồi, lên dáng cực kỳ gọn và sang."` : '',
          `Cảnh 2 (hình): Quay trung toàn thử thực tế sản phẩm, soi chi tiết chất liệu.`,
          scriptCfg.hasDialogue ? `Cảnh 2: "Chất liệu dùng hằng ngày đều thoải mái, phối đồ cực dễ."` : '',
          `Cảnh 3 (hình): Cận cảnh chốt đơn, chỉ nhẹ về góc trái màn hình.`,
          scriptCfg.hasDialogue ? `Cảnh 3: "Ai đang cần tìm mẫu này thì bấm tham khảo ngay ở góc trái nhé!"` : ''
        ].filter(Boolean).join('\n');
        setProducts((prev) => prev.map((x) => (x.id === prod.id ? { ...x, scriptText: fallbackText } : x)));
      }
      addLog(
        updatedCount > 0
          ? `[Sao chép ý tưởng] Đã phân tích & viết kịch bản AI cho ${updatedCount}/${products.length} sản phẩm.`
          : '[Sao chép ý tưởng] AI chưa sẵn sàng — đã tạo bản nháp kịch bản theo mẫu cho từng sản phẩm.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCreateVideos = async () => {
    try {
      const count = await queueCloneProducts(api, activeProject, products, updateProjectById, undefined, characters);
      addLog(count ? '[Sao chép ý tưởng] Đã xếp hàng ' + count + ' video.'
        : 'Hãy phân tích và kiểm tra kịch bản, hoặc đợi các việc đang chạy.', count ? 'info' : 'warning');
    } catch (error) {
      addLog(error instanceof Error ? error.message : 'Không xếp được việc Muse.', 'error');
    }
  };

  return (
    <div>
      <div style={{ textAlign: 'center', marginBottom: 16 }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: '#f472b6' }}>SAO CHÉP Ý TƯỞNG</div>
        <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
          Tải video mẫu + tối đa 10 sản phẩm mới. Muse xem video mẫu, viết kịch bản giống video mẫu cho từng sản phẩm.
        </div>
      </div>

      {/* 1. Video tham chiếu */}
      <div className="card">
        <div className="card-title" style={{ color: '#facc15' }}>1. VIDEO THAM CHIẾU (VIDEO MẪU MUỐN LÀM GIỐNG, TỐI ĐA 40MB)</div>
        <div className="row">
          {resolvedSampleUrl ? (
            <video src={resolvedSampleUrl} controls style={{ width: 160, height: 180, borderRadius: 8, background: '#000' }} />
          ) : (
            <div style={{ width: 120, height: 120, borderRadius: 8, border: '1px dashed var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 4 }}>
              <Video size={26} color={sampleMissing ? '#facc15' : '#6b7280'} />
              {sampleMissing && <span style={{ fontSize: 10, color: '#facc15' }}>Thiếu tệp mẫu</span>}
            </div>
          )}
          <div style={{ flex: 1 }}>
            <label className="btn btn-yellow" style={{ cursor: 'pointer', marginBottom: 8 }}>
              <Upload size={14} /> {sampleVideoName ? 'Đổi video' : 'Tải video mẫu'}
              <input type="file" accept="video/*" hidden onChange={(e) => handleUploadSampleVideo(e.target.files?.[0])} />
            </label>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{sampleVideoName || 'Chưa chọn video mẫu (.mp4, .mov)'}</div>
          </div>
        </div>
      </div>

      {/* 2. Sản phẩm mới */}
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <div className="card-title" style={{ margin: 0, color: '#facc15' }}>2. SẢN PHẨM MỚI (TỐI ĐA 10, MỖI DÒNG 1 LINK SHOPEE / TIKTOK SHOP)</div>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>{products.length}/10 sản phẩm</span>
        </div>
        <textarea className="textarea" style={{ marginBottom: 8 }} placeholder="Mỗi dòng 1 link Shopee / TikTok..." value={linksText} onChange={(e) => setLinksText(e.target.value)} />
        <div className="row" style={{ marginBottom: 10 }}>
          <button className="btn btn-yellow" onClick={handleReadLinks}><Search size={14} /> Đọc link</button>
          <button className="btn" onClick={handleAddManual}><Plus size={14} /> Nhập tay 1 sản phẩm</button>
        </div>
        {products.map((p, idx) => (
          <div key={p.id} className="row" style={{ marginBottom: 6 }}>
            <span className="badge" style={{ background: '#eab308', color: '#000' }}>{idx + 1}</span>
            <input className="input" style={{ flex: 1 }} placeholder="Tên sản phẩm mới..." value={p.title} onChange={(e) => setProducts((prev) => prev.map((x) => x.id === p.id ? { ...x, title: e.target.value } : x))} />
            <button className="btn btn-danger" onClick={() => setProducts((prev) => prev.filter((x) => x.id !== p.id))}><Trash2 size={13} /></button>
          </div>
        ))}
      </div>

      {/* 3. Nhân vật */}
      <div className="card">
        <div className="card-title" style={{ color: '#facc15' }}>3. NHÂN VẬT</div>
        <div className="seg-group" style={{ marginBottom: 10 }}>
          {(['Giống video mẫu', 'Lộ mặt', 'POV (chỉ tay)'] as const).map((m) => (
            <button key={m} className={`seg-btn ${charMode === m ? 'active' : ''}`} onClick={() => setCharMode(m)}>{m}</button>
          ))}
        </div>
        <div>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>NHÂN VẬT (CHỌN NHIỀU, KHÔNG GIỚI HẠN)</div>
          {characters.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>Chưa có nhân vật — bấm Thư viện để thêm.</div>
          ) : (
            characters.map((c) => (
              <label key={c.id} className="row" style={{ gap: 6, fontSize: 12.5, marginBottom: 4, cursor: 'pointer' }}>
                <input type="checkbox" checked={castCharacterIds.includes(c.id)} onChange={(e) => (e.target.checked ? addCharacterToCast(c.id) : removeCharacterFromCast(c.id))} />
                <span>{c.name}</span>
              </label>
            ))
          )}
          <button className="btn btn-yellow" onClick={() => setShowCharModal(true)}>Thư viện</button>
        </div>
      </div>

      {/* 4. Bối cảnh */}
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <div className="card-title" style={{ margin: 0, color: '#facc15' }}>4. BỐI CẢNH (MỖI SẢN PHẨM × MỖI BỐI CẢNH 1 VIDEO, TỐI ĐA 10)</div>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>{bgList.length}/10</span>
        </div>
        <label className="btn" style={{ cursor: 'pointer' }}>
          <Plus size={14} /> + Tải ảnh bối cảnh (chọn nhiều)
          <input type="file" accept="image/*" multiple hidden onChange={(e) => setBgList((p) => [...p, ...Array.from(e.target.files || []).map((f) => f.name)].slice(0, 10))} />
        </label>
      </div>

      {/* 5. Tạo bản nháp theo mẫu */}
      <div className="card">
        <div className="card-title" style={{ color: '#facc15' }}>5. TẠO BẢN NHÁP KỊCH BẢN THEO CẤU TRÚC MẪU</div>
        <div className="row">
          <button className="btn btn-yellow" disabled={analyzing} onClick={handleAnalyzeSample}>
            <Sparkles size={14} /> {analyzing ? 'Đang tạo bản nháp...' : 'Tạo bản nháp theo mẫu'}
          </button>
          <button
            className="btn"
            disabled={!products.some((p) => p.scriptText.trim())}
            onClick={() => {
              const first = products.find((p) => p.scriptText.trim());
              if (!first) return;
              const lines = first.scriptText.split(/\n+/).filter((l) => l.trim() && !l.startsWith('['));
              const mapped = lines.slice(0, 6).map((l, idx) => ({
                id: `scene-clone-${Date.now()}-${idx + 1}`,
                index: idx + 1,
                visualPrompt: l,
                dialogue: l,
                hasProduct: true,
                muteOnMerge: false,
                imageApproved: false,
                status: 'pending' as const
              }));
              setScenes(mapped);
              setProjectMode('detail');
              setStudioStep('step1');
              addLog(`Đã đưa ${mapped.length} cảnh từ bản nháp "${first.title}" vào bảng cảnh Studio.`);
            }}
          >
            Đưa vào bảng cảnh Studio
          </button>
        </div>
      </div>

      {/* 6. Kiểm tra kịch bản & 7. Tạo video */}
      <div className="card">
        <div className="card-title" style={{ color: '#facc15' }}>6. KIỂM TRA KỊCH BẢN (SỬA ĐƯỢC) RỒI TẠO VIDEO</div>
        <div className="grid-3" style={{ marginBottom: 10 }}>
          <select className="select" value={scriptCfg.template} onChange={(e) => setScriptCfg((s) => ({ ...s, template: e.target.value }))}>
            <option value="Vấn đề → Giải pháp">Vấn đề → Giải pháp</option>
            <option value="Đập hộp">Đập hộp</option>
            <option value="Trước & Sau">Trước & Sau</option>
            <option value="Nấu ăn (công thức)">Nấu ăn (công thức)</option>
            <option value="Kể chuyện / Đạo lý">Kể chuyện / Đạo lý</option>
          </select>
          <select className="select" value={scriptCfg.aspectRatio} onChange={(e) => setScriptCfg((s) => ({ ...s, aspectRatio: e.target.value as any }))}>
            <option value="9:16">9:16 Dọc</option>
            <option value="16:9">16:9 Ngang YouTube</option>
          </select>
          <label className="row" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={tiktokSub} onChange={(e) => setTiktokSub(e.target.checked)} />
            <span>Có phụ đề kiểu TikTok</span>
          </label>
        </div>

        {products.map((p, idx) => (
          <div key={p.id} style={{ marginBottom: 10 }}>
            <label className="label">{idx + 1}. {p.title || 'Sản phẩm mới'}</label>
            <textarea
              className="textarea"
              style={{ minHeight: 120 }}
              value={p.scriptText}
              onChange={(e) => setProducts((prev) => prev.map((x) => x.id === p.id ? { ...x, scriptText: e.target.value } : x))}
              placeholder="Bấm 'Phân tích & Viết kịch bản' ở Bước 5 để sinh kịch bản theo video mẫu..."
            />
          </div>
        ))}

        <button className="btn btn-yellow" style={{ width: '100%', justifyContent: 'center', padding: '12px 16px' }} onClick={handleCreateVideos}>
          <Play size={15} /> 7. TẠO {products.length} VIDEO ({products.length} SẢN PHẨM)
        </button>
      </div>

      <CharacterLibraryModal open={showCharModal} onClose={() => setShowCharModal(false)} />
    </div>
  );
}
