import React, { useEffect, useState } from 'react';
import { X, Volume2, Plus, Trash2, CheckCircle2 } from 'lucide-react';
import { useApp } from '../core/AppContext';

export interface VoicePreset {
  id: string;
  name: string;
  provider: 'vieneu' | 'elevenlabs' | 'cit' | 'windows';
  voiceId: string;
  region: string;
  description: string;
}

const DEFAULT_VOICES: VoicePreset[] = [
  {
    id: 'vp-vieneu-hn-nu',
    name: 'Nữ Hà Nội (Review tự nhiên)',
    provider: 'vieneu',
    voiceId: 'vieneu-hn-nu',
    region: 'Miền Bắc (Hà Nội)',
    description: 'Giọng nữ trẻ, rõ chữ, hợp review sản phẩm & vlog'
  },
  {
    id: 'vp-vieneu-sg-nu',
    name: 'Nữ Sài Gòn (Năng động)',
    provider: 'vieneu',
    voiceId: 'vieneu-sg-nu',
    region: 'Miền Nam (Sài Gòn)',
    description: 'Nhịp nhanh vừa, thân thiện, hợp bán hàng TikTok'
  },
  {
    id: 'vp-vieneu-hn-nam',
    name: 'Nam Hà Nội (Chuyên gia)',
    provider: 'vieneu',
    voiceId: 'vieneu-hn-nam',
    region: 'Miền Bắc (Hà Nội)',
    description: 'Giọng trầm ấm, đáng tin cậy, hợp giải thích/công nghệ'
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
    name: 'CIT Studio — Nữ chuẩn',
    provider: 'cit',
    voiceId: 'cit-vi-female',
    region: 'Tiếng Việt',
    description: 'Giọng nữ CIT Voice Studio'
  },
  {
    id: 'vp-cit-nam',
    name: 'CIT Studio — Nam trầm',
    provider: 'cit',
    voiceId: 'cit-vi-male',
    region: 'Tiếng Việt',
    description: 'Giọng nam CIT Voice Studio'
  }
];

export default function VoiceLibraryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { scriptCfg, setScriptCfg, addLog } = useApp();
  const api = (window as any).api;

  const [voices, setVoices] = useState<VoicePreset[]>(DEFAULT_VOICES);
  const [filterProvider, setFilterProvider] = useState<string>('all');
  const [sampleText, setSampleText] = useState('Xin chào, đây là giọng đọc thử từ thư viện Nexus Video AI Pro.');
  const [ttsStatusMap, setTtsStatusMap] = useState<Record<string, { configured: boolean; detail: string }>>({});
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewStatus, setPreviewStatus] = useState('');
  const [testingId, setTestingId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [sapiNotice, setSapiNotice] = useState('');

  const [newName, setNewName] = useState('');
  const [newProvider, setNewProvider] = useState<'vieneu' | 'elevenlabs' | 'cit' | 'windows'>('elevenlabs');
  const [newVoiceId, setNewVoiceId] = useState('');
  const [newRegion, setNewRegion] = useState('Tiếng Việt');
  const [newDesc, setNewDesc] = useState('');

  useEffect(() => {
    if (!open) return;
    api?.ttsStatus?.().then((s: any) => { if (s) setTtsStatusMap(s); }).catch(() => {});
    (async () => {
      const saved = await api?.store?.get?.('voiceLibrary');
      let list: VoicePreset[] = Array.isArray(saved) && saved.length ? saved : [...DEFAULT_VOICES];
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
    setTestingId(v.id);
    setErrorMsg('');
    setPreviewStatus('Đang tạo âm thanh...');
    try {
      const ttsCfg = (await api?.store?.get?.('ttsCfg')) || {};
      const res = await api.ttsSynthesize({
        provider: v.provider,
        voiceId: v.voiceId,
        text: sampleText.trim() || 'Xin chào, đây là giọng đọc thử từ thư viện Nexus Video AI Pro.',
        endpoint: v.provider === 'vieneu' ? ttsCfg.vieneuEndpoint : v.provider === 'cit' ? ttsCfg.citEndpoint : undefined,
        fileName: `voice-lib-test-${Date.now()}`
      });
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
          setPreviewStatus(`Đang phát: ${v.name}`);
        }
      }
    } catch (err: any) {
      setPreviewStatus('Lỗi phát');
      setErrorMsg(`Lỗi thử giọng: ${err?.message || 'Không xác định'}`);
    } finally {
      setTestingId('');
    }
  };

  const handleSelectVoice = async (v: VoicePreset) => {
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
              {Object.entries(ttsStatusMap).map(([k, v]) => `${k}: ${v.configured ? '✓' : 'Thiếu cấu hình'}`).join(' • ')}
            </span>
          )}
        </div>

        {previewStatus && (
          <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 6 }}>Trạng thái nghe thử: {previewStatus}</div>
        )}

        {previewUrl && (
          <audio
            controls
            autoPlay
            src={previewUrl}
            onEnded={() => setPreviewStatus('Đã phát xong')}
            onError={() => {
              setPreviewStatus('Lỗi phát');
              setErrorMsg('Lỗi phát: Trình duyệt không thể giải mã tệp âm thanh thử.');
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
            const isActive = scriptCfg.ttsProvider === v.provider && scriptCfg.voiceName === v.name;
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
                      <CheckCircle2 size={13} /> {isActive ? 'Đang dùng' : 'Chọn giọng'}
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
