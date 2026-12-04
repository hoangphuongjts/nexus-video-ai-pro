import React, { useEffect, useRef, useState } from 'react';
import { X, Volume2, Plus, Trash2, CheckCircle2 } from 'lucide-react';
import { useApp } from '../core/AppContext';
import { BROKEN_VOICE_ID_FIXES } from '../../shared/voiceNameMap';
import { KOKORO_VOICES, KOKORO_PREVIEW_TEXTS, kokoroVoiceLabel, isKokoroVoiceId, kokoroVoiceLanguage } from '../../shared/kokoroVoices';

export interface VoicePreset {
  id: string;
  name: string;
  provider: 'vieneu' | 'elevenlabs' | 'cit' | 'windows';
  voiceId: string;
  region: string;
  description: string;
}

// Preset offline (VieNeu/CIT dùng chung engine VieNeu-TTS v3 Turbo, 48 kHz): voiceId là
// tên preset có dấu, đã test ra tiếng thật (batch test 25/25, báo cáo test giọng 30/11/2026
// §8.1). CIT Voice Studio là app desktop miễn phí chạy offline, API ở cổng 8001 —
// voiceId 'cit-vi-female'/'cit-vi-male' của bản cũ không tồn tại, đã sửa thành tên preset.
const DEFAULT_VOICES: VoicePreset[] = [
  {
    id: 'vp-vieneu-hn-nu',
    name: 'Nữ Hà Nội (Bạn bè)',
    provider: 'vieneu',
    voiceId: 'Trúc Ly',
    region: 'Miền Bắc (Hà Nội)',
    description: 'VieNeu-TTS v3 Turbo • Trúc Ly (Nữ Bắc, tự nhiên) • Offline, miễn phí — cần mở server VieNeu (cổng 8000)'
  },
  {
    id: 'vp-vieneu-sg-nu',
    name: 'Nữ Sài Gòn (Chuyên nghiệp)',
    provider: 'vieneu',
    voiceId: 'Thùy Dung',
    region: 'Miền Nam (Sài Gòn)',
    description: 'VieNeu-TTS v3 Turbo • Thùy Dung (Nữ Nam, tin tức) • Offline, miễn phí — cần mở server VieNeu (cổng 8000)'
  },
  {
    id: 'vp-vieneu-hn-nam',
    name: 'Nam Hà Nội (Tâm sự)',
    provider: 'vieneu',
    voiceId: 'Thiện Minh',
    region: 'Miền Bắc (Hà Nội)',
    description: 'VieNeu-TTS v3 Turbo • Thiện Minh (Nam Bắc, kể chuyện) • Offline, miễn phí — cần mở server VieNeu (cổng 8000)'
  },
  {
    id: 'vp-vieneu-ngoc-huyen',
    name: 'Nữ Hà Nội (Chuẩn)',
    provider: 'vieneu',
    voiceId: 'Ngọc Huyền',
    region: 'Miền Bắc (Hà Nội)',
    description: 'VieNeu-TTS v3 Turbo • Ngọc Huyền (Nữ Bắc, chuẩn) • Offline, miễn phí'
  },
  {
    id: 'vp-vieneu-doan-trang',
    name: 'Nữ Hà Nội (Dịu dàng)',
    provider: 'vieneu',
    voiceId: 'Đoan Trang',
    region: 'Miền Bắc (Hà Nội)',
    description: 'VieNeu-TTS v3 Turbo • Đoan Trang (Nữ Bắc, dịu dàng) • Offline, miễn phí'
  },
  {
    id: 'vp-vieneu-hai-dang',
    name: 'Nam Hà Nội (Chuẩn)',
    provider: 'vieneu',
    voiceId: 'Hải Đăng',
    region: 'Miền Bắc (Hà Nội)',
    description: 'VieNeu-TTS v3 Turbo • Hải Đăng (Nam Bắc, mặc định SDK) • Offline, miễn phí'
  },
  {
    id: 'vp-vieneu-quoc-tuan',
    name: 'Nam Hà Nội (Trẻ trung)',
    provider: 'vieneu',
    voiceId: 'Quốc Tuấn',
    region: 'Miền Bắc (Hà Nội)',
    description: 'VieNeu-TTS v3 Turbo • Quốc Tuấn (Nam Bắc, trẻ trung) • Offline, miễn phí'
  },
  {
    id: 'vp-vieneu-kim-thanh',
    name: 'Nữ Sài Gòn (Tự nhiên)',
    provider: 'vieneu',
    voiceId: 'Kim Thanh',
    region: 'Miền Nam (Sài Gòn)',
    description: 'VieNeu-TTS v3 Turbo • Kim Thanh (Nữ Nam, đọc truyện) • Offline, miễn phí'
  },
  {
    id: 'vp-vieneu-thai-son',
    name: 'Nam Sài Gòn (Ấm áp)',
    provider: 'vieneu',
    voiceId: 'Thái Sơn',
    region: 'Miền Nam (Sài Gòn)',
    description: 'VieNeu-TTS v3 Turbo • Thái Sơn (Nam Nam, ấm áp) • Offline, miễn phí'
  },
  {
    id: 'vp-el-matt',
    name: 'Matt — Deep Authoritative Narrator',
    provider: 'elevenlabs',
    voiceId: '0aXOy31Cjamp6gJcyqYu',
    region: 'Multilingual v2 (EN/VI)',
    description: 'Giọng nam trầm uy lực chuẩn video lịch sử dài (video_production_master)'
  },
  {
    id: 'vp-el-rachel',
    name: 'Rachel — Clear Storytelling',
    provider: 'elevenlabs',
    voiceId: '21m00Tcm4TlvDq8ikWAM',
    region: 'Multilingual v2',
    description: 'Giọng nữ rõ ràng, tự nhiên, hợp video giải thích'
  },
  {
    id: 'vp-el-adam',
    name: 'Adam — Deep Narrative',
    provider: 'elevenlabs',
    voiceId: 'pNInz6obpgDQGcFmaJgB',
    region: 'Multilingual v2',
    description: 'Giọng nam kể chuyện, nhịp chắc'
  },
  {
    id: 'vp-cit-nu',
    name: 'Nữ Hà Nội (Bạn bè)',
    provider: 'cit',
    voiceId: 'Trúc Ly',
    region: 'Miền Bắc (Hà Nội)',
    description: 'CIT Voice Studio (offline, miễn phí) • Trúc Ly (Nữ Bắc, tự nhiên) • Cần mở ứng dụng CIT Voice Studio (cổng 8001)'
  },
  {
    id: 'vp-cit-nam',
    name: 'Nam Hà Nội (Chuẩn)',
    provider: 'cit',
    voiceId: 'Hải Đăng',
    region: 'Miền Bắc (Hà Nội)',
    description: 'CIT Voice Studio (offline, miễn phí) • Hải Đăng (Nam Bắc, mặc định CIT) • Cần mở ứng dụng CIT Voice Studio (cổng 8001)'
  },
  // Giọng Kokoro (model Kokoro-82M tải thêm trong CIT, 24 kHz, miễn phí): mỗi giọng
  // chỉ đọc đúng MỘT thứ tiếng — tên hiển thị ghi rõ ngôn ngữ để không chọn nhầm.
  // Cần mở app CIT Voice Studio và tải model Kokoro thì các giọng này mới có trong
  // GET /voices; chưa tải thì gọi sẽ lỗi 400 và Nexus tự quay về giọng Việt.
  ...KOKORO_VOICES.map((v) => ({
    id: `vp-cit-kokoro-${v.code}`,
    name: kokoroVoiceLabel(v),
    provider: 'cit' as const,
    voiceId: v.code,
    region: v.languageLabel,
    description: `Kokoro-82M (CIT Voice Studio) • ${v.gender === 'female' ? 'Nữ' : 'Nam'} • ${v.languageLabel} • 24 kHz • Offline, miễn phí — cần mở app CIT và tải model Kokoro`
  }))
];

export default function VoiceLibraryModal({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick?: (voice: VoicePreset) => void }) {
  const { scriptCfg, setScriptCfg, addLog } = useApp();
  const api = (window as any).api;

  const [voices, setVoices] = useState<VoicePreset[]>(DEFAULT_VOICES);
  const [filterProvider, setFilterProvider] = useState<string>('all');
  const [sampleText, setSampleText] = useState('Xin chào, đây là giọng đọc thử từ thư viện Nexus Video AI Pro.');
  const [ttsStatusMap, setTtsStatusMap] = useState<Record<string, { configured: boolean; ready?: boolean; detail: string }>>({});
  const [checkingTts, setCheckingTts] = useState(false);
  const refreshTtsStatus = async () => {
    setCheckingTts(true);
    try {
      const status = await api?.ttsStatus?.();
      if (status) setTtsStatusMap(status);
    } catch {
      setTtsStatusMap((previous) => ({ ...previous, cit: { configured: false, ready: false, detail: 'Không kiểm tra được kết nối CIT.' } }));
    } finally {
      setCheckingTts(false);
    }
  };
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewStatus, setPreviewStatus] = useState('');
  const [testingId, setTestingId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [sapiNotice, setSapiNotice] = useState('');
  const previewTempFileRef = useRef<string | null>(null);
  const previewRequestRef = useRef(0);

  const removePreviewFile = (fileName: unknown) => {
    if (typeof fileName === 'string' && fileName.startsWith('voice-lib-test-')) {
      void api?.ffmpeg?.remove?.(fileName).catch(() => {});
    }
  };

  const cleanupPreviewTemp = () => {
    const prevFile = previewTempFileRef.current;
    previewTempFileRef.current = null;
    removePreviewFile(prevFile);
  };

  const [newName, setNewName] = useState('');
  const [newProvider, setNewProvider] = useState<'vieneu' | 'elevenlabs' | 'cit' | 'windows'>('elevenlabs');
  const [newVoiceId, setNewVoiceId] = useState('');
  const [newRegion, setNewRegion] = useState('Tiếng Việt');
  const [newDesc, setNewDesc] = useState('');

  useEffect(() => {
    if (!open) {
      setTestingId('');
      setPreviewUrl('');
      setPreviewStatus('');
      setErrorMsg('');
      return;
    }
    void refreshTtsStatus();
    (async () => {
      const saved = await api?.store?.get?.('voiceLibrary');
      let list: VoicePreset[] = Array.isArray(saved) && saved.length ? saved : [...DEFAULT_VOICES];
      // Migrate thư viện đã lưu trước đây: sửa voiceId hỏng về preset thật, và thêm
      // các preset mặc định mới còn thiếu (theo id). Không migrate thì người dùng cũ
      // vẫn thấy preset hỏng dù DEFAULT_VOICES đã sửa.
      let migrated = false;
      const defaultById = new Map(DEFAULT_VOICES.map((d) => [d.id, d]));
      list = list.map((v) => {
        let next = v;
        const fix = BROKEN_VOICE_ID_FIXES[v.voiceId];
        if (fix) {
          migrated = true;
          next = { ...next, voiceId: fix };
        }
        const canonical = defaultById.get(v.id);
        if (canonical && next.name !== canonical.name) {
          migrated = true;
          next = { ...next, name: canonical.name, region: canonical.region };
        }
        return next;
      });
      for (const d of DEFAULT_VOICES) {
        if (!list.some((x) => x.id === d.id)) {
          list.push(d);
          migrated = true;
        }
      }
      if (migrated) {
        await api?.store?.set?.('voiceLibrary', list);
        addLog('Đã tự sửa voiceId hỏng trong thư viện giọng về preset thật (VieNeu/CIT offline).');
      }
      try {
        const detailRes = api?.ttsVoicesDetailed ? await api.ttsVoicesDetailed() : null;
        const winVoices = detailRes ? (detailRes.ok ? detailRes.voices : []) : await api?.ttsVoices?.();
        if (detailRes && !detailRes.ok) {
          setSapiNotice(`Lỗi liệt kê giọng Windows SAPI: ${detailRes.error || 'Không đọc được'}`);
        } else if (Array.isArray(winVoices) && winVoices.length > 0) {
          setSapiNotice('');
          for (const wv of winVoices) {
            const vid = String(wv.id || wv.name || '');
            if (vid && !list.some((x) => x.provider === 'windows' && x.voiceId === vid)) {
              list.push({
                id: `vp-win-${vid}`,
                name: wv.name || vid,
                provider: 'windows',
                voiceId: vid,
                region: 'Windows SAPI',
                description: 'Giọng đọc cài sẵn trên Windows'
              });
            }
          }
        } else {
          setSapiNotice('Windows SAPI không tìm thấy giọng đọc cài sẵn trên máy.');
        }
      } catch (err: any) {
        setSapiNotice(`Lỗi liệt kê giọng Windows SAPI: ${err?.message || 'Không đọc được'}`);
      }
      setVoices(list);
    })();
    return () => {
      previewRequestRef.current += 1;
      cleanupPreviewTemp();
    };
  }, [open]);

  if (!open) return null;

  const persistVoices = async (next: VoicePreset[]) => {
    setVoices(next);
    await api?.store?.set?.('voiceLibrary', next);
  };

  const handleAddVoice = async () => {
    if (!newName.trim() || !newVoiceId.trim()) {
      setErrorMsg('Vui lòng nhập Tên giọng và Voice ID.');
      return;
    }
    setErrorMsg('');
    const item: VoicePreset = {
      id: `vp-custom-${Date.now()}`,
      name: newName.trim(),
      provider: newProvider,
      voiceId: newVoiceId.trim(),
      region: newRegion.trim() || 'Tùy chỉnh',
      description: newDesc.trim() || 'Giọng tùy chỉnh người dùng thêm'
    };
    await persistVoices([item, ...voices]);
    setNewName('');
    setNewVoiceId('');
    setNewDesc('');
    addLog(`Đã thêm giọng mới vào thư viện: ${item.name} (${item.provider})`);
  };

  const handlePreview = async (v: VoicePreset) => {
    const requestId = ++previewRequestRef.current;
    cleanupPreviewTemp();
    setTestingId(v.id);
    setPreviewUrl('');
    setErrorMsg('');
    setPreviewStatus('Đang tạo âm thanh...');
    try {
      const ttsCfg = (await api?.store?.get?.('ttsCfg')) || {};
      if (requestId !== previewRequestRef.current) return;
      const speedFactor = scriptCfg.speed === 'Chậm rãi' ? 0.85 : scriptCfg.speed === 'Nhanh' ? 1.18 : 1.0;
      // Nghe thử giọng Kokoro phải dùng câu mẫu đúng thứ tiếng của giọng đó (câu mẫu
      // mặc định là tiếng Việt — gửi sang Kokoro sẽ lỗi 400 vì Kokoro không đọc
      // được tiếng Việt).
      const previewText = isKokoroVoiceId(v.voiceId)
        ? (KOKORO_PREVIEW_TEXTS[kokoroVoiceLanguage(v.voiceId) || 'en'] || sampleText.trim())
        : (sampleText.trim() || 'Xin chào, đây là giọng đọc thử từ thư viện Nexus Video AI Pro.');
      const res = await api.ttsSynthesize({
        provider: v.provider,
        voiceId: v.voiceId,
        speed: speedFactor,
        text: previewText,
        endpoint: v.provider === 'vieneu' ? ttsCfg.vieneuEndpoint : v.provider === 'cit' ? ttsCfg.citEndpoint : undefined,
        fileName: `voice-lib-test-${crypto.randomUUID()}`
      });
      if (requestId !== previewRequestRef.current) {
        removePreviewFile(res?.fileName);
        return;
      }
      if (typeof res?.fileName === 'string' && res.fileName.startsWith('voice-lib-test-')) {
        previewTempFileRef.current = res.fileName;
      }
      if (!res?.ok) {
        setPreviewStatus('');
        setErrorMsg(`Lỗi thử giọng "${v.name}": ${res?.error || 'Không tạo được âm thanh'}`);
      } else {
        const audioSrc = res.dataUrl || res.mediaUrl || '';
        if (!audioSrc) {
          setPreviewStatus('Lỗi phát');
          setErrorMsg(`Lỗi thử giọng "${v.name}": Không nhận được dữ liệu âm thanh phát lại.`);
        } else {
          setPreviewUrl(audioSrc);
          setPreviewStatus(res.note ? `Đang phát: ${v.name}. ${res.note}` : `Đang phát: ${v.name}`);
        }
      }
    } catch (err: any) {
      if (requestId !== previewRequestRef.current) return;
      setPreviewStatus('Lỗi phát');
      setErrorMsg(`Lỗi thử giọng: ${err?.message || 'Không xác định'}`);
    } finally {
      if (requestId === previewRequestRef.current) setTestingId('');
    }
  };

  const handleSelectVoice = async (v: VoicePreset) => {
    if (onPick) { onPick(v); onClose(); return; }
    const ttsCfg = (await api?.store?.get?.('ttsCfg')) || {};
    const fieldMap: Record<string, string> = {
      elevenlabs: 'elevenlabsVoice',
      vieneu: 'vieneuVoice',
      cit: 'citVoice',
      windows: 'windowsVoice'
    };
    const nextTtsCfg = { ...ttsCfg, [fieldMap[v.provider]]: v.voiceId };
    await api?.store?.set?.('ttsCfg', nextTtsCfg);
    setScriptCfg((prev) => ({
      ...prev,
      ttsProvider: v.provider,
      voiceId: v.voiceId,
      voiceName: v.name
    }));
    addLog(`Đã chọn giọng riêng cho dự án: ${v.name} (${v.provider} • ID: ${v.voiceId})`);
    onClose();
  };

  const visibleVoices = filterProvider === 'all' ? voices : voices.filter((v) => v.provider === filterProvider);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 840, maxHeight: '88vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#facc15' }}>THƯ VIỆN GIỌNG NÓI ({voices.length})</div>
          <button className="btn" style={{ padding: 4 }} onClick={onClose}><X size={15} /></button>
        </div>

        <div className="seg-group" style={{ marginBottom: 12 }}>
          {[
            { id: 'all', label: 'Tất cả' },
            { id: 'vieneu', label: 'VieNeu-TTS' },
            { id: 'elevenlabs', label: 'ElevenLabs' },
            { id: 'cit', label: 'CIT Voice' },
            { id: 'windows', label: 'Windows SAPI' }
          ].map((t) => (
            <button key={t.id} className={`seg-btn ${filterProvider === t.id ? 'active' : ''}`} onClick={() => setFilterProvider(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        {sapiNotice && filterProvider === 'windows' && (
          <div className="card" style={{ borderColor: 'var(--warning)', padding: 8, marginBottom: 10 }}>
            <span style={{ color: 'var(--warning)', fontSize: 12 }}>ℹ {sapiNotice}</span>
          </div>
        )}

        {errorMsg && (
          <div className="card" style={{ borderColor: 'var(--danger)', padding: 8, marginBottom: 10 }}>
            <span style={{ color: 'var(--danger)', fontSize: 12 }}>⚠ {errorMsg}</span>
          </div>
        )}

        <div className="row" style={{ gap: 8, marginBottom: 10 }}>
          <input
            className="input"
            style={{ flex: 1, fontSize: 12 }}
            placeholder="Câu mẫu nghe thử..."
            value={sampleText}
            onChange={(e) => setSampleText(e.target.value)}
          />
          {Object.keys(ttsStatusMap).length > 0 && (
            <span style={{ fontSize: 11, color: 'var(--muted)' }}>
              {Object.entries(ttsStatusMap).map(([k, v]) => k === 'cit' || k === 'vieneu'
                ? v.detail : `${k}: ${v.configured ? '✓' : 'Thiếu cấu hình'}`).join(' • ')}
            </span>
          )}
        </div>

        <button className="btn" disabled={checkingTts} onClick={() => void refreshTtsStatus()}>
          {checkingTts ? 'Đang kiểm tra…' : 'Kiểm tra kết nối giọng'}
        </button>

        {previewStatus && (
          <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 6 }}>Trạng thái nghe thử: {previewStatus}</div>
        )}

        {previewUrl && (
          <audio
            controls
            autoPlay
            src={previewUrl}
            onEnded={() => {
              setPreviewStatus('Đã phát xong');
              cleanupPreviewTemp();
            }}
            onError={() => {
              setPreviewStatus('Lỗi phát');
              setErrorMsg('Lỗi phát: Trình duyệt không thể giải mã tệp âm thanh thử.');
              cleanupPreviewTemp();
            }}
            style={{ width: '100%', height: 34, marginBottom: 10 }}
          />
        )}

        {/* Thêm giọng tùy chỉnh */}
        <div className="card" style={{ padding: 10, marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>+ Thêm giọng nói tùy chỉnh (Voice ID)</div>
          <div className="grid-3" style={{ gap: 8, marginBottom: 8 }}>
            <input className="input" placeholder="Tên hiển thị (VD: Giọng MC Nam)" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <select className="select" value={newProvider} onChange={(e) => setNewProvider(e.target.value as any)}>
              <option value="vieneu">VieNeu-TTS</option>
              <option value="elevenlabs">ElevenLabs</option>
              <option value="cit">CIT Voice</option>
              <option value="windows">Windows SAPI</option>
            </select>
            <input className="input" placeholder="Voice ID (VD: 0aXOy31Cjamp6gJcyqYu)" value={newVoiceId} onChange={(e) => setNewVoiceId(e.target.value)} />
          </div>
          <div className="row">
            <input className="input" style={{ width: 180 }} placeholder="Vùng / Ngôn ngữ" value={newRegion} onChange={(e) => setNewRegion(e.target.value)} />
            <input className="input" style={{ flex: 1 }} placeholder="Mô tả chất giọng..." value={newDesc} onChange={(e) => setNewDesc(e.target.value)} />
            <button className="btn btn-success" onClick={handleAddVoice}><Plus size={14} /> Thêm giọng</button>
          </div>
        </div>

        {/* Danh sách giọng */}
        <div>
          {visibleVoices.map((v) => {
            const isActive = !onPick && scriptCfg.ttsProvider === v.provider && scriptCfg.voiceName === v.name;
            return (
              <div key={v.id} style={{ border: `1px solid ${isActive ? '#eab308' : 'var(--border)'}`, borderRadius: 8, padding: 10, marginBottom: 8, background: 'var(--bg)' }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <div className="row" style={{ gap: 8 }}>
                      <strong>{v.name}</strong>
                      <span className="badge badge-indigo">{v.provider.toUpperCase()}</span>
                      <span className="badge">{v.region}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>
                      ID: <code>{v.voiceId}</code> • {v.description}
                    </div>
                  </div>
                  <div className="row">
                    <button className="btn" disabled={testingId === v.id} onClick={() => handlePreview(v)}>
                      <Volume2 size={13} /> {testingId === v.id ? 'Đang thử...' : 'Nghe thử'}
                    </button>
                    <button className="btn btn-yellow" onClick={() => handleSelectVoice(v)}>
                      <CheckCircle2 size={13} /> {onPick ? 'Khóa cho nhân vật' : isActive ? 'Đang dùng' : 'Chọn giọng'}
                    </button>
                    {v.id.startsWith('vp-custom-') && (
                      <button className="btn btn-danger" onClick={() => persistVoices(voices.filter((x) => x.id !== v.id))}>
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
