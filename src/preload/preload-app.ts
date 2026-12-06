import { contextBridge, ipcRenderer } from 'electron';

function subscribe(channel: string, cb: (payload: any) => void) {
  const listener = (_event: unknown, payload: any) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('api', {
  menuAction: (action: string) => ipcRenderer.invoke('app:menuAction', action),
  reloadProject: (id: string) => ipcRenderer.invoke('projects:reload', id),
  store: {
    get: (key: string) => ipcRenderer.invoke('store:get', key),
    set: (key: string, val: unknown) => ipcRenderer.invoke('store:set', key, val),
    remove: (key: string) => ipcRenderer.invoke('store:remove', key)
  },
  secret: {
    set: (key: string, val: string) => ipcRenderer.invoke('secret:set', key, val),
    has: (key: string) => ipcRenderer.invoke('secret:has', key),
    getMasked: (key: string) => ipcRenderer.invoke('secret:getMasked', key)
  },
  media: {
    save: (projectId: string, kind: string, fileName: string, data: any) =>
      ipcRenderer.invoke('media:save', projectId, kind, fileName, data),
    resolve: (mediaId: string) => ipcRenderer.invoke('media:resolve', mediaId),
    readImage: (mediaId: string) => ipcRenderer.invoke('media:readImage', mediaId),
    saveSceneCopy: (request: { mediaId?: string; workName?: string; index: number }) =>
      ipcRenderer.invoke('media:saveSceneCopy', request),
    pickSample: (projectId: string) => ipcRenderer.invoke('media:pickSample', projectId),
    inspectSample: (projectId: string, mediaId: string) => ipcRenderer.invoke('media:inspectSample', projectId, mediaId),
    transcribeSample: (projectId: string, mediaId: string, language?: string) => ipcRenderer.invoke('media:transcribeSample', projectId, mediaId, language)
  },
  machineTraits: () => ipcRenderer.invoke('sys:machineTraits'),
  sysInfo: () => ipcRenderer.invoke('sys:info'),
  openBrowserLogin: (url: string) => ipcRenderer.invoke('sys:openBrowserLogin', url),
  pickFolder: (def?: string) => ipcRenderer.invoke('fs:pickFolder', def),
  defaultFolder: () => ipcRenderer.invoke('fs:defaultFolder'),
  saveToFolder: (folder: string, name: string, data: any, isBase64?: boolean) =>
    ipcRenderer.invoke('fs:saveToFolder', folder, name, data, isBase64),
  openPath: (target: string) => ipcRenderer.invoke('fs:openPath', target),
  fileExists: (target: string) => ipcRenderer.invoke('fs:fileExists', target),
  systemFont: () => ipcRenderer.invoke('font:system'),
  notify: (title: string, body: string) => ipcRenderer.invoke('sys:notify', title, body),

  proxyGet: (laneId: string) => ipcRenderer.invoke('proxy:get', laneId),
  proxySet: (laneId: string, cfg: unknown, partition?: string) => ipcRenderer.invoke('proxy:set', laneId, cfg, partition),
  proxyCheck: (cfg: unknown) => ipcRenderer.invoke('proxy:check', cfg),
  proxyGetPool: () => ipcRenderer.invoke('proxy:getPool'),
  proxySavePool: (lines: string[]) => ipcRenderer.invoke('proxy:savePool', lines),

  perfGet: () => ipcRenderer.invoke('perf:get'),
  perfSet: (cfg: unknown) => ipcRenderer.invoke('perf:set', cfg),

  license: {
    status: () => ipcRenderer.invoke('license:status'),
    activate: (token: string) => ipcRenderer.invoke('license:activate', token),
    deactivate: () => ipcRenderer.invoke('license:deactivate')
  },

  shopRead: (url: string, parallel = false, interactiveRetry = false) => ipcRenderer.invoke('shop:read', url, parallel, interactiveRetry),
  shopMusic: (url: string) => ipcRenderer.invoke('shop:music', url),
  shopStop: () => ipcRenderer.invoke('shop:stop'),
  shopBeginRead: () => ipcRenderer.invoke('shop:beginRead'),
  shopEndRead: () => ipcRenderer.invoke('shop:endRead'),
  shopStatus: () => ipcRenderer.invoke('shop:status'),
  shopShow: (visible: boolean, url?: string) => ipcRenderer.invoke('shop:show', visible, url),
  shopLogin: (platform: 'shopee' | 'tiktok') => ipcRenderer.invoke('shop:login', platform),
  onShopLoginStatus: (cb: (status: { platform: 'shopee' | 'tiktok'; status: 'ready' }) => void) => subscribe('shop:loginStatus', cb),
  shopImage: (url: string) => ipcRenderer.invoke('shop:image', url),
  onShopCaptcha: (cb: (p: any) => void) => subscribe('shop:captcha', cb),
  onShopVisibility: (cb: (p: { visible: boolean }) => void) => subscribe('shop:visibility', cb),

  driveStatus: () => ipcRenderer.invoke('drive:status'),
  driveConnect: () => ipcRenderer.invoke('drive:connect'),
  driveDisconnect: () => ipcRenderer.invoke('drive:disconnect'),
  driveOpenSheet: () => ipcRenderer.invoke('drive:openSheet'),
  driveSyncPending: () => ipcRenderer.invoke('drive:syncPending'),
  driveRecordLink: (input: unknown) => ipcRenderer.invoke('drive:recordLink', input),
  driveMarkDone: (sourceUrl: string, projectId?: string) => ipcRenderer.invoke('drive:markDone', sourceUrl, projectId),
  driveListLinks: () => ipcRenderer.invoke('drive:listLinks'),

  museEnsure: (laneId: string) => ipcRenderer.invoke('muse:ensure', laneId),
  musePrepare: (laneId: string) => ipcRenderer.invoke('muse:prepare', laneId),
  museShow: (laneId: string, visible: boolean, hideAfterLogin = false) => ipcRenderer.invoke('muse:show', laneId, visible, hideAfterLogin),
  museSetDockBounds: (bounds: { x: number; y: number; width: number; height: number } | null) =>
    ipcRenderer.invoke('muse:setDockBounds', bounds),
  museSend: (laneId: string, payload: unknown) => ipcRenderer.send('muse:send', laneId, payload),
  museCloseSlot: (laneId: string, slotId: string, hard?: boolean) =>
    ipcRenderer.invoke('muse:closeSlot', laneId, slotId, Boolean(hard)),
  museCloseLane: (laneId: string) => ipcRenderer.invoke('muse:closeLane', laneId),
  museOpenLanes: () => ipcRenderer.invoke('muse:openLanes'),
  museRecycle: (laneId: string) => ipcRenderer.invoke('muse:recycle', laneId),
  museReload: (laneId: string) => ipcRenderer.invoke('muse:reload', laneId),
  museKill: (laneId: string) => ipcRenderer.invoke('muse:kill', laneId),
  museFocus: (laneId: string) => ipcRenderer.invoke('muse:focus', laneId),
  museRestoredQueue: () => ipcRenderer.invoke('muse:restoredQueue'),
  museResumeRestoredQueue: () => ipcRenderer.invoke('muse:resumeRestoredQueue'),
  museEnqueueBatch: (jobs: unknown[]) => ipcRenderer.invoke('muse:enqueueBatch', jobs),
  museUnpinQueuedJob: (projectId: string, jobId: string, runId: string) => ipcRenderer.invoke('muse:unpinQueuedJob', projectId, jobId, runId),
  museCancelJob: (jobId: string, heldRunId?: string) => ipcRenderer.invoke('muse:cancelJob', jobId, heldRunId),
  museImportInterruptedResult: (projectId: string, jobId: string, runId: string) => ipcRenderer.invoke('muse:importInterruptedResult', projectId, jobId, runId),
  museImportResult: (jobId: string, runId: string) => ipcRenderer.invoke('muse:importResult', jobId, runId),
  museListUnassignedClips: () => ipcRenderer.invoke('muse:listUnassignedClips'),
  museDismissUnassignedClip: (clipId: string) => ipcRenderer.invoke('muse:dismissUnassignedClip', clipId),
  museAssignUnassignedClip: (clipId: string, jobId: string, runId: string) => ipcRenderer.invoke('muse:assignUnassignedClip', clipId, jobId, runId),
  museListUnassignedImages: () => ipcRenderer.invoke('muse:listUnassignedImages'),
  museAssignUnassignedImage: (imageId: string, jobId: string, runId: string) => ipcRenderer.invoke('muse:assignUnassignedImage', imageId, jobId, runId),
  museDiscardUnassignedImage: (imageId: string) => ipcRenderer.invoke('muse:discardUnassignedImage', imageId),
  museCancelAll: (projectId?: string) => ipcRenderer.invoke('muse:cancelAll', projectId),
  museAccounts: {
    getState: () => ipcRenderer.invoke('muse:accounts:state'),
    add: (name?: string) => ipcRenderer.invoke('muse:accounts:add', name),
    update: (id: string, patch: unknown) => ipcRenderer.invoke('muse:accounts:update', id, patch),
    remove: (id: string) => ipcRenderer.invoke('muse:accounts:remove', id),
    check: (id: string, confirmQuota = false) => ipcRenderer.invoke('muse:accounts:check', id, confirmQuota),
    setConcurrency: (n: number | null) => ipcRenderer.invoke('muse:accounts:setConcurrency', n),
    setAntiSpam: (patch: unknown) => ipcRenderer.invoke('muse:accounts:setAntiSpam', patch),
    onChanged: (cb: (p: any) => void) => subscribe('muse:accountsChanged', cb)
  },
  veoLogin: (laneId: string, force?: boolean) => ipcRenderer.invoke('veo:login', laneId, Boolean(force)),
  onMuseVisibility: (cb: (p: any) => void) => subscribe('muse:visibility', cb),
  onMuseLaneReset: (cb: (p: any) => void) => subscribe('muse:laneReset', cb),
  onMuseEvent: (cb: (p: any) => void) => subscribe('muse:event', cb),
  onMuseJobStatus: (cb: (p: any) => void) => subscribe('muse:jobStatus', cb),
  onMuseUnassignedClip: (cb: (p: any) => void) => subscribe('muse:unassignedClip', cb),
  onMuseUnassignedImage: (cb: (p: any) => void) => subscribe('muse:unassignedImage', cb),
  onMuseVideoCaptured: (cb: (p: any) => void) => subscribe('muse:videoCaptured', cb),
  onMuseImageCaptured: (cb: (p: any) => void) => subscribe('muse:imageCaptured', cb),

  agentChat: (request: unknown) => ipcRenderer.invoke('ai:agentChat', request),
  agentTranscribe: (audio: ArrayBuffer) => ipcRenderer.invoke('ai:agentTranscribe', audio),
  // Tài khoản Muse RIÊNG cho agent (việc chữ) — tách riêng với lane Muse
  // làm video. Xem MuseAgentModule.
  museAgent: {
    getState: () => ipcRenderer.invoke('muse-agent:state'),
    setAccount: (id: string) => ipcRenderer.invoke('muse-agent:setAccount', id),
    clearAccount: () => ipcRenderer.invoke('muse-agent:clearAccount'),
    ensure: () => ipcRenderer.invoke('muse-agent:ensure'),
    hide: () => ipcRenderer.invoke('muse-agent:hide'),
    chat: (prompt: string, opts?: unknown) => ipcRenderer.invoke('muse-agent:chat', prompt, opts),
    cancel: () => ipcRenderer.invoke('muse-agent:cancel'),
    check: () => ipcRenderer.invoke('muse-agent:check'),
    onChanged: (cb: (p: any) => void) => subscribe('muse-agent:changed', cb),
    onManual: (cb: (p: any) => void) => subscribe('muse-agent:manual', cb),
    onSent: (cb: (p: any) => void) => subscribe('muse-agent:sent', cb),
    onLoginReady: (cb: (p: any) => void) => subscribe('muse-agent:loginReady', cb),
    onOnboarding: (cb: (p: any) => void) => subscribe('muse-agent:onboarding', cb),
    onUnknown: (cb: (p: any) => void) => subscribe('muse-agent:unknown', cb)
  },
  ttsProviders: () => ipcRenderer.invoke('tts:providers'),
  ttsStatus: () => ipcRenderer.invoke('tts:status'),
  voiceServers: {
    check: () => ipcRenderer.invoke('tts:checkServers'),
    ensureCit: () => ipcRenderer.invoke('tts:ensureCit')
  },
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    openDownload: (url: string) => ipcRenderer.invoke('update:openDownload', url)
  },
  ttsVoices: () => ipcRenderer.invoke('tts:voices'),
  ttsVoicesDetailed: () => ipcRenderer.invoke('tts:voicesDetailed'),
  ttsSynthesize: (opts: unknown) => ipcRenderer.invoke('tts:synthesize', opts),

  ffmpeg: {
    write: (name: string, data: any) => ipcRenderer.invoke('ffmpeg:write', name, data),
    read: (name: string) => ipcRenderer.invoke('ffmpeg:read', name),
    stageLut: (mediaId: string, workName: string) => ipcRenderer.invoke('ffmpeg:stageLut', mediaId, workName),
    remove: (name: string) => ipcRenderer.invoke('ffmpeg:remove', name),
    run: (args: string[], jobId?: string) => ipcRenderer.invoke('ffmpeg:run', args, jobId),
    probeDuration: (target: string) => ipcRenderer.invoke('ffmpeg:probeDuration', target),
    measureLoudness: (target: string, targetLufs?: number) =>
      ipcRenderer.invoke('ffmpeg:measureLoudness', target, targetLufs),
    exportToFolder: (workName: string, folder: string, outName: string, extras?: { projectSubfolder?: string; caption?: string; coverBase64?: string; coverMediaId?: string; sceneClips?: Array<{ mediaId?: string; workName?: string }> }) =>
      ipcRenderer.invoke('ffmpeg:exportToFolder', workName, folder, outName, extras),
    extractLastFrame: (target: string) => ipcRenderer.invoke('ffmpeg:extractLastFrame', target)
  },
  onFfmpegProgress: (cb: (p: any) => void) => subscribe('ffmpeg:progress', cb),

  autovideo: {
    list: () => ipcRenderer.invoke('autovideo:list'),
    checkEnv: () => ipcRenderer.invoke('autovideo:checkEnv'),
    download: (url: string) => ipcRenderer.invoke('autovideo:download', url),
    importLocal: () => ipcRenderer.invoke('autovideo:importLocal'),
    importArticle: (url: string) => ipcRenderer.invoke('autovideo:importArticle', url),
    setCopyright: (jobId: string, status: string, note: string) =>
      ipcRenderer.invoke('autovideo:setCopyright', jobId, status, note),
    transcribe: (jobId: string, model?: string, language?: string) =>
      ipcRenderer.invoke('autovideo:transcribe', jobId, model, language),
    saveTranscript: (jobId: string, transcript: any[]) =>
      ipcRenderer.invoke('autovideo:saveTranscript', jobId, transcript),
    renderDraft: (opts: unknown) => ipcRenderer.invoke('autovideo:renderDraft', opts)
  },

  publish: {
    list: () => ipcRenderer.invoke('publish:list'),
    add: (item: unknown) => ipcRenderer.invoke('publish:add', item),
    remove: (id: string) => ipcRenderer.invoke('publish:remove', id),
    runNow: (id: string) => ipcRenderer.invoke('publish:runNow', id),
    syncMetrics: (id: string) => ipcRenderer.invoke('publish:syncMetrics', id)
  },

  ai: {
    skillsList: () => ipcRenderer.invoke('ai:skillsList'),
    skillsSave: (skills: unknown[]) => ipcRenderer.invoke('ai:skillsSave', skills),
    skillsImportMd: () => ipcRenderer.invoke('ai:skillsImportMd'),
    open: (provider: string) => ipcRenderer.invoke('ai:open', provider),
    hide: (provider: string) => ipcRenderer.invoke('ai:hide', provider),
    sendTask: (opts: unknown) => ipcRenderer.invoke('ai:sendTask', opts),
    generateScript: (opts: unknown) => ipcRenderer.invoke('ai:generateScript', opts),
    cancelTask: (requestId: string) => ipcRenderer.invoke('ai:cancelTask', requestId),
    onPromptStatus: (cb: (p: any) => void) => subscribe('ai:promptStatus', cb),
    onAction: (cb: (p: any) => void) => subscribe('ai:action', cb)
  },

  appendLog: (line: string) => ipcRenderer.send('log:append', line),
  saveReport: (data: unknown) => ipcRenderer.invoke('log:saveReport', data),
  modules: () => ipcRenderer.invoke('core:modules'),
  appVersion: '1.0.0'
});
