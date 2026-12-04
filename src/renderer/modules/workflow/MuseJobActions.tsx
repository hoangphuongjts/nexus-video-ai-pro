import React, { useState } from 'react';
import { MuseJobClipReview } from './UnassignedClipTray';
import { useApp, type QuickJob } from '../../core/AppContext';

export default function MuseJobActions({ job, imageMediaId }: { job: QuickJob; imageMediaId?: string }) {
  const api = (window as any).api;
  const { activeProject, museQueueWaitByJobId } = useApp();
  const waiting = museQueueWaitByJobId.get(job.id);
  const canUnpin = job.status === 'queued' && job.runId && waiting?.pinned &&
    waiting.projectId === activeProject.id && waiting.runId === job.runId;
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function perform(action: () => Promise<void>) {
    setError('');
    setLoading(true);
    try { await action(); } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thực hiện được thao tác Muse.');
    } finally {
      setLoading(false);
    }
  }

  return <div className="row" style={{ flexWrap: 'wrap' }}>
    {job.status === 'running' && job.laneId && job.runId && <>
      {job.kind === 'image' && <span>Chọn ảnh Muse đã tạo cho đúng cảnh trong tác vụ này.</span>}
      <button disabled={loading} className="btn" onClick={() => perform(async () => {
        if (!(await api.museShow(job.laneId, true)).ok) throw new Error('Không mở được cửa sổ Muse.');
      })}>Mở Muse</button>
      {job.prompt && <button disabled={loading} className="btn" onClick={() => perform(() =>
        navigator.clipboard.writeText(job.prompt!)
      )}>Sao chép prompt</button>}
      {imageMediaId && <button disabled={loading} className="btn" onClick={() => perform(async () => {
        const image = await api.media.resolve(imageMediaId);
        if (!image.ok || !image.exists) throw new Error('Ảnh tham chiếu không còn trên máy.');
        await api.openPath(image.path);
      })}>Mở ảnh đã duyệt</button>}
      <button disabled={loading} className={job.kind === 'image' ? 'btn btn-ruby' : 'btn'} onClick={() => perform(async () => {
        const result = await api.museImportResult(job.id, job.runId);
        if (!result.ok && !result.canceled) throw new Error(result.error || 'Không nạp được kết quả Muse.');
      })}>{job.kind === 'image' ? 'Nạp ảnh kết quả Muse' : 'Nạp kết quả Muse'}</button>
    </>}
    {job.status === 'interrupted' && job.runId && <button disabled={loading} className="btn" onClick={() => perform(async () => {
      const result = await api.museImportInterruptedResult(activeProject.id, job.id, job.runId);
      if (!result.ok && !result.canceled) throw new Error(result.error || 'Không nạp được kết quả đã tải.');
    })}>Nạp kết quả đã tải</button>}
    {canUnpin && <button disabled={loading} className="btn" onClick={() => perform(async () => {
      const result = await api.museUnpinQueuedJob(activeProject.id, job.id, job.runId);
      if (!result.ok) throw new Error(result.error || 'Không chuyển được việc sang Tự động.');
    })}>Chuyển sang Tự động</button>}
    {(job.status === 'queued' || job.status === 'running') && <button disabled={loading} className="btn" onClick={() =>
      perform(async () => {
        const result = await api.museCancelJob(job.id);
        if (!result.ok) throw new Error(result.error || 'Không hủy được việc.');
      })
    }>Hủy việc</button>}
    <MuseJobClipReview key={job.runId} job={job} />
    {error && <span role="alert">{error}</span>}
  </div>;
}
