import React, { useRef, useState } from 'react';
import { useApp, type UnassignedClip } from '../../core/AppContext';

function ClipRow({ clip }: { clip: UnassignedClip }) {
  const { activeProject, assignUnassignedClip, assignUnassignedClipToJob, dismissUnassignedClip } = useApp();
  const [runId, setRunId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const miniPlayer = useRef<HTMLVideoElement>(null);
  const mediaUrl = clip.mediaUrl || `nexus-media://work/${encodeURIComponent(clip.workName)}`;

  const dismiss = async () => {
    if (busy || !window.confirm('Bỏ clip này khỏi khay chờ gán?')) return;
    setBusy(true);
    setError('');
    try {
      const result = await dismissUnassignedClip(clip.id);
      if (!result.ok) setError(result.error || 'Không bỏ được clip khỏi khay.');
    } catch {
      setError('Không bỏ được clip khỏi khay.');
    } finally {
      setBusy(false);
    }
  };
  const candidates = (activeProject.quickJobs || []).filter((job) =>
    job.status === 'running' && job.kind !== 'image' && job.laneId === clip.laneId && job.runId);
  const selected = candidates.find((job) => job.runId === runId);

  const assign = async () => {
    if (!selected?.runId) return;
    setBusy(true);
    setError('');
    try {
      const result = await assignUnassignedClipToJob(clip.id, selected.id, selected.runId);
      if (!result.ok) setError(result.error || 'Không gán được clip.');
    } catch {
      setError('Không gán được clip. Hãy kiểm tra tác vụ và thử lại.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
      <video ref={miniPlayer} controls preload="none" src={mediaUrl}
        aria-label={`Xem clip chờ từ ${clip.laneId}`} style={{ width: 136, maxHeight: 136 }} />
      <div style={{ flex: 1, minWidth: 240 }}>
        <div style={{ fontSize: 12 }}>{clip.name}{clip.reason ? ` · ${clip.reason}` : ''}</div>
        {candidates.length > 0 ? (
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            <select className="input" aria-label="Chọn tác vụ video nhận clip" value={selected?.runId || ''} disabled={busy}
              onChange={(event) => { setRunId(event.target.value); setError(''); }}>
              <option value="">Chọn tác vụ video</option>
              {candidates.map((job) => <option key={job.runId} value={job.runId}>{job.title}</option>)}
            </select>
            <button className="btn btn-yellow" disabled={busy || !selected} onClick={() => void assign()}>Gán vào tác vụ</button>
          </div>
        ) : <p style={{ margin: '4px 0', fontSize: 12 }}>Chưa có tác vụ đang chờ từ cửa sổ Muse này trong {activeProject.name}.</p>}
        <div className="row" style={{ gap: 6, marginTop: 6 }}>
          <button className="btn" disabled={busy} onClick={() => {
            miniPlayer.current?.pause();
            setPreviewOpen(true);
          }}>Xem lớn</button>
          <button className="btn" disabled={busy} onClick={() => assignUnassignedClip(clip.id, activeProject.id)}>
            Thêm làm clip bổ sung
          </button>
          <button className="btn" disabled={busy} onClick={() => void dismiss()}>Bỏ khỏi khay</button>
        </div>
        {previewOpen && (
          <div className="modal-backdrop" onClick={() => setPreviewOpen(false)}>
            <div className="modal-card" role="dialog" aria-modal="true" aria-label="Xem clip chờ gán"
              onClick={(event) => event.stopPropagation()}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
                <strong>{clip.name}</strong>
                <button className="btn" onClick={() => setPreviewOpen(false)}>Đóng</button>
              </div>
              <video controls autoPlay src={mediaUrl} aria-label="Phát clip chờ gán"
                style={{ display: 'block', width: '100%', maxHeight: '65vh', background: '#000' }} />
            </div>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  );
}

export default function UnassignedClipTray() {
  const { unassignedClips } = useApp();
  const [expanded, setExpanded] = useState(true);
  if (unassignedClips.length === 0) return null;
  return (
    <section className="card" style={{ width: '100%', borderColor: 'var(--warning)' }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <div className="card-title">Clip chờ gán ({unassignedClips.length})</div>
        <button className="btn" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Thu gọn' : 'Mở khay clip'}
        </button>
      </div>
      {expanded && unassignedClips.map((clip) => <ClipRow key={clip.id} clip={clip} />)}
    </section>
  );
}
