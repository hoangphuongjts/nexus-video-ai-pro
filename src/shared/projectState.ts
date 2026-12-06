// Phòng Marketing 10 agent: việc Đang chạy đối chiếu với job Muse hiện có
// sau khi mở lại app (tránh gửi trùng); agent tạm nghỉ giữ nguyên.
import { normalizeRoom, reconcileRoomOnRestart } from './marketingRoom';

export interface CapturedClipPayload {
  projectId?: string;
  sceneId?: string;
  laneId?: string;
  name: string;
  workName: string;
  mediaId?: string;
  mediaUrl?: string;
}

export interface CapturedImagePayload {
  jobId?: string;
  runId?: string;
  projectId?: string;
  sceneId?: string;
  laneId?: string;
  mediaId?: string;
  imageUrl: string;
}

export interface SceneDialogueLine {
  id: string;
  speakerId?: string;
  speakerName?: string;
  text: string;
  startSec?: number;
  endSec?: number;
}

export interface ProjectSceneLike {
  id: string;
  index: number;
  visualPrompt: string;
  dialogue: string;
  durationSec?: number;
  quickProductId?: string;
  quickProductTitle?: string;
  quickVariantIndex?: number;
  characterIds?: string[];
  dialogueLines?: SceneDialogueLine[];
  hasProduct: boolean;
  muteOnMerge: boolean;
  imageUrl?: string;
  imageMediaId?: string;
  imageHistory?: string[];
  pendingImage?: { imageUrl: string; mediaId?: string };
  pendingVideo?: { workName: string; mediaId?: string };
  imageApproved: boolean;
  videoWorkName?: string;
  videoMediaId?: string;
  status: 'pending' | 'image_done' | 'video_done';
}

export function hasSceneVideo(scene: Pick<ProjectSceneLike, 'videoWorkName' | 'videoMediaId'>): boolean {
  return Boolean(scene.videoMediaId || scene.videoWorkName);
}

export interface CapturedProjectClip {
  id: string;
  sceneId?: string;
  name: string;
  workName: string;
  mediaId?: string;
  includeInMerge?: boolean;
}

export interface PendingAiProposal {
  id: string;
  command: Record<string, any>;
  sceneRevision?: string;
}

export function sceneProposalRevision(scenes: ProjectSceneLike[]): string {
  // Dấu thay đổi nội bộ, tránh lưu lặp dữ liệu ảnh trong từng đề xuất.
  const data = JSON.stringify(scenes);
  let value = 2166136261;
  for (let index = 0; index < data.length; index++) value = Math.imul(value ^ data.charCodeAt(index), 16777619);
  return data.length + ':' + (value >>> 0).toString(16);
}

export function enqueueAiProposal(queue: PendingAiProposal[] = [], proposal: PendingAiProposal): PendingAiProposal[] {
  const { requestId, marketingTaskId } = proposal.command;
  if (queue.some(({ command }) =>
    (marketingTaskId && command.marketingTaskId === marketingTaskId) ||
    (requestId && command.requestId === requestId && command.action === proposal.command.action)
  )) return queue;
  return [...queue, proposal];
}

export interface ProjectRecordLike {
  id: string;
  name: string;
  mode: 'detail' | 'quick' | 'clone';
  product: any;
  scriptCfg: any;
  scenes: ProjectSceneLike[];
  capturedClips: CapturedProjectClip[];
  updatedAt: string;
  [key: string]: any;
}

// Danh sách nhân vật của một video — KHÔNG giới hạn số lượng. Thứ tự cố định
// theo danh sách này trong mọi prompt (khối identity từng nhân vật tách riêng,
// xem museSceneJobs.ts). Project cũ chỉ có 2 slot selectedChar1Id/
// selectedChar2Id thì chuyển thành danh sách [char1, char2] (bỏ rỗng),
// không mất dữ liệu; project đã có castCharacterIds thì giữ nguyên.
export function resolveCastIds(p: ProjectRecordLike): string[] {
  if (Array.isArray(p.castCharacterIds)) {
    return Array.from(new Set(p.castCharacterIds.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0)));
  }
  return [p.selectedChar1Id, p.selectedChar2Id].filter((x): x is string => typeof x === 'string' && x.length > 0);
}

export function updateProjectInList<T extends ProjectRecordLike>(
  projects: T[],
  targetProjectId: string,
  updater: (p: T) => T
): T[] {
  return projects.map((p) =>
    p.id === targetProjectId ? { ...updater(p), updatedAt: new Date().toISOString() } : p
  );
}

export function stageSceneImage<T extends ProjectSceneLike>(scene: T, image: { imageUrl: string; mediaId?: string }): T {
  if (scene.imageUrl === image.imageUrl && scene.imageMediaId === image.mediaId) return scene;
  if (scene.imageApproved && (scene.imageUrl || scene.imageMediaId)) return { ...scene, pendingImage: image };
  return {
    ...scene, imageUrl: image.imageUrl, imageMediaId: image.mediaId, imageApproved: false,
    status: hasSceneVideo(scene) ? 'video_done' : 'image_done'
  };
}

export function stageSceneVideo<T extends ProjectSceneLike>(scene: T, video: { workName: string; mediaId?: string }): T {
  if (scene.videoWorkName === video.workName && scene.videoMediaId === video.mediaId) return scene;
  if (hasSceneVideo(scene)) return { ...scene, pendingVideo: video };
  return { ...scene, videoWorkName: video.workName, videoMediaId: video.mediaId, status: 'video_done' };
}

export function reviewSceneImage<T extends ProjectSceneLike>(scene: T, candidate: ProjectSceneLike['pendingImage'], accept: boolean): T {
  if (!candidate || scene.pendingImage !== candidate) return scene;
  if (!accept) return { ...scene, pendingImage: undefined };
  return { ...scene, pendingImage: undefined, imageUrl: candidate.imageUrl, imageMediaId: candidate.mediaId,
    imageApproved: true, status: hasSceneVideo(scene) ? 'video_done' : 'image_done' };
}

export function reviewSceneVideo<T extends ProjectSceneLike>(scene: T, candidate: ProjectSceneLike['pendingVideo'], accept: boolean): T {
  if (!candidate || scene.pendingVideo !== candidate) return scene;
  if (!accept) return { ...scene, pendingVideo: undefined };
  return { ...scene, pendingVideo: undefined, videoWorkName: candidate.workName, videoMediaId: candidate.mediaId, status: 'video_done' };
}

export function applyCapturedClipToProjects<T extends ProjectRecordLike>(
  projects: T[],
  fallbackActiveProjectId: string,
  clip: CapturedClipPayload
): { nextProjects: T[]; targetProjectId: string } {
  const targetProjectId = clip.projectId || fallbackActiveProjectId;
  const nextProjects = updateProjectInList(projects, targetProjectId, (p) => ({
    ...p,
    capturedClips: p.capturedClips.some((item) => item.workName === clip.workName) ? p.capturedClips : [
      ...p.capturedClips,
      { id: clip.workName, name: clip.name, workName: clip.workName, mediaId: clip.mediaId, ...(clip.sceneId ? { sceneId: clip.sceneId } : {}) }
    ],
    scenes: clip.sceneId
      ? p.scenes.map((sc) =>
          sc.id === clip.sceneId
            ? stageSceneVideo(sc, clip)
            : sc
        )
      : p.scenes
  }));
  return { nextProjects, targetProjectId };
}

export function applyCapturedImageToProjects<T extends ProjectRecordLike>(
  projects: T[],
  fallbackActiveProjectId: string,
  img: CapturedImagePayload
): { nextProjects: T[]; targetProjectId: string } {
  const targetProjectId = img.projectId || fallbackActiveProjectId;
  if (!img.sceneId) {
    if (!img.projectId || !img.jobId || !img.runId || !img.imageUrl) return { nextProjects: projects, targetProjectId };
    const nextProjects = projects.map((project) => {
      if (project.id !== img.projectId) return project;
      const jobs = project.quickJobs || [];
      const index = jobs.findIndex((job: {
        id: string; runId?: string; portraitCharacterId?: string; status: string; portraitImageUrl?: string; portraitReviewed?: boolean;
      }) => job.id === img.jobId && job.runId === img.runId && job.portraitCharacterId &&
        ['running', 'interrupted'].includes(job.status) && !job.portraitImageUrl && !job.portraitReviewed);
      if (index < 0) return project;
      return { ...project, updatedAt: new Date().toISOString(), quickJobs: jobs.map((job: object, i: number) =>
        i === index ? { ...job, portraitImageUrl: img.imageUrl } : job) };
    });
    return { nextProjects, targetProjectId };
  }
  const nextProjects = updateProjectInList(projects, targetProjectId, (p) => ({
    ...p,
    ...(img.sceneId && img.mediaId ? { capturedImageMediaIds: Array.from(new Set([...(p.capturedImageMediaIds || []), img.mediaId])) } : {}),
    scenes: img.sceneId
      ? p.scenes.map((sc) => sc.id === img.sceneId ? stageSceneImage(sc, img) : sc)
      : p.scenes
  }));
  return { nextProjects, targetProjectId };
}

export function restoreProjectsState<T extends ProjectRecordLike>(
  savedList: unknown,
  savedActiveId: unknown,
  restoredQueue: { projectId: string; jobId: string; runId?: string }[] = []
): { projects: T[]; activeProjectId: string } | null {
  if (!Array.isArray(savedList) || savedList.length === 0) return null;
  const list = (savedList as T[]).map((p) => {
    const quickJobsRaw = Array.isArray(p.quickJobs) ? p.quickJobs : [];
    const recoveredJobs = quickJobsRaw.map((j: any) => {
      if (j?.status !== 'queued' && j?.status !== 'running') return j;
      if (j.status === 'queued' && j.heldForStart === true && !j.runId) return j;
      const pending = j.status === 'queued' && restoredQueue.find((item) =>
        item.projectId === p.id && item.jobId === j.id && (!j.runId || item.runId === j.runId));
      return pending
        ? { ...j, runId: pending.runId, stepText: 'Đã khôi phục · Chờ tài khoản Muse' }
        : { ...j, status: 'interrupted', stepText: 'Bị gián đoạn khi tắt app — cần xử lý / Thử lại' };
    });
    const castCharacterIds = resolveCastIds(p);
    const marketingRoom = (p as any).marketingRoom
      ? reconcileRoomOnRestart(
          normalizeRoom((p as any).marketingRoom),
          recoveredJobs.map((j: any) => ({ jobId: String(j.id), status: j.status }))
        )
      : undefined;
    return {
      ...p,
      castCharacterIds,
      marketingRoom,
      scenes: Array.isArray(p.scenes) ? p.scenes : [],
      capturedClips: Array.isArray(p.capturedClips) ? p.capturedClips : [],
      quickProducts: Array.isArray(p.quickProducts) ? p.quickProducts : [],
      quickJobs: recoveredJobs,
      cloneProducts: Array.isArray(p.cloneProducts) ? p.cloneProducts : []
    };
  });
  const activeId =
    typeof savedActiveId === 'string' && list.some((p) => p.id === savedActiveId)
      ? savedActiveId
      : list[0].id;
  return { projects: list, activeProjectId: activeId };
}

export interface QuickJobStatusPayload {
  jobId: string;
  awaitingReconcile?: boolean;
  runId?: string;
  projectId?: string;
  laneId?: string;
  accountId?: string;
  startedAtMs?: number;
  finishedAtMs?: number;
  status: 'queued' | 'running' | 'done' | 'failed' | 'canceled' | 'interrupted';
  progress?: number;
  stepText?: string;
  error?: string;
  workName?: string;
}

export function applyQuickJobStatusToProjects<T extends ProjectRecordLike>(
  projects: T[],
  payload: QuickJobStatusPayload
): T[] {
  if (!payload?.jobId) return projects;
  return projects.map((p) => {
    if (payload.projectId && p.id !== payload.projectId) return p;
    if (!Array.isArray(p.quickJobs)) return p;
    const hasJob = p.quickJobs.some((j: any) => j.id === payload.jobId);
    if (!hasJob) return p;
    return {
      ...p,
      quickJobs: p.quickJobs.map((j: any) => {
        if (j.id !== payload.jobId) return j;
        if (j.status === 'done' && payload.status !== 'done') return j;
        const newRun = Boolean(payload.runId && payload.runId !== j.runId);
        if (newRun && j.runId && payload.status !== 'queued' && payload.status !== 'running') return j;
        const accountId = payload.accountId ?? (newRun ? undefined : j.accountId);
        return {
          ...j,
          status: payload.status,
          awaitingReconcile: payload.status === 'running' && payload.awaitingReconcile === true,
          runId: payload.runId ?? j.runId,
          laneId: payload.laneId ?? (newRun ? undefined : j.laneId),
          accountId,
          startedAtMs: payload.startedAtMs ?? (newRun ? undefined : j.startedAtMs),
          finishedAtMs: payload.finishedAtMs ?? (newRun ? undefined : j.finishedAtMs),
          progress: typeof payload.progress === 'number' ? payload.progress : j.progress,
          stepText: payload.stepText ?? j.stepText,
          error: payload.error,
          workName: payload.workName ?? j.workName,
          eta: payload.status === 'done' ? 'Hoàn tất' : payload.status === 'queued' ? 'Đang chờ lane' : payload.laneId || j.eta
        };
      }),
      updatedAt: new Date().toISOString()
    };
  });
}

export function markUnacknowledgedQuickJobs<T extends { id: string; status: string; runId?: string }>(
  jobs: T[], submittedJobs: T[], acknowledgedIds: string[]
): T[] {
  const unacknowledged = new Map(submittedJobs.map((job) => [job.id, job]));
  for (const id of acknowledgedIds) unacknowledged.delete(id);
  return jobs.map((job) => job.status === 'queued' && unacknowledged.get(job.id)?.runId === job.runId && unacknowledged.has(job.id)
    ? { ...job, status: 'failed', stepText: 'Chưa xếp được việc', eta: 'Có thể thử lại', error: 'Hàng đợi Muse chưa xác nhận việc này.' }
    : job);
}

export interface AiActionApplyResult<T extends ProjectRecordLike> {
  applied: boolean;
  reason?: string;
  targetProjectId: string;
  nextProjects: T[];
  gotoStep?: string;
}

const VALID_STEPS = new Set(['step1', 'step2', 'step3', 'step4', 'autovideo', 'aihub', 'publisher', 'archive', 'logs', 'proxy']);

export interface NavigationResult {
  ok: boolean;
  reason?: string;
  nextActiveProjectId?: string;
  nextActiveTab?: string;
  nextStudioView?: 'scenes' | 'merge';
  nextStudioStep?: 'step1' | 'step2' | 'step3' | 'step4';
}

export function resolveStepNavigation<T extends ProjectRecordLike>(
  projects: T[],
  fallbackActiveProjectId: string,
  step: string,
  targetProjectId?: string
): NavigationResult {
  if (!VALID_STEPS.has(step)) {
    return { ok: false, reason: `Bước không hợp lệ: ${step}` };
  }
  const resolvedId = targetProjectId || fallbackActiveProjectId;
  const targetProject = projects.find((p) => p.id === resolvedId);
  if (!targetProject) {
    return { ok: false, reason: 'Dự án đích đã đóng hoặc không tồn tại.' };
  }

  if (step === 'step4') {
    const hasClips =
      targetProject.scenes.some(hasSceneVideo) ||
      (targetProject.capturedClips?.length || 0) > 0;
    if (!hasClips) {
      return { ok: false, reason: 'Dự án đích chưa có clip video nào để mở Ghép phim.' };
    }
    return {
      ok: true,
      nextActiveProjectId: targetProject.id,
      nextActiveTab: 'step1',
      nextStudioView: 'merge',
      nextStudioStep: 'step4'
    };
  }

  if (step === 'step1' || step === 'step2' || step === 'step3') {
    return {
      ok: true,
      nextActiveProjectId: targetProject.id,
      nextActiveTab: 'step1',
      nextStudioView: 'scenes',
      nextStudioStep: step
    };
  }

  return {
    ok: true,
    nextActiveProjectId: targetProject.id,
    nextActiveTab: step
  };
}

export function dialogueReviewInstruction(config: { hasDialogue?: boolean; reviewDialogueNatural?: boolean; speechStyle?: string }): string {
  if (!config.hasDialogue || !config.reviewDialogueNatural) return '';
  if (config.speechStyle === 'Nguyên văn') {
    return 'Rà soát lời thoại trước khi trả JSON. Giữ nguyên từng câu đã được cung cấp để đọc nguyên văn. Kiểm tra đúng người nói và thời lượng cảnh.';
  }
  return 'Sau khi viết nháp, rà lại từng lời thoại trước khi trả JSON: sửa câu cứng, lặp hoặc khó đọc thành câu nói tự nhiên, đúng ngôn ngữ, vùng miền và cách nói đã chọn. Giữ đúng người nói, ý chính và dữ kiện sản phẩm. Đọc thử theo tốc độ đã chọn để thoại không vượt thời lượng cảnh. Chỉ trả bản đã rà.';
}

export interface CreateScenesValidationOpts {
  expectedAspectRatio?: '9:16' | '16:9' | '1:1' | '4:3' | '3:4';
  hasDialogue?: boolean;
  validCharacterIds?: string[];
}

export function validateCreateScenesPayload(
  cmd: any,
  opts?: CreateScenesValidationOpts
): { ok: boolean; errors: string[]; normalizedScenes?: ProjectSceneLike[] } {
  const errors: string[] = [];
  if (!cmd || cmd.action !== 'create_scenes') {
    return { ok: false, errors: ['Thiếu action="create_scenes".'] };
  }
  if (cmd.aspectRatio !== undefined && cmd.aspectRatio !== '9:16' && cmd.aspectRatio !== '16:9') {
    errors.push('Tỷ lệ không hợp lệ. Chỉ nhận 9:16 hoặc 16:9.');
  } else if (opts?.expectedAspectRatio && cmd.aspectRatio && cmd.aspectRatio !== opts.expectedAspectRatio) {
    errors.push(`Tỷ lệ phải khớp với dự án (${opts.expectedAspectRatio}).`);
  }
  if (!Array.isArray(cmd.scenes) || cmd.scenes.length === 0) {
    errors.push('Danh sách scenes đang trống.');
    return { ok: false, errors };
  }
  if (cmd.scenes.length > 20) {
    errors.push(`Số cảnh (${cmd.scenes.length}) vượt quá giới hạn tối đa 20 cảnh.`);
  }
  const validCharSet = opts?.validCharacterIds ? new Set(opts.validCharacterIds) : null;
  const limited = cmd.scenes.slice(0, 20);
  const sceneIds = new Set<string>();
  const normalizedScenes: ProjectSceneLike[] = limited.map((sc: any, i: number) => {
    const vp = typeof sc?.visualPrompt === 'string' ? sc.visualPrompt.trim() : '';
    if (!vp) errors.push(`Cảnh #${i + 1}: thiếu mô tả hình ảnh (visualPrompt).`);

    const charIds = Array.isArray(sc?.characterIds)
      ? sc.characterIds.map((x: any) => String(x || '').trim()).filter(Boolean)
      : [];
    if (validCharSet) {
      for (const cid of charIds) {
        if (!validCharSet.has(cid)) errors.push(`Cảnh #${i + 1}: characterId "${cid}" không có trong danh sách nhân vật.`);
      }
    }

    const rawLines = Array.isArray(sc?.dialogueLines) ? sc.dialogueLines : [];
    const dialogueLines: SceneDialogueLine[] = rawLines
      .map((ln: any, lIdx: number) => ({
        id: String(ln?.id || `line-${Date.now()}-${i + 1}-${lIdx + 1}`),
        speakerId: ln?.speakerId ? String(ln.speakerId) : undefined,
        speakerName: ln?.speakerName ? String(ln.speakerName) : undefined,
        text: String(ln?.text || '').trim().slice(0, 500),
        startSec: typeof ln?.startSec === 'number' ? ln.startSec : undefined,
        endSec: typeof ln?.endSec === 'number' ? ln.endSec : undefined
      }))
      .filter((ln: SceneDialogueLine) => ln.text.length > 0);

    if (validCharSet) {
      for (const ln of dialogueLines) {
        if (ln.speakerId && !validCharSet.has(ln.speakerId)) {
          errors.push(`Cảnh #${i + 1}: speakerId "${ln.speakerId}" không hợp lệ.`);
        }
      }
    }

    const joinedDialogue = dialogueLines.length > 0
      ? dialogueLines.map((l) => l.text).join(' ')
      : String(sc?.dialogue || '').trim().slice(0, 500);

    if (opts?.hasDialogue === false && joinedDialogue.length > 0) {
      errors.push(`Cảnh #${i + 1}: dự án đang ở chế độ Không thoại nhưng có lời thoại.`);
    }

    const dur = typeof sc?.durationSec === 'number' && sc.durationSec > 0 ? Math.min(60, Math.max(2, sc.durationSec)) : 10;

    const id = String(sc?.id || `scene-ai-${Date.now()}-${i + 1}`);
    if (sceneIds.has(id)) errors.push(`Cảnh #${i + 1}: mã cảnh bị trùng.`);
    sceneIds.add(id);
    return {
      id,
      index: i + 1,
      visualPrompt: vp.slice(0, 1000),
      dialogue: opts?.hasDialogue === false ? '' : joinedDialogue,
      durationSec: dur,
      characterIds: charIds.length > 0 ? charIds : undefined,
      dialogueLines: dialogueLines.length > 0 ? dialogueLines : undefined,
      hasProduct: sc?.hasProduct !== false,
      muteOnMerge: false,
      imageApproved: false,
      status: 'pending'
    };
  });

  return { ok: errors.length === 0, errors, normalizedScenes };
}

export function applyAiActionToProjects<T extends ProjectRecordLike>(
  projects: T[],
  fallbackActiveProjectId: string,
  cmd: any,
  validCharacterIds?: string[]
): AiActionApplyResult<T> {
  const targetProjectId = cmd?.lockedProjectId || cmd?.targetProjectId || cmd?.projectId || fallbackActiveProjectId;
  if (!cmd || typeof cmd.action !== 'string') {
    return { applied: false, reason: 'Thiếu trường action hợp lệ', targetProjectId, nextProjects: projects };
  }

  const targetProject = projects.find((project) => project.id === targetProjectId);
  if (!targetProject) {
    return { applied: false, reason: 'Không tìm thấy dự án đích', targetProjectId, nextProjects: projects };
  }

  if (cmd.action === 'create_scenes') {
    const check = validateCreateScenesPayload(cmd, { hasDialogue: targetProject.scriptCfg?.hasDialogue, validCharacterIds });
    if (!check.ok || !check.normalizedScenes) {
      return { applied: false, reason: check.errors[0] || 'Danh sách cảnh trống', targetProjectId, nextProjects: projects };
    }
    const mapped = check.normalizedScenes;
    const nextProjects = updateProjectInList(projects, targetProjectId, (p) => ({
      ...p,
      scenes: mapped,
      scriptCfg:
        cmd.aspectRatio === '9:16' || cmd.aspectRatio === '16:9'
          ? { ...p.scriptCfg, aspectRatio: cmd.aspectRatio }
          : p.scriptCfg
    }));
    return { applied: true, targetProjectId, nextProjects };
  }

  if (cmd.action === 'set_product') {
    const nextProjects = updateProjectInList(projects, targetProjectId, (p) => ({
      ...p,
      product: {
        ...p.product,
        title: cmd.title ? String(cmd.title).slice(0, 200) : p.product.title,
        price: cmd.price ? String(cmd.price).slice(0, 60) : p.product.price,
        description: cmd.description ? String(cmd.description).slice(0, 2000) : p.product.description
      }
    }));
    return { applied: true, targetProjectId, nextProjects };
  }

  if (cmd.action === 'set_aspect_ratio') {
    if (cmd.aspectRatio !== '9:16' && cmd.aspectRatio !== '16:9') {
      return { applied: false, reason: 'Tỷ lệ phải là 9:16 hoặc 16:9', targetProjectId, nextProjects: projects };
    }
    const nextProjects = updateProjectInList(projects, targetProjectId, (p) => ({
      ...p,
      scriptCfg: { ...p.scriptCfg, aspectRatio: cmd.aspectRatio }
    }));
    return { applied: true, targetProjectId, nextProjects };
  }

  if (cmd.action === 'goto_step') {
    const step = String(cmd.step || '');
    const nav = resolveStepNavigation(projects, fallbackActiveProjectId, step, targetProjectId);
    if (!nav.ok) {
      return { applied: false, reason: nav.reason, targetProjectId, nextProjects: projects };
    }
    return {
      applied: true,
      targetProjectId: nav.nextActiveProjectId || targetProjectId,
      nextProjects: projects,
      gotoStep: nav.nextActiveTab,
      studioView: nav.nextStudioView,
      studioStep: nav.nextStudioStep
    } as AiActionApplyResult<T> & { studioView?: 'scenes' | 'merge'; studioStep?: 'step1' | 'step2' | 'step3' | 'step4' };
  }

  return { applied: false, reason: `Hành động "${cmd.action}" bị từ chối (ngoài phạm vi hỗ trợ)`, targetProjectId, nextProjects: projects };
}
