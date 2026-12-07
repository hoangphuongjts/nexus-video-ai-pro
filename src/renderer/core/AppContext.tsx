import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  applyAiActionToProjects,
  enqueueAiProposal,
  sceneProposalRevision,
  type PendingAiProposal,
  applyCapturedClipToProjects,
  applyCapturedImageToProjects,
  applyQuickJobStatusToProjects,
  resolveCastIds,
  resolveStepNavigation,
  restoreProjectsState,
  updateProjectInList,
  type CapturedProjectClip
} from '../../shared/projectState';
import type { MarketingRoomState } from '../../shared/marketingRoom';
import { completeTask, failTask, createEmptyRoom, mergeRooms, normalizeRoom, reconcileRoomOnRestart } from '../../shared/marketingRoom';
import { applyMuseJobStatusToRooms } from '../modules/ai/marketingExecutor';
import { queueMuseScenes } from '../modules/workflow/museSceneJobs';
import { buildCloneProductions } from '../modules/workflow/cloneProductions';
import { nextStudioAutoStep, pauseStudioAutoWithoutScript, type StudioAutoRun } from '../modules/workflow/studioAutoCreate';

export type ProjectMode = 'quick' | 'detail' | 'clone';

export interface ProductState {
  url: string;
  quickLinks: string;
  title: string;
  price: string;
  description: string;
  images: string[];
  lockedImages: string[];
}

export interface CharacterRef {
  id: string;
  name: string;
  gender: 'Nữ' | 'Nam' | 'Khác';
  age: string;
  region: 'Miền Bắc (Hà Nội)' | 'Miền Nam (Sài Gòn)' | 'Miền Tây';
  voice: string;
  voiceBinding?: { provider: ScriptConfig['ttsProvider']; voiceId: string; name: string };
  mood: string;
  appearance: string;
  faceDescription: string;
  faceImages: string[];
  seed: string;
  isAnimalSpeaking?: boolean;
  locked: boolean;
  faceLocked: boolean;
}

export interface SceneDialogueLine {
  id: string;
  speakerId?: string;
  speakerName?: string;
  text: string;
  startSec?: number;
  endSec?: number;
}

export interface SceneItem {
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
  lastError?: string;
  status: 'pending' | 'image_done' | 'video_done';
}

export interface BackgroundRef {
  id: string;
  name: string;
  description: string;
  imageUrl?: string;
  mediaId?: string;
}

export interface MergeConfig {
  trimSilence: boolean;
  subEnabled: boolean;
  subStyle: 'TikTok' | 'Cổ điển' | 'Nền đen';
  subColor: 'Trắng' | 'Vàng';
  subSize?: 'small' | 'medium' | 'large';
  subPosition?: 'top' | 'middle' | 'bottom';
  endCardText: string;
  logoWorkName: string;
  logoMediaId?: string;
  logoPos: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  logoEnabled?: boolean;
  playbackSpeed: '1' | '1.15' | '1.25';
  audioProfile: 'standard' | 'whiteboard';
  voiceSource?: 'auto' | 'clip' | 'tts' | 'file' | 'none';
  originalAudioVolume?: number;
  lut?: { name: string; mediaId: string };
  bgmTitle: string;
  bgmFileName: string;
  bgmMediaId?: string;
  bgmVolume: number;
  manualVoiceFile: string;
  manualVoiceMediaId?: string;
  caption: string;
  coverImageUrl?: string;
  useProjectSubfolder?: boolean;
  saveSceneClips?: boolean;
  outputProfile?: 'full-hd' | 'compact';
  coverStyle?: import('../modules/workflow/studioCover').StudioCoverStyle;
  coverLayout?: import('../modules/workflow/studioCover').StudioCoverLayout;
  coverHeadline?: string;
  coverSubtitle?: string;
  excludedSceneIds?: string[];
}

export interface PresetTemplate {
  id: string;
  name: string;
  scriptCfgPatch: Partial<ScriptConfig>;
  mergeCfgPatch?: Partial<MergeConfig>;
}

export interface ScriptConfig {
  template: string;
  cameraMode: 'Lộ mặt' | 'POV';
  animalSpeaking: boolean;
  visualStyle: string;
  mood: string;
  generalIdea: string;
  hasDialogue: boolean;
  language: string;
  region: string;
  voiceName: string;
  voiceId?: string;
  ttsProvider: 'vieneu' | 'elevenlabs' | 'cit' | 'windows';
  speed: 'Chậm rãi' | 'Vừa' | 'Nhanh';
  hookType: string;
  ctaType: string;
  speechStyle: 'Tự nhiên' | 'Lồng tiếng' | 'Nguyên văn';
  reviewDialogueNatural: boolean;
  sceneCount: number;
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:3' | '3:4';
  preferredAccountId?: string;
}

export interface QuickProduct {
  id: string;
  url: string;
  /** URL gốc đã dán (VD link affiliate.shopee.vn) — url là URL đã resolve về
   * trang sản phẩm thật. Giữ cả hai để kiểm tra param affiliate còn nguyên. */
  sourceUrl?: string;
  title: string;
  price: string;
  /** Giá đã chuẩn hoá về số (đồng) — dùng để so sánh/sắp xếp, hiển thị vẫn dùng price. */
  priceValue?: number;
  description: string;
  images: string[];
  uploadedImages?: string[];
  selectedImages: string[];
  note: string;
  backgroundId?: string;
  /** Hoa hồng affiliate tách từ dòng dán, VD "12% = 22.680đ" — chỉ hiển thị, không gửi cho Muse. */
  commission?: string;
}

interface MuseQueueWait {
  jobId: string;
  projectId: string;
  runId?: string;
  pinned: boolean;
  reason: string;
}

type MuseQueueSnapshot = { waitingJobs?: MuseQueueWait[] };

export interface QuickJob {
  promptBatch?: { images: string[]; aspectRatio: ScriptConfig['aspectRatio']; preferredAccountId: string };
  heldForStart?: boolean;
  id: string;
  awaitingReconcile?: boolean;
  portraitCharacterId?: string;
  portraitAngle?: string;
  portraitImageUrl?: string;
  portraitReviewed?: boolean;
  runId?: string;
  sceneId?: string;
  kind?: 'image' | 'video';
  prompt?: string;
  productId: string;
  cloneBackground?: CloneBackground;
  variantIndex?: number;
  laneId?: string;
  accountId?: string;
  startedAtMs?: number;
  finishedAtMs?: number;
  title: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'canceled' | 'interrupted';
  progress: number;
  eta: string;
  stepText: string;
  error?: string;
  workName?: string;
}

export interface UnassignedClip {
  id: string;
  laneId: string;
  name: string;
  workName: string;
  reason?: string;
  mediaId?: string;
  mediaUrl?: string;
  sourceJobId?: string;
  sourceRunId?: string;
}

export interface UnassignedImage {
  id: string;
  projectId?: string;
  laneId: string;
  name: string;
  workName: string;
  imageUrl: string;
  reason?: string;
}

export interface CloneProduct {
  id: string;
  url?: string;
  title: string;
  price: string;
  description?: string;
  images: string[];
  selectedImages: string[];
  scriptText: string;
}

export interface CloneBackground {
  id: string;
  description: string;
  mediaId?: string;
}

export interface ProjectData {
  id: string;
  name: string;
  mode: ProjectMode;
  product: ProductState;
  // @deprecated Chỉ giữ để migration project cũ (xem resolveCastIds trong
  // projectState.ts). Danh sách nhân vật chuẩn nay là castCharacterIds —
  // không giới hạn số lượng, UI không ghi 2 slot này nữa.
  selectedChar1Id: string;
  selectedChar2Id: string;
  castCharacterIds?: string[];
  bgMode: 'ai' | 'reference';
  bgId?: string;
  bgName?: string;
  bgDescription?: string;
  bgImage: string;
  bgMediaId?: string;
  studioStep?: 'step1' | 'step2' | 'step3' | 'step4';
  studioView?: 'scenes' | 'merge';
  studioAutoRun?: StudioAutoRun;
  cloneProduction?: { parentId: string; productId: string; backgroundId?: string; sceneIds: string[] };
  quickScriptInput?: string;
  quickScriptDraft?: { aspectRatio: ScriptConfig['aspectRatio']; hasDialogue: boolean; sceneCount?: number; scenes: SceneItem[] };
  pendingAiProposals?: PendingAiProposal[];
  scriptResponseTimings?: Array<{ requestId: string; durationMs: number }>;
  commonStylePrompt?: string;
  agentMessages?: Array<{ role: 'user' | 'assistant'; text: string }>;
  agentWork?: { id: string; brief: string; proposal?: unknown; baseline?: string; error?: string; sceneIds?: string[]; output?: string };
  /** Phòng Marketing 10 agent của dự án (nhiệm vụ, agent, bàn giao). */
  marketingRoom?: MarketingRoomState;
  scriptCfg: ScriptConfig;
  mergeCfg?: MergeConfig;
  scenes: SceneItem[];
  capturedClips: CapturedProjectClip[];
  quickProducts: QuickProduct[];
  quickDraft?: { productLines: string; variants: number };
  quickMergeVariantKey?: string;
  quickMergeContent?: Record<string, Partial<MergeConfig>>;
  autoExportQuick?: boolean;
  autoExportLocalVoice?: boolean;
  quickJobs: QuickJob[];
  cloneSampleVideo: {
    name: string;
    mediaId?: string;
    url?: string;
    inspection?: {
      durationSec: number;
      hasAudio: boolean;
      cutsSec: number[];
      scannedSec: number;
      frames?: Array<{ startSec: number; endSec: number; atSec: number; imageDataUrl?: string }>;
    };
    transcript?: { language: string; scannedSec: number; segments: Array<{ startSec: number; endSec: number; text: string }> };
  };
  cloneNotes?: string;
  cloneTranscriptLanguage?: '' | 'vi' | 'en';
  cloneUseTranscript?: boolean;
  cloneDraftProduct?: string;
  cloneProducts: CloneProduct[];
  cloneBackgrounds?: CloneBackground[];
  updatedAt: string;
}

export interface CompletedVideoItem {
  id: string;
  projectId?: string;
  mergeVariantKey?: string;
  studioRunId?: string;
  cloneJobId?: string;
  mergePreviewSignature?: string;
  captionPath?: string;
  coverPath?: string;
  title: string;
  path: string;
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:3' | '3:4';
  durationSec: number;
  mergeDurationMs?: number;
  voiceDurationMs?: number;
  lufs?: number;
  truePeak?: number;
  silentAudio?: boolean;
  audioProfile?: 'standard' | 'whiteboard';
  caption: string;
  createdAt: string;
}

export interface LogEntry {
  id: string;
  time: string;
  level: 'info' | 'warning' | 'error';
  message: string;
}

function createEmptyProject(id: string, name: string, mode: ProjectMode): ProjectData {
  return {
    id,
    name,
    mode,
    autoExportQuick: mode === 'quick',
    autoExportLocalVoice: mode === 'quick',
    product: { url: '', quickLinks: '', title: '', price: '', description: '', images: [], lockedImages: [] },
    selectedChar1Id: 'char-1',
    selectedChar2Id: '',
    castCharacterIds: ['char-1'],
    bgMode: 'ai',
    bgId: '',
    bgName: '',
    bgDescription: '',
    bgImage: '',
    bgMediaId: '',
    scriptCfg: {
      template: 'Review sản phẩm',
      cameraMode: 'Lộ mặt',
      animalSpeaking: false,
      visualStyle: 'Vlog thực tế',
      mood: 'Tự nhiên, điềm đạm',
      generalIdea: '',
      hasDialogue: true,
      language: 'Tiếng Việt',
      region: 'Miền Bắc (Hà Nội)',
      voiceName: 'Nữ Hà Nội (Bạn bè)',
      voiceId: 'Trúc Ly',
      ttsProvider: 'vieneu',
      speed: 'Vừa',
      hookType: 'Tự chọn (AI quyết định)',
      ctaType: 'Xem ở góc trái',
      speechStyle: 'Tự nhiên',
      reviewDialogueNatural: true,
      sceneCount: 6,
      aspectRatio: '9:16'
    },
    mergeCfg: {
      trimSilence: true,
      subEnabled: true,
      subStyle: 'TikTok',
      subColor: 'Trắng',
      endCardText: '',
      logoWorkName: '',
      logoPos: 'top-right',
      playbackSpeed: '1',
      audioProfile: 'standard',
      bgmTitle: '',
      bgmFileName: '',
      bgmVolume: 0.2,
      manualVoiceFile: '',
      caption: ''
    },
    scenes: [],
    capturedClips: [],
    quickProducts: [],
    quickJobs: [],
    cloneSampleVideo: { name: '' },
    cloneProducts: [],
    updatedAt: new Date().toISOString()
  };
}

interface AppContextValue {
  activeTab: string;
  setActiveTab: (id: string) => void;
  studioView: 'scenes' | 'merge';
  setStudioView: (v: 'scenes' | 'merge') => void;
  studioStep: 'step1' | 'step2' | 'step3' | 'step4';
  setStudioStep: (s: 'step1' | 'step2' | 'step3' | 'step4') => void;
  selectedSceneId: string;
  setSelectedSceneId: (id: string) => void;
  navigateToStep: (step: string, targetProjectId?: string) => { ok: boolean; reason?: string };
  saveStatus: 'saved' | 'saving' | 'error';
  saveErrorMsg: string;
  reloadProject: (id: string) => Promise<{ ok: boolean; error?: string }>;
  canAccessTab: (id: string) => { allowed: boolean; reason?: string };
  sysInfo: any;
  outputFolder: string;
  setOutputFolder: (f: string) => void;

  projects: ProjectData[];
  activeProjectId: string;
  setActiveProjectId: (id: string) => void;
  queueCloneProductions: (project: ProjectData) => void;
  createNewProject: (mode: ProjectMode, preset?: Pick<PresetTemplate, 'scriptCfgPatch' | 'mergeCfgPatch'>) => void;
  closeProject: (id: string) => void;
  showNewProjectModal: boolean;
  setShowNewProjectModal: (v: boolean) => void;

  projectMode: ProjectMode;
  setProjectMode: (m: ProjectMode) => void;
  product: ProductState;
  setProduct: React.Dispatch<React.SetStateAction<ProductState>>;

  characters: CharacterRef[];
  setCharacters: (next: CharacterRef[]) => void;
  castCharacterIds: string[];
  setCastCharacterIds: (ids: string[]) => void;
  addCharacterToCast: (id: string) => void;
  removeCharacterFromCast: (id: string) => void;
  showMuseAccountDrawer: boolean;
  museAccountAnchor: HTMLButtonElement | null;
  setMuseAccountAnchor: (anchor: HTMLButtonElement | null) => void;
  aiPromptStatus: { ok: boolean; requestId?: string; projectId?: string; provider?: string; message?: string } | null;
  setAiPromptStatus: (s: { ok: boolean; requestId?: string; projectId?: string; provider?: string; message?: string } | null) => void;

  bgMode: 'ai' | 'reference';
  setBgMode: (m: 'ai' | 'reference') => void;
  bgImage: string;
  setBgImage: (img: string) => void;
  backgrounds: BackgroundRef[];
  setBackgrounds: (next: BackgroundRef[]) => void;
  presets: PresetTemplate[];
  setPresets: (next: PresetTemplate[]) => void;
  publishDraftSeed: { title: string; description: string; videoPath: string } | null;
  setPublishDraftSeed: (seed: { title: string; description: string; videoPath: string } | null) => void;
  createPublishDraftFromVideo: (video: CompletedVideoItem) => void;

  scriptCfg: ScriptConfig;
  setScriptCfg: React.Dispatch<React.SetStateAction<ScriptConfig>>;

  scenes: SceneItem[];
  setScenes: React.Dispatch<React.SetStateAction<SceneItem[]>>;
  capturedClips: CapturedProjectClip[];

  activeProject: ProjectData;
  updateProjectById: (projectId: string, updater: (p: ProjectData) => ProjectData) => void;

  /** Phòng Marketing CHUNG cho mọi dự án (10 agent dùng chung). */
  marketingRoom: MarketingRoomState;
  updateMarketingRoom: (updater: (r: MarketingRoomState) => MarketingRoomState) => void;
  /** Việc đang chọn + khung Ghép đang mở trong tab AI Agent — để ở context
   * (không phải state cục bộ của AgentWorkspace) vì tab remount theo dự án
   * đang chọn: mở khung Ghép của dự án khác mà mất trạng thái thì khung
   * không bao giờ hiện. */
  marketingSelectedTaskId: string | null;
  setMarketingSelectedTaskId: (id: string | null) => void;
  marketingMergeTaskId: string | null;
  setMarketingMergeTaskId: (id: string | null) => void;

  pendingAiAction: any;
  setPendingAiAction: (cmd: any, expectedSceneRevision?: string) => void;
  confirmAiAction: (marketingTaskId?: string) => void;
  discardMarketingAiAction: (projectId: string, taskId: string) => void;

  completedVideos: CompletedVideoItem[];
  completedVideosLoaded: boolean;
  addCompletedVideo: (item: CompletedVideoItem) => void;

  museQueueWaitByJobId: ReadonlyMap<string, MuseQueueWait>;
  unassignedClips: UnassignedClip[];
  assignUnassignedClip: (clipId: string, targetProjectId: string) => void;
  dismissUnassignedClip: (clipId: string) => Promise<{ ok: boolean; error?: string }>;
  assignUnassignedClipToJob: (clipId: string, jobId: string, runId: string) => Promise<{ ok: boolean; error?: string }>;

  unassignedImages: UnassignedImage[];
  assignUnassignedImage: (imageId: string, jobId: string, runId: string) => void;
  discardUnassignedImage: (imageId: string) => void;

  logs: LogEntry[];
  setLogs: React.Dispatch<React.SetStateAction<LogEntry[]>>;
  addLog: (msg: string, level?: 'info' | 'warning' | 'error') => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [activeTab, setActiveTab] = useState('step1');
  const [selectedSceneId, setSelectedSceneId] = useState('');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [saveErrorMsg, setSaveErrorMsg] = useState('');
  const [sysInfo, setSysInfo] = useState<any>(null);
  const [outputFolder, setOutputFolder] = useState('');
  const [logs, setLogs] = useState<LogEntry[]>([]);

  const [readyForRestoredMuseQueue, setReadyForRestoredMuseQueue] = useState(false);
  const [projects, setProjects] = useState<ProjectData[]>([createEmptyProject('proj-1', 'Dự án 1', 'detail')]);
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const [activeProjectId, setActiveProjectIdState] = useState('proj-1');
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [museAccountAnchor, setMuseAccountAnchor] = useState<HTMLButtonElement | null>(null);
  const showMuseAccountDrawer = museAccountAnchor !== null;
  const [aiPromptStatus, setAiPromptStatus] = useState<{ ok: boolean; requestId?: string; projectId?: string; provider?: string; message?: string } | null>(null);
  const [publishDraftSeed, setPublishDraftSeed] = useState<{ title: string; description: string; videoPath: string } | null>(null);
  const [backgrounds, setBackgroundsState] = useState<BackgroundRef[]>([
    {
      id: 'bg-studio-minimal',
      name: 'Phòng Studio Tối Giản',
      description: 'Ánh sáng mềm ban ngày, bàn gỗ sáng màu, nền tường trung tính sạch sẽ',
      imageUrl: ''
    },
    {
      id: 'bg-living-warm',
      name: 'Phòng Khách Ấm Cúng',
      description: 'Ánh sáng vàng ấm, cây xanh trang trí, không gian gia đình hiện đại',
      imageUrl: ''
    }
  ]);
  const [presets, setPresetsState] = useState<PresetTemplate[]>([
    {
      id: 'preset-tiktok-review',
      name: 'Review TikTok 9:16 (-14 LUFS)',
      scriptCfgPatch: { aspectRatio: '9:16', sceneCount: 6, visualStyle: 'Review sản phẩm' },
      mergeCfgPatch: { subEnabled: true, subStyle: 'TikTok', audioProfile: 'standard' }
    },
    {
      id: 'preset-yt-detail',
      name: 'YouTube Ngang 16:9 (-14 LUFS)',
      scriptCfgPatch: { aspectRatio: '16:9', sceneCount: 8, visualStyle: 'Điện ảnh' },
      mergeCfgPatch: { subEnabled: true, subStyle: 'Cổ điển', audioProfile: 'standard' }
    }
  ]);

  const [characters, setCharactersState] = useState<CharacterRef[]>([
    {
      id: 'char-1',
      name: 'MC Nữ Hà Nội',
      gender: 'Nữ',
      age: '24',
      region: 'Miền Bắc (Hà Nội)',
      voice: 'Nữ Hà Nội (Bạn bè)',
      mood: 'Tự nhiên, điềm đạm',
      appearance: 'Cô gái Việt Nam 24 tuổi, tóc ngang vai, áo blazer trắng, ánh sáng studio tự nhiên',
      faceDescription: 'Khuôn mặt trái xoan, mắt to, nụ cười thân thiện, không biến đổi qua các cảnh',
      faceImages: [],
      seed: '482910',
      locked: true,
      faceLocked: true
    }
  ]);
  const [completedVideos, setCompletedVideos] = useState<CompletedVideoItem[]>([]);
  const [completedVideosLoaded, setCompletedVideosLoaded] = useState(false);
  const charactersRef = useRef(characters);
  charactersRef.current = characters;

  const addLog = useCallback((message: string, level: 'info' | 'warning' | 'error' = 'info') => {
    const entry: LogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: new Date().toLocaleTimeString('vi-VN'),
      level,
      message
    };
    setLogs((prev) => [entry, ...prev].slice(0, 300));
    (window as any).api?.appendLog?.(`[${level.toUpperCase()}] ${message}`);
  }, []);

  const persistProjects = useCallback(async (nextProjects: ProjectData[], nextActiveId?: string) => {
    const api = (window as any).api;
    setSaveStatus('saving');
    try {
      const ops: Promise<any>[] = [];
      if (api?.store?.set) {
        ops.push(api.store.set('projects:list', nextProjects));
        if (nextActiveId) ops.push(api.store.set('projects:activeId', nextActiveId));
      }
      const results = await Promise.all(ops);
      if (results.some((r) => r === false)) {
        setSaveStatus('error');
        setSaveErrorMsg('Không thể lưu dự án xuống đĩa');
        addLog('Cảnh báo: Không thể lưu dữ liệu dự án xuống ổ đĩa.', 'error');
        return false;
      } else {
        setSaveStatus('saved');
        setSaveErrorMsg('');
        return Boolean(api?.store?.set);
      }
    } catch (err: any) {
      setSaveStatus('error');
      setSaveErrorMsg(err?.message || 'I/O error');
      addLog(`Lỗi lưu dữ liệu dự án: ${err?.message || 'I/O error'}`, 'error');
      return false;
    }
  }, [addLog]);

  const reloadProject = useCallback(async (id: string) => {
    const before = projectsRef.current;
    const current = before.find((project) => project.id === id);
    if (!current) return { ok: false, error: 'Dự án đã đóng.' };
    if (!await persistProjects(before)) return { ok: false, error: 'Chưa lưu được thay đổi. Dự án vẫn đang mở.' };

    try {
      const api = (window as any).api;
      const result = await api.reloadProject(id);
      const saved = result?.project as ProjectData | undefined;
      if (!result?.ok || !saved || saved.id !== id || !Array.isArray(saved.scenes) || !Array.isArray(saved.quickJobs)) {
        return { ok: false, error: result?.error || 'Dữ liệu dự án đã lưu không hợp lệ.' };
      }

      // Media or job status can arrive while the disk read is in flight.
      setProjects((latest) => latest.map((project) => project === current ? saved : project));
      return { ok: true };
    } catch {
      return { ok: false, error: 'Không tải lại được dự án.' };
    }
  }, [persistProjects]);

  const updateProjectById = useCallback(
    (targetProjectId: string, updater: (p: ProjectData) => ProjectData) => {
      setProjects((prev) => {
        const next = updateProjectInList(prev, targetProjectId, updater);
        persistProjects(next);
        return next;
      });
    },
    [persistProjects]
  );

  const studioAutoSubmissions = useRef(new Set<string>());
  const [studioAutoSubmissionVersion, setStudioAutoSubmissionVersion] = useState(0);
  useEffect(() => {
    const api = (window as any).api;
    for (const project of projects) {
      const run = project.studioAutoRun;
      if (!run || run.status !== 'running' || studioAutoSubmissions.current.has(project.id)) continue;
      const step = nextStudioAutoStep(project, run);
      const updateRun = (patch: Partial<ProjectData>) => updateProjectById(project.id, (current) =>
        current.studioAutoRun?.id === run.id && current.studioAutoRun.status === 'running' ? { ...current, ...patch } : current
      );
      const pause = (reason: string) => {
        updateRun({ studioAutoRun: { ...run, status: 'paused', reason } });
        addLog('[Tự động tạo] ' + project.name + ': ' + reason, 'warning');
      };
      if (step.type === 'pause') pause(step.reason);
      if (step.type === 'ready') {
        updateRun({ studioAutoRun: { ...run, status: 'ready' }, studioStep: 'step4', studioView: 'merge' });
        addLog('[Tự động tạo] ' + project.name + ' đã có đủ clip để ghép và xuất.');
      }
      if (step.type === 'approve-images') {
        const ids = new Set(step.scenes.map(({ id }) => id));
        updateProjectById(project.id, (current) => current.studioAutoRun?.id === run.id && current.studioAutoRun.status === 'running'
          ? { ...current, scenes: current.scenes.map((scene) =>
            ids.has(scene.id) && (scene.imageUrl || scene.imageMediaId) ? { ...scene, imageApproved: true } : scene) }
          : current);
      }
      if (step.type !== 'queue') continue;
      if (!api?.museEnqueueBatch) {
        pause('Hàng đợi Muse chưa sẵn sàng.');
        continue;
      }
      studioAutoSubmissions.current.add(project.id);
      updateRun({ studioView: 'scenes', studioStep: step.kind === 'image' ? 'step2' : 'step3' });
      void queueMuseScenes(api, project, characters, step.scenes, step.kind, updateProjectById, undefined, backgrounds)
        .catch((error) => pause(error instanceof Error ? error.message : 'Không xếp được hàng đợi Muse.'))
        .finally(() => {
          studioAutoSubmissions.current.delete(project.id);
          setStudioAutoSubmissionVersion((version) => version + 1);
        });
    }
  }, [projects, characters, backgrounds, updateProjectById, addLog, studioAutoSubmissionVersion]);

  // --- Phòng Marketing chung (1 phòng, 10 agent, mọi dự án) ---
  const [marketingRoom, setMarketingRoomState] = useState<MarketingRoomState>(() => createEmptyRoom());
  const marketingRoomRef = useRef(marketingRoom);
  marketingRoomRef.current = marketingRoom;
  const [marketingSelectedTaskId, setMarketingSelectedTaskId] = useState<string | null>(null);
  const [marketingMergeTaskId, setMarketingMergeTaskId] = useState<string | null>(null);
  const persistMarketingRoom = useCallback(async (nextRoom: MarketingRoomState) => {
    const api = (window as any).api;
    try {
      await api?.store?.set?.('marketing:room', nextRoom);
    } catch (err: any) {
      addLog(`Lỗi lưu phòng Marketing: ${err?.message || 'I/O error'}`, 'error');
    }
  }, [addLog]);
  const updateMarketingRoom = useCallback(
    (updater: (r: MarketingRoomState) => MarketingRoomState) => {
      setMarketingRoomState((prev) => {
        const next = updater(prev);
        if (next !== prev) void persistMarketingRoom(next);
        return next;
      });
    },
    [persistMarketingRoom]
  );

  const updateActiveProject = useCallback(
    (updater: (p: ProjectData) => ProjectData) => {
      updateProjectById(activeProjectId, updater);
    },
    [activeProjectId, updateProjectById]
  );

  const [museQueueWaitByJobId, setMuseQueueWaitByJobId] = useState<ReadonlyMap<string, MuseQueueWait>>(new Map());
  const [unassignedClips, setUnassignedClips] = useState<UnassignedClip[]>([]);
  const [unassignedImages, setUnassignedImages] = useState<UnassignedImage[]>([]);
  const activeProjectIdRef = useRef(activeProjectId);
  activeProjectIdRef.current = activeProjectId;

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0];
  const pendingAiAction = activeProject.pendingAiProposals?.[0]?.command || null;
  const setPendingAiAction = useCallback((cmd: any, expectedSceneRevision?: string) => {
    const projectId = cmd?.lockedProjectId || cmd?.targetProjectId || cmd?.projectId || activeProjectIdRef.current;
    const target = projectsRef.current.find((project) => project.id === projectId);
    if (!target || (cmd && typeof cmd.action !== 'string')) return;
    const dismissed = cmd ? undefined : target.pendingAiProposals?.[0];
    if (!cmd && !dismissed) return;
    const proposal = cmd && {
      id: crypto.randomUUID(),
      sceneRevision: cmd.action === 'create_scenes' ? (expectedSceneRevision ?? sceneProposalRevision(target.scenes)) : undefined,
      command: { ...cmd, lockedProjectId: projectId, targetProjectId: projectId, projectId }
    };
    updateProjectById(projectId, (project) => {
      const next = {
        ...project,
        pendingAiProposals: proposal
          ? enqueueAiProposal(project.pendingAiProposals, proposal)
          : (project.pendingAiProposals || []).filter((item) => item.id !== dismissed?.id)
      };
      return dismissed?.command.action === 'create_scenes'
        ? pauseStudioAutoWithoutScript(next, 'Đã hủy đề xuất kịch bản. Bấm Tiếp tục tự động để lập lại.')
        : next;
    });
    const taskId = dismissed?.command.marketingTaskId;
    if (taskId) updateMarketingRoom((room) => failTask(room, taskId, 'Người dùng đã hủy đề xuất kịch bản.'));
  }, [updateProjectById, updateMarketingRoom]);

  const discardMarketingAiAction = (projectId: string, taskId: string) => updateProjectById(projectId, (project) => ({
    ...project, pendingAiProposals: (project.pendingAiProposals || []).filter(({ command }) => command.marketingTaskId !== taskId)
  }));

  const studioStep = activeProject.studioStep || 'step1';
  const studioView = activeProject.studioView || 'scenes';
  const setStudioStep = useCallback(
    (step: 'step1' | 'step2' | 'step3' | 'step4') => {
      updateProjectById(activeProjectIdRef.current, (p) => ({ ...p, studioStep: step }));
    },
    [updateProjectById]
  );
  const setStudioView = useCallback(
    (v: 'scenes' | 'merge') => {
      updateProjectById(activeProjectIdRef.current, (p) => ({ ...p, studioView: v }));
    },
    [updateProjectById]
  );

  const setActiveProjectId = (id: string) => {
    setActiveProjectIdState(id);
    (window as any).api?.store?.set('projects:activeId', id);
  };

  const createNewProject = (mode: ProjectMode, preset?: Pick<PresetTemplate, 'scriptCfgPatch' | 'mergeCfgPatch'>) => {
    const id = 'proj-' + crypto.randomUUID();
    const highestNumber = Math.max(0, ...projects.map(({ name }) => Number(/^Dự án (\d+)$/.exec(name)?.[1] ?? 0)));
    const name = `Dự án ${highestNumber + 1}`;
    const created = createEmptyProject(id, name, mode);
    if (preset) {
      created.scriptCfg = { ...created.scriptCfg, ...preset.scriptCfgPatch };
      if (created.mergeCfg && preset.mergeCfgPatch) created.mergeCfg = { ...created.mergeCfg, ...preset.mergeCfgPatch };
    }
    const next = [...projects, created];
    setProjects(next);
    setActiveProjectIdState(id);
    persistProjects(next, id);
    setShowNewProjectModal(false);
    setActiveTab('step1');
  };

  const queueCloneProductions = (source: ProjectData) => {
    const children = buildCloneProductions(source, createEmptyProject, projects);
    setProjects((current) => {
      if (!current.some(({ id }) => id === source.id)) return current;
      const additions = children.filter((child) => !current.some(({ cloneProduction }) =>
        cloneProduction?.parentId === source.id &&
        cloneProduction.productId === child.cloneProduction?.productId &&
        cloneProduction.backgroundId === child.cloneProduction?.backgroundId
      ));
      if (!additions.length) return current;
      const next = [...current, ...additions];
      void persistProjects(next);
      return next;
    });
  };

  const closeProject = (id: string) => {
    const remaining = projects.filter((p) => p.id !== id);
    if (remaining.length === projects.length) return;
    const next = remaining.length ? remaining : [createEmptyProject('proj-' + crypto.randomUUID(), 'Dự án 1', 'detail')];
    const nextActive = id === activeProjectId ? next[0].id : activeProjectId;
    setProjects(next);
    setActiveProjectIdState(nextActive);
    persistProjects(next, nextActive);
  };

  useEffect(() => {
    const api = (window as any).api;
    if (!api) return;
    api.sysInfo().then(setSysInfo).catch(() => {});
    api.defaultFolder().then((def: string) => {
      api.store.get('outputFolder').then((saved: string) => setOutputFolder(saved || def));
    });
    api.store.get('characters').then((saved: CharacterRef[]) => {
      if (Array.isArray(saved) && saved.length) setCharactersState(saved);
    });
    api.store.get('completedVideos').then((saved: CompletedVideoItem[]) => {
      if (Array.isArray(saved)) setCompletedVideos(saved);
      setCompletedVideosLoaded(true);
    }).catch(() => {});
    api.store.get('backgrounds:list').then((saved: BackgroundRef[]) => {
      if (Array.isArray(saved) && saved.length) setBackgroundsState(saved);
    });
    api.store.get('presets:list').then((saved: PresetTemplate[]) => {
      if (Array.isArray(saved) && saved.length) setPresetsState(saved);
    });
    Promise.all([api.store.get('projects:list'), api.store.get('projects:activeId'), api.store.get('marketing:room'), api.museRestoredQueue?.()]).then(
      ([savedList, savedActiveId, savedRoom, restoredQueue]) => {
        const restored = restoreProjectsState<ProjectData>(savedList, savedActiveId, restoredQueue);
        if (restored) {
          // Phòng Marketing chung: ưu tiên bản đã lưu; chưa có thì gộp các
          // phòng riêng từng dự án của bản cũ (rồi bỏ phòng riêng để khỏi
          // hai nguồn sự thật). Đối chiếu với toàn bộ quickJob đã phục hồi
          // để việc đang chạy mất job thì lỗi rõ, không gửi trùng.
          const liveJobs = restored.projects.flatMap((p) =>
            (p.quickJobs || []).map((j: any) => ({ jobId: String(j.id), status: j.status }))
          );
          let room: MarketingRoomState;
          if (savedRoom && typeof savedRoom === 'object') {
            room = reconcileRoomOnRestart(normalizeRoom(savedRoom), liveJobs);
          } else {
            const perProjectRooms = restored.projects
              .map((p) => (p as any).marketingRoom)
              .filter(Boolean);
            room = reconcileRoomOnRestart(
              perProjectRooms.length > 0 ? mergeRooms(perProjectRooms.map((r: any) => normalizeRoom(r))) : createEmptyRoom(),
              liveJobs
            );
          }
          setMarketingRoomState(room);
          void persistMarketingRoom(room);
          const cleanedProjects = restored.projects.map((project) => {
            const migrated = (project as any).marketingRoom ? { ...project, marketingRoom: undefined } : project;
            return pauseStudioAutoWithoutScript(migrated, 'Yêu cầu kịch bản bị gián đoạn khi đóng ứng dụng. Bấm Tiếp tục tự động để lập lại.');
          });
          setProjects(cleanedProjects);
          if (cleanedProjects.some((project, index) => project !== restored.projects[index])) {
            void persistProjects(cleanedProjects);
          }
          setActiveProjectIdState(restored.activeProjectId);
        }
        setReadyForRestoredMuseQueue(true);
      }
    );
  }, []);

  useEffect(() => {
    const api = (window as any).api;
    if (!api) return;

    const u1 = api.onShopCaptcha((data: any) =>
      addLog(`Phát hiện Captcha tại ${data?.url || 'Shop'}. Hãy xác minh trên cửa sổ trình duyệt.`, 'warning')
    );
    const u2 = api.onMuseEvent((ev: any) =>
      addLog(`[Muse ${ev?.laneId || ''}] ${ev?.type || 'event'} ${ev?.error || ''}`, ev?.type === 'error' ? 'error' : 'info')
    );
    const u3 = api.onFfmpegProgress((p: any) => addLog(`[FFmpeg ${p.jobId}] time=${p.time}`, 'info'));
    const u4 = api.onMuseVideoCaptured?.((clip: any) => {
      const fallbackId = activeProjectIdRef.current;
      let resolvedTarget = fallbackId;
      setProjects((prev) => {
        const targetId = clip.projectId || fallbackId;
        const targetProj = prev.find((p) => p.id === targetId);
        const matchedJob = clip.jobId ? targetProj?.quickJobs?.find((j) => j.id === clip.jobId) : undefined;
        const enrichedClip = !clip.sceneId && matchedJob?.sceneId
          ? { ...clip, sceneId: matchedJob.sceneId }
          : clip;
        const { nextProjects, targetProjectId } = applyCapturedClipToProjects(prev, fallbackId, enrichedClip);
        resolvedTarget = targetProjectId;
        let finalProjects = nextProjects;
        if (!enrichedClip.sceneId && matchedJob?.productId) {
          finalProjects = nextProjects.map((project) => {
            if (project.id !== targetProjectId) return project;
            const capturedClips = project.capturedClips.map((c) =>
              c.workName === enrichedClip.workName ? { ...c, includeInMerge: true } : c
            );
            let scenes = project.scenes;
            if (project.mode === 'quick') {
              const matchedProd = project.quickProducts?.find((qp) => qp.id === matchedJob.productId);
              const title = (matchedProd?.title || matchedJob.title || '').trim();
              const variantIndex = matchedJob.variantIndex || 1;
              if (title && !scenes.some((sc) => sc.quickProductTitle === title && sc.quickVariantIndex === variantIndex)) {
                scenes = [
                  ...scenes,
                  {
                    id: `qscene-${matchedJob.productId}-v${variantIndex}-${Date.now()}`,
                    index: scenes.length + 1,
                    quickProductTitle: title,
                    quickVariantIndex: variantIndex,
                    visualPrompt: matchedJob.prompt || `Làm nhanh: ${title}`,
                    dialogue: project.scriptCfg?.hasDialogue ? `Hôm nay mình giới thiệu ${title}.` : '',
                    hasProduct: true,
                    muteOnMerge: false,
                    imageApproved: true,
                    videoWorkName: enrichedClip.workName,
                    videoMediaId: enrichedClip.mediaId,
                    status: 'video_done' as const
                  }
                ];
              }
            }
            return { ...project, capturedClips, scenes };
          });
        }
        persistProjects(finalProjects);
        return finalProjects;
      });
      addLog(`[Auto-Capture ${clip.laneId}] Đã gắn video MP4 vào dự án ${resolvedTarget}: ${clip.workName}`);
    });
    const u4b = api.onMuseImageCaptured?.((img: any) => {
      const fallbackId = activeProjectIdRef.current;
      let resolvedTarget = fallbackId;
      setProjects((prev) => {
        const { nextProjects, targetProjectId } = applyCapturedImageToProjects(prev, fallbackId, img);
        resolvedTarget = targetProjectId;
        persistProjects(nextProjects);
        return nextProjects;
      });
      addLog(`[Auto-Capture ${img.laneId}] Đã gắn ảnh (Chờ duyệt) vào dự án ${resolvedTarget}`);
    });
    const u5 = api.ai?.onAction?.((cmd: any) => {
      if (!cmd || typeof cmd.action !== 'string') return;
      const lockedTarget = cmd.lockedProjectId;
      if (!lockedTarget || !projectsRef.current.some((project) => project.id === lockedTarget)) return;
      if (cmd.previewInStudio !== true || cmd.action !== 'create_scenes') {
        setPendingAiAction({ ...cmd, lockedProjectId: lockedTarget, targetProjectId: lockedTarget });
      }
      if (cmd.action === 'create_scenes' && typeof cmd.requestId === 'string' && Number.isFinite(cmd.responseDurationMs) && cmd.responseDurationMs >= 0) {
        updateProjectById(lockedTarget, (project) => {
          const previous = project.scriptResponseTimings || [];
          if (previous.some(({ requestId }) => requestId === cmd.requestId)) return project;
          return { ...project, scriptResponseTimings: [...previous.slice(-99), { requestId: cmd.requestId, durationMs: cmd.responseDurationMs }] };
        });
      }
      addLog(`[AI Hub] Nhận lệnh đề xuất "${cmd.action}" cho dự án ${lockedTarget} (chờ xem trước & xác nhận).`);
    });
    const u5b = api.ai?.onPromptStatus?.((st: any) => {
      if (st) setAiPromptStatus(st);
    });
    const updateMuseWaits = (state: MuseQueueSnapshot) => {
      if (!Array.isArray(state?.waitingJobs)) return;
      const waits = new Map(state.waitingJobs.map((job) => [job.jobId, job]));
      setMuseQueueWaitByJobId((previous) => previous.size === waits.size &&
        Array.from(waits).every(([jobId, job]) => {
          const old = previous.get(jobId);
          return old?.reason === job.reason && old.projectId === job.projectId && old.runId === job.runId && old.pinned === job.pinned;
        }) ? previous : waits);
    };
    let receivedMuseState = false;
    const unsubscribeMuseState = api.museAccounts?.onChanged?.((state: MuseQueueSnapshot) => {
      if (!Array.isArray(state?.waitingJobs)) return;
      receivedMuseState = true;
      updateMuseWaits(state);
    });
    api.museAccounts?.getState?.().then((state: MuseQueueSnapshot) => {
      if (!receivedMuseState) updateMuseWaits(state);
    }).catch(() => {});
    const u6 = api.onMuseJobStatus?.((st: any) => {
      setProjects((prev) => {
        const next = applyQuickJobStatusToProjects(prev, st);
        persistProjects(next);
        return next;
      });
      setMarketingRoomState((prev) => {
        const next = applyMuseJobStatusToRooms(prev, st);
        if (next !== prev) void persistMarketingRoom(next);
        return next;
      });
    });
    const mergeWaitingClips = (clips: Omit<UnassignedClip, 'id'>[]) => {
      setUnassignedClips((prev) => {
        const existing = new Set(prev.map(({ id }) => id));
        return [...clips.filter(({ workName }) => !existing.has(workName)).map((clip) => ({ ...clip, id: clip.workName })), ...prev];
      });
    };
    const u7 = api.onMuseUnassignedClip?.((clip: Omit<UnassignedClip, 'id'>) => {
      mergeWaitingClips([clip]);
      addLog(`[Chờ gán] Có clip chưa xác định nguồn: ${clip.workName}`, 'warning');
    });
    api.museListUnassignedClips?.().then(mergeWaitingClips).catch(() => addLog('Không mở được khay clip chờ gán đã lưu.', 'warning'));
    const mergeWaitingImages = (images: Omit<UnassignedImage, 'id'>[]) => {
      setUnassignedImages((prev) => {
        const existing = new Set(prev.map(({ id }) => id));
        return [...images.filter(({ workName }) => !existing.has(workName)).map((img) => ({ ...img, id: img.workName })), ...prev];
      });
    };
    const u7b = api.onMuseUnassignedImage?.((img: Omit<UnassignedImage, 'id'>) => {
      mergeWaitingImages([img]);
      addLog(`[Chờ gán] Có ảnh chưa xác định nguồn: ${img.workName}`, 'warning');
    });
    api.museListUnassignedImages?.().then(mergeWaitingImages).catch(() => addLog('Không mở được khay ảnh chờ gán đã lưu.', 'warning'));

    return () => {
      u1?.();
      u2?.();
      u3?.();
      u4?.();
      u4b?.();
      u5?.();
      u5b?.();
      u6?.();
      unsubscribeMuseState?.();
      u7?.();
      u7b?.();
    };
  }, [addLog, persistProjects, persistMarketingRoom, setPendingAiAction, updateProjectById]);

  const navigateToStep = useCallback(
    (step: string, targetProjectId?: string): { ok: boolean; reason?: string } => {
      const nav = resolveStepNavigation(projectsRef.current, activeProjectIdRef.current, step, targetProjectId);
      if (!nav.ok) {
        addLog(`Không thể chuyển bước "${step}": ${nav.reason || 'không hợp lệ'}`, 'warning');
        return { ok: false, reason: nav.reason };
      }
      const targetId = nav.nextActiveProjectId || activeProjectIdRef.current;
      if (nav.nextActiveProjectId && nav.nextActiveProjectId !== activeProjectIdRef.current) {
        activeProjectIdRef.current = nav.nextActiveProjectId;
        setActiveProjectIdState(nav.nextActiveProjectId);
        (window as any).api?.store?.set?.('projects:activeId', nav.nextActiveProjectId);
      }
      if (nav.nextActiveTab) setActiveTab(nav.nextActiveTab);
      if (nav.nextStudioView || nav.nextStudioStep) {
        updateProjectById(targetId, (p) => ({
          ...p,
          ...(nav.nextStudioView ? { studioView: nav.nextStudioView } : {}),
          ...(nav.nextStudioStep ? { studioStep: nav.nextStudioStep } : {}),
        }));
      }
      return { ok: true };
    },
    [addLog, updateProjectById]
  );

  const confirmAiAction = (marketingTaskId?: string) => {
    const fallbackId = activeProjectIdRef.current;
    const marketingTask = marketingTaskId && marketingRoomRef.current.tasks.find((task) => task.id === marketingTaskId);
    if (marketingTaskId && (!marketingTask || marketingTask.status !== 'waiting_approval')) return;
    const target = projectsRef.current.find((project) => project.id === (marketingTask ? marketingTask.projectId : fallbackId));
    const proposal = marketingTaskId
      ? target?.pendingAiProposals?.find(({ command }) => command.marketingTaskId === marketingTaskId)
      : target?.pendingAiProposals?.[0];
    if (!proposal || !target) return;
    const cmd = proposal.command;
    if (cmd.marketingTaskId && !marketingRoomRef.current.tasks.some((task) =>
      task.id === cmd.marketingTaskId && task.projectId === target.id && task.status === 'waiting_approval'
    )) {
      discardMarketingAiAction(target.id, cmd.marketingTaskId);
      addLog('Đề xuất kịch bản không còn chờ duyệt.', 'warning');
      return;
    }
    const discardProposal = () => {
      updateProjectById(target.id, (project) => {
        const next = { ...project, pendingAiProposals: (project.pendingAiProposals || []).filter((item) => item.id !== proposal.id) };
        return cmd.action === 'create_scenes'
          ? pauseStudioAutoWithoutScript(next, 'Đề xuất kịch bản không áp dụng được. Bấm Tiếp tục tự động để lập lại.')
          : next;
      });
      if (cmd.marketingTaskId) updateMarketingRoom((room) => failTask(room, cmd.marketingTaskId, 'Đề xuất kịch bản không áp dụng được.'));
    };
    if (proposal.sceneRevision && proposal.sceneRevision !== sceneProposalRevision(target.scenes)) {
      addLog('Các cảnh đã thay đổi sau khi gửi yêu cầu lập kịch bản. Hãy tạo đề xuất mới.', 'warning');
      discardProposal();
      return;
    }
    const res = applyAiActionToProjects<ProjectData>(
      projectsRef.current, fallbackId, { ...cmd, lockedProjectId: target.id }, characters.map(({ id }) => id)
    ) as ReturnType<
      typeof applyAiActionToProjects<ProjectData>
    > & { studioView?: 'scenes' | 'merge'; studioStep?: 'step1' | 'step2' | 'step3' | 'step4' };

    if (!res.applied) {
      addLog(`[AI Hub] Lệnh "${cmd.action}" bị từ chối: ${res.reason || 'không hợp lệ'}`, 'warning');
      discardProposal();
      return;
    }

    const targetId = res.targetProjectId;
    let nextProjects = res.nextProjects;
    if (cmd.action === 'goto_step' && (res.studioView || res.studioStep)) {
      nextProjects = nextProjects.map((p) =>
        p.id === targetId
          ? {
              ...p,
              ...(res.studioView ? { studioView: res.studioView } : {}),
              ...(res.studioStep ? { studioStep: res.studioStep } : {}),
            }
          : p
      );
    }

    if (cmd.action === 'create_scenes' && cmd.agentWorkId) {
      const before = projectsRef.current.find((p) => p.id === targetId);
      if (before?.agentWork?.id !== cmd.agentWorkId ||
        (before.agentWork?.baseline !== undefined && before.agentWork.baseline !== JSON.stringify(before.scenes))) {
        addLog('Cảnh trong dự án đã thay đổi sau khi lập kịch bản. Hãy tạo đề xuất mới.', 'warning');
        discardProposal();
        return;
      }
      nextProjects = nextProjects.map((p) => p.id === targetId && p.agentWork
        ? { ...p, agentWork: { ...p.agentWork, sceneIds: p.scenes.map((scene) => scene.id) } } : p);
    }

    // Kịch bản của phòng Marketing đã duyệt: đánh dấu việc script Hoàn tất
    // trong phòng chung (không còn phòng riêng từng dự án).
    if (cmd.action === 'create_scenes' && cmd.marketingTaskId) {
      const task = marketingRoomRef.current.tasks.find((t) => t.id === cmd.marketingTaskId);
      if (task && task.status === 'waiting_approval') {
        const project = nextProjects.find((p) => p.id === targetId);
        updateMarketingRoom((r) => completeTask(r, task.id, {
          type: 'scenes',
          text: `Kịch bản đã duyệt — ${project?.scenes.length || 0} cảnh vào Studio.`,
          source: 'system',
          at: new Date().toISOString()
        }, 'Kịch bản đã duyệt và áp dụng vào dự án'));
      }
    }

    nextProjects = nextProjects.map((project) => project.id === target.id ? {
      ...project, pendingAiProposals: (project.pendingAiProposals || []).filter((item) => item.id !== proposal.id)
    } : project);
    if (nextProjects !== projectsRef.current) {
      setProjects(nextProjects);
      persistProjects(nextProjects);
    }

    if (cmd.action === 'goto_step') {
      if (targetId && targetId !== activeProjectIdRef.current) {
        activeProjectIdRef.current = targetId;
        setActiveProjectIdState(targetId);
        (window as any).api?.store?.set?.('projects:activeId', targetId);
      }
      if (res.gotoStep) setActiveTab(res.gotoStep);
    }
    addLog(`[AI Hub] Đã áp dụng lệnh "${cmd.action}" vào dự án ${targetId}.`);
  };

  const setProjectMode = (mode: ProjectMode) => updateActiveProject((p) => ({ ...p, mode }));
  const setProduct: React.Dispatch<React.SetStateAction<ProductState>> = (val) =>
    updateActiveProject((p) => ({ ...p, product: typeof val === 'function' ? val(p.product) : val }));
  const castCharacterIds: string[] = resolveCastIds(activeProject);
  const setCastCharacterIds = (ids: string[]) =>
    updateActiveProject((p) => ({
      ...p,
      castCharacterIds: Array.from(new Set(ids.filter(Boolean)))
    }));
  const addCharacterToCast = (id: string) => {
    if (!id) return;
    setCastCharacterIds(Array.from(new Set([...castCharacterIds, id])));
  };
  const removeCharacterFromCast = (id: string) => {
    setCastCharacterIds(castCharacterIds.filter((x) => x !== id));
  };
  const setBgMode = (bgMode: 'ai' | 'reference') => updateActiveProject((p) => ({ ...p, bgMode }));
  // Tải ảnh bối cảnh mới: giữ lại mô tả bối cảnh cũ (P2-3) — mô tả là chữ do
  // người dùng viết, không gắn với file ảnh cũ; chỉ xóa định danh media cũ.
  const setBgImage = (bgImage: string) => updateActiveProject((p) => ({ ...p, bgImage, bgMediaId: '', bgId: '', bgName: '' }));
  const setScriptCfg: React.Dispatch<React.SetStateAction<ScriptConfig>> = (val) =>
    updateActiveProject((p) => ({ ...p, scriptCfg: typeof val === 'function' ? val(p.scriptCfg) : val }));
  useEffect(() => {
    if (readyForRestoredMuseQueue) {
      (window as any).api?.museResumeRestoredQueue?.().catch(() =>
        addLog('Không tiếp tục được hàng đợi Muse đã lưu.', 'warning'));
    }
  }, [readyForRestoredMuseQueue, addLog]);

  const setScenes: React.Dispatch<React.SetStateAction<SceneItem[]>> = (val) =>
    updateActiveProject((p) => ({ ...p, scenes: typeof val === 'function' ? val(p.scenes) : val }));

  const setCharacters = (next: CharacterRef[]) => {
    setCharactersState(next);
    (window as any).api?.store?.set('characters', next);
  };

  const setBackgrounds = (next: BackgroundRef[]) => {
    setBackgroundsState(next);
    (window as any).api?.store?.set('backgrounds:list', next);
  };

  const setPresets = (next: PresetTemplate[]) => {
    setPresetsState(next);
    (window as any).api?.store?.set('presets:list', next);
  };

  const createPublishDraftFromVideo = (video: CompletedVideoItem) => {
    setPublishDraftSeed({
      title: video.title,
      description: video.caption || '',
      videoPath: video.path
    });
    setActiveTab('publisher');
  };

  const addCompletedVideo = (item: CompletedVideoItem) => {
    setCompletedVideos((prev) => {
      const next = [item, ...prev];
      (window as any).api?.store?.set('completedVideos', next);
      return next;
    });
  };

  const assignUnassignedClip = (clipId: string, targetProjectId: string) => {
    const clip = unassignedClips.find((c) => c.id === clipId);
    if (!clip) return;
    updateProjectById(targetProjectId, (p) => ({
      ...p,
      capturedClips: p.capturedClips.some((item) => item.workName === clip.workName) ? p.capturedClips
        : [...p.capturedClips, { id: clip.workName, name: clip.name, workName: clip.workName, mediaId: clip.mediaId, includeInMerge: true }]
    }));
    setUnassignedClips((prev) => prev.filter((c) => c.id !== clipId));
    addLog(`Đã gán clip ${clip.workName} vào dự án ${targetProjectId}.`);
  };

  const dismissUnassignedClip = async (clipId: string) => {
    const result = await (window as any).api.museDismissUnassignedClip(clipId);
    if (result.ok) setUnassignedClips((clips) => clips.filter((clip) => clip.id !== clipId));
    return result;
  };

  const assignUnassignedClipToJob = async (clipId: string, jobId: string, runId: string) => {
    const result = await (window as any).api.museAssignUnassignedClip(clipId, jobId, runId);
    if (result.ok) {
      setUnassignedClips((prev) => prev.filter((clip) => clip.id !== clipId));
      addLog('Đã gán clip chờ vào đúng tác vụ Muse.');
    }
    return result;
  };

  // Gán tay ảnh trong khay chờ cho job ảnh đang chạy: main kiểm tra lại lúc
  // gán (job còn đúng lần chạy đang mở, chưa hủy/lỗi/hoàn tất); gán xong
  // ảnh về đúng cảnh qua đường imageCaptured như ảnh bắt tự động.
  const assignUnassignedImage = async (imageId: string, jobId: string, runId: string) => {
    const res = await (window as any).api?.museAssignUnassignedImage?.(imageId, jobId, runId);
    if (res?.ok) {
      setUnassignedImages((prev) => prev.filter((i) => i.id !== imageId));
      addLog(`Đã gán ảnh chờ ${imageId} cho tác vụ ${jobId}.`);
    } else {
      addLog(`Không gán được ảnh chờ: ${res?.error || 'tác vụ đã kết thúc'}`, 'error');
    }
  };

  const discardUnassignedImage = async (imageId: string) => {
    const result = await (window as any).api?.museDiscardUnassignedImage?.(imageId);
    if (result?.ok) setUnassignedImages((prev) => prev.filter((i) => i.id !== imageId));
    else addLog(result?.error || 'Không bỏ được ảnh chờ gán.', 'error');
  };

  const canAccessTab = (id: string): { allowed: boolean; reason?: string } => {
    if (id === 'step2') {
      const hasProductInfo = Boolean(
        activeProject.product.title.trim() ||
          activeProject.product.quickLinks.trim() ||
          activeProject.product.lockedImages.length > 0
      );
      if (!hasProductInfo) {
        return { allowed: false, reason: 'Cần nhập tên/link sản phẩm hoặc khóa ít nhất 1 ảnh SP ở Bước 1' };
      }
    }
    if (id === 'step3' && activeProject.scenes.length === 0) {
      return { allowed: false, reason: 'Cần bấm "Lập kịch bản" trước' };
    }
    if (id === 'step4' && activeProject.scenes.length === 0 && activeProject.capturedClips.length === 0) {
      return { allowed: false, reason: 'Cần có ít nhất 1 cảnh hoặc clip video' };
    }
    return { allowed: true };
  };

  return (
    <AppContext.Provider
      value={{
        activeTab,
        setActiveTab,
        studioView,
        setStudioView,
        studioStep,
        setStudioStep,
        selectedSceneId,
        setSelectedSceneId,
        navigateToStep,
        saveStatus,
        saveErrorMsg,
        reloadProject,
        canAccessTab,
        sysInfo,
        outputFolder,
        setOutputFolder,
        projects,
        activeProjectId,
        setActiveProjectId,
        createNewProject,
        queueCloneProductions,
        closeProject,
        showNewProjectModal,
        setShowNewProjectModal,
        projectMode: activeProject.mode,
        setProjectMode,
        product: activeProject.product,
        setProduct,
        characters,
        setCharacters,
        castCharacterIds,
        setCastCharacterIds,
        addCharacterToCast,
        removeCharacterFromCast,
        showMuseAccountDrawer,
        museAccountAnchor,
        setMuseAccountAnchor,
        aiPromptStatus,
        setAiPromptStatus,
        bgMode: activeProject.bgMode,
        setBgMode,
        bgImage: activeProject.bgImage,
        setBgImage,
        backgrounds,
        setBackgrounds,
        presets,
        setPresets,
        publishDraftSeed,
        setPublishDraftSeed,
        createPublishDraftFromVideo,
        scriptCfg: activeProject.scriptCfg,
        setScriptCfg,
        scenes: activeProject.scenes,
        setScenes,
        capturedClips: activeProject.capturedClips,
        activeProject,
        updateProjectById,
        marketingRoom,
        updateMarketingRoom,
        marketingSelectedTaskId,
        setMarketingSelectedTaskId,
        marketingMergeTaskId,
        setMarketingMergeTaskId,
        pendingAiAction,
        setPendingAiAction,
        confirmAiAction,
        discardMarketingAiAction,
        completedVideos,
        completedVideosLoaded,
        addCompletedVideo,
        museQueueWaitByJobId,
        unassignedClips,
        assignUnassignedClip,
        dismissUnassignedClip,
        assignUnassignedClipToJob,
        unassignedImages,
        assignUnassignedImage,
        discardUnassignedImage,
        logs,
        setLogs,
        addLog
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
