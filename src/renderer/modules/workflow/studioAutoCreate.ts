import type { ProjectData, QuickJob, SceneItem } from '../../core/AppContext';
import { hasSceneVideo } from '../../../shared/projectState';

export interface StudioAutoRun {
  id: string;
  status: 'running' | 'paused' | 'ready';
  ignoredJobIds: string[];
  sceneIds?: string[];
  reason?: string;
}

type AutoStep =
  | { type: 'script' | 'approve' | 'ready' }
  | { type: 'waiting'; kind: 'image' | 'video' }
  | { type: 'pause'; reason: string }
  | { type: 'queue'; kind: 'image' | 'video'; scenes: SceneItem[] };

const hasImage = (scene: SceneItem) => Boolean(scene.imageUrl || scene.imageMediaId);
const active = (job: QuickJob) => job.status === 'queued' || job.status === 'running';

export function startStudioAutoRun(id: string, jobs: QuickJob[]): StudioAutoRun {
  return { id, status: 'running', ignoredJobIds: jobs.filter((job) => !active(job)).map((job) => job.id) };
}

export function pauseStudioAutoWithoutScript(project: ProjectData, reason: string): ProjectData {
  const run = project.studioAutoRun;
  if (run?.status !== 'running' || project.scenes.length ||
      project.pendingAiProposals?.some(({ command }) => command.action === 'create_scenes')) return project;
  return { ...project, studioAutoRun: { ...run, status: 'paused', reason } };
}

export function nextStudioAutoStep(project: Pick<ProjectData, 'scenes' | 'quickJobs'>, run: StudioAutoRun): AutoStep {
  const sceneIds = run.sceneIds && new Set(run.sceneIds);
  const scenes = sceneIds ? project.scenes.filter((scene) => sceneIds.has(scene.id)) : project.scenes;
  if (!scenes.length) {
    return sceneIds ? { type: 'pause', reason: 'Các cảnh của lô này đã bị xóa.' } : { type: 'script' };
  }
  const videosMissing = scenes.filter((scene) => !hasSceneVideo(scene));
  const imagesMissing = videosMissing.filter((scene) => !hasImage(scene));
  if (imagesMissing.length) return mediaStep('image', imagesMissing, project.quickJobs, run);
  if (videosMissing.some((scene) => !scene.imageApproved)) return { type: 'approve' };
  if (videosMissing.length) return mediaStep('video', videosMissing, project.quickJobs, run);
  return { type: 'ready' };
}

function mediaStep(kind: 'image' | 'video', scenes: SceneItem[], jobs: QuickJob[], run: StudioAutoRun): AutoStep {
  const ignored = new Set(run.ignoredJobIds);
  const latest = new Map<string, QuickJob>();
  for (const job of jobs) {
    if (job.kind === kind && job.sceneId && (active(job) || !ignored.has(job.id))) latest.set(job.sceneId, job);
  }
  const blocked = scenes.find((scene) => {
    const job = latest.get(scene.id);
    return job && !active(job);
  });
  if (blocked) {
    const job = latest.get(blocked.id)!;
    const asset = kind === 'image' ? 'ảnh' : 'clip';
    if (job.status === 'done') return { type: 'pause', reason: 'Cảnh ' + blocked.index + ' chưa nhận được ' + asset + ' từ Muse.' };
    return { type: 'pause', reason: 'Tác vụ ' + asset + ' của cảnh ' + blocked.index + ' đã dừng. ' + (job.error || job.stepText || '') };
  }
  const targets = scenes.filter((scene) => !latest.has(scene.id));
  return targets.length ? { type: 'queue', kind, scenes: targets } : { type: 'waiting', kind };
}

export function studioAutoStatus(project: Pick<ProjectData, 'scenes' | 'quickJobs'>, run: StudioAutoRun): string {
  if (run.status === 'paused') return run.reason || 'Đã tạm dừng.';
  if (run.status === 'ready') return 'Đã có đủ clip. Sẵn sàng ghép và xuất.';
  const next = nextStudioAutoStep(project, run);
  switch (next.type) {
    case 'script': return 'Chờ kịch bản AI. Xem trước và xác nhận kịch bản trong Studio.';
    case 'approve': return 'Chờ duyệt ảnh từng cảnh. Duyệt xong sẽ tự xếp hàng tạo clip.';
    case 'waiting':
    case 'queue': return next.kind === 'image' ? 'Đang chuẩn bị ảnh cảnh qua Muse.' : 'Đang chuẩn bị clip qua Muse.';
    case 'pause': return next.reason;
    case 'ready': return 'Đang mở bước Ghép phim.';
  }
}
