import React, { useEffect, useRef, useState } from 'react';
import { X, Upload, Plus, Trash2, Lock, Unlock, Sparkles, Copy } from 'lucide-react';
import { useApp, type CharacterRef, type QuickJob } from '../core/AppContext';
import { markUnacknowledgedQuickJobs, resolveCastIds } from '../../shared/projectState';
import { VOICE_NAME_TO_PRESET, unmappedVoiceReason } from '../../shared/voiceNameMap';
import VoiceLibraryModal from './VoiceLibraryModal';

const PORTRAIT_ANGLES = ['Chính diện', 'Nghiêng 3/4 trái', 'Nghiêng 3/4 phải', 'Nghiêng hẳn', 'Toàn thân'];
const CHARACTER_MOODS = ['Tự nhiên, điềm đạm', 'Vui tươi, năng động', 'Chuyên gia, điềm tĩnh'];
const UNMAPPED_REGIONAL_VOICES = [
  'Bé gái Hà Nội',
  'Bé trai Hà Nội',
  'Nữ Miền Tây (Ngọt ngào)',
  'Nam Miền Tây (Thân thiện)'
];
const REGIONAL_VOICE_OPTIONS = [...Object.keys(VOICE_NAME_TO_PRESET), ...UNMAPPED_REGIONAL_VOICES];

export function generateCharacterFromIdea(ideaRaw: string, indexOffset = 1): CharacterRef {
  const idea = ideaRaw.trim();
  // Strip region/country names containing "nam" before detecting gender
  const genderText = idea.toLowerCase().replace(/miền\s*nam|phương\s*nam|việt\s*nam|nam\s*bộ/gi, ' ');
  const lower = idea.toLowerCase();

  const isMale = /\b(nam|anh|chú|ông|bác|trai|thiếu gia|hoàng tử|doanh nhân nam)\b/i.test(genderText);
  const isFemale = /\b(nữ|cô|chị|em gái|bà|gái|mẹ|nàng|kol nữ)\b/i.test(genderText);
  const gender: CharacterRef['gender'] = isMale && !isFemale ? 'Nam' : isFemale && !isMale ? 'Nữ' : 'Khác';

  const ageMatch = idea.match(/\b(\d{2})(?:\s*[-–]\s*(\d{2}))?\s*tuổi\b/i);
  const age = ageMatch ? (ageMatch[2] ? `${ageMatch[1]}-${ageMatch[2]}` : ageMatch[1]) : '24-28';

  let region: CharacterRef['region'] = 'Miền Bắc (Hà Nội)';
  if (/sài gòn|miền nam|nam bộ|tp\.?hcm/i.test(lower)) region = 'Miền Nam (Sài Gòn)';
  else if (/miền tây|cần thơ/i.test(lower)) region = 'Miền Tây';

  let mood: CharacterRef['mood'] = 'Tự nhiên, điềm đạm';
  if (/năng động|vui|genz|trẻ trung|sôi nổi/i.test(lower)) mood = 'Vui tươi, năng động';
  else if (/chuyên gia|doanh nhân|uy tín|trầm|cổ/i.test(lower)) mood = 'Chuyên gia, điềm tĩnh';

  const isAnimalSpeaking = /động vật|thú cưng|mèo|chó|vẹt|gấu|thỏ|cáo|hoạt hình|biết nói|nhép miệng/i.test(lower);

  const voice =
    gender === 'Nam'
      ? region.includes('Nam') ? 'Nam Sài Gòn (Ấm áp)' : 'Nam Hà Nội (Tâm sự)'
      : region.includes('Nam') ? 'Nữ Sài Gòn (Tự nhiên)' : 'Nữ Hà Nội (Bạn bè)';

  const shortName = idea.split(/[,.(]/)[0].trim().slice(0, 32) || `Nhân vật AI ${indexOffset}`;
  const seed = String(Math.floor(100000 + Math.random() * 899999));

  return {
    id: `char-ai-${Date.now()}`,
    name: shortName,
    gender,
    age,
    region,
    voice,
    mood,
    appearance: `${idea}. Ánh sáng studio rõ nét, trang phục và bối cảnh đồng bộ xuyên suốt các cảnh.`,
    faceDescription: `Khối khóa khuôn mặt (${gender}, ${age} tuổi): giữ nguyên đường nét gương mặt, kiểu tóc, màu da và trang phục theo seed ${seed} trong mọi góc máy.`,
    faceImages: [],
    seed,
    isAnimalSpeaking,
    locked: true,
    faceLocked: true
  };
}

export default function CharacterLibraryModal({ open, onClose, onUseCharacter }: { open: boolean; onClose: () => void; onUseCharacter?: (character: CharacterRef) => void }) {
  const {
    characters,
    setCharacters,
    projects,
    activeProject,
    castCharacterIds,
    addCharacterToCast,
    removeCharacterFromCast,
    updateProjectById,
    addLog
  } = useApp();
  const [editingId, setEditingId] = useState(characters[0]?.id || '');
  const [search, setSearch] = useState('');
  const [ideaInput, setIdeaInput] = useState('');
  const [draftChar, setDraftChar] = useState<CharacterRef | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState('');
  const [pickingVoice, setPickingVoice] = useState(false);
  const [portraitError, setPortraitError] = useState('');
  const submittingPortrait = useRef(false);
  // Bản nháp sửa nhân vật: sửa trong form chỉ đổi bản nháp, chỉ khi bấm
  // "Lưu nhân vật" (hoặc "Xong") mới ghi vào thư viện — giống form Vanzo.
  // Trước đây mọi ô nhập gọi updateChar → setCharacters ngay, không có nút
  // lưu, người dùng không biết đã lưu hay chưa.
  const [editDraft, setEditDraft] = useState<CharacterRef | null>(null);

  const filteredChars = characters.filter(
    (c) => !search.trim() || c.name.toLowerCase().includes(search.toLowerCase()) || c.appearance.toLowerCase().includes(search.toLowerCase())
  );
  const current = characters.find((c) => c.id === editingId) || filteredChars[0] || characters[0];
  const shown = editDraft ?? current;
  const isDirty = !!editDraft && !!current && JSON.stringify(editDraft) !== JSON.stringify(current);

  useEffect(() => {
    setEditDraft(current || null);
  }, [editingId, current]);

  useEffect(() => {
    setPortraitError('');
  }, [current?.id]);

  if (!open) return null;

  const muse = (window as any).api;
  const portraitJobs = projects.flatMap((project) => project.quickJobs
    .filter((job) => job.portraitCharacterId === shown?.id && !job.portraitReviewed)
    .map((job) => ({ projectId: project.id, job })));
  const activePortraitJobs = portraitJobs.filter(({ job }) => job.portraitImageUrl ||
    ['queued', 'running', 'interrupted'].includes(job.status));
  const portrait = activePortraitJobs.find(({ job }) => job.portraitImageUrl) || activePortraitJobs[0];
  const failedPortrait = [...portraitJobs].reverse().find(({ job }) => job.status === 'failed')?.job;
  const canAddFace = (shown?.faceImages || []).length < 5;

  const handleGeneratePortrait = async () => {
    if (!shown || !canAddFace || portrait || submittingPortrait.current) return;
    const projectId = activeProject.id;
    const faceCount = (shown.faceImages || []).length;
    const jobs: QuickJob[] = PORTRAIT_ANGLES.slice(faceCount).map((angle) => ({
      id: crypto.randomUUID(), portraitCharacterId: shown.id, portraitAngle: angle, kind: 'image',
      productId: '', title: 'Chân dung ' + shown.name + ' · ' + angle,
      status: 'queued', progress: 0, eta: '', stepText: 'Chờ tài khoản Muse',
      prompt: [
        'Tạo một ảnh tham chiếu duy nhất. Chỉ trả ảnh, không chèn chữ hay ghép nhiều khung.',
        angle === 'Toàn thân' ? 'Chụp từ đầu đến chân, mặt nhìn rõ.' : 'Chụp chân dung góc ' + angle.toLowerCase() + ', mặt nhìn rõ.',
        'Nền đơn giản, ánh sáng đều. Giữ nguyên mặt, tóc và trang phục theo ảnh tham chiếu nếu có.',
        [shown.name, shown.gender, shown.age + ' tuổi', shown.mood, shown.appearance, shown.faceDescription].filter(Boolean).join('. '),
        'FACE-LOCK seed:' + shown.seed
      ].join('\n')
    }));
    submittingPortrait.current = true;
    setPortraitError('');
    updateProjectById(projectId, (project) => ({
      ...project,
      quickJobs: [...project.quickJobs.map((job) => job.portraitCharacterId === shown.id && job.status === 'failed'
        ? { ...job, portraitReviewed: true } : job), ...jobs]
    }));
    let acknowledged: string[] = [];
    try {
      const result = await muse?.museEnqueueBatch?.(jobs.map((job) => ({
        jobId: job.id, projectId, kind: job.kind, title: job.title, prompt: job.prompt, aspectRatio: '9:16',
        preferredAccountId: activeProject.scriptCfg.preferredAccountId || 'auto', lockedCharacters: [shown]
      })));
      if (result?.ok) {
        acknowledged = result.acknowledgedJobIds ?? (result.queuedCount === jobs.length ? jobs.map(({ id }) => id) : []);
      }
      if (jobs.some(({ id }) => !acknowledged.includes(id))) {
        throw new Error('Muse chỉ xác nhận ' + acknowledged.length + '/' + jobs.length + ' ảnh. Có thể thử lại phần còn thiếu.');
      }
    } catch (error) {
      updateProjectById(projectId, (project) => ({
        ...project, quickJobs: markUnacknowledgedQuickJobs(project.quickJobs, jobs, acknowledged)
      }));
      setPortraitError(error instanceof Error ? error.message : 'Không xếp được việc tạo chân dung.');
    } finally {
      submittingPortrait.current = false;
    }
  };

  const reviewPortrait = (accept: boolean) => {
    if (!portrait || !shown || (accept && (!canAddFace || !portrait.job.portraitImageUrl))) return;
    if (accept && portrait.job.portraitImageUrl) {
      const faceImages = [...new Set([...(shown.faceImages || []), portrait.job.portraitImageUrl])];
      const next = { ...shown, faceLocked: true, faceImages };
      setCharacters(characters.map((item) => item.id === next.id ? next : item));
      setEditDraft(next);
    }
    updateProjectById(portrait.projectId, (project) => ({
      ...project, quickJobs: project.quickJobs.map((job) => job.id === portrait.job.id
        ? { ...job, portraitImageUrl: undefined, portraitReviewed: true } : job)
    }));
  };

  const importPortrait = async () => {
    if (!portrait?.job.runId) return;
    try {
      const { job, projectId } = portrait;
      const result = job.status === 'interrupted'
        ? await muse?.museImportInterruptedResult?.(projectId, job.id, job.runId)
        : await muse?.museImportResult?.(job.id, job.runId);
      if (!result?.ok && !result?.canceled) setPortraitError(result?.error || 'Không nạp được ảnh chân dung.');
    } catch {
      setPortraitError('Không nạp được ảnh chân dung.');
    }
  };

  const patchDraft = (patch: Partial<CharacterRef>) => {
    const base = editDraft ?? current;
    if (base) setEditDraft({ ...base, ...patch });
  };

  const handleSaveCharacter = () => {
    if (!editDraft) return;
    if (!editDraft.name.trim()) {
      addLog('Vui lòng nhập tên nhân vật trước khi lưu.', 'warning');
      return;
    }
    const saved = { ...editDraft, name: editDraft.name.trim() };
    setCharacters(characters.map((c) => (c.id === saved.id ? saved : c)));
    setEditDraft(saved);
    addLog(`Đã lưu nhân vật "${saved.name}" (Seed ${saved.seed}).`);
  };

  const handleSaveAndClose = () => {
    if (editDraft && current && isDirty && editDraft.name.trim()) {
      const saved = { ...editDraft, name: editDraft.name.trim() };
      setCharacters(characters.map((c) => (c.id === saved.id ? saved : c)));
    }
    onClose();
  };

  const handleRevertDraft = () => {
    if (current) setEditDraft(current);
  };

  const handleGenerateFromIdea = () => {
    if (!ideaInput.trim()) {
      addLog('Vui lòng nhập ý tưởng nhân vật trước khi tạo.', 'warning');
      return;
    }
    const created = generateCharacterFromIdea(ideaInput, characters.length + 1);
    setDraftChar(created);
  };

  const handleSaveDraftChar = () => {
    if (!draftChar) return;
    setCharacters([draftChar, ...characters]);
    setEditingId(draftChar.id);
    if (onUseCharacter) onUseCharacter(draftChar);
    else addCharacterToCast(draftChar.id);
    setDraftChar(null);
    setIdeaInput('');
    addLog(`Đã lưu hồ sơ nhân vật "${draftChar.name}" (Seed ${draftChar.seed}) — chưa tạo ảnh chân dung.`);
  };

  const handleUploadFaces = async (id: string, files: FileList | null) => {
    if (!files || !files.length) return;
    const base = (editDraft && editDraft.id === id ? editDraft : null) || characters.find((c) => c.id === id);
    if (!base) return;
    const readFile = (f: File) =>
      new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || ''));
        r.onerror = () => resolve('');
        r.readAsDataURL(f);
      });
    const available = Math.max(0, 5 - (base.faceImages?.length || 0));
    const selected = Array.from(files).slice(0, available);
    const newUrls = (await Promise.all(selected.map(async (file) => {
      try {
        const data = await readFile(file);
        if (!data) return '';
        const saved = await muse?.media?.save?.(id, 'image', `${crypto.randomUUID()}-${file.name}`, data);
        return saved?.ok ? saved.mediaUrl || '' : '';
      } catch {
        return '';
      }
    }))).filter(Boolean);
    if (newUrls.length < selected.length) addLog('Không lưu được một số ảnh tham chiếu nhân vật.', 'warning');
    if (newUrls.length) {
      setEditDraft((draft) => draft?.id === id
        ? { ...draft, faceImages: [...(draft.faceImages || []), ...newUrls].slice(0, 5) }
        : draft);
    }
  };
  const handleAdd = () => {
    const c: CharacterRef = {
      id: `char-${Date.now()}`,
      name: `Nhân vật ${characters.length + 1}`,
      gender: 'Nữ',
      age: '25-30',
      region: 'Miền Bắc (Hà Nội)',
      voice: 'Nữ Hà Nội (Chuẩn)',
      mood: 'Tự nhiên, điềm đạm',
      appearance: 'Áo sơ mi trắng, tóc dài, trang điểm nhẹ',
      faceDescription: 'Gương mặt sắc nét, giữ nguyên đường nét giữa các cảnh',
      faceImages: [],
      seed: String(Math.floor(100000 + Math.random() * 899999)),
      isAnimalSpeaking: false,
      locked: true,
      faceLocked: true
    };
    setCharacters([...characters, c]);
    setEditingId(c.id);
  };

  const handleDeleteChar = (charId: string) => {
    const affected = projects.filter(
      (p) => resolveCastIds(p).includes(charId)
    );
    if (affected.length > 0 && deleteConfirmId !== charId) {
      setDeleteConfirmId(charId);
      return;
    }
    const remaining = characters.filter((c) => c.id !== charId);
    const fallbackId = remaining[0]?.id || '';
    for (const p of affected) {
      updateProjectById(p.id, (prev) => ({
        ...prev,
        castCharacterIds: (prev.castCharacterIds || []).filter((x) => x !== charId)
      }));
    }
    setCharacters(remaining);
    setDeleteConfirmId('');
    setEditingId(fallbackId);
  };

  return (
    <><div className="modal-backdrop" onClick={handleSaveAndClose}>
      <div className="modal-card character-library-modal" role="dialog" aria-modal="true" aria-label="Thư viện nhân vật"
        onClick={(e) => e.stopPropagation()}>
        <div className="row character-library-header">
          <div style={{ fontSize: 15, fontWeight: 800, color: '#facc15' }}>THƯ VIỆN NHÂN VẬT ({characters.length})</div>
          <input
            className="input"
            style={{ width: 220, padding: '5px 10px', fontSize: 12 }}
            placeholder="Tìm theo tên hoặc ngoại hình..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="row">
            <button className="btn btn-ruby" onClick={handleAdd}><Plus size={14} /> Thêm nhân vật</button>
            <button className="btn" style={{ padding: 4 }} aria-label="Đóng thư viện nhân vật" onClick={handleSaveAndClose}><X size={15} /></button>
          </div>
        </div>

        <div className="card" style={{ padding: 10, marginBottom: 12, borderColor: '#eab308', background: 'rgba(234, 179, 8, 0.06)' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#facc15', marginBottom: 6 }}>
            <Sparkles size={13} /> TỰ TẠO NHÂN VẬT AI CHỈ BẰNG Ý TƯỞNG
          </div>
          <div className="row">
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="VD: Cô gái 22 tuổi tóc ngắn năng động review mỹ phẩm, giọng miền Nam..."
              value={ideaInput}
              onChange={(e) => setIdeaInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleGenerateFromIdea(); }}
            />
            <button className="btn btn-yellow" onClick={handleGenerateFromIdea}>
              <Sparkles size={13} /> Tạo hồ sơ từ ý tưởng
            </button>
          </div>
          {draftChar && (
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#eab308', marginBottom: 6 }}>
                Rà lại thông số suy ra trước khi lưu (chưa tạo ảnh chân dung):
              </div>
              <div className="grid-3" style={{ gap: 6, marginBottom: 8 }}>
                <input className="input" value={draftChar.name} onChange={(e) => setDraftChar({ ...draftChar, name: e.target.value })} />
                <select className="select" value={draftChar.gender} onChange={(e) => setDraftChar({ ...draftChar, gender: e.target.value as any })}>
                  <option value="Nữ">Nữ</option>
                  <option value="Nam">Nam</option>
                  <option value="Khác">Khác</option>
                </select>
                <select className="select" value={draftChar.region} onChange={(e) => setDraftChar({ ...draftChar, region: e.target.value as any })}>
                  <option value="Miền Bắc (Hà Nội)">Miền Bắc (Hà Nội)</option>
                  <option value="Miền Nam (Sài Gòn)">Miền Nam (Sài Gòn)</option>
                  <option value="Miền Tây">Miền Tây</option>
                </select>
              </div>
              <div className="row" style={{ marginBottom: 8, gap: 12, flexWrap: 'wrap' }}>
                <select className="select" style={{ width: 220 }} aria-label="Biểu cảm mặc định bản nháp" value={draftChar.mood} onChange={(e) => setDraftChar({ ...draftChar, mood: e.target.value })}>
                  {CHARACTER_MOODS.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
                <label className="row" style={{ cursor: 'pointer', fontSize: 12 }}>
                  <input type="checkbox" checked={Boolean(draftChar.isAnimalSpeaking)} onChange={(e) => setDraftChar({ ...draftChar, isAnimalSpeaking: e.target.checked })} />
                  <span>Nhân vật là động vật biết nói (nhép miệng như người)</span>
                </label>
              </div>
              <div className="row">
                <button className="btn btn-success" onClick={handleSaveDraftChar}>Lưu hồ sơ vào thư viện</button>
                <button className="btn" onClick={() => setDraftChar(null)}>Hủy bản nháp</button>
              </div>
            </div>
          )}
        </div>

        <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 6 }}>
          {filteredChars.map((c) => {
            const inCast = castCharacterIds.includes(c.id);
            return (
              <button
                key={c.id}
                className={`btn ${current?.id === c.id ? 'btn-yellow' : ''}`}
                onClick={() => setEditingId(c.id)}
              >
                {c.name} {inCast ? '✓' : ''}
              </button>
            );
          })}
        </div>

        {shown && (
          <div className="character-library-fields">
            <div>
              <label className="label">ẢNH KHUÔN MẶT (1–5 ẢNH, GÓC KHÁC NHAU GIÚP GIỮ MẶT TỐT HƠN)</label>
              <div className="row" style={{ marginBottom: 10 }}>
                {(shown.faceImages || []).map((img, i) => (
                  <div key={i} style={{ position: 'relative' }}>
                    <img src={img} alt="face" style={{ width: 78, height: 78, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }} />
                    <button
                      onClick={() => patchDraft({ faceImages: (shown.faceImages || []).filter((_, idx) => idx !== i) })}
                      style={{ position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: '50%', border: 'none', background: 'var(--danger)', color: '#fff', cursor: 'pointer', fontSize: 11 }}
                      title="Gỡ ảnh này"
                    >
                      ×
                    </button>
                  </div>
                ))}
                <label className="btn" style={{ width: 78, height: 78, flexDirection: 'column', justifyContent: 'center', cursor: 'pointer' }} title="Thêm 3–5 ảnh để giữ mặt: 1 chính diện, 1 nghiêng 3/4, 1 nghiêng hẳn, 1 toàn thân. Ảnh phải cùng người, cùng kiểu tóc, cùng độ tuổi. Quá 5 ảnh không giữ mặt tốt hơn.">
                  <Upload size={16} />
                  <span style={{ fontSize: 11 }}>Tải ảnh</span>
                  <input type="file" accept="image/*" multiple hidden onChange={(e) => handleUploadFaces(shown.id, e.target.files)} />
                </label>
              </div>
              <div className="row" style={{ marginBottom: 10 }}>
                <button className={`btn ${shown.faceLocked ? 'btn-warning' : ''}`} onClick={() => patchDraft({ faceLocked: !shown.faceLocked })}>
                  {shown.faceLocked ? <Lock size={13} /> : <Unlock size={13} />} Khóa khuôn mặt xuyên suốt
                </button>
              </div>
              <div className="card" style={{ padding: 8, marginBottom: 10 }}>
                <label className="label">BỘ ẢNH THAM CHIẾU ({(shown.faceImages || []).length}/5)</label>
                <button type="button" className="btn btn-yellow" disabled={!canAddFace || Boolean(portrait)}
                  onClick={() => void handleGeneratePortrait()}><Sparkles size={13} />
                  {(shown.faceImages || []).length === 0 ? 'Tạo bộ 5 ảnh bằng Muse' : 'Tạo các ảnh còn thiếu bằng Muse'}
                </button>
                <small style={{ display: 'block', marginTop: 6 }}>{PORTRAIT_ANGLES.join(' · ')}</small>
                {!canAddFace && <small>Đã đủ 5 ảnh tham chiếu. Gỡ một ảnh nếu muốn thay.</small>}
                {activePortraitJobs.length > 0 && <ul style={{ paddingLeft: 18 }}>
                  {activePortraitJobs.map(({ job }) => <li key={job.id}>{job.portraitAngle} · {job.stepText}</li>)}
                </ul>}
                {portrait && <p role="status">{portrait.job.portraitAngle} · {portrait.job.stepText}</p>}
                {portrait?.job.portraitImageUrl ? (
                  <>
                    <img src={portrait.job.portraitImageUrl} alt="Chân dung Muse chờ duyệt"
                      style={{ maxWidth: '100%', maxHeight: 250, objectFit: 'contain' }} />
                    <div className="row" style={{ gap: 6 }}>
                      <button type="button" className="btn btn-yellow" disabled={!canAddFace} onClick={() => reviewPortrait(true)}>Dùng ảnh này</button>
                      <button type="button" className="btn" onClick={() => reviewPortrait(false)}>Bỏ ảnh</button>
                    </div>
                  </>
                ) : portrait && (
                  <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                    {portrait.job.runId && portrait.job.status !== 'queued' &&
                      <button type="button" className="btn" onClick={() => void importPortrait()}>Nạp ảnh kết quả Muse</button>}
                    {portrait.job.status === 'interrupted' ?
                      <button type="button" className="btn" onClick={() => reviewPortrait(false)}>Bỏ lần chạy</button> :
                      <button type="button" className="btn" onClick={() => void muse?.museCancelJob?.(portrait.job.id)}>Hủy việc</button>}
                  </div>
                )}
                {(portraitError || failedPortrait) && <p role="alert">{portraitError || failedPortrait?.error || failedPortrait?.stepText}</p>}
              </div>
              {(shown.faceImages || []).length === 0 && (
                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 10, padding: 8, border: '1px dashed var(--border)', borderRadius: 6 }}>
                  <div style={{ marginBottom: 6 }}>
                    Chưa có ảnh khuôn mặt — có thể tải 1–5 ảnh góc khác nhau hoặc sao chép mô tả để tạo ảnh chân dung mẫu.
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{ fontSize: 11 }}
                    onClick={() => {
                      const prompt = `Ảnh chân dung chính diện rõ mặt nền sạch: ${shown.name}, ${shown.gender}, ${shown.age} tuổi, biểu cảm ${shown.mood}. ${shown.appearance}. ${shown.faceDescription}`;
                      navigator.clipboard?.writeText?.(prompt);
                      addLog(`Đã sao chép mô tả tạo chân dung cho "${shown.name}".`);
                    }}
                  >
                    <Copy size={12} /> Sao chép mô tả tạo chân dung
                  </button>
                </div>
              )}
              <label className="label">Face Seed cố định</label>
              <input className="input" value={shown.seed} onChange={(e) => patchDraft({ seed: e.target.value })} />
            </div>

            <div>
              <label className="label">TÊN GỌI</label>
              <input className="input" style={{ marginBottom: 8 }} value={shown.name} onChange={(e) => patchDraft({ name: e.target.value })} />
              <div className="grid-2" style={{ marginBottom: 8 }}>
                <div>
                  <label className="label">GIỚI TÍNH</label>
                  <select className="select" value={shown.gender} onChange={(e) => patchDraft({ gender: e.target.value as any })}>
                    <option value="Nữ">Nữ</option>
                    <option value="Nam">Nam</option>
                    <option value="Khác">Khác</option>
                  </select>
                </div>
                <div>
                  <label className="label">ĐỘ TUỔI</label>
                  <input className="input" value={shown.age} onChange={(e) => patchDraft({ age: e.target.value })} />
                </div>
              </div>
              <div className="grid-2" style={{ marginBottom: 8 }}>
                <div>
                  <label className="label">VÙNG MIỀN</label>
                  <select className="select" value={shown.region} onChange={(e) => patchDraft({ region: e.target.value as any })}>
                    <option value="Miền Bắc (Hà Nội)">Miền Bắc (Hà Nội)</option>
                    <option value="Miền Nam (Sài Gòn)">Miền Nam (Sài Gòn)</option>
                    <option value="Miền Tây">Miền Tây</option>
                  </select>
                </div>
                <div>
                  <label className="label">GIỌNG</label>
                  {!shown.voiceBinding && (
                    <select
                      className="select"
                      aria-label="Chọn giọng vùng miền cho nhân vật"
                      style={{ marginBottom: 4 }}
                      value={REGIONAL_VOICE_OPTIONS.includes(shown.voice) ? shown.voice : ''}
                      onChange={(e) => {
                        if (e.target.value) patchDraft({ voice: e.target.value });
                      }}
                    >
                      <option value="">— Chọn nhanh giọng vùng miền —</option>
                      {REGIONAL_VOICE_OPTIONS.map((v) => (
                        <option key={v} value={v}>
                          {v}{VOICE_NAME_TO_PRESET[v] ? '' : ' (chưa có giọng)'}
                        </option>
                      ))}
                    </select>
                  )}
                  <input className="input" aria-label="Giọng nhân vật" value={shown.voice} readOnly={Boolean(shown.voiceBinding)}
                    onChange={(e) => patchDraft({ voice: e.target.value })} />
                  {!shown.voiceBinding && unmappedVoiceReason(shown.voice) && (
                    <div style={{ fontSize: 11, color: 'var(--warning)', marginTop: 3 }}>
                      ⚠ {shown.voice}: {unmappedVoiceReason(shown.voice)}
                    </div>
                  )}
                  <div className="row" style={{ gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                    <button className="btn" onClick={() => setPickingVoice(true)}>{shown.voiceBinding ? 'Đổi giọng đã khóa' : 'Chọn & khóa giọng'}</button>
                    {shown.voiceBinding && <button className="btn" onClick={() => patchDraft({ voiceBinding: undefined })}>Bỏ khóa giọng</button>}
                  </div>
                  {shown.voiceBinding && <small>{shown.voiceBinding.provider} · {shown.voiceBinding.voiceId}</small>}
                </div>
              </div>
              <div className="grid-2" style={{ marginBottom: 8, alignItems: 'center' }}>
                <div>
                  <label className="label">BIỂU CẢM MẶC ĐỊNH</label>
                  <select className="select" aria-label="Biểu cảm mặc định" value={shown.mood} onChange={(e) => patchDraft({ mood: e.target.value })}>
                    {CHARACTER_MOODS.map((m) => <option key={m} value={m}>{m}</option>)}
                    {!CHARACTER_MOODS.includes(shown.mood) && <option value={shown.mood}>{shown.mood}</option>}
                  </select>
                </div>
                <label className="row" style={{ cursor: 'pointer', fontSize: 12, paddingTop: 14 }}>
                  <input type="checkbox" checked={Boolean(shown.isAnimalSpeaking)} onChange={(e) => patchDraft({ isAnimalSpeaking: e.target.checked })} />
                  <span>Động vật biết nói (nhép miệng như người)</span>
                </label>
              </div>
              <label className="label">TRANG PHỤC, PHONG CÁCH</label>
              <input className="input" style={{ marginBottom: 12 }} value={shown.appearance} onChange={(e) => patchDraft({ appearance: e.target.value })} />
              {deleteConfirmId === shown.id && (
                <div style={{ fontSize: 12, color: '#facc15', marginBottom: 8 }}>
                  ⚠ Nhân vật này đang được dùng ở:{' '}
                  {projects.filter((p) => resolveCastIds(p).includes(shown.id)).map((p) => p.name).join(', ')}.
                  Bấm Xóa lần nữa để gỡ nhân vật khỏi các dự án đó.
                </div>
              )}
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                {characters.length > 1 && (
                  <button className="btn btn-danger" onClick={() => handleDeleteChar(shown.id)}>
                    <Trash2 size={14} /> {deleteConfirmId === shown.id ? 'Xác nhận xóa' : 'Xóa'}
                  </button>
                )}
                {castCharacterIds.includes(shown.id) ? (
                  <button className="btn" onClick={() => removeCharacterFromCast(shown.id)}>
                    Gỡ khỏi dàn ({activeProject.name})
                  </button>
                ) : (
                  <button className="btn btn-ruby" onClick={() => onUseCharacter ? onUseCharacter(characters.find((item) => item.id === shown.id) ?? shown) : addCharacterToCast(shown.id)}>
                    Dùng trong dự án ({activeProject.name})
                  </button>
                )}
                {isDirty && (
                  <span style={{ marginRight: 'auto', fontSize: 12, color: '#facc15' }}>• Chưa lưu thay đổi</span>
                )}
                {isDirty && (
                  <button className="btn" onClick={handleRevertDraft}>
                    Hủy thay đổi
                  </button>
                )}
                <button className="btn btn-yellow" onClick={handleSaveCharacter}>
                  Lưu nhân vật
                </button>
                <button className="btn" onClick={handleSaveAndClose}>
                  Xong
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
    <VoiceLibraryModal open={pickingVoice} onClose={() => setPickingVoice(false)} onPick={(voice) =>
      patchDraft({ voice: voice.name, voiceBinding: { provider: voice.provider, voiceId: voice.voiceId, name: voice.name } })} />
    </>
  );
}
