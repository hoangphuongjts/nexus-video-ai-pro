import fs from 'node:fs/promises';
import path from 'path';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { readFileSync, realpathSync } from 'node:fs';
import { BrowserWindow, WebContentsView, dialog, nativeImage, session, type IpcMain, type Rectangle } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { EventBus } from '../../core/EventBus';
import type { ProxyModule } from '../proxy/ProxyModule';
import type { FfmpegModule } from '../media/FfmpegModule';
import { getDefaultOutputFolder, type MediaStore } from '../../core/SysUtils';
import type { ConfigStore } from '../../core/ConfigStore';
import { museComposerSelector } from '../../../preload/museComposerSend';

const DEFAULT_MUSE_URL = 'https://muse.ai/';
const DEFAULT_VEO_URL = 'https://labs.google/fx/tools/flow';
const CHROME_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Khóa ConfigStore chỉ định tài khoản Muse RIÊNG cho agent (xem
// MuseAgentModule): tài khoản này KHÔNG được lane video dùng để tạo
// ảnh/clip. Một nguồn thật duy nhất cho cả hai module.
export const MUSE_AGENT_ACCOUNT_KEY = 'muse:agentAccountId';

// Câu lệnh gửi lại khi Muse không trả ảnh: chỉ là vòng kiểm soát (giới hạn số
// lần, rồi đánh dấu job lỗi), KHÔNG phải ép buộc — Muse là web bên thứ ba,
// Muse tự quyết tạo ảnh hay
// trả lời bằng chữ theo yêu cầu đã gửi.
const IMAGE_RETRY_DIRECTIVE =
  'LƯU Ý QUAN TRỌNG: lần gửi trước Muse không trả về ảnh. Lần này BẮT BUỘC chỉ tạo và trả về đúng một ảnh duy nhất theo mô tả, không trả lời bằng chữ.';

export type MuseAccountStatus = 'unchecked' | 'need_login' | 'ready' | 'busy' | 'quota' | 'error' | 'paused';

export interface MuseAccountProfile {
  id: string;
  name: string;
  partition: string;
  enabled: boolean;
  maxConcurrent: number | null;
  status: MuseAccountStatus;
  todayCount: number;
  lastError?: string;
}

export interface TaskTriple {
  projectId?: string;
  jobId: string;
  runId: string;
  sceneId?: string;
  accountId?: string;
  workerId?: string;
  startedAtMs?: number;
  awaitingReconcile?: boolean;
  autoSubmitAllowed?: boolean;
  submitRequested?: boolean;
  promptFilled?: boolean;
  kind?: 'image' | 'video';
  prompt?: string;
  attachments?: MuseAttachment[];
}

export interface MuseAttachment {
  name: string;
  mimeType: string;
  base64: string;
}

// Tối đa ảnh tham chiếu đính kèm trong một lệnh gửi Muse (kèm nhiều hơn vừa
// nặng IPC vừa dễ vượt giới hạn ảnh mỗi tin nhắn của Muse).
const MAX_COMMAND_ATTACHMENTS = 10;

export interface BatchJobInput {
  jobId: string;
  runId?: string;
  projectId: string;
  sceneId?: string;
  kind?: 'image' | 'video';
  preferredAccountId?: string;
  productId?: string;
  variantIndex?: number;
  title?: string;
  slotId?: string;
  aspectRatio?: string;
  /** Mẫu kịch bản + số cảnh ở tab Làm nhanh (P1-5) — trước đây 2 control này
   * chỉ ghi scriptCfg, không đi vào payload gửi Muse. */
  template?: string;
  sceneCount?: number;
  prompt: string;
  referenceImageUrl?: string;
  referenceImageMediaId?: string;
  backgroundRef?: { image?: string; mediaId?: string };
  lockedCharacters?: any[];
  lockedProductImages?: string[];
}

interface PendingMuseClip {
  workName: string;
  laneId: string;
  name: string;
  width: number;
  height: number;
  reason: string;
  mediaId?: string;
  mediaUrl?: string;
  sourceJobId?: string;
  sourceRunId?: string;
  hash?: string;
}

interface PendingMuseImage {
  projectId?: string;
  workName: string;
  laneId: string;
  name: string;
  width: number;
  height: number;
  hash: string;
  mimeType: string;
  imageUrl: string;
  reason: string;
  mediaId?: string;
  base64?: string;
}

interface SavedMuseProject {
  id: string;
  scenes?: { id: string }[];
  quickJobs?: { id: string; runId?: string; status: string; kind?: 'image' | 'video'; sceneId?: string; portraitCharacterId?: string }[];
}

export interface MuseAntiSpamConfig {
  cooldownMinSec: number;
  cooldownMaxSec: number;
  autoRotate: boolean;
  maxAutoRetries: number;
}

interface LaneState {
  win: BrowserWindow;
  partition: string;
  slots: Set<string>;
}

export class MuseLaneModule implements AppModule {
  id = 'muse-lane';
  version = '1.0.0';
  private proxyModule!: ProxyModule;
  private ffmpegModule!: FfmpegModule;
  private mediaStore?: MediaStore;
  private store?: ConfigStore;
  private bus!: EventBus;
  private lanes = new Map<string, LaneState>();
  private dockBounds: Rectangle | null = null;
  private dockedViews = new Map<string, { view: WebContentsView; setDockVisible: (visible: boolean) => void; applyBounds: () => void }>();
  private loginWatches = new Map<string, { timer?: ReturnType<typeof setTimeout> }>();
  private openingLanes = new Map<string, { controller: AbortController; result: Promise<{ ok: boolean; laneId: string; created?: boolean; canceled?: boolean }> }>();
  private accounts: MuseAccountProfile[] = [
    { id: 'lane-1', name: 'Tài khoản 1', partition: 'persist:muse-lane-lane-1', enabled: true, maxConcurrent: 1, status: 'unchecked', todayCount: 0 },
    { id: 'lane-2', name: 'Tài khoản 2', partition: 'persist:muse-lane-lane-2', enabled: true, maxConcurrent: 1, status: 'unchecked', todayCount: 0 }
  ];
  private globalConcurrency: number | null = 2;
  private activeTaskByLane = new Map<string, TaskTriple>();
  private reservingLanes = new Set<string>();
  private runsByRunId = new Map<string, TaskTriple>();
  private activeRunIdByJobId = new Map<string, string>();
  private runCountByJobId = new Map<string, number>();
  private batchQueue: BatchJobInput[] = [];
  private waitingForProjectRestore = false;
  private interruptedRuns = new Map<string, TaskTriple>();
  private importingInterruptedRuns = new Set<string>();
  private completedJobIds = new Set<string>();
  private completedRunIds = new Set<string>();
  private canceledJobIds = new Set<string>();
  private canceledRunIds = new Set<string>();
  private failedRunIds = new Set<string>();
  private isDispatching = false;
  private dispatchRequested = false;
  private dispatchOrder = 0;
  private lastDispatchByAccount = new Map<string, number>();
  private antiSpamConfig: MuseAntiSpamConfig = {
    cooldownMinSec: 0,
    cooldownMaxSec: 0,
    autoRotate: true,
    maxAutoRetries: 2
  };
  private cooldownUntilByAccount = new Map<string, number>();
  private cooldownTimer?: ReturnType<typeof setTimeout>;
  private jobInputByJobId = new Map<string, BatchJobInput>();
  private autoRetryCountByJobId = new Map<string, number>();
  private accountRecovery = new Map<string, { nextAt: number; delay: number }>();
  private accountRecoveryTimer?: ReturnType<typeof setTimeout>;
  private accountRecoveryRunning = false;
  private accountRecoveryStopped = false;
  private accountRecoveryBaseMs = 30_000;
  private accountRecoveryMaxMs = 300_000;
  // Ảnh bắt được nhưng chưa đối chiếu được với job nào -> giữ trong khay
  // "Ảnh chờ gán" để người dùng gán tay, KHÔNG tự gán mò.
  private unassignedClips = new Map<string, PendingMuseClip>();
  private unassignedImages = new Map<string, PendingMuseImage>();
  // Vòng canh job ảnh: sau khi gửi mà quá hạn không thấy ảnh thì gửi lại với
  // câu lệnh mạnh hơn (tối đa imageWatchdogMaxAttempts lần gửi), rồi đánh dấu
  // job lỗi rõ ràng thay vì treo. Test có thể hạ imageWatchdogMs xuống.
  imageWatchdogMs = 300_000;
  videoWatchdogMs = 900_000;
  imageWatchdogMaxAttempts = 3;
  private imageWatchTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private imageWatchAttempts = new Map<string, number>();

  init(container: Container): void {
    this.proxyModule = container.resolve<ProxyModule>('proxyModule');
    this.ffmpegModule = container.resolve<FfmpegModule>('ffmpegModule');
    try { this.mediaStore = container.resolve<MediaStore>('mediaStore'); } catch {}
    try { this.store = container.resolve<ConfigStore>('store'); } catch {}
    this.bus = container.resolve<EventBus>('bus');

    const savedAccounts = typeof this.store?.get === 'function' ? this.store.get<MuseAccountProfile[]>('muse:accounts') : undefined;
    if (Array.isArray(savedAccounts) && savedAccounts.length > 0) {
      this.accounts = savedAccounts.map((a) => ({
        ...a,
        status: a.status === 'quota' ? 'quota' : a.enabled === false ? 'paused' : (a.status === 'busy' ? 'unchecked' : (a.status || 'unchecked')),
        maxConcurrent: a.maxConcurrent === null ? null : Number.isSafeInteger(a.maxConcurrent) && (a.maxConcurrent ?? 0) > 0 ? a.maxConcurrent : 1,
        todayCount: Number(a.todayCount) || 0
      }));
    }
    const savedConc = typeof this.store?.get === 'function' ? this.store.get<number | null>('muse:globalConcurrency') : undefined;
    if (savedConc === null || (typeof savedConc === 'number' && Number.isSafeInteger(savedConc) && savedConc > 0)) {
      this.globalConcurrency = savedConc;
    }
    const savedAntiSpam = typeof this.store?.get === 'function' ? this.store.get<Partial<MuseAntiSpamConfig>>('muse:antiSpam') : undefined;
    if (savedAntiSpam && typeof savedAntiSpam === 'object') {
      this.antiSpamConfig = this.normalizeAntiSpamConfig(savedAntiSpam);
    }
    const pending = this.store?.get?.<PendingMuseClip[]>('muse:pendingClips');
    if (Array.isArray(pending)) {
      for (const clip of pending) {
        if (!clip?.workName || !clip.mediaId) continue;
        const media = this.mediaStore?.resolveMedia?.(clip.mediaId);
        if (media?.exists && media.mediaUrl) {
          this.unassignedClips.set(clip.workName, { ...clip, mediaUrl: media.mediaUrl });
        }
      }
      this.listUnassignedClips();
    }
    const images = this.store?.get?.<PendingMuseImage[]>('muse:pendingImages');
    if (Array.isArray(images)) {
      const assigned = this.assignedImageMediaIds();
      for (const image of images) {
        if (!image?.workName || !image.mediaId || assigned.has(image.mediaId)) continue;
        const media = this.mediaStore?.resolveMedia?.(image.mediaId);
        if (media?.exists && media.mediaUrl) this.unassignedImages.set(image.workName, { ...image, imageUrl: media.mediaUrl });
      }
    }
    const pendingQueue = this.store?.get?.<BatchJobInput[]>('muse:pendingQueue');
    const projects = this.store?.get?.<SavedMuseProject[]>('projects:list');
    if (Array.isArray(pendingQueue) && Array.isArray(projects)) {
      const seen = new Set<string>();
      this.batchQueue = pendingQueue.filter((entry) => {
        if (!entry?.jobId || !entry.projectId || !entry.runId || seen.has(entry.jobId)) return false;
        if (entry.kind && entry.kind !== 'image' && entry.kind !== 'video') return false;
        const project = projects.find((item) => item?.id === entry.projectId);
        const job = Array.isArray(project?.quickJobs) ? project.quickJobs.find((item) => item?.id === entry.jobId) : undefined;
        if (job?.status !== 'queued' || (job.runId && job.runId !== entry.runId)) return false;
        if (entry.sceneId && (!Array.isArray(project?.scenes) || !project.scenes.some((scene) => scene?.id === entry.sceneId))) return false;
        seen.add(entry.jobId);
        return true;
      });
      this.waitingForProjectRestore = this.batchQueue.length > 0;
    }
    if (Array.isArray(projects)) {
      const queued = new Set(this.batchQueue.map(({ jobId }) => jobId));
      for (const project of projects) {
        if (!project?.id || !Array.isArray(project.quickJobs)) continue;
        for (const job of project.quickJobs) {
          if (!job?.id || !job.runId || queued.has(job.id) || !['interrupted', 'running', 'queued'].includes(job.status)) continue;
          if (job.kind === 'image' && !job.sceneId && !job.portraitCharacterId) continue;
          const kind = job.kind || 'video';
          this.interruptedRuns.set(job.runId, {
            projectId: project.id, jobId: job.id, runId: job.runId, sceneId: job.sceneId, kind
          });
        }
      }
    }
    container.register('museModule', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('muse:ensure', (_e, laneId: string) => this.ensure(laneId));
    ipcMain.handle('muse:prepare', (_e, laneId: string) => this.prepare(laneId));
    ipcMain.handle('muse:show', (_e, laneId: string, visible: boolean, hideAfterLogin?: boolean) =>
      this.show(laneId, visible, hideAfterLogin === true));
    ipcMain.handle('muse:setDockBounds', (_e, bounds: Rectangle | null) => this.setDockBounds(bounds));
    ipcMain.on('muse:send', (_e, laneId: string, payload: any) => this.send(laneId, payload));
    ipcMain.handle('muse:closeSlot', (_e, laneId: string, slotId: string) => this.closeSlot(laneId, slotId));
    ipcMain.handle('muse:closeLane', (_e, laneId: string) => this.closeLane(laneId));
    ipcMain.handle('muse:openLanes', () => this.openLanes());
    ipcMain.handle('muse:recycle', (_e, laneId: string) => this.recycle(laneId));
    ipcMain.handle('muse:reload', (_e, laneId: string) => this.reload(laneId));
    ipcMain.handle('muse:kill', (_e, laneId: string) => this.kill(laneId));
    ipcMain.handle('muse:focus', (_e, laneId: string) => this.focus(laneId));
    ipcMain.handle('muse:restoredQueue', () => this.restoredQueue());
    ipcMain.handle('muse:resumeRestoredQueue', () => this.resumeRestoredQueue());
    ipcMain.handle('muse:enqueueBatch', (_e, jobs: BatchJobInput[]) => this.enqueueBatch(jobs));
    ipcMain.handle('muse:unpinQueuedJob', (_e, projectId: string, jobId: string, runId: string) =>
      this.unpinQueuedJob(projectId, jobId, runId));
    ipcMain.handle('muse:cancelJob', (_e, jobId: string, heldRunId?: string) => this.cancelJob(jobId, heldRunId));
    ipcMain.handle('muse:importResult', (_e, jobId: string, runId: string) => this.importResult(jobId, runId));
    ipcMain.handle('muse:importInterruptedResult', (_e, projectId: string, jobId: string, runId: string) =>
      this.importInterruptedResult(projectId, jobId, runId));
    ipcMain.handle('muse:listUnassignedClips', () => this.listUnassignedClips());
    ipcMain.handle('muse:dismissUnassignedClip', (_e, clipId: string) => this.dismissUnassignedClip(clipId));
    ipcMain.handle('muse:assignUnassignedClip', (_e, clipId: string, jobId: string, runId: string) =>
      this.assignUnassignedClip(clipId, jobId, runId));
    ipcMain.handle('muse:listUnassignedImages', () => this.listUnassignedImages());
    ipcMain.handle('muse:assignUnassignedImage', (_e, imageId: string, jobId: string, runId: string) =>
      this.assignUnassignedImage(imageId, jobId, runId));
    ipcMain.handle('muse:discardUnassignedImage', (_e, imageId: string) => this.discardUnassignedImage(imageId));
    ipcMain.handle('muse:cancelAll', (_e, projectId?: string) => this.cancelAll(projectId));
    ipcMain.handle('muse:accounts:state', () => this.getAccountsState());
    ipcMain.handle('muse:accounts:add', (_e, name?: string) => this.addAccount(name));
    ipcMain.handle('muse:accounts:update', (_e, id: string, patch: Partial<MuseAccountProfile>) => this.updateAccount(id, patch));
    ipcMain.handle('muse:accounts:remove', (_e, id: string) => this.removeAccount(id));
    ipcMain.handle('muse:accounts:check', (_e, id: string, confirmQuota?: boolean) => this.checkAccount(id, confirmQuota === true));
    ipcMain.handle('muse:accounts:setConcurrency', (_e, n: number | null) => this.setGlobalConcurrency(n));
    ipcMain.handle('muse:accounts:setAntiSpam', (_e, patch: Partial<MuseAntiSpamConfig>) => this.setAntiSpamConfig(patch));
    ipcMain.handle('veo:login', (_e, laneId: string, force: boolean) => this.veoLogin(laneId, force));
    ipcMain.handle('muse:claimSubmission', (event, jobId: string, runId: string) => {
      const lane = this.resolveSenderLane(event.sender.id);
      const task = lane && this.activeTaskByLane.get(lane);
      if (!task?.autoSubmitAllowed || !task.projectId || task.awaitingReconcile || task.submitRequested ||
          task.jobId !== jobId || task.runId !== runId || this.activeRunIdByJobId.get(jobId) !== runId ||
          this.canceledRunIds.has(runId) || this.failedRunIds.has(runId) || this.completedRunIds.has(runId)) return false;
      task.submitRequested = true;
      return true;
    });
    ipcMain.on('muse:webviewEvent', (event, ev: any) => {
      const laneId = this.resolveSenderLane(event.sender.id);
      const task = laneId && this.activeTaskByLane.get(laneId);
      if (!laneId || !task || task.awaitingReconcile || ev?.jobId !== task.jobId || ev?.runId !== task.runId) return;
      if (ev.type === 'error') {
        this.handleJobError(laneId, task.jobId, ev.error || 'Lỗi từ cửa sổ Muse', task.runId);
      } else if (ev.type === 'prompt_submitted' || ev.type === 'submit_unconfirmed') {
        if (!task.submitRequested) return;
        if (ev.type === 'submit_unconfirmed') {
          this.clearImageWatch(task.runId);
          this.imageWatchAttempts.delete(task.jobId);
          this.activeTaskByLane.delete(laneId);
          this.interruptedRuns.set(task.runId, task);
          this.emitToRenderer('muse:jobStatus', {
            ...task, laneId, status: 'interrupted', progress: 0,
            stepText: 'Chưa xác nhận gửi. Kiểm tra Muse hoặc nạp kết quả trước khi thử lại.'
          });
          void this._dispatchAvailableLanes();
          return;
        }
        this.emitToRenderer('muse:jobStatus', {
          ...task, laneId, status: 'running', progress: 25,
          stepText: 'Đã gửi prompt tới Muse. Đang chờ kết quả tự về.'
        });
      } else if (ev.type === 'prompt_filled') {
        task.promptFilled = true;
        this.emitToRenderer('muse:jobStatus', {
          ...task, laneId, status: 'running', progress: 15,
          stepText: 'Đã điền prompt. Đang chuẩn bị gửi tự động vào Muse.'
        });
      } else if (ev.type === 'manual_required') {
        if (ev.needsLogin === true) {
          this.updateAccount(this.accountForWorker(laneId), {
            status: 'need_login',
            lastError: 'Cần đăng nhập lại tài khoản Muse.'
          });
        }
        this.handleJobError(laneId, task.jobId,
          ev.reason || 'Nexus chưa gửi được yêu cầu. Kiểm tra ô soạn Muse trước khi thử lại.', task.runId, false);
      } else if (ev.type === 'attachments_attached') {
        const methodLabel = ev.method === 'input' ? 'ô nhập tệp' : ev.method === 'paste' ? 'dán' : ev.method === 'drop' ? 'kéo-thả' : '';
        this.emitToRenderer('muse:jobStatus', {
          ...task, laneId, status: 'running', progress: 15,
          stepText: `Đã đính kèm ${ev.count || 0}/${ev.attempted || 0} ảnh tham chiếu vào Muse${methodLabel ? ` (${methodLabel})` : ''}. Đang chuẩn bị gửi tự động.`
        });
      } else if (ev.type === 'attachments_failed') {
        this.handleJobError(laneId, task.jobId,
          `Muse chưa nhận đủ ảnh tham chiếu (${ev.reason || 'chưa xác nhận ảnh trong ô soạn'}). Kiểm tra ảnh và thử lại.`,
          task.runId);
      }
    });
    ipcMain.on('muse:capturedVideo', (event, data: { base64: string; width: number; height: number; jobId?: string; runId?: string; src?: string }) => {
      const sourceLane = this.resolveSenderLane(event.sender.id);
      if (!sourceLane) return;
      const res = this.handleCapturedVideo(sourceLane, data);
      if (!res.ok) {
        this.emitToRenderer('muse:event', { laneId: sourceLane, projectId: res.projectId, type: 'error', error: res.error });
      }
    });
    ipcMain.on('muse:capturedImage', (event, data: { base64: string; mimeType?: string; width?: number; height?: number; jobId?: string; runId?: string }) => {
      const sourceLane = this.resolveSenderLane(event.sender.id);
      if (!sourceLane) return;
      // Ảnh không mã chỉ cần đối soát khi luồng đang chờ một kết quả ảnh.
      if (!data.jobId && !data.runId && this.activeTaskByLane.get(sourceLane)?.kind !== 'image') return;
      const res = this.handleCapturedImage(sourceLane, data);
      if (!res.ok) {
        this.emitToRenderer('muse:event', { laneId: sourceLane, projectId: res.projectId, type: 'error', error: res.error });
      }
    });
  }

  private resolveSenderLane(senderId: number): string | undefined {
    for (const [laneId, lane] of this.lanes) {
      if (!lane.win.isDestroyed() && lane.win.webContents.id === senderId) return laneId;
    }
  }

  async importResult(jobId: string, runId: string) {
    const task = this.runsByRunId.get(runId);
    if (!task?.workerId || task.jobId !== jobId || this.activeTaskByLane.get(task.workerId)?.runId !== runId) {
      return { ok: false, error: 'Tác vụ này đã kết thúc hoặc không còn đúng lần chạy.' };
    }
    const laneId = task.workerId;
    return this.pickMuseResult(task.kind === 'image', () => this.activeTaskByLane.get(laneId)?.runId === runId, (data) =>
      task.kind === 'image' ? this.handleCapturedImage(laneId, { ...data, jobId, runId })
        : this.handleCapturedVideo(laneId, { ...data, jobId, runId }));
  }

  private canImportInterruptedResult(task: TaskTriple) {
    if (this.completedJobIds.has(task.jobId) || this.canceledJobIds.has(task.jobId) ||
        this.activeRunIdByJobId.has(task.jobId) || this.batchQueue.some((job) => job.jobId === task.jobId)) return false;
    const list = this.store?.get?.<SavedMuseProject[]>('projects:list');
    const project = Array.isArray(list) ? list.find((item) => item?.id === task.projectId) : undefined;
    const jobs = Array.isArray(project?.quickJobs) ? project.quickJobs : [];
    const index = jobs.findIndex((item) => item?.id === task.jobId);
    const job = jobs[index];
    if (!job || job.runId !== task.runId || (job.kind || 'video') !== task.kind || job.sceneId !== task.sceneId) return false;
    if (task.sceneId) {
      if (!Array.isArray(project?.scenes) || !project.scenes.some((scene) => scene?.id === task.sceneId)) return false;
      const sameScene = (item: { sceneId?: string; kind?: 'image' | 'video' }) =>
        item.sceneId === task.sceneId && (item.kind || 'video') === task.kind;
      if (jobs.slice(index + 1).some((item) => item && sameScene(item) && ['queued', 'running', 'done'].includes(item.status)) ||
          [...this.batchQueue, ...this.activeTaskByLane.values()].some((item) => item.projectId === task.projectId && sameScene(item))) return false;
    }
    return ['interrupted', 'running', 'queued'].includes(job.status);
  }

  async importInterruptedResult(projectId: string, jobId: string, runId: string) {
    const task = this.interruptedRuns.get(runId);
    if (!task || task.projectId !== projectId || task.jobId !== jobId || !this.canImportInterruptedResult(task)) {
      return { ok: false, error: 'Không còn đúng tác vụ Muse bị gián đoạn.' };
    }
    if (this.importingInterruptedRuns.has(runId)) return { ok: false, error: 'Đang chọn tệp cho tác vụ này.' };
    this.importingInterruptedRuns.add(runId);
    try {
      return await this.pickMuseResult(task.kind === 'image', () => this.canImportInterruptedResult(task), (data) =>
        task.kind === 'image' ? this.saveCapturedImage(task, 'nạp tay', data, undefined, true)
          : this.saveCapturedVideo(task, 'imported', data, undefined, true));
    } finally {
      this.importingInterruptedRuns.delete(runId);
    }
  }

  private async pickMuseResult<T>(
    isImage: boolean, stillCurrent: () => boolean,
    apply: (data: { base64: string; width: number; height: number; mimeType?: string }) => T
  ) {
    try {
      const pick = await dialog.showOpenDialog({
        title: isImage ? 'Chọn ảnh kết quả Muse' : 'Chọn clip MP4 kết quả Muse',
        properties: ['openFile'],
        filters: [{ name: isImage ? 'Ảnh' : 'Video MP4', extensions: isImage ? ['png', 'jpg', 'jpeg', 'webp'] : ['mp4'] }]
      });
      if (pick.canceled || !pick.filePaths[0]) return { ok: false, canceled: true };
      const file = pick.filePaths[0];
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size < 12 || stat.size > 150 * 1024 * 1024) {
        return { ok: false, error: 'Tệp trống, không hợp lệ hoặc vượt 150 MB.' };
      }
      const bytes = await fs.readFile(file);
      if (!stillCurrent()) {
        return { ok: false, error: 'Tác vụ đã đổi trong lúc chọn tệp.' };
      }
      if (isImage) {
        const image = nativeImage.createFromBuffer(bytes);
        if (image.isEmpty()) return { ok: false, error: 'Không đọc được ảnh đã chọn.' };
        return apply({ ...image.getSize(), mimeType: 'image/png', base64: image.toPNG().toString('base64') });
      }
      if (bytes.toString('ascii', 4, 8) !== 'ftyp') return { ok: false, error: 'Tệp đã chọn không phải MP4.' };
      return apply({ width: 0, height: 0, base64: bytes.toString('base64') });
    } catch {
      return { ok: false, error: 'Không đọc được tệp kết quả Muse.' };
    }
  }

  private consumedClipNames() {
    const projects = this.store?.get?.<{ capturedClips?: { workName?: string }[] }[]>('projects:list');
    return new Set(Array.isArray(projects)
      ? projects.flatMap((project) => Array.isArray(project?.capturedClips) ? project.capturedClips.map((clip) => clip?.workName) : [])
      : []);
  }

  listUnassignedClips() {
    for (const id of this.consumedClipNames()) {
      if (id) this.unassignedClips.delete(id);
    }
    return Array.from(this.unassignedClips.values()).reverse();
  }

  dismissUnassignedClip(clipId: string) {
    if (!this.unassignedClips.has(clipId)) return { ok: false, error: 'Clip không còn trong khay.' };
    const stored = this.store?.get?.<PendingMuseClip[]>('muse:pendingClips');
    if (Array.isArray(stored) && stored.some((clip) => clip?.workName === clipId) &&
        !this.store?.set('muse:pendingClips', stored.filter((clip) => clip?.workName !== clipId))) {
      return { ok: false, error: 'Không lưu được thay đổi của khay.' };
    }
    this.unassignedClips.delete(clipId);
    return { ok: true };
  }

  assignUnassignedClip(clipId: string, jobId: string, runId: string) {
    this.listUnassignedClips();
    const clip = this.unassignedClips.get(clipId);
    if (!clip) return { ok: false, error: 'Không tìm thấy clip chờ gán.' };
    const task = this.activeTaskByLane.get(clip.laneId);
    if (!task?.projectId || task.kind !== 'video' || task.jobId !== jobId || task.runId !== runId ||
        this.activeRunIdByJobId.get(jobId) !== runId ||
        (clip.sourceJobId && clip.sourceJobId !== jobId) || (clip.sourceRunId && clip.sourceRunId !== runId)) {
      return { ok: false, error: 'Tác vụ đã đổi hoặc không thuộc cửa sổ Muse của clip.' };
    }
    try {
      const media = clip.mediaId ? this.mediaStore?.resolveMedia?.(clip.mediaId) : undefined;
      if (clip.mediaId && !media?.exists) return { ok: false, error: 'Không còn tệp clip đã lưu.' };
      const base64 = media?.exists ? '' : this.ffmpegModule.read(clipId).base64;
      const result = this.handleCapturedVideo(clip.laneId, {
        base64, width: clip.width, height: clip.height, jobId, runId
      }, clip.mediaId ? clip : undefined);
      if (!result.ok || result.unassigned || result.duplicateIgnored) {
        return { ok: false, error: result.error || 'Tác vụ này không còn nhận kết quả.' };
      }
      this.unassignedClips.delete(clipId);
      if (!clip.mediaId) {
        try { this.ffmpegModule.remove(clipId); } catch { /* clip đã lưu vào dự án */ }
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Không đọc được tệp clip chờ gán.' };
    }
  }

  handleCapturedVideo(
    sourceLane: string,
    data: { base64: string; width: number; height: number; jobId?: string; runId?: string; src?: string },
    held?: PendingMuseClip
  ): { ok: boolean; duplicateIgnored?: boolean; unassigned?: boolean; projectId?: string; jobId?: string; runId?: string; sceneId?: string; workName?: string; error?: string } {
    // STRICT attribution: only accept explicit runId or explicit jobId mapped to its active runId.
    // Never fall back to activeTaskByLane when identifiers are missing!
    let task: TaskTriple | undefined;
    let ambiguousMultiRun = false;
    if (data.runId) {
      task = this.runsByRunId.get(data.runId);
    } else if (data.jobId) {
      const runCount = this.runCountByJobId.get(data.jobId) || 0;
      if (runCount > 1) {
        // Job has had multiple runs; missing runId is ambiguous -> force Chờ gán!
        ambiguousMultiRun = true;
      } else {
        const mappedRunId = this.activeRunIdByJobId.get(data.jobId);
        if (mappedRunId) task = this.runsByRunId.get(mappedRunId);
      }
    }

    const isWrongKind = Boolean(task && task.kind && task.kind !== 'video');
    const isStaleOrInvalid =
      isWrongKind ||
      ambiguousMultiRun ||
      !task ||
      !task.projectId ||
      !task.jobId ||
      (task.workerId !== undefined && task.workerId !== sourceLane) ||
      (data.jobId !== undefined && task.jobId !== data.jobId) ||
      this.canceledRunIds.has(task.runId) ||
      this.failedRunIds.has(task.runId) ||
      this.canceledJobIds.has(task.jobId) ||
      this.activeRunIdByJobId.get(task.jobId) !== task.runId;

    if (isStaleOrInvalid) {
      if (!data.base64) return { ok: false, error: 'Kết quả Muse không có dữ liệu clip.' };
      const hash = createHash('sha256').update(data.base64).digest('hex');
      if (Array.from(this.unassignedClips.values()).some((clip) => clip.laneId === sourceLane && clip.hash === hash &&
          clip.sourceJobId === data.jobId && clip.sourceRunId === data.runId)) {
        return { ok: true, duplicateIgnored: true, unassigned: true };
      }
      const workName = `unassigned-${sourceLane}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}.mp4`;
      try {
        const durable = typeof this.store?.set === 'function' && typeof this.mediaStore?.saveMedia === 'function'
          ? this.mediaStore.saveMedia('muse-pending', 'clip', workName, data.base64)
          : undefined;
        if (!durable?.ok) this.ffmpegModule.write(workName, data.base64);
        const clip: PendingMuseClip = {
          mediaId: durable?.mediaId,
          mediaUrl: durable?.mediaUrl,
          laneId: sourceLane,
          workName,
          hash,
          sourceJobId: data.jobId,
          sourceRunId: data.runId,
          name: `${sourceLane} (${data.width}x${data.height})`,
          width: data.width,
          height: data.height,
          reason: isWrongKind
            ? 'Sai loại tài sản (tác vụ đang yêu cầu ảnh, không phải video)'
            : !data.runId && !data.jobId
              ? 'Thiếu mã tác vụ (jobId/runId)'
              : 'Kết quả đến muộn của lần chạy đã hủy hoặc đã thay thế'
        };
        this.unassignedClips.set(workName, clip);
        if (clip.mediaId) {
          const stored = this.store?.get?.<PendingMuseClip[]>('muse:pendingClips');
          const previous = Array.isArray(stored) ? stored : [];
          const consumed = this.consumedClipNames();
          if (!this.store?.set('muse:pendingClips', [...previous.filter((item) => item?.workName && !consumed.has(item.workName)), clip])) {
            clip.reason += ' · Chưa lưu được khay để mở lại.';
          }
        }
        this.emitToRenderer('muse:unassignedClip', clip);
        return { ok: true, unassigned: true, workName };
      } catch (err: any) {
        return { ok: false, unassigned: true, error: err.message };
      }
    }

    if (this.completedRunIds.has(task.runId) || this.completedJobIds.has(task.jobId)) {
      return { ok: true, duplicateIgnored: true, projectId: task.projectId, jobId: task.jobId, runId: task.runId, sceneId: task.sceneId };
    }

    return this.saveCapturedVideo(task, sourceLane, data, held);
  }

  private saveCapturedVideo(
    task: TaskTriple, sourceLane: string,
    data: { base64: string; width: number; height: number }, held?: PendingMuseClip, requireDurable = false
  ) {
    const workName = held?.workName || `captured-${sourceLane}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}.mp4`;
    try {
      if (!held?.mediaId && !requireDurable) this.ffmpegModule.write(workName, data.base64);
      const savedMedia = held?.mediaId ? { ok: true, mediaId: held.mediaId, mediaUrl: held.mediaUrl }
        : typeof this.mediaStore?.saveMedia === 'function'
          ? this.mediaStore.saveMedia(task.projectId, 'clip', workName, data.base64)
          : undefined;
      if (requireDurable && !savedMedia?.ok) return { ok: false, error: 'Không lưu được tệp clip vào dự án.' };
      if (this.activeTaskByLane.get(sourceLane)?.runId === task.runId) {
        this.activeTaskByLane.delete(sourceLane);
      }
      this.completedRunIds.add(task.runId);
      this.completedJobIds.add(task.jobId);
      this.autoRetryCountByJobId.delete(task.jobId);
      if (task.sceneId && this.store?.get?.('saveCapturedSceneClips') === true) {
        void this.copyCapturedSceneClip(task, workName, savedMedia?.mediaId).catch(() => {
          this.emitToRenderer('muse:event', {
            laneId: sourceLane, projectId: task.projectId, type: 'error',
            error: 'Cảnh đã có clip. Không sao lưu được bản sao vào thư mục lưu video.'
          });
        });
      }
      this.emitToRenderer('muse:videoCaptured', {
        laneId: sourceLane,
        projectId: task.projectId,
        jobId: task.jobId,
        runId: task.runId,
        sceneId: task.sceneId,
        workName,
        mediaId: savedMedia?.ok ? savedMedia.mediaId : undefined,
        mediaUrl: savedMedia?.ok ? savedMedia.mediaUrl : `nexus-media://work/${encodeURIComponent(workName)}`,
        name: `${sourceLane} (${data.width}x${data.height})`,
        width: data.width,
        height: data.height
      });
      this.emitToRenderer('muse:jobStatus', {
        jobId: task.jobId,
        runId: task.runId,
        projectId: task.projectId,
        laneId: sourceLane,
        status: 'done',
        progress: 100,
        stepText: 'Hoàn tất',
        workName
      });
      if (!held) this.markAccountCooldown(this.accountForWorker(sourceLane));
      void this._dispatchAvailableLanes();
      return { ok: true, projectId: task.projectId, jobId: task.jobId, runId: task.runId, sceneId: task.sceneId, workName };
    } catch (err: any) {
      void this._dispatchAvailableLanes();
      return { ok: false, projectId: task.projectId, jobId: task.jobId, runId: task.runId, error: err.message };
    }
  }

  private async copyCapturedSceneClip(task: TaskTriple, workName: string, mediaId?: string) {
    const saved = mediaId ? this.mediaStore?.resolveMedia(mediaId) : undefined;
    const source = saved?.exists ? saved.path : this.ffmpegModule.resolveSafe(workName);
    const outputFolder = this.store?.get('outputFolder') || getDefaultOutputFolder();
    const projectFolder = task.projectId.replace(/[^\w-]/g, '_');
    const sceneName = String(task.sceneId).replace(/[^\w-]/g, '_');
    const destination = path.join(outputFolder, 'Clip cảnh', projectFolder);
    await fs.mkdir(destination, { recursive: true });
    await fs.copyFile(source, path.join(destination, `${sceneName}-${path.basename(workName)}`));
  }

  handleCapturedImage(
    sourceLane: string,
    data: { base64: string; mimeType?: string; width?: number; height?: number; jobId?: string; runId?: string },
    held?: PendingMuseImage
  ): { ok: boolean; duplicateIgnored?: boolean; unassigned?: boolean; projectId?: string; jobId?: string; runId?: string; sceneId?: string; mediaId?: string; imageUrl?: string; workName?: string; error?: string } {
    let task: TaskTriple | undefined;
    let ambiguousMultiRun = false;
    if (data.runId) {
      task = this.runsByRunId.get(data.runId);
    } else if (data.jobId) {
      const runCount = this.runCountByJobId.get(data.jobId) || 0;
      if (runCount > 1) ambiguousMultiRun = true;
      else {
        const mappedRunId = this.activeRunIdByJobId.get(data.jobId);
        if (mappedRunId) task = this.runsByRunId.get(mappedRunId);
      }
    }

    const isWrongKind = Boolean(task && task.kind && task.kind !== 'image');
    const isStaleOrInvalid =
      isWrongKind ||
      ambiguousMultiRun ||
      !task ||
      !task.projectId ||
      !task.jobId ||
      (task.workerId !== undefined && task.workerId !== sourceLane) ||
      (data.jobId !== undefined && task.jobId !== data.jobId) ||
      this.canceledRunIds.has(task.runId) ||
      this.failedRunIds.has(task.runId) ||
      this.canceledJobIds.has(task.jobId) ||
      this.activeRunIdByJobId.get(task.jobId) !== task.runId;

    if (isStaleOrInvalid) {
      // Ảnh không đối chiếu được với lần chạy đang mở: KHÔNG gán mò, cũng
      // không vứt đi — đưa vào khay "Ảnh chờ gán" để người dùng gán tay
      // (cùng nguyên tắc với clip thiếu mã trong handleCapturedVideo).
      // Ảnh bị từ chối không kết thúc lần chạy, kể cả khi mang mã của job đang chờ.
      const reason = isWrongKind
        ? 'Sai loại tài sản (tác vụ đang yêu cầu video, không phải ảnh)'
        : !data.runId && !data.jobId
          ? 'Thiếu mã tác vụ (jobId/runId)'
          : 'Kết quả đến muộn của lần chạy đã hủy hoặc đã thay thế';
      const projectId = task?.workerId === sourceLane && (!data.jobId || task.jobId === data.jobId) ? task?.projectId : undefined;
      const held = this.holdUnassignedImage(sourceLane, data, reason, projectId);
      // Sai loại: vẫn giữ ảnh trong khay chờ, nhưng trả về ok:false như hợp
      // đồng cũ (test 7) — ảnh không được gán cho job video.
      if (isWrongKind) {
        return { ok: false, unassigned: true, duplicateIgnored: held.duplicateIgnored, workName: held.workName, error: reason };
      }
      return held;
    }

    if (this.completedRunIds.has(task.runId) || this.completedJobIds.has(task.jobId)) {
      this.clearImageWatch(task.runId);
      return { ok: true, duplicateIgnored: true, projectId: task.projectId, jobId: task.jobId, runId: task.runId, sceneId: task.sceneId };
    }

    return this.saveCapturedImage(task, sourceLane, data, held);
  }

  private saveCapturedImage(
    task: TaskTriple, sourceLane: string,
    data: { base64: string; mimeType?: string; width?: number; height?: number }, held?: PendingMuseImage, requireDurable = false
  ) {
    const mime = String(data.mimeType || 'image/png').toLowerCase();
    const ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
    if (!['png', 'jpg', 'webp'].includes(ext)) {
      return { ok: false, projectId: task.projectId, error: `Định dạng ảnh không hợp lệ: ${mime}` };
    }

    if (this.activeTaskByLane.get(sourceLane)?.runId === task.runId) {
      this.activeTaskByLane.delete(sourceLane);
    }

    const fileName = `img-${task.sceneId || task.jobId}-${Date.now()}.${ext}`;
    const saved = held?.mediaId ? { ok: true, mediaId: held.mediaId, mediaUrl: held.imageUrl }
      : this.mediaStore?.saveMedia?.(task.projectId, 'image', fileName, data.base64);
    if (requireDurable && !saved?.ok) return { ok: false, error: 'Không lưu được tệp ảnh vào dự án.' };
    const imageUrl = saved?.ok && saved.mediaUrl
      ? saved.mediaUrl
      : `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${String(data.base64).replace(/^data:.*;base64,/, '')}`;
    const mediaId = saved?.ok ? saved.mediaId : undefined;

    this.completedRunIds.add(task.runId);
    this.completedJobIds.add(task.jobId);
    this.autoRetryCountByJobId.delete(task.jobId);
    this.clearImageWatch(task.runId);
    this.imageWatchAttempts.delete(task.jobId);
    this.emitToRenderer('muse:imageCaptured', {
      laneId: sourceLane,
      projectId: task.projectId,
      jobId: task.jobId,
      runId: task.runId,
      sceneId: task.sceneId,
      mediaId,
      imageUrl,
      width: data.width || 0,
      height: data.height || 0
    });
    this.emitToRenderer('muse:jobStatus', {
      jobId: task.jobId,
      runId: task.runId,
      projectId: task.projectId,
      laneId: sourceLane,
      status: 'done',
      progress: 100,
      stepText: 'Đã nhận ảnh (Chờ duyệt)'
    });
    if (!held) this.markAccountCooldown(this.accountForWorker(sourceLane));
    void this._dispatchAvailableLanes();
    return { ok: true, projectId: task.projectId, jobId: task.jobId, runId: task.runId, sceneId: task.sceneId, mediaId, imageUrl };
  }

  private assignedImageMediaIds() {
    const projects = this.store?.get?.<{ capturedImageMediaIds?: string[]; scenes?: { imageMediaId?: string }[] }[]>('projects:list');
    return new Set(Array.isArray(projects) ? projects.flatMap((project) => [
      ...(Array.isArray(project?.capturedImageMediaIds) ? project.capturedImageMediaIds : []),
      ...(Array.isArray(project?.scenes) ? project.scenes.map((scene) => scene?.imageMediaId) : [])
    ]) : []);
  }

  private savePendingImages(append?: PendingMuseImage, removeId?: string) {
    const stored = this.store?.get?.<PendingMuseImage[]>('muse:pendingImages');
    const assigned = this.assignedImageMediaIds();
    const images = (Array.isArray(stored) ? stored : []).filter((image) =>
      image?.workName && image.workName !== removeId && !assigned.has(image.mediaId));
    if (append) images.push(append);
    return this.store?.set?.('muse:pendingImages', images);
  }

  listUnassignedImages() {
    return Array.from(this.unassignedImages.values()).reverse().map(({ base64: _bytes, ...image }) => image);
  }

  private holdUnassignedImage(
    sourceLane: string,
    data: { base64: string; mimeType?: string; width?: number; height?: number },
    reason: string,
    projectId?: string
  ): { ok: boolean; duplicateIgnored?: boolean; unassigned?: boolean; workName?: string; error?: string } {
    const mime = String(data.mimeType || 'image/png').toLowerCase();
    const ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
    const hash = createHash('sha256').update(data.base64).digest('hex');
    if (Array.from(this.unassignedImages.values()).some((image) => image.hash === hash)) {
      return { ok: true, duplicateIgnored: true, unassigned: true };
    }
    const workName = `unassigned-img-${sourceLane}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}.${ext}`;
    try {
      const durable = typeof this.store?.set === 'function'
        ? this.mediaStore?.saveMedia?.('muse-pending', 'image', workName, data.base64) : undefined;
      if (!durable?.ok) this.ffmpegModule.write(workName, data.base64);
      const width = data.width || 0;
      const height = data.height || 0;
      const image: PendingMuseImage = {
        workName, laneId: sourceLane, projectId, name: `${sourceLane} (${width}x${height})`, width, height,
        mimeType: mime, hash, reason, mediaId: durable?.mediaId, base64: durable?.ok ? undefined : data.base64,
        imageUrl: durable?.mediaUrl || `nexus-media://work/${encodeURIComponent(workName)}`
      };
      if (image.mediaId && !this.savePendingImages(image)) image.reason += ' · Chưa lưu được khay để mở lại.';
      this.unassignedImages.set(workName, image);
      const { base64: _bytes, ...preview } = image;
      this.emitToRenderer('muse:unassignedImage', preview);
      return { ok: true, unassigned: true, workName };
    } catch {
      return { ok: false, unassigned: true, error: 'Không lưu được ảnh chờ gán.' };
    }
  }

  assignUnassignedImage(imageId: string, jobId: string, runId: string) {
    const held = this.unassignedImages.get(imageId);
    if (!held) return { ok: false, error: 'Không tìm thấy ảnh chờ gán.' };
    const activeTask = this.activeTaskByLane.get(held.laneId);
    const runTask = runId ? this.runsByRunId.get(runId) : undefined;
    const isActiveMatch = Boolean(
      runId && activeTask?.sceneId && activeTask.kind === 'image' && activeTask.jobId === jobId && activeTask.runId === runId
    );
    const isRecoverableRunMatch = Boolean(
      !isActiveMatch &&
      runId &&
      runTask?.sceneId &&
      runTask.kind === 'image' &&
      runTask.jobId === jobId &&
      runTask.workerId === held.laneId &&
      this.activeRunIdByJobId.get(jobId) === runId &&
      !this.completedRunIds.has(runId) &&
      !this.completedJobIds.has(jobId) &&
      !this.canceledRunIds.has(runId) &&
      !this.canceledJobIds.has(jobId)
    );
    if (!isActiveMatch && !isRecoverableRunMatch) {
      return { ok: false, error: 'Tác vụ đã đổi hoặc không thuộc cửa sổ Muse của ảnh.' };
    }
    if (held.projectId && held.projectId !== (isActiveMatch ? activeTask?.projectId : runTask?.projectId)) {
      return { ok: false, error: 'Ảnh chờ gán thuộc dự án khác.' };
    }
    if (held.mediaId && !this.mediaStore?.resolveMedia?.(held.mediaId).exists) {
      return { ok: false, error: 'Không còn tệp ảnh đã lưu.' };
    }
    const data = {
      base64: held.base64 || '', mimeType: held.mimeType, width: held.width, height: held.height, jobId, runId
    };
    const result: ReturnType<MuseLaneModule['handleCapturedImage']> = isActiveMatch
      ? this.handleCapturedImage(held.laneId, data, held)
      : this.saveCapturedImage(runTask!, held.laneId, data, held);
    if (!result.ok || result.unassigned || result.duplicateIgnored) {
      return { ok: false, error: result.error || 'Tác vụ không còn nhận ảnh.' };
    }
    if (isRecoverableRunMatch) this.failedRunIds.delete(runId);
    this.unassignedImages.delete(imageId);
    if (!held.mediaId) {
      try { this.ffmpegModule.remove?.(imageId); } catch { /* ảnh đã gán */ }
    }
    return result;
  }

  discardUnassignedImage(imageId: string) {
    const held = this.unassignedImages.get(imageId);
    if (!held) return { ok: false, error: 'Không tìm thấy ảnh chờ gán.' };
    if (held.mediaId && !this.savePendingImages(undefined, imageId)) {
      return { ok: false, error: 'Không ghi được thay đổi của khay ảnh.' };
    }
    this.unassignedImages.delete(imageId);
    if (!held.mediaId) {
      try { this.ffmpegModule.remove?.(imageId); } catch { /* ảnh đã bỏ khỏi khay */ }
    }
    return { ok: true };
  }

  // Resolve ảnh tham chiếu cho một lệnh gửi Muse, theo thứ tự ưu tiên:
  // 1. ảnh đầu cảnh của job video (referenceImageUrl dạng data URL, hoặc
  //    referenceImageMediaId / nexus-media:// -> đọc file qua MediaStore),
  // 2. ảnh bối cảnh, 3. mặt nhân vật theo thứ tự cast (tối đa 5/nhân vật),
  // 4. lockedProductImages (chỉ data URL; link http(s) từ shop thì bỏ qua —
  //    preload không tải được qua CORS, prompt vẫn nhắc đính kèm tay).
  // Tối đa MAX_COMMAND_ATTACHMENTS ảnh/lệnh. Ảnh nào không resolve được thì
  // bỏ qua, không chặn job.
  private resolveCommandAttachments(payload: any): MuseAttachment[] {
    const out: MuseAttachment[] = [];
    const extFor = (mime: string) => (mime === 'image/jpeg' ? '.jpg' : mime === 'image/webp' ? '.webp' : '.png');
    const safeName = (name: string) => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'anh';
    const pushDataUrl = (url: unknown, baseName: string) => {
      if (out.length >= MAX_COMMAND_ATTACHMENTS) return;
      if (typeof url !== 'string') return;
      const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(url.trim());
      if (!m) return;
      const mime = m[1].toLowerCase();
      out.push({ name: `${baseName}${extFor(mime)}`, mimeType: mime, base64: m[2] });
    };
    const pushMediaFile = (mediaId: unknown, baseName: string) => {
      if (out.length >= MAX_COMMAND_ATTACHMENTS) return;
      if (typeof mediaId !== 'string' || !mediaId || path.isAbsolute(mediaId)) return;
      try {
        const res = this.mediaStore?.resolveMedia(mediaId);
        if (!res?.exists || !res.path || !this.mediaStore) return;
        const mediaPath = realpathSync(res.path);
        const relative = path.relative(realpathSync(this.mediaStore.getMediaDir()), mediaPath);
        if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return;
        const ext = path.extname(mediaPath).toLowerCase();
        if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) return;
        const buf = readFileSync(mediaPath);
        const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
        out.push({ name: `${baseName}${extFor(mime)}`, mimeType: mime, base64: buf.toString('base64') });
      } catch { /* bỏ qua ảnh không đọc được */ }
    };
    const pushReference = (url: unknown, mediaId: unknown, name: string) => {
      const before = out.length;
      pushDataUrl(url, name);
      if (out.length === before) pushMediaFile(mediaId, name);
      const mediaPrefix = 'nexus-media://media/';
      if (out.length === before && typeof url === 'string' && url.startsWith(mediaPrefix)) {
        try { pushMediaFile(decodeURIComponent(url.slice(mediaPrefix.length)), name); } catch { /* URL không hợp lệ */ }
      }
    };
    pushReference(payload?.referenceImageUrl, payload?.referenceImageMediaId, 'anh-dau-canh');
    pushReference(payload?.backgroundRef?.image, payload?.backgroundRef?.mediaId, 'boi-canh');
    // Ảnh mặt nhân vật theo thứ tự cast (data URL hoặc nexus-media://; link http đã prefetch ở dispatch)
    const chars = Array.isArray(payload?.lockedCharacters) ? payload.lockedCharacters : [];
    chars.forEach((ch: any, ci: number) => {
      const faces = Array.isArray(ch?.faceImages) ? ch.faceImages : [];
      faces.slice(0, 5).forEach((url: unknown, fi: number) => {
        pushReference(url, undefined, `nhan-vat-${ci + 1}-${safeName(ch?.name)}-anh-${fi + 1}`);
      });
    });
    // Ảnh sản phẩm đã khóa (data URL hoặc nexus-media://; link http đã prefetch ở dispatch)
    const prods = Array.isArray(payload?.lockedProductImages) ? payload.lockedProductImages : [];
    prods.forEach((url: unknown, i: number) => pushReference(url, undefined, `san-pham-${i + 1}`));
    return out;
  }

  // Lệnh gửi sang webview: giữ nguyên prompt/mã job, nhưng lược bớt byte ảnh
  // trong lockedCharacters/lockedProductImages (chỉ giữ metadata) vì byte
  // ảnh đã nằm trong `attachments` — tránh gửi trùng 2 lần qua IPC.
  private buildMuseCommand(payload: any, jobId: string, runId: string, attachments: MuseAttachment[]) {
    const chars = Array.isArray(payload?.lockedCharacters)
      ? payload.lockedCharacters.map((c: any) => ({
        id: c?.id,
        name: c?.name,
        faceLocked: !!c?.faceLocked,
        seed: c?.seed,
        faceDescription: c?.faceDescription,
        faceImageCount: Array.isArray(c?.faceImages) ? c.faceImages.length : 0
      }))
      : undefined;
    const products = Array.isArray(payload?.lockedProductImages)
      ? payload.lockedProductImages.filter((u: unknown) => typeof u === 'string' && !u.startsWith('data:'))
      : undefined;
    const { backgroundRef: _background, referenceImageUrl: _sceneImage, ...metadata } = payload;
    const prompt = attachments.some((image) => image.name.startsWith('boi-canh.'))
      ? `${payload.prompt || ''}\nDùng tệp đính kèm boi-canh làm ảnh tham chiếu cho không gian và ánh sáng.`
      : payload.prompt;
    return { ...metadata, prompt, jobId, runId, attachments, lockedCharacters: chars, lockedProductImages: products };
  }

  private armResultWatch(task: TaskTriple) {
    this.clearImageWatch(task.runId);
    const timer = setTimeout(() => this.onImageWatchTimeout(task.runId),
      task.kind === 'image' ? this.imageWatchdogMs : this.videoWatchdogMs);
    if (typeof (timer as unknown as { unref?: unknown }).unref === 'function') {
      (timer as unknown as { unref: () => void }).unref();
    }
    this.imageWatchTimers.set(task.runId, timer);
  }

  private clearImageWatch(runId: string) {
    const timer = this.imageWatchTimers.get(runId);
    if (timer) {
      clearTimeout(timer);
      this.imageWatchTimers.delete(runId);
    }
  }

  // Nếu đã bấm Gửi, không tự gửi lại khi Muse chưa xác nhận kết quả.
  // Một ảnh trả về muộn vẫn có thể xuất phát từ lượt gửi đó.
  private onImageWatchTimeout(runId: string) {
    this.imageWatchTimers.delete(runId);
    const task = this.runsByRunId.get(runId);
    if (!task || task.awaitingReconcile) return;
    if (this.activeRunIdByJobId.get(task.jobId) !== runId) return;
    if (this.canceledRunIds.has(runId) || this.failedRunIds.has(runId) || this.completedRunIds.has(runId)) return;
    const laneId = task.workerId;
    if (!laneId || this.activeTaskByLane.get(laneId)?.runId !== runId) return;
    if (task.submitRequested || task.promptFilled) {
      this.holdWorkerTask(laneId, 'Hết thời gian chờ kết quả Muse. Kiểm tra phiên đang chạy trước khi gửi lại.');
      void this._dispatchAvailableLanes();
      return;
    }
    if (task.kind === 'video') {
      this.handleJobError(laneId, task.jobId, 'Muse chưa điền được prompt video trong thời gian chờ.', runId);
      return;
    }
    const attempts = (this.imageWatchAttempts.get(task.jobId) || 0) + 1;
    this.imageWatchAttempts.set(task.jobId, attempts);
    if (attempts >= this.imageWatchdogMaxAttempts) {
      this.imageWatchAttempts.delete(task.jobId);
      this.handleJobError(
        laneId,
        task.jobId,
        `Muse không trả ảnh sau ${this.imageWatchdogMaxAttempts} lần gửi. Có thể Muse chỉ trả lời bằng chữ — mở Muse kiểm tra nội dung trả về, hoặc hủy việc và gửi lại.`,
        runId
      );
      return;
    }
    const newRunId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const strongerPrompt = `${task.prompt || ''}\n${IMAGE_RETRY_DIRECTIVE} (lần gửi lại ${attempts + 1}/${this.imageWatchdogMaxAttempts})`;
    this.activeTaskByLane.delete(laneId);
    const sent = this.send(laneId, {
      jobId: task.jobId,
      runId: newRunId,
      projectId: task.projectId,
      sceneId: task.sceneId,
      kind: 'image',
      prompt: strongerPrompt,
      // Đính kèm lại đúng ảnh tham chiếu của lần gửi trước (đã resolve sẵn).
      attachments: task.attachments,
      preferredAccountId: task.accountId
    });
    if (sent.ok) {
      this.emitToRenderer('muse:jobStatus', {
        jobId: task.jobId,
        runId: newRunId,
        projectId: task.projectId,
        laneId,
        status: 'running',
        progress: 15,
        stepText: `Muse chưa trả ảnh — gửi lại lần ${attempts + 1}/${this.imageWatchdogMaxAttempts}`
      });
    } else {
      this.handleJobError(laneId, task.jobId, sent.error || 'Không gửi lại được tới lane', runId);
    }
  }

  handleJobError(sourceLane: string, jobId?: string, errorMsg = 'Lỗi tạo video', runId?: string, allowRetry = true): void {
    let task: TaskTriple | undefined;
    if (runId) task = this.runsByRunId.get(runId);
    else if (jobId) {
      const mapped = this.activeRunIdByJobId.get(jobId);
      if (mapped) task = this.runsByRunId.get(mapped);
    } else {
      task = this.activeTaskByLane.get(sourceLane);
    }
    if (task?.runId) this.failedRunIds.add(task.runId);
    if (task?.runId) this.clearImageWatch(task.runId);
    if (task?.jobId) this.imageWatchAttempts.delete(task.jobId);
    if (task && this.activeTaskByLane.get(sourceLane)?.runId === task.runId) {
      this.activeTaskByLane.delete(sourceLane);
    }
    const sourceJob = task?.jobId ? this.jobInputByJobId.get(task.jobId) : undefined;
    const retryCount = task?.jobId ? (this.autoRetryCountByJobId.get(task.jobId) ?? 0) : 0;
    if (
      allowRetry &&
      task?.jobId &&
      sourceJob &&
      !this.canceledJobIds.has(task.jobId) &&
      !this.completedJobIds.has(task.jobId) &&
      retryCount < this.antiSpamConfig.maxAutoRetries
    ) {
      const nextAttempt = retryCount + 1;
      this.autoRetryCountByJobId.set(task.jobId, nextAttempt);
      const nextRunId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const retryEntry: BatchJobInput = { ...sourceJob, runId: nextRunId };
      if (this.replaceBatchQueue([...this.batchQueue, retryEntry])) {
        this.emitToRenderer('muse:jobStatus', {
          jobId: task.jobId,
          runId: nextRunId,
          projectId: task.projectId,
          laneId: sourceLane,
          status: 'queued',
          progress: 0,
          error: errorMsg,
          stepText: `Tự thử lại lần ${nextAttempt}/${this.antiSpamConfig.maxAutoRetries} (${errorMsg})`
        });
        this.emitToRenderer('muse:accountsChanged', this.getAccountsState());
        void this._dispatchAvailableLanes();
        return;
      }
    }
    if (task?.jobId) {
      this.emitToRenderer('muse:jobStatus', {
        jobId: task.jobId,
        runId: task.runId,
        projectId: task.projectId,
        laneId: sourceLane,
        status: 'failed',
        progress: 0,
        error: errorMsg,
        stepText: task.kind === 'image' ? 'Lỗi tạo ảnh' : 'Lỗi tạo video'
      });
    }
    void this._dispatchAvailableLanes();
  }

  restoredQueue() {
    return this.waitingForProjectRestore
      ? this.batchQueue.map(({ projectId, jobId, runId }) => ({ projectId, jobId, runId }))
      : [];
  }

  async resumeRestoredQueue() {
    if (!this.waitingForProjectRestore) return { ok: true };
    this.waitingForProjectRestore = false;
    await this._dispatchAvailableLanes();
    return { ok: true };
  }

  unpinQueuedJob(projectId: string, jobId: string, runId: string) {
    const queued = this.batchQueue.find((job) => job.projectId === projectId && job.jobId === jobId && job.runId === runId);
    if (!queued || !runId) return { ok: false, error: 'Tác vụ đã rời hàng đợi hoặc lần chạy đã đổi.' };
    if (!queued.preferredAccountId || queued.preferredAccountId === 'auto') return { ok: true };
    const next = this.batchQueue.map((job) => job === queued ? { ...job, preferredAccountId: 'auto' } : job);
    if (!this.replaceBatchQueue(next)) return { ok: false, error: 'Không lưu được thay đổi tài khoản cho tác vụ.' };
    this.emitToRenderer('muse:jobStatus', { projectId, jobId, runId, status: 'queued', stepText: 'Đã chuyển sang Tự động' });
    this.emitToRenderer('muse:accountsChanged', this.getAccountsState());
    void this._dispatchAvailableLanes();
    return { ok: true };
  }

  private replaceBatchQueue(next: BatchJobInput[]): boolean {
    if (typeof this.store?.set === 'function' && this.store.set('muse:pendingQueue', next) === false) return false;
    this.batchQueue = next;
    return true;
  }

  async enqueueBatch(jobs: BatchJobInput[]): Promise<{ ok: boolean; queuedCount: number; acknowledgedJobIds: string[] }> {
    const list = Array.isArray(jobs) ? jobs : [];
    const acknowledgedJobIds = new Set<string>();
    const incoming: BatchJobInput[] = [];
    for (const job of list) {
      if (!job?.jobId || !job?.projectId) continue;
      // RANH GIỚI (đính chính 30/11/2026): hàng đợi/lane Muse chỉ làm
      // video (ảnh/clip). Việc chữ của agent không đi qua đây — job kind
      // 'text' (renderer cũ) bị từ chối xếp hàng thay vì chạy nhầm thành clip.
      if (job?.kind && job.kind !== 'image' && job.kind !== 'video') continue;
      if (this.completedJobIds.has(job.jobId)) continue;
      const existing = this.batchQueue.find((q) => q.jobId === job.jobId)
        ?? incoming.find((q) => q.jobId === job.jobId)
        ?? Array.from(this.activeTaskByLane.values()).find((t) => t.jobId === job.jobId);
      if (existing) {
        if (existing.projectId === job.projectId) acknowledgedJobIds.add(job.jobId);
        continue;
      }

      const runId = job.runId || `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      incoming.push({ ...job, runId });
    }
    if (incoming.length && !this.replaceBatchQueue([...this.batchQueue, ...incoming])) {
      const unsaved = new Set(incoming.map(({ jobId }) => jobId));
      return { ok: false, queuedCount: 0, acknowledgedJobIds: [...acknowledgedJobIds].filter((id) => !unsaved.has(id)) };
    }
    for (const entry of incoming) {
      this.canceledJobIds.delete(entry.jobId);
      this.autoRetryCountByJobId.delete(entry.jobId);
      this.jobInputByJobId.set(entry.jobId, { ...entry });
      acknowledgedJobIds.add(entry.jobId);
      this.emitToRenderer('muse:jobStatus', {
        jobId: entry.jobId,
        runId: entry.runId,
        projectId: entry.projectId,
        productId: entry.productId,
        variantIndex: entry.variantIndex,
        status: 'queued',
        progress: 0,
        stepText: 'Chờ lane'
      });
    }
    if (incoming.length) this.emitToRenderer('muse:accountsChanged', this.getAccountsState());
    await this._dispatchAvailableLanes();
    return { ok: true, queuedCount: incoming.length, acknowledgedJobIds: [...acknowledgedJobIds] };
  }

  private async waitForLaneComposer(laneId: string, maxWaitMs = 4000): Promise<void> {
    const lane = this.lanes.get(laneId);
    const wc: any = lane?.win && !lane.win.isDestroyed() ? lane.win.webContents : null;
    if (!wc || typeof wc.executeJavaScript !== 'function') return;
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      const cur = this.lanes.get(laneId);
      if (!cur || cur.win.isDestroyed()) return;
      try {
        const ready = await cur.win.webContents.executeJavaScript(
          `Boolean(document.querySelector('textarea:not([disabled]):not([readonly]), [contenteditable="true"][role="textbox"], [contenteditable="true"], input[type="password"]'))`
        );
        if (ready) return;
      } catch {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  private async fetchRemoteImageAsDataUrl(url: string): Promise<string | null> {
    if (!/^https?:\/\//i.test(url)) return null;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.startsWith('image/')) return null;
      const mime = contentType.split(';')[0].trim();
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > 10 * 1024 * 1024) return null;
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  private async prefetchRemoteImagesForJob(job: BatchJobInput): Promise<BatchJobInput> {
    const hasRemoteProd = Array.isArray(job.lockedProductImages) && job.lockedProductImages.some((u) => typeof u === 'string' && /^https?:\/\//i.test(u));
    const hasRemoteFace = Array.isArray(job.lockedCharacters) && job.lockedCharacters.some((c) =>
      Array.isArray(c?.faceImages) && c.faceImages.some((u: unknown) => typeof u === 'string' && /^https?:\/\//i.test(u))
    );
    if (!hasRemoteProd && !hasRemoteFace) return job;

    let budget = MAX_COMMAND_ATTACHMENTS;
    const lockedCharacters = Array.isArray(job.lockedCharacters)
      ? await Promise.all(job.lockedCharacters.map(async (c) => {
        if (!Array.isArray(c?.faceImages) || budget <= 0) return c;
        const faceImages = await Promise.all(c.faceImages.slice(0, 5).map(async (u: unknown) => {
          if (typeof u !== 'string' || !/^https?:\/\//i.test(u) || budget <= 0) return u;
          budget -= 1;
          return (await this.fetchRemoteImageAsDataUrl(u)) || u;
        }));
        return { ...c, faceImages };
      }))
      : job.lockedCharacters;

    const lockedProductImages = Array.isArray(job.lockedProductImages)
      ? await Promise.all(job.lockedProductImages.map(async (u) => {
        if (typeof u !== 'string' || !/^https?:\/\//i.test(u) || budget <= 0) return u;
        budget -= 1;
        return (await this.fetchRemoteImageAsDataUrl(u)) || u;
      }))
      : job.lockedProductImages;

    return { ...job, lockedCharacters, lockedProductImages };
  }

  private async _dispatchAvailableLanes(): Promise<void> {
    if (this.waitingForProjectRestore) return;
    if (this.isDispatching) {
      this.dispatchRequested = true;
      return;
    }
    this.isDispatching = true;
    try {
      do {
        this.dispatchRequested = false;
        for (const { laneId, accountId, headJob } of this.availableWorkers()) {
          if (this.runningTaskCount() + this.reservingLanes.size >= (this.globalConcurrency ?? Infinity)) break;
          this.reservingLanes.add(laneId);
          try {
            const prepared = await this.ensure(laneId);
            if (prepared.canceled) continue;
            if (!prepared.ok) throw new Error('Không mở được phiên Muse.');
            if (prepared.created) await this.waitForLaneComposer(laneId);
            if (!this.batchQueue.includes(headJob) || this.activeTaskByLane.has(laneId)) continue;

            const refreshed = this.accounts.find((item) => item.id === accountId);
            if (this.agentAccountId() === accountId || this.isAccountInCooldown(accountId) || this.runningTaskCount() >= (this.globalConcurrency ?? Infinity) ||
                (refreshed && (!refreshed.enabled || ['paused', 'quota', 'need_login', 'error'].includes(refreshed.status) ||
                  this.runningTaskCount(accountId) >= (refreshed.maxConcurrent ?? Infinity)))) continue;
            const jobToSend = await this.prefetchRemoteImagesForJob(headJob);
            if (!this.batchQueue.includes(headJob) || this.activeTaskByLane.has(laneId)) continue;
            // Commit the handoff before sending so a crash cannot replay an uncertain job.
            if (!this.replaceBatchQueue(this.batchQueue.filter((job) => job !== headJob))) {
              this.emitToRenderer('muse:jobStatus', {
                jobId: headJob.jobId, runId: headJob.runId, projectId: headJob.projectId,
                status: 'queued', error: 'Chưa lưu được hàng đợi. Tác vụ chưa gửi sang Muse.',
                stepText: 'Chờ lưu hàng đợi'
              });
              return;
            }
            const sent = this.send(laneId, jobToSend);
            if (sent.ok) {
              this.lastDispatchByAccount.set(accountId, ++this.dispatchOrder);
              this.emitToRenderer('muse:jobStatus', {
                jobId: headJob.jobId,
                runId: sent.runId,
                projectId: headJob.projectId,
                laneId,
                status: 'running',
                progress: 15,
                stepText: `Đang chạy (${laneId})`
              });
            } else {
              this.emitToRenderer('muse:jobStatus', {
                jobId: headJob.jobId,
                runId: headJob.runId,
                projectId: headJob.projectId,
                laneId,
                status: 'failed',
                error: sent.error || 'Không gửi được tới lane',
                stepText: 'Lỗi gửi tác vụ'
              });
            }
          } catch (err: any) {
            const error = this.redactText(err?.message || 'Lỗi mở phiên Muse');
            if (!this.batchQueue.includes(headJob)) {
              if (this.activeTaskByLane.get(laneId)?.runId === headJob.runId) {
                this.flagWorkerUnavailable(laneId, error);
              } else if (!this.canceledJobIds.has(headJob.jobId) &&
                  !this.batchQueue.some((job) => job.jobId === headJob.jobId && job.runId === headJob.runId)) {
                this.emitToRenderer('muse:jobStatus', {
                  jobId: headJob.jobId, runId: headJob.runId, projectId: headJob.projectId,
                  status: 'failed', error, stepText: 'Không xác nhận được việc gửi Muse'
                });
              }
              continue;
            }
            this.updateAccount(accountId, { status: 'error', lastError: error });
            this.emitToRenderer('muse:jobStatus', {
              jobId: headJob.jobId,
              runId: headJob.runId,
              projectId: headJob.projectId,
              laneId,
              status: 'queued',
              error,
              stepText: 'Chờ tài khoản Muse khác hoặc kiểm tra lại phiên'
            });
          } finally {
            this.reservingLanes.delete(laneId);
          }
        }
      } while (this.dispatchRequested);
    } finally {
      this.isDispatching = false;
      this.scheduleAccountRecovery();
      this.emitToRenderer('muse:accountsChanged', this.getAccountsState());
    }
  }

  private scheduleAccountRecovery() {
    if (this.accountRecoveryStopped || this.accountRecoveryRunning) return;
    if (this.accountRecoveryTimer) clearTimeout(this.accountRecoveryTimer);
    this.accountRecoveryTimer = undefined;

    const agentId = this.agentAccountId();
    const eligible = this.accounts.filter((account) => account.id !== agentId && account.enabled && account.status === 'error' &&
      this.batchQueue.some((job) => !job.preferredAccountId || job.preferredAccountId === 'auto' || job.preferredAccountId === account.id));
    for (const id of this.accountRecovery.keys()) {
      if (!eligible.some((account) => account.id === id)) this.accountRecovery.delete(id);
    }
    const now = Date.now();
    for (const { id } of eligible) {
      if (!this.accountRecovery.has(id)) {
        this.accountRecovery.set(id, { nextAt: now + this.accountRecoveryBaseMs, delay: this.accountRecoveryBaseMs });
      }
    }
    if (!this.accountRecovery.size) return;
    const next = Math.min(...Array.from(this.accountRecovery.values(), (item) => item.nextAt));
    this.accountRecoveryTimer = setTimeout(() => void this.recheckNextAccount(), Math.max(0, next - now));
    this.accountRecoveryTimer.unref?.();
  }

  private async recheckNextAccount() {
    const now = Date.now();
    const due = Array.from(this.accountRecovery).find(([, retry]) => retry.nextAt <= now);
    if (!due) {
      this.scheduleAccountRecovery();
      return;
    }
    const [id, retry] = due;
    this.accountRecoveryRunning = true;
    try {
      // Keep an open session intact if it may hold a result or the user is using it.
      const win = this.lanes.get(id)?.win;
      if (win && !win.isDestroyed() && !win.isVisible() &&
          !this.activeTaskByLane.has(id) && !this.openingLanes.has(id)) {
        await this.kill(id);
      }
      if (!this.accountRecoveryStopped) await this.checkAccount(id);
    } catch (error: any) {
      if (!this.accountRecoveryStopped) this.updateAccount(id, { status: 'error', lastError: error?.message || 'Lỗi rà soát phiên Muse.' });
    } finally {
      this.accountRecoveryRunning = false;
      if (!this.accountRecoveryStopped) {
        const delay = Math.min(this.accountRecoveryMaxMs, retry.delay * 2);
        this.accountRecovery.set(id, { delay, nextAt: Date.now() + delay });
        this.scheduleAccountRecovery();
        this.emitToRenderer('muse:accountsChanged', this.getAccountsState());
      }
    }
  }

  // Tài khoản đã chỉ định cho agent (MuseAgentModule) thì lane video KHÔNG
  // được dùng để tạo ảnh/clip — hai loại tài khoản tách riêng tuyệt đối.
  private agentAccountId(): string | undefined {
    const id = typeof this.store?.get === 'function' ? this.store.get<string>(MUSE_AGENT_ACCOUNT_KEY) : undefined;
    return typeof id === 'string' && id ? id : undefined;
  }

  private accountForWorker(workerId: string) {
    return workerId.split('~')[0];
  }

  private runningTaskCount(accountId?: string): number {
    let count = 0;
    for (const [workerId, task] of this.activeTaskByLane) {
      if (!task.awaitingReconcile && (accountId === undefined || this.accountForWorker(workerId) === accountId)) count++;
    }
    return count;
  }

  private *availableWorkers(): Generator<{ laneId: string; accountId: string; headJob: BatchJobInput }> {
    const agentId = this.agentAccountId();
    const attempted = new Set<string>();
    const maxSlots = this.batchQueue.length + this.activeTaskByLane.size;
    while (this.batchQueue.length) {
      const candidates = [];
      for (const account of this.accounts) {
        const accountId = account.id;
        if (accountId === agentId || !account.enabled || ['paused', 'quota', 'need_login', 'error'].includes(account.status)) continue;
        if (this.isAccountInCooldown(accountId)) continue;
        const load = this.runningTaskCount(accountId);
        const limit = account.maxConcurrent ?? Infinity;
        if (load >= limit) continue;
        const index = this.batchQueue.findIndex(({ preferredAccountId }) =>
          !preferredAccountId || preferredAccountId === 'auto' || preferredAccountId === accountId);
        if (index < 0) continue;
        for (let slot = 1; slot <= Math.min(limit, maxSlots); slot++) {
          const laneId = slot === 1 ? accountId : accountId + '~' + slot;
          if (attempted.has(laneId) || this.activeTaskByLane.has(laneId) || this.reservingLanes.has(laneId)) continue;
          candidates.push({ laneId, accountId, headJob: this.batchQueue[index], index, load, last: this.lastDispatchByAccount.get(accountId) ?? 0 });
          break;
        }
      }
      candidates.sort((a, b) => a.index - b.index || a.load - b.load || (this.antiSpamConfig.autoRotate ? a.last - b.last : 0));
      const next = candidates[0];
      if (!next) return;
      attempted.add(next.laneId);
      yield next;
    }
  }

  cancelJob(jobId: string, heldRunId?: string): { ok: boolean; error?: string } {
    if (heldRunId && !Array.from(this.activeTaskByLane.values()).some((task) =>
      task.jobId === jobId && task.runId === heldRunId && task.awaitingReconcile
    )) {
      return { ok: false, error: 'Tác vụ Muse đã đổi trạng thái. Không gửi lại lượt cũ.' };
    }
    const pending = this.batchQueue.find((job) => job.jobId === jobId);
    if (pending && !this.replaceBatchQueue(this.batchQueue.filter((job) => job !== pending))) {
      return { ok: false, error: 'Không lưu được thao tác hủy. Việc còn trong hàng đợi.' };
    }
    this.markJobCanceled(jobId, pending?.projectId);
    void this._dispatchAvailableLanes();
    return { ok: true };
  }

  private markJobCanceled(jobId: string, projectId?: string) {
    this.canceledJobIds.add(jobId);
    const activeRunId = this.activeRunIdByJobId.get(jobId);
    if (activeRunId) {
      this.canceledRunIds.add(activeRunId);
      this.clearImageWatch(activeRunId);
    }
    this.imageWatchAttempts.delete(jobId);
    for (const [laneId, task] of this.activeTaskByLane.entries()) {
      if (task.jobId === jobId) {
        projectId = task.projectId;
        this.canceledRunIds.add(task.runId);
        this.activeTaskByLane.delete(laneId);
      }
    }
    const fallbackProj = activeRunId ? this.runsByRunId.get(activeRunId)?.projectId : undefined;
    this.emitToRenderer('muse:jobStatus', {
      jobId,
      runId: activeRunId,
      projectId: projectId || fallbackProj,
      status: 'canceled',
      stepText: 'Đã hủy'
    });
  }

  reconcileRemovedTargets(previous: unknown, next: unknown) {
    if (!Array.isArray(previous) || !Array.isArray(next)) return;
    if (!this.batchQueue.length && !this.activeTaskByLane.size) return;

    const prior = new Map<string, SavedMuseProject>(previous.filter((item) => item?.id).map((item) => [item.id, item]));
    const current = new Map<string, SavedMuseProject>(next.filter((item) => item?.id).map((item) => [item.id, item]));
    const removed = (task: { projectId?: string; sceneId?: string }) => {
      if (!task.projectId) return false;
      const before = prior.get(task.projectId);
      if (!before) return false;
      const after = current.get(task.projectId);
      if (!after) return true;
      return !!task.sceneId && Array.isArray(before.scenes) && before.scenes.some((scene) => scene?.id === task.sceneId)
        && Array.isArray(after.scenes) && !after.scenes.some((scene) => scene?.id === task.sceneId);
    };

    const pending = this.batchQueue.filter(removed);
    const active = Array.from(this.activeTaskByLane.values()).filter(removed);
    if (!pending.length && !active.length) return;
    if (pending.length) {
      const kept = this.batchQueue.filter((task) => !removed(task));
      // The project snapshot is already saved. Startup also ignores queued jobs whose targets no longer exist.
      if (!this.replaceBatchQueue(kept)) this.batchQueue = kept;
    }
    for (const task of [...pending, ...active]) this.markJobCanceled(task.jobId, task.projectId);
    void this._dispatchAvailableLanes();
  }

  cancelAll(projectId?: string): { ok: boolean; error?: string } {
    const toCancel: string[] = [];
    for (const q of this.batchQueue) {
      if (!projectId || q.projectId === projectId) toCancel.push(q.jobId);
    }
    for (const task of this.activeTaskByLane.values()) {
      if (!projectId || task.projectId === projectId) toCancel.push(task.jobId);
    }
    for (const jid of toCancel) {
      const result = this.cancelJob(jid);
      if (!result.ok) return result;
    }
    return { ok: true };
  }

  private emitToRenderer(channel: string, payload: unknown): void {
    if (channel === 'muse:event' && payload && typeof payload === 'object') {
      const p = { ...(payload as Record<string, any>) };
      if (typeof p.error === 'string') p.error = this.redactText(p.error);
      if (typeof p.url === 'string') p.url = this.redactUrl(p.url);
      this.bus.emit('renderer:send', { channel, payload: p });
      return;
    }
    if (channel === 'muse:jobStatus' && payload && typeof payload === 'object') {
      const status = payload as { runId?: string; status?: string };
      const run = status.runId ? this.runsByRunId.get(status.runId) : undefined;
      if (run && status.status !== 'queued') {
        const finalized = status.status === 'done' || status.status === 'failed' || status.status === 'canceled';
        this.bus.emit('renderer:send', { channel, payload: {
          ...payload, accountId: run.accountId, startedAtMs: run.startedAtMs,
          finishedAtMs: finalized ? Date.now() : undefined
        } });
        return;
      }
    }
    this.bus.emit('renderer:send', { channel, payload });
  }

  private persistAccounts(): void {
    if (typeof this.store?.set === 'function') {
      this.store.set('muse:accounts', this.accounts);
      this.store.set('muse:globalConcurrency', this.globalConcurrency);
    }
    this.scheduleAccountRecovery();
    this.emitToRenderer('muse:accountsChanged', this.getAccountsState());
  }

  refreshAfterAgentAccountChange() {
    this.emitToRenderer('muse:accountsChanged', this.getAccountsState());
    void this._dispatchAvailableLanes();
  }

  private normalizeAntiSpamConfig(raw?: Partial<MuseAntiSpamConfig>): MuseAntiSpamConfig {
    const min = Number.isFinite(Number(raw?.cooldownMinSec)) ? Math.max(0, Math.min(600, Math.round(Number(raw?.cooldownMinSec)))) : 0;
    const maxRaw = Number.isFinite(Number(raw?.cooldownMaxSec)) ? Math.max(0, Math.min(600, Math.round(Number(raw?.cooldownMaxSec)))) : 0;
    const max = Math.max(min, maxRaw);
    const maxAutoRetries = Number.isFinite(Number(raw?.maxAutoRetries))
      ? Math.max(0, Math.min(5, Math.round(Number(raw?.maxAutoRetries))))
      : 2;
    return {
      cooldownMinSec: min,
      cooldownMaxSec: max,
      autoRotate: raw?.autoRotate !== false,
      maxAutoRetries
    };
  }

  setAntiSpamConfig(patch: Partial<MuseAntiSpamConfig>) {
    const next = this.normalizeAntiSpamConfig({ ...this.antiSpamConfig, ...(patch || {}) });
    if (typeof this.store?.set === 'function' && this.store.set('muse:antiSpam', next) === false) {
      return { ok: false, error: 'Không lưu được cấu hình chống spam' };
    }
    this.antiSpamConfig = next;
    if (next.cooldownMaxSec === 0) {
      this.cooldownUntilByAccount.clear();
      if (this.cooldownTimer) {
        clearTimeout(this.cooldownTimer);
        this.cooldownTimer = undefined;
      }
    }
    this.emitToRenderer('muse:accountsChanged', this.getAccountsState());
    void this._dispatchAvailableLanes();
    return { ok: true, antiSpam: { ...this.antiSpamConfig } };
  }

  private isAccountInCooldown(accountId: string, now = Date.now()): boolean {
    const until = this.cooldownUntilByAccount.get(accountId) ?? 0;
    if (until > now) return true;
    if (until > 0) this.cooldownUntilByAccount.delete(accountId);
    return false;
  }

  private scheduleCooldownDispatch(): void {
    if (this.cooldownTimer) {
      clearTimeout(this.cooldownTimer);
      this.cooldownTimer = undefined;
    }
    const now = Date.now();
    let earliest = Infinity;
    for (const [accountId, until] of this.cooldownUntilByAccount.entries()) {
      if (until <= now) this.cooldownUntilByAccount.delete(accountId);
      else if (until < earliest) earliest = until;
    }
    if (!Number.isFinite(earliest)) return;
    const waitMs = Math.max(50, earliest - now + 25);
    this.cooldownTimer = setTimeout(() => {
      this.cooldownTimer = undefined;
      const tickNow = Date.now();
      for (const [accountId, until] of this.cooldownUntilByAccount.entries()) {
        if (until <= tickNow) this.cooldownUntilByAccount.delete(accountId);
      }
      this.emitToRenderer('muse:accountsChanged', this.getAccountsState());
      this.scheduleCooldownDispatch();
      void this._dispatchAvailableLanes();
    }, waitMs);
    this.cooldownTimer.unref?.();
  }

  private markAccountCooldown(accountId?: string): void {
    if (!accountId || this.antiSpamConfig.cooldownMaxSec <= 0) return;
    const minMs = this.antiSpamConfig.cooldownMinSec * 1000;
    const maxMs = Math.max(minMs, this.antiSpamConfig.cooldownMaxSec * 1000);
    const delayMs = minMs === maxMs ? minMs : minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
    if (delayMs <= 0) return;
    this.cooldownUntilByAccount.set(accountId, Date.now() + delayMs);
    this.scheduleCooldownDispatch();
    this.emitToRenderer('muse:accountsChanged', this.getAccountsState());
  }

  private queueWaitReason(job: BatchJobInput, agentId: string | undefined, running: number): string {
    if (this.waitingForProjectRestore) return 'Chờ mở lại dữ liệu dự án';
    const pinnedId = job.preferredAccountId && job.preferredAccountId !== 'auto' ? job.preferredAccountId : undefined;
    const accounts = this.accounts.filter((account) => !pinnedId || account.id === pinnedId);
    const unavailable: Record<string, string> = {
      paused: 'đang tạm ngưng', quota: 'đã hết lượt', need_login: 'cần đăng nhập', error: 'đang lỗi kết nối'
    };
    if (pinnedId && !accounts.length) return 'Tài khoản đã ghim không còn trong danh sách';
    if (pinnedId && pinnedId === agentId) return `${accounts[0].name} đang dành cho Muse Agent`;
    const eligible = accounts.filter((account) => account.id !== agentId && account.enabled && !unavailable[account.status]);
    if (!eligible.length) {
      const account = pinnedId ? accounts[0] : undefined;
      return account ? `${account.name} ${!account.enabled ? 'đang tạm ngưng' : unavailable[account.status]}`
        : 'Chưa có tài khoản Muse làm video sẵn sàng';
    }
    if (running >= (this.globalConcurrency ?? Infinity)) return 'Chờ suất chạy chung';
    if (eligible.every((account) => this.isAccountInCooldown(account.id))) return 'Tài khoản đang nghỉ chống spam (Cooldown)';
    if (pinnedId) return `Chờ cửa sổ rảnh của ${eligible[0].name}`;
    return 'Chờ điều phối tài khoản Muse';
  }

  getAccountsState() {
    const tasks = Array.from(this.activeTaskByLane.entries());
    const running = this.runningTaskCount();
    const agentId = this.agentAccountId();
    return {
      accounts: this.accounts.map((a) => ({
        ...a,
        isAgentAccount: a.id === agentId,
        isOpen: Boolean(this.lanes.get(a.id) && !this.lanes.get(a.id)!.win.isDestroyed()),
        activeJobCount: this.runningTaskCount(a.id),
        nextRecoveryAt: this.accountRecovery.get(a.id)?.nextAt,
        cooldownUntil: this.isAccountInCooldown(a.id) ? this.cooldownUntilByAccount.get(a.id) : undefined,
        awaitingReconcileCount: tasks.filter(([workerId, task]) => task.awaitingReconcile && this.accountForWorker(workerId) === a.id).length,
        activeJobId: tasks.find(([workerId, task]) => !task.awaitingReconcile && this.accountForWorker(workerId) === a.id)?.[1].jobId || null
      })),
      globalConcurrency: this.globalConcurrency,
      antiSpam: { ...this.antiSpamConfig },
      activeRunningCount: running,
      awaitingReconcileCount: tasks.length - running,
      queuedCount: this.batchQueue.length,
      waitingJobs: this.batchQueue.map((job) => ({
        jobId: job.jobId, projectId: job.projectId, runId: job.runId,
        pinned: Boolean(job.preferredAccountId && job.preferredAccountId !== 'auto'),
        reason: this.queueWaitReason(job, agentId, running)
      }))
    };
  }

  addAccount(name?: string) {
    const idx = this.accounts.length + 1;
    const id = `lane-${Date.now().toString(36)}-${idx}`;
    const acc: MuseAccountProfile = {
      id,
      name: (name || '').trim() || `Tài khoản ${idx}`,
      partition: `persist:muse-lane-${id}`,
      enabled: true,
      maxConcurrent: 1,
      status: 'unchecked',
      todayCount: 0
    };
    this.accounts = [...this.accounts, acc];
    this.persistAccounts();
    return { ok: true, account: acc, state: this.getAccountsState() };
  }

  updateAccount(id: string, patch: Partial<MuseAccountProfile>) {
    if (patch.maxConcurrent !== undefined && patch.maxConcurrent !== null && (!Number.isSafeInteger(patch.maxConcurrent) || patch.maxConcurrent < 1)) {
      return { ok: false, error: 'Số việc mỗi tài khoản phải là số nguyên dương.' };
    }
    let found = false;
    this.accounts = this.accounts.map((a) => {
      if (a.id !== id) return a;
      found = true;
      const enabled = typeof patch.enabled === 'boolean' ? patch.enabled : a.enabled;
      const quota = patch.status === 'quota' || (a.status === 'quota' && patch.status !== 'ready');
      const status: MuseAccountStatus = quota ? 'quota' : !enabled ? 'paused'
        : patch.status || (a.status === 'paused' ? 'unchecked' : a.status);
      return {
        ...a,
        name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim() : a.name,
        enabled,
        maxConcurrent: patch.maxConcurrent === undefined ? a.maxConcurrent : patch.maxConcurrent,
        status,
        lastError: this.redactText(patch.lastError !== undefined ? patch.lastError : (a.lastError || '')) || undefined
      };
    });
    if (!found) return { ok: false, error: 'Không tìm thấy tài khoản' };
    if (patch.status === 'quota' && this.accounts.some((a) => a.id === id && a.status === 'quota')) {
      for (const workerId of this.activeTaskByLane.keys()) {
        if (this.accountForWorker(workerId) === id) this.holdWorkerTask(workerId, 'Tài khoản Muse đã hết lượt.');
      }
    }
    this.persistAccounts();
    if (patch.enabled !== undefined || patch.maxConcurrent !== undefined || patch.status === 'ready' || patch.status === 'quota') {
      void this._dispatchAvailableLanes();
    }
    return { ok: true, state: this.getAccountsState() };
  }

  async removeAccount(id: string) {
    if (id === this.agentAccountId()) {
      return { ok: false, error: 'Tài khoản này đang chỉ định cho agent — gỡ chỉ định trong tab AI Agent trước khi xóa.' };
    }
    if (this.accounts.length <= 1) {
      return { ok: false, error: 'Phải giữ lại ít nhất 1 hồ sơ tài khoản.' };
    }
    const active = Array.from(this.activeTaskByLane.keys()).some((worker) => this.accountForWorker(worker) === id);
    const pending = [...this.reservingLanes, ...this.openingLanes.keys()].some((worker) => this.accountForWorker(worker) === id);
    if (active || pending) {
      return { ok: false, error: 'Tài khoản đang có việc. Hãy xử lý hoặc hủy việc trước khi gỡ.' };
    }
    if (this.batchQueue.some((job) => job.preferredAccountId === id)) return { ok: false, error: 'Còn việc đang chờ tài khoản này.' };
    for (const worker of this.lanes.keys()) {
      if (this.accountForWorker(worker) === id) await this.kill(worker);
    }
    this.accounts = this.accounts.filter((a) => a.id !== id);
    this.persistAccounts();
    return { ok: true, hadActiveJob: Boolean(active), state: this.getAccountsState() };
  }

  async checkAccount(id: string, confirmQuota = false) {
    const account = this.accounts.find((a) => a.id === id);
    if (!account) return { ok: false, error: 'Không tìm thấy tài khoản' };
    if (!account.enabled) return { ok: true, status: 'paused' };

    let checked: { status: 'ready' | 'need_login' | 'error'; error?: string };
    try {
      const opened = await this.ensure(id);
      const win = this.lanes.get(id)?.win;
      if (!opened.ok || !win || win.isDestroyed()) throw new Error('Không mở được phiên Muse.');
      checked = await this.probeAccountWindow(win);
    } catch (err: any) {
      checked = { status: 'error', error: this.redactText(err?.message || 'Lỗi kiểm tra phiên Muse.') };
    }

    if (this.accountRecoveryStopped) return { ok: false, error: 'Nexus đang đóng.' };
    const current = this.accounts.find((a) => a.id === id);
    if (!current) return { ok: false, error: 'Tài khoản đã bị gỡ.' };
    if (!current.enabled) return { ok: true, status: 'paused' };
    if (current.status !== account.status) {
      return { ok: false, status: current.status, error: 'Trạng thái tài khoản vừa thay đổi. Hãy kiểm tra lại.' };
    }
    const keepQuota = current.status === 'quota' && (!confirmQuota || checked.status !== 'ready');
    const status = keepQuota ? 'quota' : checked.status;
    const lastError = checked.error || (keepQuota ? 'Phiên Muse đã mở. Chờ xác nhận tài khoản có lượt trở lại.' : '');
    this.updateAccount(id, { status, lastError });
    return { ok: !checked.error, status, error: checked.error };
  }

  private async probeAccountWindow(win: BrowserWindow): Promise<{ status: 'ready' | 'need_login' | 'error'; error?: string }> {
    const wc = win.webContents;
    const url = wc.getURL();
    const page = new URL(url || 'about:blank');
    const museOrigin = new URL(DEFAULT_MUSE_URL).origin;
    const isMuse = page.origin === museOrigin;
    const loginPath = /(?:^|\/)(?:login|sign-?in|auth|oidc\/logged-out)(?:\/|$)/i.test(page.pathname);
    if (page.origin === 'https://accounts.google.com' || page.origin === 'https://auth.meta.com' || (isMuse && loginPath)) {
      return { status: 'need_login', error: 'Cần đăng nhập tài khoản Muse.' };
    }
    if (!isMuse || wc.isLoadingMainFrame() || wc.isCrashed()) {
      return { status: 'error', error: 'Trang Muse chưa tải được. Mở phiên và kiểm tra lại.' };
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const probe = await Promise.race([
        wc.executeJavaScript(`(() => {
          const visible = (selector) => Array.from(document.querySelectorAll(selector)).some(
            (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
          );
          const hasComposer = visible(${JSON.stringify(museComposerSelector)});
          const hatchLogin = document.documentElement?.getAttribute('data-hatch-initial-trace-policy') === 'hatch.login';
          const loginText = /\\b(?:log in|sign in|continue with (?:meta|facebook|google)|đăng nhập)\\b/i;
          const hasLoginBtn = !hasComposer && Array.from(document.querySelectorAll('button, a[role="button"]')).some((el) =>
            loginText.test((el.textContent || '').trim()) && el.getClientRects().length > 0
          );
          return {
            login: visible('input[type="password"]') || hatchLogin || hasLoginBtn ||
              Array.from(document.querySelectorAll('h1, h2, [role="heading"]')).some((heading) =>
                /log in or create an account|đăng nhập hoặc tạo tài khoản/i.test(heading.textContent || '') &&
                heading.getClientRects().length > 0
              ),
            composer: hasComposer
          };
        })()`) as Promise<{ login: boolean; composer: boolean }>,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('Cửa sổ Muse không phản hồi khi kiểm tra.')), 5000);
        })
      ]);
      if (win.isDestroyed() || wc.getURL() !== url || wc.isLoadingMainFrame() || wc.isCrashed()) {
        return { status: 'error', error: 'Trang Muse vừa đổi hoặc chưa tải xong. Hãy kiểm tra lại.' };
      }
      if (probe.login) return { status: 'need_login', error: 'Cần đăng nhập tài khoản Muse.' };
      return probe.composer ? { status: 'ready' }
        : { status: 'error', error: 'Chưa thấy ô soạn Muse. Mở phiên, kiểm tra trang rồi thử lại.' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  setGlobalConcurrency(n: number | null) {
    if (n !== null && (!Number.isSafeInteger(n) || n < 1)) return { ok: false, error: 'Tổng số việc phải là số nguyên dương.' };
    this.globalConcurrency = n;
    this.persistAccounts();
    void this._dispatchAvailableLanes();
    return { ok: true, globalConcurrency: this.globalConcurrency, state: this.getAccountsState() };
  }

  private _partition(laneId: string): string {
    const accountId = this.accountForWorker(laneId);
    const found = this.accounts.find((a) => a.id === accountId);
    return found?.partition || `persist:muse-lane-${accountId}`;
  }

  async ensure(laneId = 'lane-1') {
    const pending = this.openingLanes.get(laneId);
    if (pending) return pending.result;
    const existing = this.lanes.get(laneId);
    if (existing && !existing.win.isDestroyed()) {
      return { ok: true, laneId, created: false };
    }

    const controller = new AbortController();
    const result = this.openLane(laneId, controller.signal).finally(() => {
      if (this.openingLanes.get(laneId)?.controller === controller) this.openingLanes.delete(laneId);
    });
    this.openingLanes.set(laneId, { controller, result });
    return result;
  }

  private async openLane(laneId: string, signal: AbortSignal) {
    const partition = this._partition(laneId);
    const ses = session.fromPartition(partition);
    if (typeof (ses as any).setUserAgent === 'function') {
      (ses as any).setUserAgent(CHROME_USER_AGENT);
    }
    await this.proxyModule.applyToSession(ses, this.proxyModule.getProxy(this.accountForWorker(laneId)));
    if (signal.aborted) return { ok: false, laneId, canceled: true };

    const hostWin = typeof WebContentsView === 'function'
      ? BrowserWindow.getAllWindows?.().find((w) => w && !w.isDestroyed() && (w as any).contentView && !Array.from(this.lanes.values()).some((l) => l.win === w))
      : undefined;

    const win: BrowserWindow = hostWin
      ? this.createDockedLaneWindow(laneId, partition, hostWin)
      : new BrowserWindow({
          width: 1180,
          height: 780,
          show: false,
          title: `Nexus AI Studio — ${laneId}`,
          webPreferences: {
            partition,
            preload: path.join(__dirname, 'preload', 'preload-muse.js'),
            backgroundThrottling: false,
            contextIsolation: true,
            nodeIntegration: false
          }
        });

    const markUnavailable = (reason: string) => {
      if (this.lanes.get(laneId)?.win === win) this.flagWorkerUnavailable(laneId, reason);
    };
    win.on('unresponsive', () => markUnavailable('Cửa sổ Muse không phản hồi.'));
    win.webContents.on('render-process-gone', (_e, details) =>
      markUnavailable(`Tiến trình Muse đã đóng (${details?.reason || 'unknown'}).`)
    );
    this.attachWindowDiagnostics(laneId, win);
    if (typeof (win.webContents as any)?.setUserAgent === 'function') {
      (win.webContents as any).setUserAgent(CHROME_USER_AGENT);
    }
    win.on('show', () => this.emitToRenderer('muse:visibility', { laneId, visible: true }));
    win.on('hide', () => {
      this.stopLoginWatch(laneId);
      this.emitToRenderer('muse:visibility', { laneId, visible: false });
    });
    win.on('closed', () => {
      if (this.lanes.get(laneId)?.win === win) this.stopLoginWatch(laneId);
    });
    win.on('close', (e) => {
      e.preventDefault();
      win.hide();
    });

    this.lanes.set(laneId, { win, partition, slots: new Set() });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        win.loadURL(DEFAULT_MUSE_URL),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('Quá thời gian mở trang Muse.')), 20_000);
        })
      ]);
      if (signal.aborted) return { ok: false, laneId, canceled: true };
      return { ok: true, laneId, created: true };
    } catch (error) {
      if (this.lanes.get(laneId)?.win === win) this.lanes.delete(laneId);
      if (!win.isDestroyed()) win.destroy();
      if (signal.aborted) return { ok: false, laneId, canceled: true };
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private redactUrl(rawUrl: string): string {
    const raw = String(rawUrl || '').trim();
    if (!raw) return '';
    try {
      const url = new URL(raw);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : '[url-redacted]';
    } catch {
      return '[url-redacted]';
    }
  }

  private redactText(text: string): string {
    const raw = String(text || '');
    if (!raw) return '';
    // Chuỗi tự do chứa cookie có thể gồm nhiều dòng hoặc dấu phân cách.
    if (/\b(?:set-cookie|cookie)["']?\s*[:=]/i.test(raw)) return '[structured-redacted]';
    const sanitized = raw
      // 1. URL trong văn bản: chỉ giữ giao thức + tên máy chủ (bỏ credentials, path, query, fragment)
      .replace(/(?:https?|wss?):\/\/[^\s"'<>`]+/gi, (m) => this.redactUrl(m))
      // 4. Che Authorization headers & Bearer/Basic tokens
      .replace(/(authorization\s*[:=]\s*(?:bearer|basic|token)\s+)[^\s"',;}\]]+/gi, '$1***')
      .replace(/\b(bearer|basic)\s+[A-Za-z0-9\-._~+/=]{8,}/gi, '$1 ***')
      // 5. Che JSON key-value nhạy cảm ("token": "...", "apiKey": "...", ...)
      .replace(
        /("(?:access_?token|refresh_?token|id_?token|auth_?token|token|api_?key|apikey|secret|client_?secret|password|passwd|session(?:_?id)?|sid|authorization|auth)"\s*:\s*)"[^"]*"/gi,
        '$1"***"'
      )
      // 6. Che plain key=value / key: value
      .replace(
        /\b(access_?token|refresh_?token|id_?token|auth_?token|token|api_?key|apikey|secret|client_?secret|password|passwd|session(?:_?id)?|sid)\b(\s*[:=]\s*)([^\s,;}\]"']+)/gi,
        '$1$2***'
      )
      // 7. Che JWT hoặc email
      .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g, '***')
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '***@***');

    // Nếu là payload JSON/đa dòng phức tạp có dấu hiệu chưa làm sạch đáng tin cậy, chỉ giữ metadata chẩn đoán
    if (sanitized.includes('{') && sanitized.includes('}') && /\b(headers|cookies|credentials)\b/i.test(sanitized)) {
      const codeMatch = sanitized.match(/(?:errorCode|code|status)\s*[:=]\s*(-?\d+|[A-Z0-9_]+)/i);
      const hostMatch = sanitized.match(/https?:\/\/([^/\s"']+)/i);
      const parts = [
        codeMatch ? `code=${codeMatch[1]}` : '',
        hostMatch ? `host=${hostMatch[1]}` : ''
      ].filter(Boolean);
      return parts.length > 0 ? `[structured-redacted ${parts.join(' ')}]` : '[structured-redacted]';
    }
    return sanitized.slice(0, 300);
  }

  private attachWindowDiagnostics(laneId: string, win: BrowserWindow): void {
    const accountId = this.accountForWorker(laneId);
    const wc = win.webContents;
    if (!wc || typeof wc.on !== 'function') return;

    wc.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (this.lanes.get(laneId)?.win !== win || !isMainFrame || errorCode === -3) return; // -3 is ERR_ABORTED (normal redirect)
      const safeUrl = this.redactUrl(validatedURL);
      const safeDesc = (errorDescription || '').match(/^(?:net::)?(ERR_[A-Z0-9_]{1,64})\b/)?.[1] || 'Không có mô tả lỗi';
      const msg = `Lỗi tải trang Muse (${errorCode}: ${safeDesc}) tại ${safeUrl}`;
      console.warn(`[Muse ${laneId}] ${msg}`);
      this.flagWorkerUnavailable(laneId, msg);
      this.emitToRenderer('muse:event', { laneId, type: 'page_error', error: msg, url: safeUrl });
    });

    wc.on('console-message', (_e, level, _message, line, sourceId) => {
      if (level < 2) return;
      const safeSrc = this.redactUrl(sourceId || '');
      console.warn(`[Muse ${laneId}] renderer console(${level}) ${safeSrc}:${line}`);
    });

    wc.on('did-finish-load', () => {
      const currentUrl = this.redactUrl(wc.getURL?.() || '');
      if (typeof wc.executeJavaScript !== 'function') return;
      setTimeout(() => {
        if (this.lanes.get(laneId)?.win !== win || win.isDestroyed()) return;
        wc.executeJavaScript(`(() => ({
          textLen: document.body ? (document.body.innerText || '').trim().length : 0,
          htmlLen: document.body ? document.body.innerHTML.length : 0,
          bg: document.body ? getComputedStyle(document.body).backgroundColor : ''
        }))()`)
          .then((info: any) => {
            if (this.lanes.get(laneId)?.win !== win || win.isDestroyed()) return;
            console.log(`[Muse ${laneId}] did-finish-load url=${currentUrl} textLen=${info?.textLen} htmlLen=${info?.htmlLen} bg=${info?.bg}`);
            if (info && info.textLen === 0) {
              const msg = `Trang Muse tải xong nhưng nội dung trống (nền trắng) tại ${currentUrl}. Kiểm tra Proxy, mạng hoặc bấm Tải lại.`;
              this.updateAccount(accountId, { lastError: msg });
              this.emitToRenderer('muse:event', { laneId, type: 'blank_screen', error: msg, url: currentUrl });
            } else if (info && info.textLen > 0) {
              const acc = this.accounts.find((a) => a.id === accountId);
              if (acc?.lastError?.includes('nội dung trống (nền trắng)')) {
                this.updateAccount(accountId, { lastError: '' });
              }
            }
          })
          .catch(() => {});
      }, 2500);
    });
  }

  private flagWorkerUnavailable(workerId: string, error: string) {
    this.holdWorkerTask(workerId, error);
    this.updateAccount(this.accountForWorker(workerId), { status: 'error', lastError: error });
    void this._dispatchAvailableLanes();
  }

  private holdWorkerTask(workerId: string, reason: string) {
    const task = this.activeTaskByLane.get(workerId);
    if (!task || task.awaitingReconcile) return;
    task.awaitingReconcile = true;
    this.clearImageWatch(task.runId);
    this.emitToRenderer('muse:jobStatus', {
      jobId: task.jobId, projectId: task.projectId, runId: task.runId, laneId: workerId,
      status: 'running', awaitingReconcile: true, error: this.redactText(reason),
      stepText: 'Chờ đối soát Muse. Nạp kết quả đã tải hoặc hủy nếu Muse chưa nhận.'
    });
  }

  async prepare(laneId = 'lane-1') {
    if (!(await this.ensure(laneId)).ok) return { ok: false, laneId };
    const lane = this.lanes.get(laneId);
    if (lane && !lane.win.isDestroyed()) {
      this.emitToRenderer('muse:event', { laneId, type: 'ready', url: this.redactUrl(lane.win.webContents.getURL()) });
    }
    return { ok: true, laneId };
  }

  private getHostWindow(): BrowserWindow | undefined {
    return BrowserWindow.getAllWindows?.().find(
      (w) => w && !w.isDestroyed() && (w as any).contentView && !Array.from(this.lanes.values()).some((l) => l.win === w)
    );
  }

  private setDockBounds(bounds: Rectangle | null) {
    this.dockBounds = bounds && bounds.width > 40 && bounds.height > 40
      ? { x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.round(bounds.width), height: Math.round(bounds.height) }
      : null;
    for (const [id, entry] of this.dockedViews.entries()) {
      const lane = this.lanes.get(id);
      if (!lane || lane.win.isDestroyed()) continue;
      if (lane.win.isVisible()) {
        entry.applyBounds();
        entry.setDockVisible(Boolean(this.dockBounds));
      }
    }
    return { ok: true };
  }

  private createDockedLaneWindow(laneId: string, partition: string, hostWin: BrowserWindow): BrowserWindow {
    const emitter = new EventEmitter();
    const view = new WebContentsView({
      webPreferences: {
        partition,
        preload: path.join(__dirname, 'preload', 'preload-muse.js'),
        backgroundThrottling: false,
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    let attached = false;
    let visible = false;
    let destroyed = false;
    let dockVisible = false;
    let ownsViewportDebugger = false;
    let viewportUpdate = Promise.resolve();

    const syncViewport = () => {
      viewportUpdate = viewportUpdate.then(async () => {
        if (destroyed || view.webContents.isDestroyed()) return;
        const debuggerClient = view.webContents.debugger;
        if (dockVisible) {
          if (ownsViewportDebugger && debuggerClient.isAttached()) {
            try {
              await debuggerClient.sendCommand('Emulation.clearDeviceMetricsOverride');
            } finally {
              if (debuggerClient.isAttached()) debuggerClient.detach();
            }
          }
          ownsViewportDebugger = false;
          return;
        }
        if (!debuggerClient.isAttached()) {
          debuggerClient.attach('1.3');
          ownsViewportDebugger = true;
        }
        if (ownsViewportDebugger) {
          await debuggerClient.sendCommand('Emulation.setDeviceMetricsOverride', {
            width: 1180, height: 780, deviceScaleFactor: 0, mobile: false
          });
        }
      }).catch(() => {
        // DevTools may detach while a lane navigates or closes.
      });
    };
    view.webContents.on('did-finish-load', syncViewport);
    view.webContents.debugger.on('detach', () => { ownsViewportDebugger = false; });

    const applyBounds = () => {
      if (destroyed || hostWin.isDestroyed()) return;
      const contentBounds = hostWin.getContentBounds();
      const fallback: Rectangle = {
        x: Math.min(340, Math.round(contentBounds.width * 0.25)),
        y: 48,
        width: Math.max(320, contentBounds.width - Math.min(340, Math.round(contentBounds.width * 0.25))),
        height: Math.max(240, contentBounds.height - 48)
      };
      view.setBounds(this.dockBounds || fallback);
    };

    const setDockVisible = (next: boolean) => {
      if (destroyed || hostWin.isDestroyed()) return;
      if (!attached) {
        view.setVisible(false);
        applyBounds();
        hostWin.contentView.addChildView(view);
        attached = true;
      }
      dockVisible = next;
      if (next) applyBounds();
      view.setVisible(next);
      // Windows can report a 0 × 0 viewport for a hidden WebContentsView even
      // after setBounds. Keep the desktop layout active for the Muse composer.
      if (view.webContents.getURL()) syncViewport();
    };

    setDockVisible(false);
    this.dockedViews.set(laneId, { view, setDockVisible, applyBounds });

    const onHostResize = () => {
      if (visible && !destroyed) applyBounds();
    };
    hostWin.on('resize', onHostResize);

    const facade: any = {
      webContents: view.webContents,
      isDestroyed: () => destroyed || view.webContents.isDestroyed(),
      isVisible: () => visible && !destroyed,
      loadURL: (url: string) => view.webContents.loadURL(url),
      focus: () => { if (!destroyed) view.webContents.focus(); },
      show: () => {
        if (destroyed) return;
        for (const [otherId, otherLane] of this.lanes.entries()) {
          if (otherId !== laneId && otherLane.win.isVisible()) otherLane.win.hide();
        }
        visible = true;
        setDockVisible(true);
        emitter.emit('show');
      },
      hide: () => {
        if (destroyed) return;
        const wasVisible = visible;
        visible = false;
        setDockVisible(false);
        if (wasVisible) emitter.emit('hide');
      },
      close: () => {
        if (destroyed) return;
        destroyed = true;
        visible = false;
        hostWin.removeListener('resize', onHostResize);
        this.dockedViews.delete(laneId);
        try {
          if (attached && !hostWin.isDestroyed()) hostWin.contentView.removeChildView(view);
        } catch {}
        try {
          (view.webContents as any).close?.();
        } catch {}
        emitter.emit('closed');
      },
      on: (ev: string, fn: (...args: any[]) => void) => { emitter.on(ev, fn); return facade; },
      once: (ev: string, fn: (...args: any[]) => void) => { emitter.once(ev, fn); return facade; },
      off: (ev: string, fn: (...args: any[]) => void) => { emitter.off(ev, fn); return facade; },
      removeListener: (ev: string, fn: (...args: any[]) => void) => { emitter.removeListener(ev, fn); return facade; }
    };
    return facade as BrowserWindow;
  }

  private stopLoginWatch(laneId: string) {
    const watch = this.loginWatches.get(laneId);
    if (watch?.timer) clearTimeout(watch.timer);
    this.loginWatches.delete(laneId);
  }

  private watchLogin(laneId: string, win: BrowserWindow) {
    const watch: { timer?: ReturnType<typeof setTimeout> } = {};
    this.loginWatches.set(laneId, watch);
    const deadline = Date.now() + 10 * 60_000;
    const isWatching = () => this.loginWatches.get(laneId) === watch &&
      this.lanes.get(laneId)?.win === win && !win.isDestroyed() && win.isVisible();
    const check = async () => {
      if (!isWatching()) return;
      const result = await this.probeAccountWindow(win).catch(() => undefined);
      if (!isWatching()) return;
      if (result?.status === 'ready') {
        this.stopLoginWatch(laneId);
        win.hide();
        const account = this.accounts.find((item) => item.id === this.accountForWorker(laneId));
        if (account?.enabled && !['quota', 'paused', 'busy'].includes(account.status)) {
          this.updateAccount(account.id, { status: 'ready', lastError: '' });
        }
      } else if (Date.now() < deadline) {
        watch.timer = setTimeout(() => void check(), 1000);
        watch.timer.unref?.();
      } else {
        this.stopLoginWatch(laneId);
      }
    };
    void check();
  }

  async show(laneId = 'lane-1', visible = true, hideAfterLogin = false) {
    if (!(await this.ensure(laneId)).ok) return { ok: false, laneId };
    const lane = this.lanes.get(laneId);
    if (!lane || lane.win.isDestroyed()) return { ok: false };
    this.stopLoginWatch(laneId);
    if (visible) {
      lane.win.show();
      lane.win.focus();
      if (hideAfterLogin) this.watchLogin(laneId, lane.win);
    } else {
      lane.win.hide();
    }
    return { ok: true, laneId, visible: Boolean(visible) };
  }

  send(laneId: string, payload: any): { ok: boolean; busy?: boolean; runId?: string; error?: string } {
    // Tài khoản agent không nhận job video dù gọi trực tiếp qua IPC.
    if (this.accountForWorker(laneId) === this.agentAccountId()) {
      return { ok: false, error: 'Tài khoản này đã chỉ định cho agent — lane video không dùng.' };
    }
    const lane = this.lanes.get(laneId);
    if (!lane || lane.win.isDestroyed()) {
      this.emitToRenderer('muse:event', { laneId, projectId: payload?.projectId, type: 'error', error: 'Lane chưa được khởi tạo' });
      return { ok: false, error: 'Lane chưa được khởi tạo' };
    }
    const active = this.activeTaskByLane.get(laneId);
    if (active) {
      const err = `Lane ${laneId} đang bận xử lý tác vụ ${active.jobId} (dự án ${active.projectId || 'hiện tại'})`;
      this.emitToRenderer('muse:event', {
        laneId,
        projectId: payload?.projectId,
        jobId: payload?.jobId,
        activeJobId: active.jobId,
        type: 'busy',
        error: err
      });
      return { ok: false, busy: true, error: err };
    }
    if (payload?.slotId) lane.slots.add(payload.slotId);
    const jobId = String(payload?.jobId || `job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    const runId = String(payload?.runId || `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const kind: 'image' | 'video' = payload?.kind === 'image' ? 'image' : 'video';
    const triple: TaskTriple = { projectId: payload?.projectId, jobId, runId, sceneId: payload?.sceneId, accountId: this.accountForWorker(laneId), workerId: laneId, startedAtMs: Date.now(), kind, prompt: typeof payload?.prompt === 'string' ? payload.prompt : undefined };
    this.runsByRunId.set(runId, triple);
    this.activeRunIdByJobId.set(jobId, runId);
    this.runCountByJobId.set(jobId, (this.runCountByJobId.get(jobId) || 0) + 1);
    this.activeTaskByLane.set(laneId, triple);
    this.armResultWatch(triple);
    // Ảnh tham chiếu đính kèm: dùng lại danh sách đã resolve ở lần gửi trước
    // (đường gửi lại của vòng canh) hoặc resolve mới từ payload. Byte ảnh
    // được gửi 1 lần trong `attachments`; lockedCharacters/lockedProductImages
    // trong lệnh chỉ giữ metadata để tránh gửi trùng qua IPC.
    const attachments = Array.isArray(payload?.attachments) && payload.attachments.length > 0
      ? payload.attachments as MuseAttachment[]
      : this.resolveCommandAttachments(payload);
    triple.attachments = attachments;
    if ((payload?.backgroundRef?.image || payload?.backgroundRef?.mediaId) && !attachments.some((image) => image.name.startsWith('boi-canh.'))) {
      this.emitToRenderer('muse:event', { laneId, projectId: triple.projectId, jobId, runId,
        type: 'reference_missing', error: 'Không đọc được ảnh bối cảnh. Kiểm tra lại ảnh hoặc đính kèm tay trong Muse.' });
    }
    const missingSceneImage = (payload?.referenceImageUrl || payload?.referenceImageMediaId) &&
      !attachments.some((image) => image.name.startsWith('anh-dau-canh.'));
    const missingBackground = (payload?.backgroundRef?.image || payload?.backgroundRef?.mediaId) &&
      !attachments.some((image) => image.name.startsWith('boi-canh.'));
    triple.autoSubmitAllowed = Boolean(payload?.projectId && !missingSceneImage && !missingBackground);
    lane.win.webContents.send('muse:command', {
      ...this.buildMuseCommand(payload, jobId, runId, attachments),
      allowAutoSubmit: triple.autoSubmitAllowed
    });
    this.emitToRenderer('muse:event', { laneId, projectId: triple.projectId, jobId, runId, type: 'sent', payload });
    return { ok: true, runId };
  }

  async closeSlot(laneId: string, slotId: string) {
    this.lanes.get(laneId)?.slots.delete(slotId);
    return { ok: true, laneId, slotId };
  }

  async closeLane(laneId: string) {
    const lane = this.lanes.get(laneId);
    if (lane && !lane.win.isDestroyed()) lane.win.hide();
    return { ok: true, laneId };
  }

  openLanes() {
    const result: Array<{ laneId: string; visible: boolean; url: string; activeSlots: string[] }> = [];
    for (const [laneId, lane] of this.lanes.entries()) {
      if (!lane.win.isDestroyed()) {
        result.push({
          laneId,
          visible: lane.win.isVisible(),
          url: this.redactUrl(lane.win.webContents.getURL()),
          activeSlots: Array.from(lane.slots)
        });
      }
    }
    return result;
  }

  async recycle(laneId: string) {
    await this.kill(laneId);
    if (!(await this.ensure(laneId)).ok) return { ok: false, laneId };
    this.emitToRenderer('muse:laneReset', { laneId });
    return { ok: true, laneId };
  }

  async reload(laneId: string) {
    const lane = this.lanes.get(laneId);
    if (lane && !lane.win.isDestroyed()) {
      lane.win.webContents.reload();
      return { ok: true, laneId };
    }
    return { ok: false, laneId };
  }

  async kill(laneId: string) {
    this.stopLoginWatch(laneId);
    const pending = this.openingLanes.get(laneId);
    this.openingLanes.delete(laneId);
    pending?.controller.abort();
    const lane = this.lanes.get(laneId);
    this.lanes.delete(laneId);
    if (lane && !lane.win.isDestroyed()) lane.win.destroy();
    if (this.activeTaskByLane.has(laneId)) this.flagWorkerUnavailable(laneId, 'Cửa sổ Muse đã đóng. Cần đối soát tác vụ đang chạy.');
    return { ok: true, laneId };
  }

  async focus(laneId = 'lane-1') {
    const lane = this.lanes.get(laneId);
    if (lane && !lane.win.isDestroyed()) {
      lane.win.show();
      lane.win.focus();
      return { ok: true, laneId };
    }
    return { ok: false, laneId };
  }

  async veoLogin(laneId = 'lane-1', force = false) {
    if (!(await this.ensure(laneId)).ok) return { ok: false, laneId };
    const lane = this.lanes.get(laneId);
    if (!lane || lane.win.isDestroyed()) return { ok: false };
    if (force || !lane.win.webContents.getURL().includes('labs.google')) {
      await lane.win.loadURL(DEFAULT_VEO_URL);
    }
    lane.win.show();
    lane.win.focus();
    return { ok: true, laneId, url: DEFAULT_VEO_URL };
  }

  dispose(): void {
    for (const laneId of this.loginWatches.keys()) this.stopLoginWatch(laneId);
    this.accountRecoveryStopped = true;
    if (this.accountRecoveryTimer) clearTimeout(this.accountRecoveryTimer);
    this.accountRecovery.clear();
    if (this.cooldownTimer) clearTimeout(this.cooldownTimer);
    this.cooldownUntilByAccount.clear();
    for (const timer of this.imageWatchTimers.values()) clearTimeout(timer);
    this.imageWatchTimers.clear();
    this.imageWatchAttempts.clear();
    for (const { controller } of this.openingLanes.values()) controller.abort();
    this.openingLanes.clear();
    for (const lane of this.lanes.values()) {
      if (!lane.win.isDestroyed()) lane.win.destroy();
    }
    this.lanes.clear();
  }
}
