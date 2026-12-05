import type { ProjectData, QuickJob, SceneItem } from '../../core/AppContext';
import { hasSceneVideo } from '../../../shared/projectState';
import { getQuickMergeVariants } from './mergeClipSelection';

export interface StudioAutoRun {
  id: string;
  status: 'running' | 'paused' | 'ready';
  ignoredJobIds: string[];
  sceneIds?: string[];
  autoApproveImages?: boolean;
  exportSnapshot?: Pick<ProjectData, 'scriptCfg' | 'mergeCfg' | 'quickMergeContent'>;
  reason?: string;
}

type AutoStep =
  | { type: 'script' | 'approve' | 'ready' }
  | { type: 'approve-images'; scenes: SceneItem[] }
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
  if (sceneIds && scenes.length !== sceneIds.size) {
    return { type: 'pause', reason: 'Lô thiếu cảnh đã chốt trong kịch bản. Khôi phục cảnh hoặc bắt đầu một lô mới.' };
  }
  if (run.autoApproveImages && sceneIds) {
    const groups = getQuickMergeVariants(scenes);
    if (groups.length && groups.reduce((count, group) => count + group.sceneIds.length, 0) === scenes.length) {
      const byId = new Map(scenes.map((scene) => [scene.id, scene]));
      const steps = groups.map((group) => nextVideoStep(
        group.sceneIds.map((id) => byId.get(id)!), project.quickJobs, run));
      const approve = steps.flatMap((step) => step.type === 'approve-images' ? step.scenes : []);
      if (approve.length) return { type: 'approve-images', scenes: approve };
      for (const kind of ['video', 'image'] as const) {
        const targets = steps.flatMap((step) => step.type === 'queue' && step.kind === kind ? step.scenes : []);
        if (targets.length) return { type: 'queue', kind, scenes: targets };
      }
      const waiting = steps.find((step) => step.type === 'waiting');
      if (waiting) return waiting;
      const paused = steps.find((step) => step.type === 'pause');
      return paused || { type: 'ready' };
    }
  }
  return nextVideoStep(scenes, project.quickJobs, run);
}

function nextVideoStep(scenes: SceneItem[], jobs: QuickJob[], run: StudioAutoRun): AutoStep {
  const videosMissing = scenes.filter((scene) => !hasSceneVideo(scene));
  const imagesMissing = videosMissing.filter((scene) => !hasImage(scene));
  if (imagesMissing.length) return mediaStep('image', imagesMissing, jobs, run);
  const pendingApproval = videosMissing.filter((scene) => !scene.imageApproved);
  if (pendingApproval.length) {
    return run.autoApproveImages ? { type: 'approve-images', scenes: pendingApproval } : { type: 'approve' };
  }
  if (videosMissing.length) return mediaStep('video', videosMissing, jobs, run);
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
    case 'approve-images': return 'Đang xác nhận ảnh cảnh để tạo clip.';
    case 'approve': return 'Chờ duyệt ảnh từng cảnh. Duyệt xong sẽ tự xếp hàng tạo clip.';
    case 'waiting':
    case 'queue': return next.kind === 'image' ? 'Đang chuẩn bị ảnh cảnh qua Muse.' : 'Đang chuẩn bị clip qua Muse.';
    case 'pause': return next.reason;
    case 'ready': return 'Đang mở bước Ghép phim.';
  }
}
