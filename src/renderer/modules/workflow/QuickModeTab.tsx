import React, { useRef, useState } from 'react';
import { Plus, Trash2, Search, Square, Play, Eye, RotateCw } from 'lucide-react';
import { useApp, type QuickProduct, type QuickJob } from '../../core/AppContext';
import CharacterLibraryModal from '../../components/CharacterLibraryModal';
import UnassignedClipTray from './UnassignedClipTray';
import MuseJobActions from './MuseJobActions';
import { markUnacknowledgedQuickJobs } from '../../../shared/projectState';
import { parseProductLine, pickProductTitle } from '../../../shared/quickProductLine';

export default function QuickModeTab({ onOpenStudio }: { onOpenStudio?: () => void }) {
  const {
    activeProject,
    updateProjectById,
    characters,
    castCharacterIds,
    addCharacterToCast,
    removeCharacterFromCast,
    scriptCfg,
    setScriptCfg,
    museQueueWaitByJobId,
    addLog,
    bgMode,
    setBgMode,
    bgImage,
    setBgImage
  } = useApp();
  const api = (window as any).api;

  const products = activeProject.quickProducts || [];
  const jobs = (activeProject.quickJobs || []).filter((job) => job.variantIndex !== undefined || job.id.startsWith('qjob-'));
  const setProducts = (updater: (prev: QuickProduct[]) => QuickProduct[]) =>
    updateProjectById(activeProject.id, (p) => ({ ...p, quickProducts: updater(p.quickProducts || []) }));
  const setJobs = (updater: (prev: QuickJob[]) => QuickJob[]) =>
    updateProjectById(activeProject.id, (p) => ({ ...p, quickJobs: updater(p.quickJobs || []) }));

  const [linksText, setLinksText] = useState('');
  const [reading, setReading] = useState(false);
  const [rereadingId, setRereadingId] = useState<string | null>(null);
  const [noPriceMention, setNoPriceMention] = useState(true);
  const [variantsPerProd, setVariantsPerProd] = useState(1);
  const [showCharModal, setShowCharModal] = useState(false);
  const submittingProjects = useRef(new Set<string>());
  const [submitting, setSubmitting] = useState(false);

  // Dàn nhân vật Làm nhanh (không giới hạn số lượng): nhân vật đầu làm chính,
  // các nhân vật còn lại vẫn kèm vào prompt + payload để Muse giữ đúng mặt.
  // Trước đây dropdown chỉ chọn 1 nhân vật mà payload không hề mang theo
  // lockedCharacters — nay toàn bộ dàn đã chọn đều được gửi kèm.
  const cast = characters.filter((c) => castCharacterIds.includes(c.id));
  const castAnchor = cast.length > 0 && scriptCfg.cameraMode === 'Lộ mặt'
    ? ` Nhân vật: ${cast.map((c) => `${c.name} (${c.appearance}${c.faceLocked ? `, FACE-LOCK seed:${c.seed}` : ''})`).join(' + ')}.`
    : '';

  const handleReadLinks = async () => {
    // Không giới hạn số link (quyết định 02/12/2026): Vanzo khóa tối đa 10 link,
    // Nexus đọc lần lượt bao nhiêu link cũng được, lỗi từng link báo từng link.
    // Mỗi dòng có thể chứa cả tên/giá/hoa hồng + link (dạng affiliate) — tách URL
    // ra khỏi dòng, giữ tên/giá làm dữ liệu dự phòng khi đọc link thất bại.
    const lines = linksText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return addLog('Hãy dán ít nhất 1 link Shopee / TikTok Shop hợp lệ.', 'warning');
    const entries = lines.map(parseProductLine);
    const withUrl = entries.filter((e) => e.url);
    const withoutUrl = entries.filter((e) => !e.url);
    // Dòng không có link: thêm làm sản phẩm nhập tay với tên/giá đã tách từ dòng.
    for (const entry of withoutUrl) {
      if (!entry.title && !entry.price) continue;
      setProducts((prev) => [
        ...prev,
        {
          id: `qp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          url: '',
          title: entry.title || 'Sản phẩm',
          price: entry.price,
          description: '',
          images: [],
          selectedImages: [],
          note: '',
          commission: entry.commission
        }
      ]);
    }
    if (!withUrl.length) return;

    setReading(true);
    for (const entry of withUrl) {
      addLog(`[Làm nhanh] Đang đọc link: ${entry.url}`);
      const res = await api.shopRead(entry.url);
      if (res?.ok && res.product) {
        const p = res.product;
        setProducts((prev) => [
          ...prev,
          {
            id: `qp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            url: p.url,
            title: pickProductTitle(p.title, entry.title),
            price: p.price || entry.price,
            description: p.description || '',
            images: p.images || [],
            selectedImages: (p.images || []).slice(0, 5),
            note: '',
            commission: entry.commission
          }
        ]);
      } else {
        // Đọc link thất bại (vd link affiliate chưa hiện thông tin sản phẩm):
        // giữ lại tên/giá đã tách từ dòng làm dữ liệu dự phòng, không bỏ sản phẩm.
        // Người dùng thêm ảnh tay vào thẻ sản phẩm rồi vẫn tạo video được.
        addLog(`[Làm nhanh] Lỗi đọc link ${entry.url}: ${res?.error} — giữ lại tên/giá từ dòng đã dán.`, 'error');
        setProducts((prev) => [
          ...prev,
          {
            id: `qp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            url: entry.url,
            title: entry.title || 'Sản phẩm',
            price: entry.price,
            description: '',
            images: [],
            selectedImages: [],
            note: '',
            commission: entry.commission
          }
        ]);
      }
    }
    setReading(false);
  };

  const handleAddManual = () => {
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

  // Đọc lại 1 sản phẩm đã có link (như Vanzo): cập nhật tên/giá/mô tả/ảnh mới nhất,
  // giữ nguyên ghi chú của người dùng; ảnh đã chọn tay giữ lại nếu vẫn còn trong danh sách mới.
  const handleRereadProduct = async (prod: QuickProduct) => {
    if (!prod.url || rereadingId) return;
    setRereadingId(prod.id);
    addLog(`[Làm nhanh] Đang đọc lại link: ${prod.url}`);
    try {
      const res = await api.shopRead(prod.url);
      if (res?.ok && res.product) {
        const p = res.product;
        const images: string[] = p.images || [];
        setProducts((prev) =>
          prev.map((x) =>
            x.id === prod.id
              ? {
                  ...x,
                  title: pickProductTitle(p.title, x.title),
                  price: p.price || x.price,
                  description: p.description || x.description,
                  images,
                  selectedImages: x.selectedImages.filter((img) => images.includes(img)).slice(0, 5)
                }
              : x
          )
        );
        addLog(`[Làm nhanh] Đã đọc lại: ${p.title || prod.title}`);
      } else {
        addLog(`[Làm nhanh] Lỗi đọc lại link ${prod.url}: ${res?.error}`, 'error');
      }
    } finally {
      setRereadingId(null);
    }
  };

  const handleUploadBg = (file?: File) => {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      setBgImage(String(r.result || ''));
      setBgMode('reference');
    };
    r.readAsDataURL(file);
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

  const buildQueueEntry = (job: QuickJob, product: QuickProduct) => ({
    jobId: job.id,
    projectId: activeProject.id,
    productId: product.id,
    variantIndex: job.variantIndex || 1,
    title: product.title,
    slotId: `${product.id}-v${job.variantIndex || 1}`,
    aspectRatio: scriptCfg.aspectRatio,
    preferredAccountId: scriptCfg.preferredAccountId || 'auto',
    prompt: `Review sản phẩm: ${product.title}. ${product.description ? `Mô tả: ${product.description.slice(0, 500)} ` : ''}${noPriceMention ? 'Không nhắc giá trong video.' : `Giá: ${product.price}.`} ${product.note}${castAnchor}${activeProject.bgMode === 'reference' ? `\n${activeProject.bgDescription || activeProject.bgName}` : ''}`,
    backgroundRef: activeProject.bgMode === 'reference' ? { image: activeProject.bgImage, mediaId: activeProject.bgMediaId } : undefined,
    lockedCharacters: cast,
    lockedProductImages: product.selectedImages
  });

  const submitJobs = async (entries: { job: QuickJob; product: QuickProduct }[], fresh: boolean) => {
    const targetProjectId = activeProject.id;
    if (!entries.length || submittingProjects.current.has(targetProjectId)) return;
    submittingProjects.current.add(targetProjectId);
    setSubmitting(true);
    const submittedJobs = entries.map(({ job }) => job);
    const submittedIds = submittedJobs.map((job) => job.id);
    const submittedIdSet = new Set(submittedIds);
    try {
      if (fresh) {
        updateProjectById(targetProjectId, (project) => ({
          ...project,
          quickJobs: [...submittedJobs, ...project.quickJobs.filter((job) => !submittedIdSet.has(job.id))]
        }));
      }
      const receipt = await api.museEnqueueBatch(entries.map(({ job, product }) => buildQueueEntry(job, product)));
      if (!receipt?.ok || !Array.isArray(receipt.acknowledgedJobIds)) throw new Error('Không nhận được xác nhận từ hàng đợi Muse.');
      const acknowledgedIds = new Set<string>(receipt.acknowledgedJobIds);
      const confirmed = submittedIds.filter((id) => acknowledgedIds.has(id));
      if (confirmed.length < submittedIds.length) {
        updateProjectById(targetProjectId, (project) => ({
          ...project,
          quickJobs: markUnacknowledgedQuickJobs(project.quickJobs, submittedJobs, confirmed)
        }));
      }
      addLog(`[Làm nhanh] Muse xác nhận ${confirmed.length}/${submittedIds.length} việc (${receipt.queuedCount} mới xếp).`,
        confirmed.length < submittedIds.length ? 'warning' : 'info');
    } catch {
      updateProjectById(targetProjectId, (project) => ({
        ...project,
        quickJobs: markUnacknowledgedQuickJobs(project.quickJobs, submittedJobs, [])
      }));
      addLog('[Làm nhanh] Không nhận được xác nhận từ hàng đợi Muse. Kiểm tra các việc cần thử lại.', 'error');
    } finally {
      submittingProjects.current.delete(targetProjectId);
      setSubmitting(submittingProjects.current.size > 0);
    }
  };

  const handleStartBatch = async () => {
    if (!validProducts.length) {
      return addLog('Sản phẩm chưa có tên hoặc chưa chọn ảnh sẽ bị bỏ qua.', 'warning');
    }
    const countVariants = Math.max(1, Math.min(3, variantsPerProd || 1));
    const entries = validProducts.flatMap((product) => Array.from({ length: countVariants }, (_, index) => {
      const variantIndex = index + 1;
      const job: QuickJob = {
        id: crypto.randomUUID(),
        productId: product.id,
        variantIndex,
        title: countVariants > 1 ? `${product.title} (Biến thể ${variantIndex})` : product.title,
        status: 'queued',
        progress: 0,
        eta: 'Đang chờ tài khoản Muse',
        stepText: 'Đang gửi vào hàng đợi'
      };
      return { job, product };
    }));
    await submitJobs(entries, true);
  };

  const handleRetryJob = async (job: QuickJob) => {
    const product = products.find((item) => item.id === job.productId);
    if (!product) return addLog('Không tìm thấy sản phẩm nguồn để thử lại.', 'warning');
    await submitJobs([{
      job: { ...job, runId: undefined, laneId: undefined, status: 'queued', progress: 0, error: undefined, eta: 'Đang chờ tài khoản Muse', stepText: 'Đang gửi lại' },
      product
    }], true);
  };

  const handleResumeQueued = async () => {
    const queued = jobs.filter((job) => job.status === 'queued');
    const entries = queued.flatMap((job) => {
      const product = products.find((item) => item.id === job.productId);
      return product ? [{ job, product }] : [];
    });
    if (entries.length < queued.length) addLog('[Làm nhanh] Bỏ qua việc có sản phẩm nguồn đã bị xóa.', 'warning');
    await submitJobs(entries, false);
  };


  return (
    <>
      {onOpenStudio && (
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>
            Dán link sản phẩm, đọc link rồi tạo video hàng loạt — giống Vanzo.
          </span>
          <button className="btn" onClick={onOpenStudio}>Mở Studio (ghép / xuất)</button>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: 16, alignItems: 'start' }}>
      {/* Cột trái Làm nhanh */}
      <div className="card" style={{ marginBottom: 0 }}>
        <div style={{ textAlign: 'center', fontWeight: 800, color: '#f472b6', fontSize: 16, marginBottom: 4 }}>LÀM NHANH</div>
        <div style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--muted)', marginBottom: 14 }}>
          Cài đặt dùng chung cho cả lượt. Để mặc định là dùng được ngay.
        </div>

        <div style={{ fontSize: 11.5, fontWeight: 700, color: '#facc15', marginBottom: 6 }}>TRANG SÀN</div>
        <div className="row" style={{ marginBottom: 6 }}>
          <button className="btn" style={{ flex: 1, fontSize: 11.5 }} onClick={() => api.shopShow(true, 'https://shopee.vn/buyer/login')}>Đăng nhập Shopee</button>
          <button className="btn" style={{ flex: 1, fontSize: 11.5 }} onClick={() => api.shopShow(true, 'https://www.tiktok.com/login')}>Đăng nhập TikTok</button>
        </div>
        <div className="row" style={{ marginBottom: 14 }}>
          <button
            className="btn"
            style={{ flex: 1, fontSize: 11.5 }}
            title="Mở cửa sổ trình duyệt trang sản (cùng cửa sổ dùng để đăng nhập shop / xác minh captcha)"
            onClick={() => api.shopShow(true, products.find((p) => p.url)?.url || 'https://shopee.vn/')}
          >
            Mở trang sản
          </button>
          <button className="btn" style={{ flex: 1, fontSize: 11.5 }} onClick={() => api.shopShow(false)}>Ẩn trang sản</button>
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

        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: '#facc15', marginBottom: 6 }}>BỐI CẢNH</div>
          <div className="row" style={{ marginBottom: 6 }}>
            <button className={`btn ${bgMode === 'ai' ? 'btn-primary' : ''}`} style={{ flex: 1, fontSize: 11.5 }} onClick={() => setBgMode('ai')}>
              Bối cảnh: AI tự chọn
            </button>
            <label className={`btn ${bgMode === 'reference' ? 'btn-success' : ''}`} style={{ flex: 1, fontSize: 11.5, cursor: 'pointer', justifyContent: 'center' }}>
              + Bối cảnh (Chọn ảnh)
              <input type="file" accept="image/*" hidden onChange={(e) => handleUploadBg(e.target.files?.[0])} />
            </label>
          </div>
          {bgMode === 'reference' && bgImage ? (
            <img src={bgImage} alt="Bối cảnh tham chiếu" style={{ width: '100%', maxHeight: 110, objectFit: 'cover', borderRadius: 8 }} />
          ) : (
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Chọn "AI tự chọn" để dựng môi trường theo nội dung, hoặc tải ảnh bối cảnh để giữ không gian cố định.
            </div>
          )}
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
          <div className="card-title" style={{ color: '#facc15' }}>1. DÁN LINK SẢN PHẨM (SHOPEE / TIKTOK SHOP — KHÔNG GIỚI HẠN SỐ LINK)</div>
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
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{products.length} sản phẩm</span>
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
                {prod.url ? (
                  <>
                    <button className="btn" title="Đọc lại link để cập nhật tên/giá/mô tả/ảnh mới nhất" disabled={rereadingId === prod.id} onClick={() => void handleRereadProduct(prod)}>
                      <RotateCw size={13} /> {rereadingId === prod.id ? 'Đang đọc…' : 'Đọc lại'}
                    </button>
                    <button className="btn" title="Mở link sản phẩm trên cửa sổ trang sản" onClick={() => api.shopShow(true, prod.url)}>
                      <Eye size={13} /> Xem
                    </button>
                  </>
                ) : null}
                <button className="btn btn-danger" onClick={() => setProducts((p) => p.filter((x) => x.id !== prod.id))}><Trash2 size={13} /></button>
              </div>

              {prod.commission ? (
                <div style={{ fontSize: 11.5, color: '#4ade80', marginBottom: 8 }}>Hoa hồng: {prod.commission}</div>
              ) : null}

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
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 8, marginBottom: 4 }}>
                Mô tả đọc được từ shop (sửa được, tối đa 1500 ký tự) — gửi kèm cho Muse khi tạo video
              </div>
              <textarea
                className="textarea"
                style={{ minHeight: 52, fontSize: 12, marginBottom: 0 }}
                placeholder="Mô tả đọc được từ shop…"
                maxLength={1500}
                value={prod.description}
                onChange={(e) => setProducts((p) => p.map((x) => x.id === prod.id ? { ...x, description: e.target.value } : x))}
              />
            </div>
          ))}

          <button className="btn btn-yellow" style={{ width: '100%', justifyContent: 'center', padding: '12px 16px' }} disabled={submitting} onClick={handleStartBatch}>
            <Play size={15} /> 3. TẠO {validProducts.length * variantsPerProd} VIDEO CHO {validProducts.length} SẢN PHẨM
          </button>
        </div>

        <UnassignedClipTray key={activeProject.id} />

        {jobs.length > 0 && (
          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <div className="card-title" style={{ margin: 0, color: '#facc15' }}>
                HÀNG ĐỢI MUSE ({jobs.filter((j) => j.status === 'done').length}/{jobs.length} XONG)
              </div>
              <div className="row">
                {jobs.some((j) => j.status === 'queued') && (
                  <button className="btn btn-primary" disabled={submitting} onClick={handleResumeQueued}>Tiếp tục hàng đợi</button>
                )}
                <button
                  className="btn btn-danger"
                  disabled={submitting}
                  onClick={async () => {
                    try {
                      await Promise.all(jobs.filter((job) => job.status === 'queued' || job.status === 'running')
                        .map((job) => api.museCancelJob(job.id)));
                    } catch {
                      addLog('[Làm nhanh] Không gửi được yêu cầu hủy hàng đợi.', 'error');
                    }
                  }}
                >
                  Hủy hàng đợi
                </button>
              </div>
            </div>
            {jobs.map((j) => {
              const labelMap: Record<string, string> = {
                queued: 'Đang chờ',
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
                        <button className="btn btn-warning" disabled={submitting} onClick={() => handleRetryJob(j)}><RotateCw size={13} /> Thử lại</button>
                      )}
                      {(j.status === 'interrupted' || j.status === 'queued') && <MuseJobActions job={j} />}
                      {j.status === 'running' && (
                        <button className="btn" onClick={() => api.museCancelJob(j.id)}>Hủy</button>
                      )}
                      <button className="btn" onClick={() => api.museShow(j.laneId || 'lane-1', true)}><Eye size={13} /> Mở</button>
                      <button className="btn btn-danger" onClick={() => setJobs((p) => p.filter((x) => x.id !== j.id))}>Xoá</button>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: j.error ? 'var(--danger)' : 'var(--muted)', marginTop: 4 }}>
                    {j.error ? `${j.stepText}: ${j.error}` : j.status === 'queued' ? museQueueWaitByJobId.get(j.id)?.reason || j.stepText : j.stepText}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <CharacterLibraryModal open={showCharModal} onClose={() => setShowCharModal(false)} />
      </div>
    </>
  );
}
