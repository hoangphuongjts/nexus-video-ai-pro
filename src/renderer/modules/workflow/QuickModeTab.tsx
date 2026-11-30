import React, { useState } from 'react';
import { Plus, Trash2, Search, Square, Play, Eye, RotateCw } from 'lucide-react';
import { useApp, type QuickProduct, type QuickJob } from '../../core/AppContext';
import CharacterLibraryModal from '../../components/CharacterLibraryModal';

export default function QuickModeTab() {
  const {
    activeProject,
    updateProjectById,
    characters,
    castCharacterIds,
    addCharacterToCast,
    removeCharacterFromCast,
    scriptCfg,
    setScriptCfg,
    unassignedClips,
    assignUnassignedClip,
    addLog
  } = useApp();
  const api = (window as any).api;

  const products = activeProject.quickProducts || [];
  const jobs = activeProject.quickJobs || [];
  const setProducts = (updater: (prev: QuickProduct[]) => QuickProduct[]) =>
    updateProjectById(activeProject.id, (p) => ({ ...p, quickProducts: updater(p.quickProducts || []) }));
  const setJobs = (updater: (prev: QuickJob[]) => QuickJob[]) =>
    updateProjectById(activeProject.id, (p) => ({ ...p, quickJobs: updater(p.quickJobs || []) }));

  const [linksText, setLinksText] = useState('');
  const [reading, setReading] = useState(false);
  const [noPriceMention, setNoPriceMention] = useState(true);
  const [variantsPerProd, setVariantsPerProd] = useState(1);
  const [showCharModal, setShowCharModal] = useState(false);

  // Dàn nhân vật Làm nhanh (không giới hạn số lượng): nhân vật đầu làm chính,
  // các nhân vật còn lại vẫn kèm vào prompt + payload để Muse giữ đúng mặt.
  // Trước đây dropdown chỉ chọn 1 nhân vật mà payload không hề mang theo
  // lockedCharacters — nay toàn bộ dàn đã chọn đều được gửi kèm.
  const cast = characters.filter((c) => castCharacterIds.includes(c.id));
  const castAnchor = cast.length > 0 && scriptCfg.cameraMode === 'Lộ mặt'
    ? ` Nhân vật: ${cast.map((c) => `${c.name} (${c.appearance}${c.faceLocked ? `, FACE-LOCK seed:${c.seed}` : ''})`).join(' + ')}.`
    : '';

  const handleReadLinks = async () => {
    const urls = linksText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^https?:\/\//i.test(l))
      .slice(0, 10);
    if (!urls.length) return addLog('Hãy dán ít nhất 1 link Shopee / TikTok Shop hợp lệ.', 'warning');

    setReading(true);
    for (const url of urls) {
      addLog(`[Làm nhanh] Đang đọc link: ${url}`);
      const res = await api.shopRead(url);
      if (res?.ok && res.product) {
        const p = res.product;
        setProducts((prev) => [
          ...prev,
          {
            id: `qp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            url: p.url,
            title: p.title || 'Sản phẩm',
            price: p.price || '',
            description: p.description || '',
            images: p.images || [],
            selectedImages: (p.images || []).slice(0, 5),
            note: ''
          }
        ]);
      } else {
        addLog(`[Làm nhanh] Lỗi đọc link ${url}: ${res?.error}`, 'error');
      }
    }
    setReading(false);
  };

  const handleAddManual = () => {
    if (products.length >= 10) return;
    setProducts((prev) => [
      ...prev,
      {
        id: `qp-${Date.now()}`,
        url: '',
        title: '',
        price: '',
        description: '',
        images: [],
        selectedImages: [],
        note: ''
      }
    ]);
  };

  const toggleImage = (prodId: string, img: string) => {
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id !== prodId) return p;
        const exists = p.selectedImages.includes(img);
        if (exists) return { ...p, selectedImages: p.selectedImages.filter((x) => x !== img) };
        if (p.selectedImages.length >= 5) return p; // tối đa 5 ảnh gửi Muse
        return { ...p, selectedImages: [...p.selectedImages, img] };
      })
    );
  };

  const handleUploadProdImg = (prodId: string, files: FileList | null) => {
    if (!files) return;
    Array.from(files).forEach((f) => {
      const r = new FileReader();
      r.onload = () => {
        const url = String(r.result || '');
        setProducts((prev) =>
          prev.map((p) =>
            p.id === prodId
              ? {
                  ...p,
                  images: [...p.images, url],
                  selectedImages: p.selectedImages.length < 5 ? [...p.selectedImages, url] : p.selectedImages
                }
              : p
          )
        );
      };
      r.readAsDataURL(f);
    });
  };

  const validProducts = products.filter((p) => p.title.trim() && p.selectedImages.length > 0);

  const handleStartBatch = async () => {
    if (!validProducts.length) {
      return addLog('Sản phẩm chưa có tên hoặc chưa chọn ảnh sẽ bị bỏ qua.', 'warning');
    }
    const targetProjectId = activeProject.id;
    const countVariants = Math.max(1, Math.min(3, variantsPerProd || 1));
    const newJobs: QuickJob[] = [];
    const batchPayload: any[] = [];
    for (const p of validProducts) {
      for (let v = 1; v <= countVariants; v++) {
        const jobId = `qjob-${Date.now()}-${p.id}-v${v}`;
        newJobs.push({
          id: jobId,
          productId: p.id,
          variantIndex: v,
          title: countVariants > 1 ? `${p.title} (Biến thể ${v})` : p.title,
          status: 'queued',
          progress: 0,
          eta: 'Đang chờ lane',
          stepText: 'Chờ lane'
        });
        batchPayload.push({
          jobId,
          projectId: targetProjectId,
          productId: p.id,
          variantIndex: v,
          title: p.title,
          slotId: `${p.id}-v${v}`,
          aspectRatio: scriptCfg.aspectRatio,
          prompt: `Review sản phẩm: ${p.title}. ${noPriceMention ? 'Không nhắc giá trong video.' : `Giá: ${p.price}.`} ${p.note}${castAnchor}`,
          lockedCharacters: cast,
          lockedProductImages: p.selectedImages
        });
      }
    }
    setJobs((prev) => [...newJobs, ...prev]);

    const res = await api.museEnqueueBatch(batchPayload);
    addLog(`[Làm nhanh] Đã xếp hàng ${res?.queuedCount ?? newJobs.length} tác vụ vào 2 lane cho dự án ${targetProjectId}.`);
  };

  const handleRetryJob = async (job: QuickJob) => {
    const prod = products.find((p) => p.id === job.productId);
    if (!prod) return addLog('Không tìm thấy sản phẩm nguồn để thử lại.', 'warning');
    const targetProjectId = activeProject.id;
    updateProjectById(targetProjectId, (proj) => ({
      ...proj,
      quickJobs: proj.quickJobs.map((j) =>
        j.id === job.id ? { ...j, status: 'queued', progress: 0, error: undefined, eta: 'Đang chờ lane', stepText: 'Chờ lane (thử lại)' } : j
      )
    }));
    await api.museEnqueueBatch([
      {
        jobId: job.id,
        projectId: targetProjectId,
        productId: prod.id,
        variantIndex: job.variantIndex || 1,
        title: prod.title,
        slotId: `${prod.id}-v${job.variantIndex || 1}`,
        aspectRatio: scriptCfg.aspectRatio,
        prompt: `Review sản phẩm: ${prod.title}. ${noPriceMention ? 'Không nhắc giá trong video.' : `Giá: ${prod.price}.`} ${prod.note}${castAnchor}`,
        lockedCharacters: cast,
        lockedProductImages: prod.selectedImages
      }
    ]);
    addLog(`[Làm nhanh] Đã đưa riêng tác vụ "${job.title}" vào hàng đợi thử lại.`);
  };

  const handleResumeQueued = async () => {
    const queued = jobs.filter((j) => j.status === 'queued');
    if (!queued.length) return;
    const payload = queued
      .map((j) => {
        const prod = products.find((p) => p.id === j.productId);
        if (!prod) return null;
        return {
          jobId: j.id,
          projectId: activeProject.id,
          productId: prod.id,
          variantIndex: j.variantIndex || 1,
          title: prod.title,
          slotId: `${prod.id}-v${j.variantIndex || 1}`,
          aspectRatio: scriptCfg.aspectRatio,
          prompt: `Review sản phẩm: ${prod.title}. ${noPriceMention ? 'Không nhắc giá trong video.' : `Giá: ${prod.price}.`} ${prod.note}${castAnchor}`,
          lockedCharacters: cast,
          lockedProductImages: prod.selectedImages
        };
      })
      .filter(Boolean);
    if (payload.length) {
      await api.museEnqueueBatch(payload);
      addLog(`[Làm nhanh] Đã tiếp tục xếp hàng ${payload.length} tác vụ đang chờ.`);
    }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: 16, alignItems: 'start' }}>
      {/* Cột trái Làm nhanh */}
      <div className="card" style={{ marginBottom: 0 }}>
        <div style={{ textAlign: 'center', fontWeight: 800, color: '#f472b6', fontSize: 16, marginBottom: 4 }}>LÀM NHANH</div>
        <div style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--muted)', marginBottom: 14 }}>
          Cài đặt dùng chung cho cả lượt. Để mặc định là dùng được ngay.
        </div>

        <div style={{ fontSize: 11.5, fontWeight: 700, color: '#facc15', marginBottom: 6 }}>TRANG SÀN</div>
        <div className="row" style={{ marginBottom: 14 }}>
          <button className="btn" style={{ flex: 1, fontSize: 11.5 }} onClick={() => api.shopShow(true, 'https://shopee.vn/buyer/login')}>Đăng nhập Shopee</button>
          <button className="btn" style={{ flex: 1, fontSize: 11.5 }} onClick={() => api.shopShow(true, 'https://www.tiktok.com/login')}>Đăng nhập TikTok</button>
        </div>

        <div style={{ fontSize: 11.5, fontWeight: 700, color: '#facc15', marginBottom: 6 }}>CƠ BẢN • NHÂN VẬT</div>
        <div className="seg-group" style={{ marginBottom: 8 }}>
          <button className={`seg-btn ${scriptCfg.cameraMode === 'Lộ mặt' ? 'active' : ''}`} onClick={() => setScriptCfg((s) => ({ ...s, cameraMode: 'Lộ mặt' }))}>Có người review</button>
          <button className={`seg-btn ${scriptCfg.cameraMode === 'POV' ? 'active' : ''}`} onClick={() => setScriptCfg((s) => ({ ...s, cameraMode: 'POV' }))}>POV (chỉ tay)</button>
        </div>

        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: '#facc15', marginBottom: 6 }}>NHÂN VẬT (CHỌN NHIỀU, KHÔNG GIỚI HẠN)</div>
          {characters.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>Chưa có nhân vật — bấm Thư viện để thêm. Không chọn ai = AI tự chọn / POV.</div>
          ) : (
            characters.map((c) => (
              <label key={c.id} className="row" style={{ gap: 6, fontSize: 12.5, marginBottom: 4, cursor: 'pointer' }}>
                <input type="checkbox" checked={castCharacterIds.includes(c.id)} onChange={(e) => (e.target.checked ? addCharacterToCast(c.id) : removeCharacterFromCast(c.id))} />
                <span>{c.name}</span>
              </label>
            ))
          )}
          <button className="btn" onClick={() => setShowCharModal(true)}>Thư viện</button>
        </div>

        <label className="label">MẪU KỊCH BẢN</label>
        <select className="select" style={{ marginBottom: 8 }} value={scriptCfg.template} onChange={(e) => setScriptCfg((s) => ({ ...s, template: e.target.value }))}>
          <option value="Review sản phẩm">Review sản phẩm</option>
          <option value="Review sản phẩm (có TVC)">Review sản phẩm (có TVC)</option>
          <option value="Người dẫn + cảnh sản phẩm">Người dẫn + cảnh sản phẩm</option>
        </select>

        <div className="grid-2" style={{ marginBottom: 8 }}>
          <div>
            <label className="label">SỐ CẢNH / VIDEO</label>
            <select className="select" value={scriptCfg.sceneCount} onChange={(e) => setScriptCfg((s) => ({ ...s, sceneCount: Number(e.target.value) }))}>
              <option value={3}>3 cảnh (~30s)</option>
              <option value={6}>6 cảnh (~60s)</option>
            </select>
          </div>
          <div>
            <label className="label">TỶ LỆ</label>
            <select className="select" value={scriptCfg.aspectRatio} onChange={(e) => setScriptCfg((s) => ({ ...s, aspectRatio: e.target.value as any }))}>
              <option value="9:16">9:16</option>
              <option value="16:9">16:9 YouTube</option>
            </select>
          </div>
        </div>

        <label className="label">SỐ PHIÊN BẢN MỖI SẢN PHẨM</label>
        <select className="select" style={{ marginBottom: 10 }} value={variantsPerProd} onChange={(e) => setVariantsPerProd(Number(e.target.value))}>
          <option value={1}>1 video</option>
          <option value={2}>2 video</option>
          <option value={3}>3 video</option>
        </select>

        <label className="row" style={{ cursor: 'pointer', fontSize: 12.5 }}>
          <input type="checkbox" checked={noPriceMention} onChange={(e) => setNoPriceMention(e.target.checked)} />
          <span>Không nhắc giá trong video (affiliate)</span>
        </label>
      </div>

      {/* Cột phải Làm nhanh */}
      <div>
        <div className="card">
          <div className="card-title" style={{ color: '#facc15' }}>1. DÁN LINK SẢN PHẨM (SHOPEE / TIKTOK SHOP, TỐI ĐA 10)</div>
          <textarea
            className="textarea"
            style={{ marginBottom: 10 }}
            placeholder={"Mỗi dòng 1 link, VD:\nhttps://shopee.vn/...\nhttps://www.tiktok.com/view/product/..."}
            value={linksText}
            onChange={(e) => setLinksText(e.target.value)}
          />
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row">
              <button className="btn btn-yellow" disabled={reading} onClick={handleReadLinks}><Search size={14} /> Đọc link</button>
              {reading && <button className="btn btn-danger" onClick={() => { api.shopStop(); setReading(false); }}><Square size={14} /> Dừng đọc link</button>}
              <button className="btn" onClick={handleAddManual}><Plus size={14} /> Nhập tay 1 sản phẩm</button>
            </div>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{products.length}/10 sản phẩm</span>
          </div>
        </div>

        <div className="card">
          <div className="card-title" style={{ color: '#facc15' }}>2. KIỂM TRA SẢN PHẨM (BẤM ẢNH ĐỂ CHỌN / BỎ, TỐI ĐA 5 ẢNH GỬI MUSE)</div>
          {products.map((prod, idx) => (
            <div key={prod.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 12, marginBottom: 10, background: 'var(--bg)' }}>
              <div className="row" style={{ marginBottom: 10 }}>
                <span className="badge" style={{ background: '#eab308', color: '#000', fontWeight: 700 }}>{idx + 1}</span>
                <input className="input" style={{ flex: 1 }} placeholder="Tên sản phẩm" value={prod.title} onChange={(e) => setProducts((p) => p.map((x) => x.id === prod.id ? { ...x, title: e.target.value } : x))} />
                <input className="input" style={{ width: 130 }} placeholder="Giá" value={prod.price} onChange={(e) => setProducts((p) => p.map((x) => x.id === prod.id ? { ...x, price: e.target.value } : x))} />
                <button className="btn btn-danger" onClick={() => setProducts((p) => p.filter((x) => x.id !== prod.id))}><Trash2 size={13} /></button>
              </div>

              <div className="row" style={{ marginBottom: 10 }}>
                {prod.images.map((img, i) => {
                  const selIdx = prod.selectedImages.indexOf(img);
                  const selected = selIdx >= 0;
                  return (
                    <div
                      key={i}
                      onClick={() => toggleImage(prod.id, img)}
                      style={{
                        position: 'relative',
                        width: 78,
                        height: 78,
                        borderRadius: 8,
                        overflow: 'hidden',
                        cursor: 'pointer',
                        border: `2px solid ${selected ? '#eab308' : 'var(--border)'}`,
                        opacity: selected ? 1 : 0.45
                      }}
                    >
                      <img src={img} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      {selected && (
                        <span style={{ position: 'absolute', top: 4, right: 4, background: '#eab308', color: '#000', borderRadius: 999, width: 18, height: 18, fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {selIdx + 1}
                        </span>
                      )}
                    </div>
                  );
                })}
                <label className="btn" style={{ width: 78, height: 78, flexDirection: 'column', justifyContent: 'center', cursor: 'pointer' }} title="Thêm 4–5 ảnh để giữ đúng sản phẩm: 1 chính diện, 1 bên hông, 1 mặt sau hoặc nhãn, 1 cận cảnh chi tiết (logo, chất liệu, khóa...). Thêm ảnh so kích thước hoặc ảnh đang dùng nếu cần. Ảnh phải cùng một sản phẩm, cùng màu, cùng phiên bản.">
                  <Plus size={16} />
                  <span style={{ fontSize: 11 }}>Ảnh</span>
                  <input type="file" accept="image/*" multiple hidden onChange={(e) => handleUploadProdImg(prod.id, e.target.files)} />
                </label>
              </div>

              <input
                className="input"
                placeholder="Lưu ý cho Muse (không bắt buộc), VD: chỉ quay màu hồng, nhấn mạnh freeship..."
                value={prod.note}
                onChange={(e) => setProducts((p) => p.map((x) => x.id === prod.id ? { ...x, note: e.target.value } : x))}
              />
            </div>
          ))}

          <button className="btn btn-yellow" style={{ width: '100%', justifyContent: 'center', padding: '12px 16px' }} onClick={handleStartBatch}>
            <Play size={15} /> 3. TẠO {validProducts.length * variantsPerProd} VIDEO CHO {validProducts.length} SẢN PHẨM
          </button>
        </div>

        {unassignedClips.length > 0 && (
          <div className="card" style={{ borderColor: 'var(--warning)' }}>
            <div className="card-title" style={{ color: '#facc15' }}>CLIP CHỜ GÁN ({unassignedClips.length})</div>
            {unassignedClips.map((c) => (
              <div key={c.id} className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontSize: 12 }}>{c.name} ({c.workName})</span>
                <button className="btn btn-yellow" onClick={() => assignUnassignedClip(c.id, activeProject.id)}>
                  Gán vào dự án này
                </button>
              </div>
            ))}
          </div>
        )}

        {jobs.length > 0 && (
          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <div className="card-title" style={{ margin: 0, color: '#facc15' }}>
                HÀNG ĐỢI 2 LANE ({jobs.filter((j) => j.status === 'done').length}/{jobs.length} XONG)
              </div>
              <div className="row">
                {jobs.some((j) => j.status === 'queued') && (
                  <button className="btn btn-primary" onClick={handleResumeQueued}>Tiếp tục hàng đợi</button>
                )}
                <button
                  className="btn btn-danger"
                  onClick={async () => {
                    await api.museCancelAll(activeProject.id);
                    setJobs((prev) => prev.map((x) => (x.status === 'queued' || x.status === 'running' ? { ...x, status: 'canceled', stepText: 'Đã hủy' } : x)));
                  }}
                >
                  Hủy hàng đợi
                </button>
              </div>
            </div>
            {jobs.map((j) => {
              const labelMap: Record<string, string> = {
                queued: 'Chờ lane',
                running: 'Đang chạy',
                done: 'Hoàn tất',
                failed: 'Lỗi',
                canceled: 'Đã hủy',
                interrupted: 'Cần xử lý'
              };
              const badgeClass =
                j.status === 'done'
                  ? 'badge-green'
                  : j.status === 'failed' || j.status === 'interrupted'
                    ? 'badge-amber'
                    : j.status === 'canceled'
                      ? 'badge-red'
                      : '';
              return (
                <div key={j.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginBottom: 8, background: 'var(--bg)' }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <div className="row">
                      <span className={`badge ${badgeClass}`} style={j.status === 'running' ? { background: '#eab308', color: '#000' } : undefined}>
                        {labelMap[j.status] || j.status}
                      </span>
                      <strong>{j.title}</strong>
                      {j.laneId && <span className="badge">{j.laneId}</span>}
                    </div>
                    <div className="row">
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{j.progress}% • {j.eta}</span>
                      {(j.status === 'failed' || j.status === 'interrupted') && (
                        <button className="btn btn-warning" onClick={() => handleRetryJob(j)}><RotateCw size={13} /> Thử lại</button>
                      )}
                      {(j.status === 'queued' || j.status === 'running') && (
                        <button className="btn" onClick={() => api.museCancelJob(j.id)}>Hủy</button>
                      )}
                      <button className="btn" onClick={() => api.museShow(j.laneId || 'lane-1', true)}><Eye size={13} /> Mở</button>
                      <button className="btn btn-danger" onClick={() => setJobs((p) => p.filter((x) => x.id !== j.id))}>Xoá</button>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: j.error ? 'var(--danger)' : 'var(--muted)', marginTop: 4 }}>
                    {j.error ? `${j.stepText}: ${j.error}` : j.stepText}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <CharacterLibraryModal open={showCharModal} onClose={() => setShowCharModal(false)} />
    </div>
  );
}
