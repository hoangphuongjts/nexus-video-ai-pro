import React, { useState } from 'react';
import { useApp, type UnassignedClip } from '../../core/AppContext';

function ClipRow({ clip }: { clip: UnassignedClip }) {
  const { activeProject, assignUnassignedClip, assignUnassignedClipToJob } = useApp();
  const [runId, setRunId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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
      <video controls preload="none" src={clip.mediaUrl || `nexus-media://work/${encodeURIComponent(clip.workName)}`}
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
        ) : <small>Chưa có tác vụ video đang chờ từ cửa sổ này trong dự án.</small>}
        <button className="btn" disabled={busy} onClick={() => assignUnassignedClip(clip.id, activeProject.id)}>
          Thêm làm clip bổ sung
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  );
}

export default function UnassignedClipTray() {
  const { unassignedClips } = useApp();
  if (unassignedClips.length === 0) return null;
  return (
    <section className="card" style={{ width: '100%', borderColor: 'var(--warning)' }}>
      <div className="card-title">Clip chờ gán ({unassignedClips.length})</div>
      {unassignedClips.map((clip) => <ClipRow key={clip.id} clip={clip} />)}
    </section>
  );
}
