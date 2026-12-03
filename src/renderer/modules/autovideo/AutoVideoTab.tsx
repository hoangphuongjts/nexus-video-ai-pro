import React, { useEffect, useState } from 'react';
import { Download, ShieldAlert, ShieldCheck, Mic, FileText, Film } from 'lucide-react';
import { useApp } from '../../core/AppContext';

export default function AutoVideoTab() {
  const { addLog } = useApp();
  const api = (window as any).api;

  const [sourceUrl, setSourceUrl] = useState('');
  const [articleUrl, setArticleUrl] = useState('');
  const [jobs, setJobs] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'dub' | 'sub'>('sub');
  const [whisperLang, setWhisperLang] = useState<'auto' | 'zh' | 'vi' | 'en' | 'ja' | 'ko'>('zh');
  const [ttsProvider, setTtsProvider] = useState('vieneu');
  const [ttsSpeed, setTtsSpeed] = useState<number>(1.0);
  const [dubAudioWorkName, setDubAudioWorkName] = useState('');
  const [dubAudioUrl, setDubAudioUrl] = useState('');
  const [cropWatermark, setCropWatermark] = useState(true);
  const [aspect, setAspect] = useState<'9:16' | '16:9'>('9:16');
  const [envStatus, setEnvStatus] = useState<any>(null);

  const refresh = async () => {
    const list = await api?.autovideo?.list();
    if (Array.isArray(list)) {
      setJobs(list);
      if (!selectedId && list[0]) setSelectedId(list[0].id);
    }
  };

  useEffect(() => {
    refresh();
    api?.autovideo?.checkEnv?.().then((s: any) => s && setEnvStatus(s)).catch(() => {});
  }, []);

  const currentJob = jobs.find((j) => j.id === selectedId);

  const handleDownload = async () => {
    if (!sourceUrl.trim()) return;
    setLoading(true);
    addLog(`[TOOL 1] Tải video bằng yt-dlp: ${sourceUrl}`);
    const res = await api.autovideo.download(sourceUrl.trim());
    setLoading(false);
    if (res?.ok) {
      setSelectedId(res.job.id);
      await refresh();
      addLog(`[TOOL 1] Đã tải xong: ${res.job.title}`);
    } else {
      addLog(res?.error || 'Lỗi yt-dlp', 'error');
    }
  };

  const handleImportLocal = async () => {
    const res = await api.autovideo.importLocal();
    if (res?.ok) {
      setSelectedId(res.job.id);
      await refresh();
      addLog(`[TOOL 1] Đã nạp video từ máy: ${res.job.title}`);
    }
  };

  const handleImportArticle = async () => {
    if (!articleUrl.trim()) return;
    setLoading(true);
    addLog(`[TOOL 1] Đọc & tách kịch bản từ link bài viết: ${articleUrl}`);
    const res = await api.autovideo.importArticle(articleUrl.trim());
    setLoading(false);
    if (res?.ok) {
      setSelectedId(res.job.id);
      await refresh();
      addLog(`[TOOL 1] Đã tách ${res.job.transcript.length} đoạn kịch bản từ bài viết.`);
    } else {
      addLog(res?.error || 'Lỗi đọc bài viết', 'error');
    }
  };

  const handleCopyright = async (status: string) => {
    if (!currentJob) return;
    await api.autovideo.setCopyright(currentJob.id, status, `Xác nhận lúc ${new Date().toLocaleString()}`);
    await refresh();
    addLog(`[Cổng bản quyền] Cập nhật ${currentJob.id} -> ${status}`);
  };

  const handleWhisper = async () => {
    if (!currentJob) return;
    setLoading(true);
    addLog(`[TOOL 1] Chạy faster-whisper (${whisperLang === 'auto' ? 'tự nhận ngôn ngữ' : whisperLang}) cho ${currentJob.id}...`);
    const res = await api.autovideo.transcribe(currentJob.id, 'small', whisperLang);
    setLoading(false);
    if (res?.ok) {
      await refresh();
      addLog(`[TOOL 1] Đã tách ${res.transcript.length} câu transcript.`);
    } else {
      addLog(res?.error || 'Lỗi faster-whisper', 'error');
    }
  };

  const handleUpdateLine = (idx: number, vi: string) => {
    if (!currentJob) return;
    const next = currentJob.transcript.map((seg: any, i: number) => (i === idx ? { ...seg, vi } : seg));
    setJobs((prev) => prev.map((j) => (j.id === currentJob.id ? { ...j, transcript: next } : j)));
  };

  const handleSaveTranscript = async () => {
    if (!currentJob) return;
    await api.autovideo.saveTranscript(currentJob.id, currentJob.transcript);
    addLog(`[TOOL 1] Đã lưu kịch bản Việt hóa (${currentJob.id}).`);
  };

  const handleSynthesizeDub = async () => {
    if (!currentJob) return;
    const fullText = currentJob.transcript.map((s: any) => s.vi || s.zh).filter(Boolean).join('. ');
    if (!fullText.trim()) return addLog('Chưa có nội dung kịch bản để lồng tiếng.', 'warning');

    const [ttsCfgRaw, savedViEp, savedCitEp, ttsStatus] = await Promise.all([
      api.store.get('ttsCfg').catch(() => ({})),
      api.store.get('tts.vieneu.endpoint').catch(() => ''),
      api.store.get('tts.cit.endpoint').catch(() => ''),
      api.ttsStatus?.().catch(() => null)
    ]);
    const ttsCfg = ttsCfgRaw || {};
    if (ttsProvider === 'elevenlabs' && ttsStatus?.elevenlabs && !ttsStatus.elevenlabs.configured) {
      addLog('Chưa cấu hình ElevenLabs API key — vào tab Proxy & Cấu hình để nhập key.', 'error');
      return;
    }
    const endpoint = ttsProvider === 'vieneu'
      ? (savedViEp || ttsCfg.vieneuEndpoint || undefined)
      : ttsProvider === 'cit'
        ? (savedCitEp || ttsCfg.citEndpoint || undefined)
        : undefined;
    const voiceId = ttsProvider === 'vieneu'
      ? ttsCfg.vieneuVoice
      : ttsProvider === 'elevenlabs'
        ? ttsCfg.elevenlabsVoice
        : ttsProvider === 'cit'
          ? ttsCfg.citVoice
          : ttsCfg.windowsVoice;

    setLoading(true);
    const res = await api.ttsSynthesize({
      provider: ttsProvider,
      text: fullText,
      voiceId,
      speed: ttsSpeed,
      endpoint,
      fileName: `dub-${currentJob.id}`
    });
    setLoading(false);
    if (res?.ok) {
      setDubAudioWorkName(res.fileName || '');
      setDubAudioUrl(res.dataUrl || res.mediaUrl || '');
      addLog(`[TOOL 1] Đã tạo giọng lồng tiếng (${ttsProvider}): ${res.fileName}`);
    } else {
      addLog(`Lỗi tạo giọng lồng tiếng: ${res?.error || 'Không tạo được âm thanh'}`, 'error');
    }
  };

  const handleRenderDraft = async () => {
    if (!currentJob) return;
    setLoading(true);
    const res = await api.autovideo.renderDraft({
      jobId: currentJob.id,
      mode,
      dubAudioWorkName: mode === 'dub' ? dubAudioWorkName : undefined,
      cropWatermark,
      aspect
    });
    setLoading(false);
    if (res?.ok) {
      await refresh();
      addLog(`[TOOL 1] Đã dựng bản nháp (-14 LUFS): ${res.draftPath}`);
    } else {
      addLog(res?.error || 'Lỗi dựng bản nháp', 'error');
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">TOOL 1 — AutoVideo Chuyển Thể</h1>
          <div className="page-sub">yt-dlp (Douyin/Bilibili/Kuaishou/TikTok) → Cổng bản quyền → faster-whisper → Việt hóa → -14 LUFS</div>
        </div>
        <button className="btn" onClick={() => api?.autovideo?.checkEnv?.().then((s: any) => s && setEnvStatus(s))}>
          Kiểm tra môi trường
        </button>
      </div>

      {envStatus && (
        <div className="card" style={{ borderColor: envStatus.guidance?.length ? 'var(--warning)' : 'var(--success)' }}>
          <div className="row" style={{ gap: 8, marginBottom: envStatus.guidance?.length ? 8 : 0 }}>
            <span className={`badge ${envStatus.ytdlp?.ok ? 'badge-green' : 'badge-red'}`}>
              yt-dlp: {envStatus.ytdlp?.ok ? envStatus.ytdlp.version : 'Thiếu'}
            </span>
            <span className={`badge ${envStatus.python?.ok ? 'badge-green' : 'badge-red'}`}>
              Python: {envStatus.python?.ok ? envStatus.python.version : 'Thiếu'}
            </span>
            <span className={`badge ${envStatus.fasterWhisper?.ok ? 'badge-green' : 'badge-red'}`}>
              faster-whisper: {envStatus.fasterWhisper?.ok ? 'Sẵn sàng' : 'Thiếu'}
            </span>
          </div>
          {envStatus.guidance?.length > 0 && (
            <div style={{ fontSize: 12, color: 'var(--warning)' }}>
              {envStatus.guidance.map((g: string, idx: number) => (
                <div key={idx}>• {g}</div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="card">
        <div className="card-title"><Download size={16} /> 1. Nguồn đầu vào (Link Video, Video từ máy, hoặc Link Bài viết)</div>
        <div className="row" style={{ marginBottom: 10 }}>
          <input className="input" style={{ flex: 1 }} placeholder="Dán link video (Douyin, Bilibili, Kuaishou, TikTok)..." value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} />
          <button className="btn btn-primary" disabled={loading} onClick={handleDownload}>
            {loading ? 'Đang xử lý...' : 'Tải link video (yt-dlp)'}
          </button>
          <button className="btn btn-success" disabled={loading} onClick={handleImportLocal}>
            Chọn video từ máy
          </button>
        </div>
        <div className="row">
          <input className="input" style={{ flex: 1 }} placeholder="Dán link bài viết (tin tức, blog, bài đăng...) để tách thành kịch bản..." value={articleUrl} onChange={(e) => setArticleUrl(e.target.value)} />
          <button className="btn" disabled={loading} onClick={handleImportArticle}>
            Dịch ngược link bài viết
          </button>
        </div>
      </div>

      {jobs.length > 0 && (
        <div className="card">
          <label className="label">Chọn video trong kho AutoVideo ({jobs.length})</label>
          <select className="select" value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>[{j.platform.toUpperCase()}] {j.title} ({j.copyrightStatus})</option>
            ))}
          </select>
        </div>
      )}

      {currentJob && (
        <>
          <div className="card" style={{ borderColor: currentJob.copyrightStatus === 'pending' ? 'var(--warning)' : 'var(--success)' }}>
            <div className="card-title">
              {currentJob.copyrightStatus === 'pending' ? <ShieldAlert size={16} /> : <ShieldCheck size={16} />}
              2. Cổng bản quyền (Bắt buộc trước khi tách lời)
            </div>
            <div className="row">
              <button className={`btn ${currentJob.copyrightStatus === 'owned' ? 'btn-success' : ''}`} onClick={() => handleCopyright('owned')}>Video chính chủ</button>
              <button className={`btn ${currentJob.copyrightStatus === 'licensed' ? 'btn-success' : ''}`} onClick={() => handleCopyright('licensed')}>Được cấp phép</button>
              <button className={`btn ${currentJob.copyrightStatus === 'transformative_allowed' ? 'btn-success' : ''}`} onClick={() => handleCopyright('transformative_allowed')}>Cho phép chuyển thể</button>
              <button className={`btn ${currentJob.copyrightStatus === 'rejected' ? 'btn-danger' : ''}`} onClick={() => handleCopyright('rejected')}>Từ chối (Không dùng)</button>
            </div>
          </div>

          <div className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <div className="card-title" style={{ margin: 0 }}><FileText size={16} /> 3. Dịch ngược lời (faster-whisper) & Biên tập Việt hóa</div>
              <div className="row">
                <select className="select" aria-label="Ngôn ngữ nhận dạng Whisper" style={{ width: 170 }} value={whisperLang} onChange={(e) => setWhisperLang(e.target.value as any)}>
                  <option value="zh">Tiếng Trung (zh)</option>
                  <option value="auto">Tự nhận ngôn ngữ</option>
                  <option value="vi">Tiếng Việt (vi)</option>
                  <option value="en">Tiếng Anh (en)</option>
                  <option value="ja">Tiếng Nhật (ja)</option>
                  <option value="ko">Tiếng Hàn (ko)</option>
                </select>
                <button className="btn btn-primary" disabled={loading} onClick={handleWhisper}><Mic size={14} /> Chạy faster-whisper</button>
                <button className="btn btn-success" onClick={handleSaveTranscript}>Lưu kịch bản Việt</button>
              </div>
            </div>
            {currentJob.transcript.length === 0 ? (
              <div style={{ color: 'var(--muted)', fontSize: 13 }}>Chưa có transcript. Vượt qua Cổng bản quyền rồi bấm "Chạy faster-whisper".</div>
            ) : (
              currentJob.transcript.map((seg: any, idx: number) => (
                <div key={idx} className="grid-2" style={{ marginBottom: 8 }}>
                  <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                    <strong>[{seg.start} → {seg.end}]</strong> {seg.zh}
                  </div>
                  <input className="input" placeholder="Viết lại lời Việt tự nhiên (chuyển thể)..." value={seg.vi} onChange={(e) => handleUpdateLine(idx, e.target.value)} />
                </div>
              ))
            )}
          </div>

          <div className="card">
            <div className="card-title"><Film size={16} /> 4. Dựng bản nháp (-14 LUFS)</div>
            <div className="row" style={{ marginBottom: 10 }}>
              <select className="select" style={{ width: 240 }} value={mode} onChange={(e) => setMode(e.target.value as any)}>
                <option value="sub">Giữ giọng gốc + Cháy phụ đề Việt</option>
                <option value="dub">Lồng tiếng Việt (TTS)</option>
              </select>
              {mode === 'dub' && (
                <>
                  <select className="select" style={{ width: 190 }} value={ttsProvider} onChange={(e) => setTtsProvider(e.target.value)}>
                    <option value="vieneu">VieNeu-TTS</option>
                    <option value="cit">CIT Voice Studio</option>
                    <option value="elevenlabs">ElevenLabs</option>
                    <option value="windows">Windows Offline</option>
                  </select>
                  <select className="select" aria-label="Tốc độ giọng đọc" style={{ width: 130 }} value={String(ttsSpeed)} onChange={(e) => setTtsSpeed(Number(e.target.value) || 1)}>
                    <option value="0.85">0.85x Chậm</option>
                    <option value="1">1.0x Vừa</option>
                    <option value="1.15">1.15x Nhanh</option>
                    <option value="1.25">1.25x Rất nhanh</option>
                  </select>
                  <button className="btn" disabled={loading} onClick={handleSynthesizeDub}><Mic size={14} /> Tạo giọng lồng tiếng</button>
                </>
              )}
              <select className="select" style={{ width: 200 }} value={aspect} onChange={(e) => setAspect(e.target.value as any)}>
                <option value="9:16">9:16 Dọc (1080x1920)</option>
                <option value="16:9">16:9 Ngang (1920x1080)</option>
              </select>
              <label className="row" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={cropWatermark} onChange={(e) => setCropWatermark(e.target.checked)} />
                <span>Crop viền watermark</span>
              </label>
              <button className="btn btn-primary" disabled={loading} onClick={handleRenderDraft}>Xuất bản nháp chờ duyệt</button>
            </div>
            {dubAudioUrl && mode === 'dub' && <audio controls src={dubAudioUrl} style={{ width: '100%', height: 34, marginBottom: 8 }} />}
            {currentJob.draftPath && (
              <div className="badge badge-green">Bản nháp: {currentJob.draftPath}</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
