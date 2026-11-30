import React, { useState } from 'react';
import {
  Zap,
  Sliders,
  Copy,
  Users,
  Plus,
  Trash2,
  Lock,
  Unlock,
  Upload,
  Globe,
  Search,
  Image as ImageIcon,
  ArrowRight
} from 'lucide-react';
import { useApp, type CharacterRef } from '../../core/AppContext';

export default function Step1SetupTab() {
  const {
    projectMode,
    setProjectMode,
    product,
    setProduct,
    characters,
    setCharacters,
    castCharacterIds,
    addCharacterToCast,
    removeCharacterFromCast,
    bgMode,
    setBgMode,
    bgImage,
    setBgImage,
    canAccessTab,
    setActiveTab,
    addLog
  } = useApp();

  const api = (window as any).api;
  const [loadingShop, setLoadingShop] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);

  const handleReadProduct = async () => {
    if (!product.url.trim()) return;
    setLoadingShop(true);
    addLog(`Đọc sản phẩm từ: ${product.url}`);
    const res = await api.shopRead(product.url.trim());
    setLoadingShop(false);
    if (res?.ok && res.product) {
      const p = res.product;
      setProduct((prev) => ({
        ...prev,
        url: p.url,
        title: p.title || prev.title,
        price: p.price || prev.price,
        description: p.description || prev.description,
        images: p.images?.length ? p.images : prev.images,
        lockedImages: p.images?.length ? p.images.slice(0, 5) : prev.lockedImages
      }));
      addLog(`Đã lấy ${p.images?.length || 0} ảnh sản phẩm: ${p.title}`);
    } else {
      addLog(res?.error || 'Lỗi đọc sản phẩm', 'error');
    }
  };

  const handleUploadProduct = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.forEach((f) => {
      const r = new FileReader();
      r.onload = () => {
        const url = String(r.result || '');
        setProduct((prev) => ({
          ...prev,
          images: [...prev.images, url],
          lockedImages: prev.lockedImages.length < 5 ? [...prev.lockedImages, url] : prev.lockedImages
        }));
      };
      r.readAsDataURL(f);
    });
  };

  const toggleLockSp = (img: string) => {
    setProduct((prev) => ({
      ...prev,
      lockedImages: prev.lockedImages.includes(img)
        ? prev.lockedImages.filter((x) => x !== img)
        : prev.lockedImages.length < 5 ? [...prev.lockedImages, img] : prev.lockedImages
    }));
  };

  const addNewCharacter = () => {
    const c: CharacterRef = {
      id: `char-${Date.now()}`,
      name: `Nhân vật ${characters.length + 1}`,
      gender: 'Nữ',
      age: '25',
      region: 'Miền Bắc (Hà Nội)',
      voice: 'Nữ Hà Nội (Chuẩn)',
      mood: 'Tự nhiên, điềm đạm',
      appearance: 'Trang phục gọn gàng, bối cảnh sáng tự nhiên',
      faceDescription: 'Gương mặt sắc nét, giữ nguyên đường nét giữa các cảnh',
      faceImages: [],
      seed: String(Math.floor(100000 + Math.random() * 899999)),
      locked: true,
      faceLocked: true
    };
    setCharacters([...characters, c]);
    addCharacterToCast(c.id);
  };

  const updateChar = (id: string, patch: Partial<CharacterRef>) => {
    setCharacters(characters.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleUploadCharFaces = (id: string, files: FileList | null) => {
    if (!files) return;
    Array.from(files)
      .slice(0, 5)
      .forEach((f) => {
        const r = new FileReader();
        r.onload = () => {
          const target = characters.find((c) => c.id === id);
          if (!target) return;
          updateChar(id, { faceImages: [...(target.faceImages || []), String(r.result || '')].slice(0, 5) });
        };
        r.readAsDataURL(f);
      });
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

  const nextGate = canAccessTab('step2');

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Bước 1: Chế độ dự án & Tư liệu tham chiếu</h1>
          <div className="page-sub">Chọn cách làm video, thiết lập Nhân vật (Face-Lock), Sản phẩm (SP1–SP5) & Bối cảnh</div>
        </div>
        <button
          className="btn btn-primary"
          disabled={!nextGate.allowed}
          title={!nextGate.allowed ? nextGate.reason : 'Sang Bước 2'}
          onClick={() => setActiveTab('step2')}
        >
          Sang Bước 2: Kịch bản & Giọng đọc <ArrowRight size={15} />
        </button>
      </div>

      {/* 2. Chọn cách làm dự án */}
      <div className="card">
        <div className="card-title">Cách làm dự án</div>
        <div className="grid-3">
          {[
            { id: 'quick', label: 'Làm nhanh', desc: 'Nhập tối đa 10 link Shopee/TikTok Shop để chạy hàng loạt', icon: Zap },
            { id: 'detail', label: 'Chi tiết', desc: 'Tải ảnh, duyệt kịch bản & ảnh từng cảnh trước khi tạo video', icon: Sliders },
            { id: 'clone', label: 'Sao chép ý tưởng', desc: 'Phân tích video mẫu (tối đa 10 video song song) sang sản phẩm mới', icon: Copy }
          ].map((m) => {
            const Icon = m.icon;
            const active = projectMode === m.id;
            return (
              <div
                key={m.id}
                onClick={() => setProjectMode(m.id as any)}
                style={{
                  border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                  background: active ? 'rgba(59,130,246,0.12)' : 'var(--bg)',
                  borderRadius: 10,
                  padding: 12,
                  cursor: 'pointer'
                }}
              >
                <div className="row" style={{ marginBottom: 4 }}>
                  <Icon size={16} />
                  <strong>{m.label}</strong>
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{m.desc}</div>
              </div>
            );
          })}
        </div>

        {projectMode === 'quick' && (
          <div style={{ marginTop: 12 }}>
            <label className="label">Danh sách tối đa 10 liên kết Shopee / TikTok Shop (mỗi dòng 1 link)</label>
            <textarea
              className="textarea"
              placeholder="https://shopee.vn/...\nhttps://www.tiktok.com/view/product/..."
              value={product.quickLinks}
              onChange={(e) => setProduct((p) => ({ ...p, quickLinks: e.target.value }))}
            />
          </div>
        )}
      </div>

      {/* 3. Tư liệu tham chiếu: Nhân vật & Bối cảnh */}
      <div className="grid-2">
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <div className="card-title" style={{ margin: 0 }}><Users size={16} /> Nhân vật tham chiếu</div>
            <button className="btn" onClick={() => setShowLibrary((v) => !v)}>
              {showLibrary ? 'Đóng Thư viện' : 'Mở Thư viện'}
            </button>
          </div>
          <div>
            <label className="label">Nhân vật trong video (chọn nhiều, không giới hạn)</label>
            {characters.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Chưa có nhân vật — bấm "Thêm nhân vật" trong Thư viện bên dưới. Không chọn ai = quay POV (không lộ mặt).</div>
            ) : (
              characters.map((c) => (
                <label key={c.id} className="row" style={{ gap: 8, marginBottom: 6, cursor: 'pointer', fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={castCharacterIds.includes(c.id)}
                    onChange={(e) => (e.target.checked ? addCharacterToCast(c.id) : removeCharacterFromCast(c.id))}
                  />
                  <span>{c.name} ({c.gender}, {c.age}t){c.faceLocked ? ' · Khóa mặt' : ''}</span>
                </label>
              ))
            )}
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>Không chọn nhân vật nào = quay POV (không lộ mặt). Thứ tự nhân vật giữ cố định theo danh sách này trong mọi prompt.</div>
          </div>

          {showLibrary && (
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Thư viện nhân vật ({characters.length})</span>
                <button className="btn btn-success" onClick={addNewCharacter}><Plus size={14} /> Thêm nhân vật</button>
              </div>
              {characters.map((c) => (
                <div key={c.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginBottom: 8, background: 'var(--bg)' }}>
                  <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                    <input className="input" style={{ width: '42%' }} value={c.name} onChange={(e) => updateChar(c.id, { name: e.target.value })} />
                    <div className="row">
                      <button className={`btn ${c.faceLocked ? 'btn-warning' : ''}`} onClick={() => updateChar(c.id, { faceLocked: !c.faceLocked })}>
                        {c.faceLocked ? <Lock size={12} /> : <Unlock size={12} />} Khóa mặt
                      </button>
                      <label className="btn" style={{ cursor: 'pointer' }} title="Thêm 3–5 ảnh để giữ mặt: 1 chính diện, 1 nghiêng 3/4, 1 nghiêng hẳn, 1 toàn thân. Ảnh phải cùng người, cùng kiểu tóc, cùng độ tuổi. Quá 5 ảnh không giữ mặt tốt hơn.">
                        <Upload size={12} /> 1–5 Ảnh mặt ({c.faceImages?.length || 0})
                        <input type="file" accept="image/*" multiple hidden onChange={(e) => handleUploadCharFaces(c.id, e.target.files)} />
                      </label>
                      {characters.length > 1 && (
                        <button className="btn btn-danger" onClick={() => setCharacters(characters.filter((x) => x.id !== c.id))}>
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid-3" style={{ marginBottom: 6 }}>
                    <select className="select" value={c.gender} onChange={(e) => updateChar(c.id, { gender: e.target.value as any })}>
                      <option value="Nữ">Nữ</option>
                      <option value="Nam">Nam</option>
                      <option value="Khác">Khác</option>
                    </select>
                    <input className="input" placeholder="Tuổi" value={c.age} onChange={(e) => updateChar(c.id, { age: e.target.value })} />
                    <input className="input" placeholder="Seed" value={c.seed} onChange={(e) => updateChar(c.id, { seed: e.target.value })} />
                  </div>
                  <input className="input" placeholder="Trang phục / Phong cách / Khuôn mặt..." value={c.appearance} onChange={(e) => updateChar(c.id, { appearance: e.target.value })} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-title"><ImageIcon size={16} /> Bối cảnh tham chiếu</div>
          <div className="row" style={{ marginBottom: 10 }}>
            <button className={`btn ${bgMode === 'ai' ? 'btn-primary' : ''}`} onClick={() => setBgMode('ai')}>
              Bối cảnh: AI tự chọn
            </button>
            <label className={`btn ${bgMode === 'reference' ? 'btn-success' : ''}`} style={{ cursor: 'pointer' }}>
              <Plus size={14} /> + Bối cảnh (Chọn ảnh)
              <input type="file" accept="image/*" hidden onChange={(e) => handleUploadBg(e.target.files?.[0])} />
            </label>
          </div>
          {bgMode === 'reference' && bgImage ? (
            <img src={bgImage} alt="bg" style={{ width: '100%', maxHeight: 150, objectFit: 'cover', borderRadius: 8 }} />
          ) : (
            <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
              Chọn "AI tự chọn" để dựng môi trường theo nội dung, hoặc tải ảnh bối cảnh để giữ không gian cố định.
            </div>
          )}
        </div>
      </div>

      {/* Sản phẩm SP1–SP5 + Đọc Shopee/TikTok */}
      <div className="card">
        <div className="card-title"><Globe size={16} /> Sản phẩm (SP1–SP5 & Đọc Shopee/TikTok)</div>
        <div className="row" style={{ marginBottom: 10 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="Dán link Shopee hoặc TikTok Shop..."
            value={product.url}
            onChange={(e) => setProduct((p) => ({ ...p, url: e.target.value }))}
          />
          <button className="btn btn-primary" disabled={loadingShop} onClick={handleReadProduct}>
            <Search size={14} /> {loadingShop ? 'Đang đọc...' : 'Đọc sản phẩm'}
          </button>
          <button className="btn" onClick={() => api.shopShow(true, 'https://shopee.vn/buyer/login')}>Mở Shopee/TikTok</button>
          <label className="btn btn-success" style={{ cursor: 'pointer' }} title="Thêm 4–5 ảnh để giữ đúng sản phẩm: 1 chính diện, 1 bên hông, 1 mặt sau hoặc nhãn, 1 cận cảnh chi tiết (logo, chất liệu, khóa...). Thêm ảnh so kích thước hoặc ảnh đang dùng nếu cần. Ảnh phải cùng một sản phẩm, cùng màu, cùng phiên bản.">
            <Plus size={14} /> + Sản phẩm
            <input type="file" accept="image/*" multiple hidden onChange={handleUploadProduct} />
          </label>
        </div>

        <div className="grid-2" style={{ marginBottom: 10 }}>
          <input className="input" placeholder="Tên sản phẩm (bắt buộc để sang Bước 2)..." value={product.title} onChange={(e) => setProduct((p) => ({ ...p, title: e.target.value }))} />
          <input className="input" placeholder="Giá bán / Ưu đãi..." value={product.price} onChange={(e) => setProduct((p) => ({ ...p, price: e.target.value }))} />
        </div>

        <div className="row" style={{ marginBottom: 10 }}>
          {[0, 1, 2, 3, 4].map((slotIdx) => {
            const img = product.lockedImages[slotIdx];
            return (
              <div
                key={slotIdx}
                style={{
                  width: 110,
                  height: 110,
                  borderRadius: 8,
                  border: `2px dashed ${img ? 'var(--success)' : 'var(--border)'}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  background: 'var(--bg)'
                }}
              >
                {img ? <img src={img} alt={`SP${slotIdx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span className="badge">SP{slotIdx + 1}</span>}
              </div>
            );
          })}
        </div>

        {product.images.length > 0 && (
          <div className="thumb-grid">
            {product.images.map((img, i) => {
              const locked = product.lockedImages.includes(img);
              return (
                <div key={i} className={`thumb-card ${locked ? 'selected' : ''}`} onClick={() => toggleLockSp(img)}>
                  <img src={img} alt={`p-${i}`} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
