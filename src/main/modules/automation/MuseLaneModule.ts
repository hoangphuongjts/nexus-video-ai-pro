import fs from 'node:fs/promises';
import path from 'path';
import { BrowserWindow, dialog, nativeImage, session, type IpcMain } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { EventBus } from '../../core/EventBus';
import type { ProxyModule } from '../proxy/ProxyModule';
import type { FfmpegModule } from '../media/FfmpegModule';
import type { MediaStore } from '../../core/SysUtils';
import type { ConfigStore } from '../../core/ConfigStore';

const DEFAULT_MUSE_URL = 'https://muse.ai/';
const DEFAULT_VEO_URL = 'https://labs.google/fx/tools/flow';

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
  kind?: 'image' | 'video';
}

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
  prompt: string;
  referenceImageUrl?: string;
  referenceImageMediaId?: string;
  lockedCharacters?: any[];
  lockedProductImages?: string[];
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
  private completedJobIds = new Set<string>();
  private completedRunIds = new Set<string>();
  private canceledJobIds = new Set<string>();
  private canceledRunIds = new Set<string>();
  private failedRunIds = new Set<string>();
  private laneIds = ['lane-1', 'lane-2'];
  private isDispatching = false;
  private dispatchRequested = false;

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
        status: a.enabled === false ? 'paused' : (a.status === 'busy' ? 'unchecked' : (a.status || 'unchecked')),
        maxConcurrent: a.maxConcurrent === null ? null : Number.isSafeInteger(a.maxConcurrent) && (a.maxConcurrent ?? 0) > 0 ? a.maxConcurrent : 1,
        todayCount: Number(a.todayCount) || 0
      }));
      this.laneIds = this.accounts.map((a) => a.id);
    }
    const savedConc = typeof this.store?.get === 'function' ? this.store.get<number | null>('muse:globalConcurrency') : undefined;
    if (savedConc === null || (typeof savedConc === 'number' && Number.isSafeInteger(savedConc) && savedConc > 0)) {
      this.globalConcurrency = savedConc;
    }
    container.register('museModule', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('muse:ensure', (_e, laneId: string) => this.ensure(laneId));
    ipcMain.handle('muse:prepare', (_e, laneId: string) => this.prepare(laneId));
    ipcMain.handle('muse:show', (_e, laneId: string, visible: boolean) => this.show(laneId, visible));
    ipcMain.on('muse:send', (_e, laneId: string, payload: any) => this.send(laneId, payload));
    ipcMain.handle('muse:closeSlot', (_e, laneId: string, slotId: string) => this.closeSlot(laneId, slotId));
    ipcMain.handle('muse:closeLane', (_e, laneId: string) => this.closeLane(laneId));
    ipcMain.handle('muse:openLanes', () => this.openLanes());
    ipcMain.handle('muse:recycle', (_e, laneId: string) => this.recycle(laneId));
    ipcMain.handle('muse:reload', (_e, laneId: string) => this.reload(laneId));
    ipcMain.handle('muse:kill', (_e, laneId: string) => this.kill(laneId));
    ipcMain.handle('muse:focus', (_e, laneId: string) => this.focus(laneId));
    ipcMain.handle('muse:enqueueBatch', (_e, jobs: BatchJobInput[]) => this.enqueueBatch(jobs));
    ipcMain.handle('muse:cancelJob', (_e, jobId: string) => this.cancelJob(jobId));
    ipcMain.handle('muse:importResult', (_e, jobId: string, runId: string) => this.importResult(jobId, runId));
    ipcMain.handle('muse:cancelAll', (_e, projectId?: string) => this.cancelAll(projectId));
    ipcMain.handle('muse:accounts:state', () => this.getAccountsState());
    ipcMain.handle('muse:accounts:add', (_e, name?: string) => this.addAccount(name));
    ipcMain.handle('muse:accounts:update', (_e, id: string, patch: Partial<MuseAccountProfile>) => this.updateAccount(id, patch));
    ipcMain.handle('muse:accounts:remove', (_e, id: string) => this.removeAccount(id));
    ipcMain.handle('muse:accounts:check', (_e, id: string) => this.checkAccount(id));
    ipcMain.handle('muse:accounts:setConcurrency', (_e, n: number | null) => this.setGlobalConcurrency(n));
    ipcMain.handle('veo:login', (_e, laneId: string, force: boolean) => this.veoLogin(laneId, force));
    ipcMain.on('muse:webviewEvent', (event, ev: any) => {
      const laneId = this.resolveSenderLane(event.sender.id);
      const task = laneId && this.activeTaskByLane.get(laneId);
      if (!laneId || !task || ev?.jobId !== task.jobId || ev?.runId !== task.runId) return;
      if (ev.type === 'error') {
        this.handleJobError(laneId, task.jobId, ev.error || 'Lỗi từ cửa sổ Muse', task.runId);
      } else if (ev.type === 'prompt_filled' || ev.type === 'manual_required') {
        this.emitToRenderer('muse:jobStatus', {
          ...task, laneId, status: 'running', progress: 15,
          stepText: ev.type === 'prompt_filled'
            ? 'Đã điền prompt. Đính kèm tư liệu và gửi trong Muse, rồi nạp kết quả.'
            : 'Mở Muse, nhập prompt và gửi, rồi nạp kết quả.'
        });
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
    const isImage = task.kind === 'image';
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
      if (this.activeTaskByLane.get(laneId)?.runId !== runId) {
        return { ok: false, error: 'Tác vụ đã đổi trong lúc chọn tệp.' };
      }
      if (isImage) {
        const image = nativeImage.createFromBuffer(bytes);
        if (image.isEmpty()) return { ok: false, error: 'Không đọc được ảnh đã chọn.' };
        return this.handleCapturedImage(laneId, {
          jobId, runId, ...image.getSize(), mimeType: 'image/png', base64: image.toPNG().toString('base64')
        });
      }
      if (bytes.toString('ascii', 4, 8) !== 'ftyp') return { ok: false, error: 'Tệp đã chọn không phải MP4.' };
      return this.handleCapturedVideo(laneId, { jobId, runId, width: 0, height: 0, base64: bytes.toString('base64') });
    } catch {
      return { ok: false, error: 'Không đọc được tệp kết quả Muse.' };
    }
  }

  handleCapturedVideo(
    sourceLane: string,
    data: { base64: string; width: number; height: number; jobId?: string; runId?: string; src?: string }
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
      // Unassigned or stale clip: move to "Chờ gán", keep current active job & lane intact!
      const workName = `unassigned-${sourceLane}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}.mp4`;
      try {
        this.ffmpegModule.write(workName, data.base64);
        this.emitToRenderer('muse:unassignedClip', {
          laneId: sourceLane,
          workName,
          name: `${sourceLane} (${data.width}x${data.height})`,
          width: data.width,
          height: data.height,
          reason: isWrongKind
            ? 'Sai loại tài sản (tác vụ đang yêu cầu ảnh, không phải video)'
            : !data.runId && !data.jobId
              ? 'Thiếu mã tác vụ (jobId/runId)'
              : 'Kết quả đến muộn của lần chạy đã hủy hoặc đã thay thế'
        });
        return { ok: true, unassigned: true, workName };
      } catch (err: any) {
        return { ok: false, unassigned: true, error: err.message };
      }
    }

    if (this.completedRunIds.has(task.runId) || this.completedJobIds.has(task.jobId)) {
      return { ok: true, duplicateIgnored: true, projectId: task.projectId, jobId: task.jobId, runId: task.runId, sceneId: task.sceneId };
    }

    // Release lane only if this verified run is the one currently occupying sourceLane
    if (this.activeTaskByLane.get(sourceLane)?.runId === task.runId) {
      this.activeTaskByLane.delete(sourceLane);
    }

    const workName = `captured-${sourceLane}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}.mp4`;
    try {
      this.ffmpegModule.write(workName, data.base64);
      this.completedRunIds.add(task.runId);
      this.completedJobIds.add(task.jobId);
      const savedMedia = typeof this.mediaStore?.saveMedia === 'function'
        ? this.mediaStore.saveMedia(task.projectId, 'clip', workName, data.base64)
        : undefined;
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
      void this._dispatchAvailableLanes();
      return { ok: true, projectId: task.projectId, jobId: task.jobId, runId: task.runId, sceneId: task.sceneId, workName };
    } catch (err: any) {
      void this._dispatchAvailableLanes();
      return { ok: false, projectId: task.projectId, jobId: task.jobId, runId: task.runId, error: err.message };
    }
  }

  handleCapturedImage(
    sourceLane: string,
    data: { base64: string; mimeType?: string; width?: number; height?: number; jobId?: string; runId?: string }
  ): { ok: boolean; duplicateIgnored?: boolean; unassigned?: boolean; projectId?: string; jobId?: string; runId?: string; sceneId?: string; mediaId?: string; imageUrl?: string; error?: string } {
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
      return {
        ok: false,
        unassigned: true,
        error: isWrongKind
          ? 'Sai loại tài sản (tác vụ đang yêu cầu video, không phải ảnh)'
          : 'Ảnh trả về thiếu mã hợp lệ hoặc thuộc lần chạy đã hủy'
      };
    }

    if (this.completedRunIds.has(task.runId) || this.completedJobIds.has(task.jobId)) {
      return { ok: true, duplicateIgnored: true, projectId: task.projectId, jobId: task.jobId, runId: task.runId, sceneId: task.sceneId };
    }

    const mime = String(data.mimeType || 'image/png').toLowerCase();
    const ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
    if (!['png', 'jpg', 'webp'].includes(ext)) {
      return { ok: false, projectId: task.projectId, error: `Định dạng ảnh không hợp lệ: ${mime}` };
    }

    if (this.activeTaskByLane.get(sourceLane)?.runId === task.runId) {
      this.activeTaskByLane.delete(sourceLane);
    }

    const fileName = `img-${task.sceneId || task.jobId}-${Date.now()}.${ext}`;
    const saved = typeof this.mediaStore?.saveMedia === 'function'
      ? this.mediaStore.saveMedia(task.projectId, 'image', fileName, data.base64)
      : undefined;
    const imageUrl = saved?.ok && saved.mediaUrl
      ? saved.mediaUrl
      : `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${String(data.base64).replace(/^data:.*;base64,/, '')}`;
    const mediaId = saved?.ok ? saved.mediaId : undefined;

    this.completedRunIds.add(task.runId);
    this.completedJobIds.add(task.jobId);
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
    void this._dispatchAvailableLanes();
    return { ok: true, projectId: task.projectId, jobId: task.jobId, runId: task.runId, sceneId: task.sceneId, mediaId, imageUrl };
  }

  handleJobError(sourceLane: string, jobId?: string, errorMsg = 'Lỗi tạo video', runId?: string): void {
    let task: TaskTriple | undefined;
    if (runId) task = this.runsByRunId.get(runId);
    else if (jobId) {
      const mapped = this.activeRunIdByJobId.get(jobId);
      if (mapped) task = this.runsByRunId.get(mapped);
    } else {
      task = this.activeTaskByLane.get(sourceLane);
    }
    if (task?.runId) this.failedRunIds.add(task.runId);
    if (task && this.activeTaskByLane.get(sourceLane)?.runId === task.runId) {
      this.activeTaskByLane.delete(sourceLane);
    }
    if (task?.jobId) {
      this.emitToRenderer('muse:jobStatus', {
        jobId: task.jobId,
        runId: task.runId,
        projectId: task.projectId,
        laneId: sourceLane,
        status: 'failed',
        error: errorMsg,
        stepText: 'Lỗi tạo video'
      });
    }
    void this._dispatchAvailableLanes();
  }

  async enqueueBatch(jobs: BatchJobInput[]): Promise<{ ok: boolean; queuedCount: number }> {
    const list = Array.isArray(jobs) ? jobs : [];
    let added = 0;
    for (const job of list) {
      if (!job?.jobId || !job?.projectId) continue;
      if (this.completedJobIds.has(job.jobId)) continue;
      if (this.batchQueue.some((q) => q.jobId === job.jobId)) continue;
      const runningHere = Array.from(this.activeTaskByLane.values()).some((t) => t.jobId === job.jobId);
      if (runningHere) continue;

      const runId = job.runId || `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const entry: BatchJobInput = { ...job, runId };
      this.canceledJobIds.delete(job.jobId);
      this.batchQueue.push(entry);
      added++;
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
    await this._dispatchAvailableLanes();
    return { ok: true, queuedCount: added };
  }

  private async _dispatchAvailableLanes(): Promise<void> {
    if (this.isDispatching) {
      this.dispatchRequested = true;
      return;
    }
    this.isDispatching = true;
    try {
      do {
        this.dispatchRequested = false;
        for (const laneId of this.availableWorkers()) {
          if (this.activeTaskByLane.size + this.reservingLanes.size >= (this.globalConcurrency ?? Infinity)) break;
          if (this.activeTaskByLane.has(laneId) || this.reservingLanes.has(laneId)) continue;
          const accountId = this.accountForWorker(laneId);
          const acc = this.accounts.find((a) => a.id === accountId);
          if (acc && (!acc.enabled || ['paused', 'quota', 'need_login', 'error'].includes(acc.status))) {
            continue;
          }

          if (acc?.maxConcurrent != null && this.runningOnAccount(accountId) >= acc.maxConcurrent) continue;

          // Prune canceled jobs
          this.batchQueue = this.batchQueue.filter((q) => !this.canceledJobIds.has(q.jobId));
          if (this.batchQueue.length === 0) break;

          const matchIdx = this.batchQueue.findIndex(
            (q) => !q.preferredAccountId || q.preferredAccountId === 'auto' || q.preferredAccountId === accountId
          );
          if (matchIdx === -1) continue;

          const headJob = this.batchQueue[matchIdx];
          this.reservingLanes.add(laneId);
          try {
            const prepared = await this.ensure(laneId);
            if (!prepared.ok) throw new Error('Không mở được phiên Muse.');
            // Re-check cancellation after await ensure(laneId)
            if (this.canceledJobIds.has(headJob.jobId)) {
              const idx = this.batchQueue.findIndex((q) => q.jobId === headJob.jobId);
              if (idx >= 0) this.batchQueue.splice(idx, 1);
              continue;
            }

            const refreshed = this.accounts.find((item) => item.id === accountId);
            if (this.activeTaskByLane.size >= (this.globalConcurrency ?? Infinity) ||
                (refreshed && (!refreshed.enabled || ['paused', 'quota', 'need_login', 'error'].includes(refreshed.status) ||
                  this.runningOnAccount(accountId) >= (refreshed.maxConcurrent ?? Infinity)))) continue;
            const sent = this.send(laneId, headJob);
            if (sent.ok) {
              const idx = this.batchQueue.findIndex((q) => q.jobId === headJob.jobId);
              if (idx >= 0) this.batchQueue.splice(idx, 1);
              this.emitToRenderer('muse:jobStatus', {
                jobId: headJob.jobId,
                runId: sent.runId,
                projectId: headJob.projectId,
                laneId,
                status: 'running',
                progress: 15,
                stepText: `Đang chạy (${laneId})`
              });
            } else if (!sent.busy) {
              const idx = this.batchQueue.findIndex((q) => q.jobId === headJob.jobId);
              if (idx >= 0) this.batchQueue.splice(idx, 1);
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
            // If sent.busy === true: keep headJob in batchQueue (status remains 'queued' / Chờ lane)
          } catch (err: any) {
            const error = err?.message || 'Lỗi mở phiên Muse';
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
    }
  }

  private accountForWorker(workerId: string) {
    return workerId.split('~')[0];
  }

  private runningOnAccount(id: string): number {
    return Array.from(this.activeTaskByLane.keys()).filter((worker) => this.accountForWorker(worker) === id).length;
  }

  private *availableWorkers(): Generator<string> {
    const rounds = this.batchQueue.length + this.activeTaskByLane.size;
    for (let slot = 1; slot <= rounds; slot++) {
      for (const accountId of this.laneIds) {
        const account = this.accounts.find((item) => item.id === accountId);
        const limit = account ? account.maxConcurrent ?? Infinity : 1;
        if (slot <= limit) yield slot === 1 ? accountId : accountId + '~' + slot;
      }
    }
  }

  cancelJob(jobId: string): { ok: boolean } {
    this.canceledJobIds.add(jobId);
    const activeRunId = this.activeRunIdByJobId.get(jobId);
    if (activeRunId) {
      this.canceledRunIds.add(activeRunId);
    }
    const idx = this.batchQueue.findIndex((j) => j.jobId === jobId);
    let projectId: string | undefined;
    if (idx >= 0) {
      projectId = this.batchQueue[idx].projectId;
      this.batchQueue.splice(idx, 1);
    }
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
    void this._dispatchAvailableLanes();
    return { ok: true };
  }

  cancelAll(projectId?: string): { ok: boolean } {
    const toCancel: string[] = [];
    for (const q of this.batchQueue) {
      if (!projectId || q.projectId === projectId) toCancel.push(q.jobId);
    }
    for (const task of this.activeTaskByLane.values()) {
      if (!projectId || task.projectId === projectId) toCancel.push(task.jobId);
    }
    for (const jid of toCancel) this.cancelJob(jid);
    return { ok: true };
  }

  private emitToRenderer(channel: string, payload: unknown): void {
    this.bus.emit('renderer:send', { channel, payload });
  }

  private persistAccounts(): void {
    this.laneIds = this.accounts.map((a) => a.id);
    if (typeof this.store?.set === 'function') {
      this.store.set('muse:accounts', this.accounts);
      this.store.set('muse:globalConcurrency', this.globalConcurrency);
    }
    this.emitToRenderer('muse:accountsChanged', this.getAccountsState());
  }

  getAccountsState() {
    return {
      accounts: this.accounts.map((a) => ({
        ...a,
        isOpen: Boolean(this.lanes.get(a.id) && !this.lanes.get(a.id)!.win.isDestroyed()),
        activeJobCount: this.runningOnAccount(a.id),
        activeJobId: Array.from(this.activeTaskByLane.entries()).find(([id]) => this.accountForWorker(id) === a.id)?.[1].jobId || null
      })),
      globalConcurrency: this.globalConcurrency,
      activeRunningCount: this.activeTaskByLane.size,
      queuedCount: this.batchQueue.length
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
      const status: MuseAccountStatus = !enabled
        ? 'paused'
        : patch.status || (a.status === 'paused' ? 'unchecked' : a.status);
      return {
        ...a,
        name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim() : a.name,
        enabled,
        maxConcurrent: patch.maxConcurrent === undefined ? a.maxConcurrent : patch.maxConcurrent,
        status,
        lastError: patch.lastError !== undefined ? patch.lastError : a.lastError
      };
    });
    if (!found) return { ok: false, error: 'Không tìm thấy tài khoản' };
    this.persistAccounts();
    if (patch.enabled || patch.maxConcurrent !== undefined || patch.status === 'ready') void this._dispatchAvailableLanes();
    return { ok: true, state: this.getAccountsState() };
  }

  async removeAccount(id: string) {
    if (this.accounts.length <= 1) {
      return { ok: false, error: 'Phải giữ lại ít nhất 1 hồ sơ tài khoản.' };
    }
    const active = Array.from(this.activeTaskByLane.keys()).some((worker) => this.accountForWorker(worker) === id);
    if (active || Array.from(this.reservingLanes).some((worker) => this.accountForWorker(worker) === id)) {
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

  async checkAccount(id: string) {
    const acc = this.accounts.find((a) => a.id === id);
    if (!acc) return { ok: false, error: 'Không tìm thấy tài khoản' };
    try {
      const res = await this.ensure(id);
      if (!res.ok) {
        this.updateAccount(id, { status: 'error', lastError: 'Không mở được phiên trình duyệt' });
        return { ok: false, status: 'error' };
      }
      const lane = this.lanes.get(id);
      const url = lane?.win?.webContents?.getURL?.() || '';
      const needLogin = /login|signin|accounts\.google|auth/i.test(url);
      const status: MuseAccountStatus = !acc.enabled ? 'paused' : needLogin ? 'need_login' : acc.status === 'quota' ? 'quota' : 'unchecked';
      this.updateAccount(id, { status, lastError: needLogin ? 'Cần đăng nhập tài khoản' : '' });
      if (status === 'unchecked') void this._dispatchAvailableLanes();
      return { ok: true, status, url };
    } catch (err: any) {
      this.updateAccount(id, { status: 'error', lastError: err?.message || 'Lỗi kiểm tra phiên' });
      return { ok: false, status: 'error', error: err?.message };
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
    const existing = this.lanes.get(laneId);
    if (existing && !existing.win.isDestroyed()) {
      return { ok: true, laneId, created: false };
    }

    const partition = this._partition(laneId);
    const ses = session.fromPartition(partition);
    await this.proxyModule.applyToSession(ses, this.proxyModule.getProxy(this.accountForWorker(laneId)));

    const win = new BrowserWindow({
      width: 1180,
      height: 780,
      show: false,
      title: `Nexus AI Studio — ${laneId}`,
      webPreferences: {
        partition,
        preload: path.join(__dirname, 'preload', 'preload-muse.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    win.on('unresponsive', () => this.flagWorkerUnavailable(laneId, 'Cửa sổ Muse không phản hồi.'));
    win.webContents.on('render-process-gone', () => this.flagWorkerUnavailable(laneId, 'Tiến trình Muse đã đóng.'));
    win.on('show', () => this.emitToRenderer('muse:visibility', { laneId, visible: true }));
    win.on('hide', () => this.emitToRenderer('muse:visibility', { laneId, visible: false }));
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
      return { ok: true, laneId, created: true };
    } catch (error) {
      this.lanes.delete(laneId);
      if (!win.isDestroyed()) win.destroy();
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private flagWorkerUnavailable(workerId: string, error: string) {
    const accountId = this.accountForWorker(workerId);
    this.updateAccount(accountId, { status: 'error', lastError: error });
    const task = this.activeTaskByLane.get(workerId);
    if (task) this.emitToRenderer('muse:jobStatus', {
      ...task, laneId: workerId, status: 'running', error,
      stepText: 'Chờ đối soát Muse. Nạp kết quả đã tải hoặc hủy nếu Muse chưa nhận.'
    });
    void this._dispatchAvailableLanes();
  }

  async prepare(laneId = 'lane-1') {
    await this.ensure(laneId);
    const lane = this.lanes.get(laneId);
    if (lane && !lane.win.isDestroyed()) {
      this.emitToRenderer('muse:event', { laneId, type: 'ready', url: lane.win.webContents.getURL() });
    }
    return { ok: true, laneId };
  }

  async show(laneId = 'lane-1', visible = true) {
    await this.ensure(laneId);
    const lane = this.lanes.get(laneId);
    if (!lane || lane.win.isDestroyed()) return { ok: false };
    if (visible) {
      lane.win.show();
      lane.win.focus();
    } else {
      lane.win.hide();
    }
    return { ok: true, laneId, visible: Boolean(visible) };
  }

  send(laneId: string, payload: any): { ok: boolean; busy?: boolean; runId?: string; error?: string } {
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
    const triple: TaskTriple = { projectId: payload?.projectId, jobId, runId, sceneId: payload?.sceneId, accountId: this.accountForWorker(laneId), workerId: laneId, kind };
    this.runsByRunId.set(runId, triple);
    this.activeRunIdByJobId.set(jobId, runId);
    this.runCountByJobId.set(jobId, (this.runCountByJobId.get(jobId) || 0) + 1);
    this.activeTaskByLane.set(laneId, triple);
    lane.win.webContents.send('muse:command', { ...payload, jobId, runId });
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
          url: lane.win.webContents.getURL(),
          activeSlots: Array.from(lane.slots)
        });
      }
    }
    return result;
  }

  async recycle(laneId: string) {
    await this.kill(laneId);
    await this.ensure(laneId);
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
    const lane = this.lanes.get(laneId);
    if (lane && !lane.win.isDestroyed()) lane.win.destroy();
    this.lanes.delete(laneId);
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
    await this.ensure(laneId);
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
    for (const lane of this.lanes.values()) {
      if (!lane.win.isDestroyed()) lane.win.destroy();
    }
    this.lanes.clear();
  }
}
