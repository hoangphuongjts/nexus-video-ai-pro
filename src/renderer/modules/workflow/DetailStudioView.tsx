import { MuseAccountTrigger } from '../../components/MuseAccountDrawer';
import React, { useEffect, useRef, useState } from 'react';
import {
  Zap,
  Sparkles,
  Image as ImageIcon,
  Video,
  Film,
  Users,
  Plus,
  CheckCircle2,
  Trash2,
  Upload,
  Download,
  Lock,
  Eye,
  Volume2
} from 'lucide-react';
import { useApp, type CharacterRef, type QuickJob, type SceneItem, type SceneDialogueLine } from '../../core/AppContext';
import CharacterLibraryModal from '../../components/CharacterLibraryModal';
import VoiceLibraryModal from '../../components/VoiceLibraryModal';
import ShopLoginButtons from '../../components/ShopLoginButtons';
import { BackgroundLibraryModal, PresetLibraryModal } from '../../components/BackgroundAndPresetModals';
import Step4MergeExportTab from './Step4MergeExportTab';
import { queueMuseScenes } from './museSceneJobs';
import { startStudioAutoRun, studioAutoStatus } from './studioAutoCreate';
import { getCloneSampleBounds } from './cloneSampleRhythm';
import { canQueueCloneProduct, queueCloneProducts } from './cloneMuseJobs';
import { hasCloneProduction } from './cloneProductions';
import CloneBackgroundPicker from './CloneBackgroundPicker';
import { SCRIPT_TEMPLATES, scriptTemplateInstruction, scriptTemplateScene } from './scriptTemplates';
import MuseJobActions from './MuseJobActions';
import { dialogueReviewInstruction, hasSceneVideo, reviewSceneImage, reviewSceneVideo, stageSceneImage, stageSceneVideo, sceneProposalRevision, validateCreateScenesPayload } from '../../../shared/projectState';
import {
  DEFAULT_VOICE_ID,
  DEFAULT_VOICE_NAME,
  isOfflinePresetName,
  resolvePresetForVoiceName,
  unmappedVoiceReason
} from '../../../shared/voiceNameMap';
import {
  KOKORO_VOICES,
  kokoroVoiceByVoiceName,
  kokoroVoiceLabel,
  resolveDialogueVoice
} from '../../../shared/kokoroVoices';
import { parseProductLine } from '../../../shared/quickProductLine';
import { isProductPageUrl, shopProductKey } from '../../../shared/shopScrape';
import { getStudioSceneDialogue, resolveStudioDialogue } from './studioDialogueVoice';

const VISUAL_STYLES = ['Vlog thực tế', 'Điện ảnh', 'Review sản phẩm', 'Livestream bán hàng', 'Hoài cổ 90s', 'Hoạt hình 3D'];
const MOODS = ['Tự nhiên, điềm đạm', 'Vui tươi, năng động', 'Chuyên gia, điềm tĩnh'];

const LANGUAGES = [
  'Tự nhận theo ý tưởng',
  'Tiếng Việt',
  'English',
  '中文',
  'Français',
  '日本語',
  'Português',
  'हिन्दी',
  '한국어',
  'ไทย',
  'Bahasa Indonesia',
  'Bahasa Melayu',
  'Filipino',
  'Español'
];

const REGIONS = ['Miền Bắc (Hà Nội)', 'Miền Nam (Sài Gòn)', 'Miền Tây'];

const VOICES_BY_REGION: Record<string, string[]> = {
  'Miền Bắc (Hà Nội)': [
    'Nữ Hà Nội (Bạn bè)',
    'Nữ Hà Nội (Chuẩn)',
    'Nữ Hà Nội (Dịu dàng)',
    'Nam Hà Nội (Chuẩn)',
    'Nam Hà Nội (Tâm sự)',
    'Nam Hà Nội (Trẻ trung)',
    'Bé gái Hà Nội',
    'Bé trai Hà Nội'
  ],
  'Miền Nam (Sài Gòn)': ['Nữ Sài Gòn (Tự nhiên)', 'Nữ Sài Gòn (Chuyên nghiệp)', 'Nam Sài Gòn (Ấm áp)'],
  'Miền Tây': ['Nữ Miền Tây (Ngọt ngào)', 'Nam Miền Tây (Thân thiện)']
};

const resolveTtsSpeed = (speed?: string) => (speed === 'Chậm rãi' ? 0.85 : speed === 'Nhanh' ? 1.2 : 1);

export function evaluateSceneDialogueWordCount(dialogue: string, durationSec = 10): {
  words: number;
  durationSec: number;
  minSuggested: number;
  maxSuggested: number;
  overLimit: boolean;
} {
  const trimmed = String(dialogue || '').trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 10;
  const minSuggested = Math.max(1, Math.round(safeDuration * 3.2));
  const maxSuggested = Math.max(minSuggested, Math.round(safeDuration * 3.8));
  return {
    words,
    durationSec: safeDuration,
    minSuggested,
    maxSuggested,
    overLimit: words > maxSuggested
  };
}

interface ScriptDraft {
  text?: string;
  errors?: string[];
  prompt?: string;
  command?: string;
  status?: { ok: boolean; requestId: string; projectId: string; provider: string; message: string };
}

export default function DetailStudioView({ onBackToQuick }: { onBackToQuick?: () => void }) {
  const {
    activeProject,
    updateProjectById,
    product,
    setProduct,
    characters,
    backgrounds,
    castCharacterIds,
    setCastCharacterIds,
    addCharacterToCast,
    removeCharacterFromCast,
    aiPromptStatus: externalAiPromptStatus,
    bgMode,
    setBgMode,
    setBgImage,
    scriptCfg,
    setScriptCfg,
    scenes,
    setScenes,
    capturedClips,
    studioView,
    setStudioView,
    studioStep,
    setStudioStep,
    selectedSceneId,
    setSelectedSceneId,
    reloadProject,
    navigateToStep,
    pendingAiAction,
    setPendingAiAction,
    confirmAiAction,
    museQueueWaitByJobId,
    unassignedImages,
    assignUnassignedImage,
    discardUnassignedImage,
    setShowNewProjectModal,
    projects,
    setActiveProjectId,
    queueCloneProductions,
    addLog
  } = useApp();

  const api = (window as any).api;
  const saveSceneCopy = async (index: number, mediaId?: string, workName?: string) => {
    const result = await api.media.saveSceneCopy({ index, mediaId, workName });
    if (result.ok) addLog(`Đã lưu tệp Cảnh ${index}: ${result.path}`);
    else if (!result.canceled) addLog(result.error, 'warning');
  };
  const [showCharModal, setShowCharModal] = useState(false);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [showBgModal, setShowBgModal] = useState(false);
  const [showPresetModal, setShowPresetModal] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [imageAssignTarget, setImageAssignTarget] = useState<Record<string, string>>({});
  const [reviewUnscopedImages, setReviewUnscopedImages] = useState(false);
  const projectImages = unassignedImages.filter((image) => image.projectId === activeProject.id);
  const unscopedImages = unassignedImages.filter((image) => !image.projectId);
  const visiblePendingImages = reviewUnscopedImages ? [...projectImages, ...unscopedImages] : projectImages;
  const commonStylePrompt = activeProject.commonStylePrompt || '';
  const setCommonStylePrompt = (commonStylePrompt: string) => updateProjectById(activeProject.id, (project) => ({ ...project, commonStylePrompt }));
  const [missingMediaScenes, setMissingMediaScenes] = useState<string[]>([]);
  const [museOpenCount, setMuseOpenCount] = useState(0);
  const [inspectorTab, setInspectorTab] = useState<'preview' | 'ai'>('preview');
  const [isNarrow, setIsNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1240);

  // Unified mode inputs (Quick & Clone)
  const quickDraft = activeProject.quickDraft || {
    productLines: (activeProject.quickProducts || []).map((item) => item.title).filter(Boolean).join('\n'),
    variants: 2
  };
  const quickTitles = [...new Set(quickDraft.productLines.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
  const patchQuickDraft = (patch: Partial<typeof quickDraft>) => updateProjectById(activeProject.id, (project) => ({
    ...project, quickDraft: { ...(project.quickDraft || quickDraft), ...patch }
  }));

  // Sửa dòng sản phẩm trong textarea (P2-8): entry quickProducts khớp với dòng
  // cũ (theo tên nguyên văn hoặc tên đã tách) được đổi tên theo dòng mới để
  // ảnh đã thêm không bị mồ côi. Chỉ đổi khi số dòng không đổi và tên mới
  // chưa có entry nào dùng.
  const handleQuickProductLinesChange = (text: string) => {
    const prevTitles = quickTitles;
    const nextTitles = [...new Set(text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
    updateProjectById(activeProject.id, (project) => {
      let products = project.quickProducts || [];
      if (prevTitles.length === nextTitles.length) {
        prevTitles.forEach((oldLine, i) => {
          const newLine = nextTitles[i];
          if (!oldLine || !newLine || oldLine === newLine) return;
          const oldParsed = parseProductLine(oldLine).title;
          const newParsed = parseProductLine(newLine).title || newLine;
          if (products.some((item) => item.title.trim() === newParsed)) return;
          products = products.map((item) =>
            item.title.trim() === oldLine || (oldParsed && item.title.trim() === oldParsed)
              ? { ...item, title: newParsed }
              : item
          );
        });
      }
      return {
        ...project,
        quickDraft: { ...(project.quickDraft || quickDraft), productLines: text },
        quickProducts: products
      };
    });
  };

  // Xóa 1 dòng sản phẩm trong khung Làm nhanh (Studio): xóa dòng trong
  // textarea + entry sản phẩm khớp + các việc đang chờ của sản phẩm đó.
  const handleRemoveQuickTitle = (title: string) => {
    const parsed = parseProductLine(title).title;
    updateProjectById(activeProject.id, (project) => {
      const products = project.quickProducts || [];
      const removedIds = new Set(
        products
          .filter((item) => item.title.trim() === title || (parsed && item.title.trim() === parsed))
          .map((item) => item.id)
      );
      return {
        ...project,
        quickDraft: {
          ...(project.quickDraft || quickDraft),
          productLines: (project.quickDraft?.productLines || quickDraft.productLines)
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line && line !== title)
            .join('\n')
        },
        quickProducts: products.filter((item) => !removedIds.has(item.id)),
        quickJobs: (project.quickJobs || []).filter((job) => !(removedIds.has(job.productId) && job.status === 'queued'))
      };
    });
  };
  const sampleVideo = activeProject.cloneSampleVideo;
  const sampleMediaId = sampleVideo?.mediaId;
  const sampleInspection = sampleVideo?.inspection;
  const sampleTranscript = sampleVideo?.transcript;
  const samplePlayer = useRef<HTMLVideoElement>(null);
  const cloneNewProduct = activeProject.cloneDraftProduct || '';
  const cloneNotes = activeProject.cloneNotes || '';
  const [cloneReplaceRevision, setCloneReplaceRevision] = useState('');
  const cloneSceneRevision = JSON.stringify([activeProject.id, scenes.map(({ id }) => id)]);
  const [sampleJobs, setSampleJobs] = useState<Record<string, 'loading' | 'inspecting' | 'transcribing' | undefined>>({});
  const [samplePreview, setSamplePreview] = useState<{ mediaId: string; url: string }>();
  const [sampleErrors, setSampleErrors] = useState<Record<string, string | undefined>>({});
  const sampleJob = sampleJobs[activeProject.id];
  const cloneProducts = activeProject.cloneProducts || [];
  const cloneBackgrounds = activeProject.cloneBackgrounds?.length ? activeProject.cloneBackgrounds : [undefined];
  const pendingCloneCount = cloneProducts.filter(canQueueCloneProduct).reduce((count, item) =>
    count + cloneBackgrounds.filter((background) => !hasCloneProduction(projects, activeProject.id, item.id, background?.id)).length, 0);
  const [cloneProductionError, setCloneProductionError] = useState<{ projectId: string; message: string }>();
  const [cloneExportJobId, setCloneExportJobId] = useState<string>();
  const [cloneSending, setCloneSending] = useState(false);
  const [detailReadingShop, setDetailReadingShop] = useState(false);
  const [detailShopStatus, setDetailShopStatus] = useState('');
  const [cloneReadingId, setCloneReadingId] = useState<string | null>(null);
  const [cloneLinkInputs, setCloneLinkInputs] = useState<Record<string, string>>({});
  const [cloneLinkReports, setCloneLinkReports] = useState<Record<string, string>>({});
  const cloneReadBusy = useRef(false);
  const [cloneRewritingId, setCloneRewritingId] = useState<string | null>(null);
  const scriptRequests = useRef(new Set<string>());
  const [generatingProjects, setGeneratingProjects] = useState<string[]>([]);
  const isGeneratingScript = generatingProjects.includes(activeProject.id);

  useEffect(() => {
    if (!sampleMediaId) return;
    let current = true;
    api.media.resolve(sampleMediaId)
      .then((result: { exists?: boolean; mediaUrl?: string }) => {
        if (current) setSamplePreview({ mediaId: sampleMediaId, url: result.exists ? result.mediaUrl || '' : '' });
      })
      .catch(() => {
        if (current) setSamplePreview({ mediaId: sampleMediaId, url: '' });
      });
    return () => { current = false; };
  }, [api, sampleMediaId]);

  // Preview video & inline TTS states
  const [previewSrc, setPreviewSrc] = useState('');
  const [reloading, setReloading] = useState(false);
  const [reloadFeedback, setReloadFeedback] = useState<{ projectId: string; text: string; ok: boolean }>();
  const [mediaReload, setMediaReload] = useState(0);
  const [previewDuration, setPreviewDuration] = useState<number | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [sceneTtsState, setSceneTtsState] = useState<Record<string, {
    status: string; requestId?: string; takes?: Array<{ url: string; label: string }>;
    takeIndex?: number; replay?: number; error?: string;
  }>>({});
  // Nghe thử giọng của dự án (khung LỜI THOẠI & KỸ THUẬT): đọc câu mẫu bằng
  // đúng giọng + provider đang chọn. Riêng với nghe thử cảnh (sceneTtsState).
  const [voicePreview, setVoicePreview] = useState<{ status: string; url?: string; error?: string } | null>(null);
  const [voicePreviewing, setVoicePreviewing] = useState(false);
  const voicePreviewReqRef = useRef<string | null>(null);
  const voicePreviewFileRef = useRef<string | null>(null);
  const voicePreviewRef = useRef<{ id: string; files: Set<string> } | null>(null);
  const clearVoicePreviewFile = () => {
    const file = voicePreviewFileRef.current;
    voicePreviewFileRef.current = null;
    if (file) void api?.ffmpeg?.remove?.(file)?.catch?.(() => {});
  };
  const clearSceneVoice = () => {
    const request = voicePreviewRef.current;
    voicePreviewRef.current = null;
    for (const file of request?.files || []) void api.ffmpeg.remove(file).catch(() => {});
  };
  const stopSceneVoice = () => {
    clearSceneVoice();
    setSceneTtsState({});
  };
  useEffect(() => {
    setSceneTtsState({});
    setVoicePreview(null);
    return () => {
      clearSceneVoice();
      clearVoicePreviewFile();
    };
  }, [activeProject.id, studioView, studioStep]);

  // AI Scripting from Studio & Muse accounts
  // Nút "Lập kịch bản bằng AI" chạy trong tab qua đường việc chữ đã nối
  // (tài khoản Muse cho agent / OpenAI) — không mở cửa sổ AI riêng, không
  // mở trang đăng nhập riêng (nguyên tắc "1 tab = 1 chỗ làm việc"
  // 2/12/2026). Cửa sổ web ChatGPT/Gemini/Muse vẫn mở được từ tab AI Hub.
  const [scriptDrafts, setScriptDrafts] = useState<Record<string, ScriptDraft>>({});
  const { text: pastedAiJson = '', errors: aiValidationErrors = [], prompt: lastAiPromptText = '', command: studioAiJson = '', status } = scriptDrafts[activeProject.id] || {};
  const aiPromptStatus = status || externalAiPromptStatus;
  const updateScriptDraft = (patch: ScriptDraft) => {
    const projectId = activeProject.id;
    setScriptDrafts((drafts) => ({ ...drafts, [projectId]: { ...drafts[projectId], ...patch } }));
  };
  const setAiPromptStatus = (status: ScriptDraft['status']) => updateScriptDraft({ status });
  const activeScriptProjectId = useRef(activeProject.id);
  activeScriptProjectId.current = activeProject.id;
  const autoRun = activeProject.studioAutoRun;
  const [museAccountsList, setMuseAccountsList] = useState<any[]>([]);
  const [castPickerId, setCastPickerId] = useState('');

  useEffect(() => {
    const onResize = () => setIsNarrow(window.innerWidth < 1240);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const checkMuse = () => {
      api?.museOpenLanes?.().then((lanes: any[]) => {
        if (Array.isArray(lanes)) setMuseOpenCount(lanes.length);
      }).catch(() => {});
      api?.museAccounts?.getState?.().then((st: any) => {
        if (Array.isArray(st?.accounts)) setMuseAccountsList(st.accounts);
      }).catch(() => {});
    };
    checkMuse();
    const unsubAcc = api?.museAccounts?.onChanged?.((st: any) => {
      if (Array.isArray(st?.accounts)) setMuseAccountsList(st.accounts);
    });
    const t = setInterval(checkMuse, 5000);
    return () => { clearInterval(t); unsubAcc?.(); };
  }, []);

  // Dừng âm thanh preview khi đổi dự án hoặc đổi cảnh
  useEffect(() => {
    setSceneTtsState({});
  }, [activeProject.id, selectedSceneId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const missing: string[] = [];
      for (const sc of scenes) {
        if (sc.videoMediaId) {
          const r = await api?.media?.resolve?.(sc.videoMediaId);
          if (r && !r.exists) missing.push(`Cảnh #${sc.index}`);
        }
      }
      if (!cancelled) setMissingMediaScenes(missing);
    })();
    return () => { cancelled = true; };
  }, [activeProject.id, scenes]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const sel = scenes.find((s) => s.id === selectedSceneId) || scenes[0];
      setPreviewDuration(null);
      setPreviewError('');
      if (!sel || (!sel.videoMediaId && !sel.videoWorkName)) {
        setPreviewSrc('');
        return;
      }
      if (sel.videoMediaId && api?.media?.resolve) {
        try {
          const r = await api.media.resolve(sel.videoMediaId);
          if (!cancelled) {
            if (r?.exists) {
              setPreviewSrc(r.mediaUrl || `nexus-media://media/${encodeURIComponent(sel.videoMediaId)}`);
              return;
            }
            setPreviewError('Thiếu tệp video trong MediaStore. Hãy nạp lại clip.');
            setPreviewSrc('');
            return;
          }
        } catch {}
      }
      if (!cancelled && sel.videoWorkName) {
        setPreviewSrc(`nexus-media://work/${encodeURIComponent(sel.videoWorkName)}`);
      }
    })();
    return () => { cancelled = true; };
  }, [activeProject.id, selectedSceneId, scenes]);

  const handleReloadProject = async () => {
    const { id } = activeProject;
    setReloading(true);
    setReloadFeedback(undefined);
    try {
      const result = await reloadProject(id);
      if (result.ok) setMediaReload((value) => value + 1);
      setReloadFeedback({ projectId: id, ok: result.ok, text: result.ok ? 'Đã tải lại dự án.' : result.error || 'Không tải lại được dự án.' });
    } finally {
      setReloading(false);
    }
  };

  const handlePlaySceneTts = async (scene: SceneItem, customText?: string, speakerId?: string) => {
    stopSceneVoice();
    const lines = customText === undefined ? getStudioSceneDialogue(scene)
      : customText.trim() ? [{ id: '', text: customText, speakerId }] : [];
    if (!lines.length) {
      setSceneTtsState({ [scene.id]: { status: 'Lỗi', error: 'Cảnh chưa có lời thoại.' } });
      return;
    }

    const request = { id: crypto.randomUUID(), files: new Set<string>() };
    voicePreviewRef.current = request;
    setSceneTtsState({ [scene.id]: { status: 'Đang tạo âm thanh...', requestId: request.id } });
    try {
      const ttsCfg = (await api?.store?.get?.('ttsCfg')) || {};
      const voiceLib = (await api?.store?.get?.('voiceLibrary')) || [];
      const takes: Array<{ url: string; label: string }> = [];
      for (const [index, line] of lines.entries()) {
        if (voicePreviewRef.current !== request) return;
        const text = line.text.trim();
        const voice = resolveStudioDialogue(scriptCfg, ttsCfg, voiceLib, characters.find((character) => character.id === line.speakerId), text);
        if (voice.note) addLog('[Giọng thoại] ' + voice.note);
        if (voice.warning) addLog('[Giọng thoại] ' + voice.warning, 'warning');
        const res = await api.ttsSynthesize({
          provider: voice.provider,
          voiceId: voice.voiceId,
          text,
          speed: resolveTtsSpeed(scriptCfg.speed),
          language: voice.languageCode,
          fallbackVoiceId: voice.fallbackVoiceId || undefined,
          endpoint: voice.endpoint,
          fileName: `scene-tts-${request.id}-${index + 1}`
        });
        const fileName = typeof res?.fileName === 'string' && res.fileName.startsWith(`scene-tts-${request.id}-`) ? res.fileName : undefined;
        if (voicePreviewRef.current !== request) {
          if (fileName) void api.ffmpeg.remove(fileName).catch(() => {});
          return;
        }
        if (fileName) request.files.add(fileName);
        if (res?.note) addLog('[Giọng thoại] ' + res.note, 'warning');
        if (!res?.ok) throw new Error(`Lượt ${index + 1} (${voice.label}): ${res?.error || 'Không tạo được âm thanh.'}`);
        const url = res.mediaUrl || res.dataUrl;
        if (!url) throw new Error(`Lượt ${index + 1}: Không nhận được dữ liệu âm thanh.`);
        takes.push({ url, label: voice.label });
      }
      setSceneTtsState({ [scene.id]: {
        status: `Đang phát 1/${takes.length} · ${takes[0].label}`, requestId: request.id, takes, takeIndex: 0
      } });
    } catch (error) {
      if (voicePreviewRef.current !== request) return;
      clearSceneVoice();
      setSceneTtsState({
        [scene.id]: { status: 'Lỗi phát', error: error instanceof Error ? error.message : 'Lỗi không xác định.' }
      });
    }
  };

  // Nghe thử giọng của dự án: đọc câu mẫu bằng ĐÚNG giọng + provider đang
  // chọn trong khung LỜI THOẠI & KỸ THUẬT (CIT qua cổng 8001, VieNeu qua
  // preset đã map, Kokoro không bao giờ đọc tiếng Việt — resolveStudioDialogue
  // đã tự đổi giọng Kokoro sang giọng Việt kèm cảnh báo). Dùng lời thoại cảnh
  // đang chọn nếu có, không thì câu mẫu cố định.
  const handlePreviewProjectVoice = async () => {
    if (voicePreviewing) return;
    const selectedDialogue = (scenes.find((s) => s.id === selectedSceneId)?.dialogue || scenes[0]?.dialogue || '').trim();
    const sampleText = (selectedDialogue || 'Xin chào mọi người, hôm nay mình giới thiệu sản phẩm mới cực kỳ tiện lợi.').slice(0, 200);
    const requestId = `voice-preview-${Date.now()}`;
    voicePreviewReqRef.current = requestId;
    clearVoicePreviewFile();
    setVoicePreviewing(true);
    setVoicePreview({ status: 'Đang tạo âm thanh...' });
    try {
      const ttsCfg = (await api?.store?.get?.('ttsCfg')) || {};
      const voiceLib = (await api?.store?.get?.('voiceLibrary')) || [];
      const voice = resolveStudioDialogue(scriptCfg, ttsCfg, voiceLib, undefined, sampleText);
      if (voice.note) addLog('[Giọng thoại] ' + voice.note);
      if (voice.warning) addLog('[Giọng thoại] ' + voice.warning, 'warning');
      const res = await api.ttsSynthesize({
        provider: voice.provider,
        voiceId: voice.voiceId,
        text: sampleText,
        speed: resolveTtsSpeed(scriptCfg.speed),
        language: voice.languageCode,
        fallbackVoiceId: voice.fallbackVoiceId || undefined,
        endpoint: voice.endpoint,
        fileName: requestId
      });
      const outFile = typeof res?.fileName === 'string' ? res.fileName : undefined;
      if (voicePreviewReqRef.current !== requestId) {
        if (outFile) void api?.ffmpeg?.remove?.(outFile)?.catch?.(() => {});
        return;
      }
      if (outFile) voicePreviewFileRef.current = outFile;
      if (res?.note) addLog('[Giọng thoại] ' + res.note, 'warning');
      if (!res?.ok) throw new Error(res?.error || 'Không tạo được âm thanh.');
      const url = res.mediaUrl || res.dataUrl;
      if (!url) throw new Error('Không nhận được dữ liệu âm thanh.');
      setVoicePreview({ status: `Đang phát: ${voice.label}`, url });
    } catch (error) {
      if (voicePreviewReqRef.current !== requestId) return;
      const raw = error instanceof Error ? error.message : 'Lỗi không xác định.';
      // CIT/VieNeu chưa chạy: báo rõ mở app/server lên, đừng báo lỗi chung chung.
      const offline = /không kết nối được|ECONNREFUSED|Failed to fetch|fetch failed|NetworkError|network error/i.test(raw);
      const hint = offline
        ? scriptCfg.ttsProvider === 'cit'
          ? 'Không kết nối được CIT Voice Studio — hãy mở app CIT Voice Studio trên máy rồi bấm Nghe thử lại.'
          : scriptCfg.ttsProvider === 'vieneu'
            ? 'Không kết nối được server VieNeu-TTS (http://127.0.0.1:8000) — hãy mở server VieNeu rồi bấm Nghe thử lại.'
            : raw
        : raw;
      setVoicePreview({ status: 'Lỗi nghe thử', error: hint });
    } finally {
      if (voicePreviewReqRef.current === requestId) setVoicePreviewing(false);
    }
  };

  // Ghi chú/cảnh báo giọng thoại sẽ dùng thật sau khi tự chọn theo ngôn ngữ
  // (Kokoro) — hiện dưới mục LỜI THOẠI để người dùng thấy trước khi tạo thoại.
  const dialogueVoiceHint = resolveDialogueVoice({
    language: scriptCfg.language,
    voiceName: scriptCfg.voiceName,
    voiceId: scriptCfg.voiceId,
    provider: scriptCfg.ttsProvider,
    sampleText: scenes[0]?.dialogue || scriptCfg.generalIdea,
    defaultVoiceId: DEFAULT_VOICE_ID
  });

  const buildAiScriptPrompt = () => {
    const castList = castCharacterIds
      .map((cid) => characters.find((c) => c.id === cid))
      .filter(Boolean)
      .map((c) => `- ID "${c!.id}": ${c!.name} (${c!.gender}, ${c!.age} tuổi, vùng ${c!.region}, giọng "${c!.voice}", mô tả: ${c!.appearance})`);
    const bgLine = bgMode === 'reference' && activeProject.bgName
      ? `Bối cảnh: ${activeProject.bgName} (${activeProject.bgDescription || ''})`
      : 'Bối cảnh: AI tự chọn phù hợp nội dung';

    const dialogueFields = scriptCfg.hasDialogue ? '"dialogue":"...","dialogueLines":[{"speakerId":"...","text":"..."}]' : '"dialogue":"","dialogueLines":[]';
    return [
      `Lập kịch bản video ${scriptCfg.aspectRatio} gồm đúng ${scriptCfg.sceneCount} cảnh (~10 giây/cảnh).`,
      `Sản phẩm: ${product.title || 'Chưa đặt tên'} ${product.price ? `(${product.price})` : ''}.`,
      product.description ? `Mô tả sản phẩm: ${product.description.slice(0, 400)}` : '',
      `Mẫu kịch bản: ${scriptCfg.template} | Kiểu quay: ${scriptCfg.cameraMode}${scriptCfg.animalSpeaking ? ' | Nhân vật là động vật biết nói' : ''}.`,
      scriptTemplateInstruction(scriptCfg.template),
      `Phong cách hình ảnh: ${scriptCfg.visualStyle} | Biểu cảm: ${scriptCfg.mood}.`,
      `Thoại: ${scriptCfg.hasDialogue ? `Có thoại (${scriptCfg.language}, vùng ${scriptCfg.region}, cách nói ${scriptCfg.speechStyle}, tốc độ ${scriptCfg.speed})` : 'Không thoại (dialogue rỗng)'}.`,
      dialogueReviewInstruction(scriptCfg),
      `Hook cảnh 1: ${scriptCfg.hookType} | CTA cuối: ${scriptCfg.ctaType}.`,
      bgLine,
      castList.length > 0 ? `Dàn nhân vật:\n${castList.join('\n')}` : 'Nhân vật: tự chọn phù hợp.',
      scriptCfg.generalIdea ? `Ý tưởng video:\n${scriptCfg.generalIdea}` : '',
      'Chỉ dùng mã nhân vật từ dàn đã gửi. Nếu tự chọn nhân vật, dùng characterIds rỗng và bỏ speakerId của nhân vật đó.',
      `Trả về DUY NHẤT 1 khối mã JSON hợp lệ theo schema sau:`,
      `{"action":"create_scenes","aspectRatio":"${scriptCfg.aspectRatio}","scenes":[{"visualPrompt":"...",${dialogueFields},"durationSec":10,"characterIds":["..."],"hasProduct":true}]}`
    ].filter(Boolean).join('\n');
  };

  const buildAiReviewPrompt = () => {
    const castList = castCharacterIds
      .map((cid) => characters.find((c) => c.id === cid))
      .filter(Boolean)
      .map((c) => `- ID "${c!.id}": ${c!.name} (${c!.gender}, ${c!.age} tuổi, vùng ${c!.region}, giọng "${c!.voice}")`);
    const currentScenesJson = JSON.stringify(
      scenes.map((scene) => ({
        index: scene.index,
        durationSec: scene.durationSec ?? 10,
        visualPrompt: scene.visualPrompt,
        dialogue: scene.dialogue || '',
        dialogueLines: scene.dialogueLines || [],
        characterIds: scene.characterIds || [],
        hasProduct: scene.hasProduct
      }))
    );
    const dialogueFields = scriptCfg.hasDialogue
      ? '"dialogue":"...","dialogueLines":[{"speakerId":"...","text":"..."}]'
      : '"dialogue":"","dialogueLines":[]';
    return [
      `Rà soát và tối ưu lại kịch bản & lời thoại hiện có (${scenes.length} cảnh, tỷ lệ ${scriptCfg.aspectRatio}).`,
      `Sản phẩm: ${product.title || 'Chưa đặt tên'} ${product.price ? `(${product.price})` : ''}.`,
      product.description ? `Mô tả sản phẩm: ${product.description.slice(0, 400)}` : '',
      `Thoại: ${scriptCfg.hasDialogue ? `Có thoại (${scriptCfg.language}, vùng ${scriptCfg.region}, cách nói ${scriptCfg.speechStyle}, tốc độ ${scriptCfg.speed})` : 'Không thoại (dialogue rỗng)'}.`,
      dialogueReviewInstruction({ ...scriptCfg, reviewDialogueNatural: true }),
      castList.length > 0 ? `Dàn nhân vật:\n${castList.join('\n')}` : '',
      `Kịch bản hiện tại cần rà:\n${currentScenesJson}`,
      'Giữ đúng mạch nội dung nhưng sửa lời thoại tự nhiên, đúng số từ theo thời lượng từng cảnh, mô tả hình ảnh rõ nét.',
      'Chỉ dùng mã nhân vật từ dàn đã gửi. Nếu tự chọn nhân vật, dùng characterIds rỗng và bỏ speakerId của nhân vật đó.',
      'Trả về DUY NHẤT 1 khối mã JSON hợp lệ theo schema sau:',
      `{"action":"create_scenes","aspectRatio":"${scriptCfg.aspectRatio}","scenes":[{"visualPrompt":"...",${dialogueFields},"durationSec":10,"characterIds":["..."],"hasProduct":true}]}`
    ].filter(Boolean).join('\n');
  };

  const handleSendIdeaToAi = async (mode: 'create' | 'review' = 'create') => {
    const projectId = activeProject.id;
    if (scriptRequests.current.has(projectId)) return false;
    scriptRequests.current.add(projectId);
    setGeneratingProjects((ids) => [...ids, projectId]);
    const expectedSceneRevision = sceneProposalRevision(scenes);
    const prompt = mode === 'review' && scenes.length > 0 ? buildAiReviewPrompt() : buildAiScriptPrompt();
    updateScriptDraft({ prompt, errors: [] });
    const reqId = `aireq-${crypto.randomUUID()}`;
    setAiPromptStatus({
      ok: true,
      requestId: reqId,
      projectId: activeProject.id,
      provider: 'agent-text',
      message: mode === 'review'
        ? 'Đang rà kịch bản & thoại trong tab (Muse agent trước, OpenAI dự phòng)…'
        : 'Đang lập kịch bản trong tab (Muse agent trước, OpenAI dự phòng)…'
    });
    try {
      const res = await api?.ai?.generateScript?.({
        prompt,
        includeSkills: true,
        projectId: activeProject.id,
        requestId: reqId,
        previewInStudio: true
      });
      if (!res?.ok || !res?.text) {
        setAiPromptStatus({
          ok: false,
          requestId: reqId,
          projectId: activeProject.id,
          provider: 'agent-text',
          message: res?.error || (mode === 'review' ? 'Không rà được kịch bản.' : 'Không lập được kịch bản.')
        });
        return false;
      }
      updateScriptDraft({ text: res.text });
      const valid = previewAiJsonText(res.text, { requestId: reqId, expectedSceneRevision });
      if (!valid) {
        setAiPromptStatus({ ok: false, requestId: reqId, projectId, provider: 'agent-text', message: 'Kịch bản AI chưa phù hợp với cấu hình dự án. Xem lỗi trong ô kịch bản.' });
        return false;
      }
      setAiPromptStatus({
        ok: true, requestId: reqId, projectId: activeProject.id, provider: 'agent-text',
        message: res.via === 'muse-agent'
          ? mode === 'review'
            ? 'Đã rà kịch bản & thoại qua Muse agent — xem trước ở khung bên phải.'
            : 'Đã lập kịch bản qua tài khoản Muse cho agent — xem trước ở khung bên phải.'
          : mode === 'review'
            ? 'Muse agent không dùng được — đã rà kịch bản qua OpenAI, xem trước ở khung bên phải.'
            : 'Tài khoản Muse cho agent không dùng được — đã lập kịch bản qua OpenAI, xem trước ở khung bên phải.'
      });
      return true;
    } catch (err: any) {
      setAiPromptStatus({ ok: false, requestId: reqId, projectId: activeProject.id, provider: 'agent-text', message: err?.message || 'Lỗi kết nối AI.' });
      return false;
    } finally {
      scriptRequests.current.delete(projectId);
      setGeneratingProjects((ids) => ids.filter((id) => id !== projectId));
    }
  };

  const previewAiJsonText = (text: string, request?: { requestId: string; expectedSceneRevision: string }) => {
    updateScriptDraft({ errors: [] });
    try {
      const parsed = JSON.parse(text.trim());
      const check = validateCreateScenesPayload(parsed, {
        expectedAspectRatio: scriptCfg.aspectRatio,
        hasDialogue: scriptCfg.hasDialogue,
        validCharacterIds: characters.map((c) => c.id)
      });
      if (!check.ok) {
        updateScriptDraft({ errors: check.errors });
        return false;
      }
      setPendingAiAction({
        ...parsed,
        requestId: request?.requestId,
        marketingTaskId: undefined,
        agentWorkId: undefined,
        lockedProjectId: activeProject.id,
        projectId: activeProject.id,
        targetProjectId: activeProject.id
      }, request?.expectedSceneRevision);
      if (activeScriptProjectId.current === activeProject.id) setInspectorTab('ai');
      addLog(`[AI Studio] Đã kiểm tra JSON hợp lệ (${check.normalizedScenes?.length || 0} cảnh) — sẵn sàng xem trước & áp dụng.`);
      return true;
    } catch (err: any) {
      updateScriptDraft({ errors: [`JSON không hợp lệ: ${err?.message || 'Lỗi cú pháp'}`] });
      return false;
    }
  };

  const handlePreviewPastedAi = () => {
    previewAiJsonText(pastedAiJson, {
      requestId: `paste-${crypto.randomUUID()}`,
      expectedSceneRevision: sceneProposalRevision(scenes)
    });
  };

  const setQuickProductImages = (title: string, images: string[]) => {
    const id = crypto.randomUUID();
    // Entry dùng tên sản phẩm đã tách sạch (không phải dòng dán nguyên văn có
    // cả link) để khớp với tab Làm nhanh và với bản nháp; tìm entry cũ theo
    // tên nguyên văn hoặc tên đã tách.
    const entryTitle = parseProductLine(title).title || title;
    updateProjectById(activeProject.id, (project) => {
      const products = project.quickProducts || [];
      const existing = products.find((item) => item.title.trim() === title || item.title.trim() === entryTitle);
      const entry = existing || { id, title: entryTitle, url: '', price: '', description: '', note: '', images: [], selectedImages: [] };
      const selectedImages = images.length ? [...entry.selectedImages, ...images].slice(0, 5) : [];
      const updated = { ...entry, images: [...new Set([...entry.images, ...images])], selectedImages };
      return {
        ...project, quickProducts: existing ? products.map((item) => item.id === entry.id ? updated : item) : [...products, updated]
      };
    });
  };

  const loadQuickProductImages = async (title: string, files: File[]) => {
    const selected = files.filter((file) => file.type.startsWith('image/') && file.size > 0 && file.size <= 3 * 1024 * 1024).slice(0, 5);
    if (!selected.length) return addLog('Chọn ảnh hợp lệ, tối đa 3 MB mỗi ảnh.', 'warning');
    try {
      const images = await Promise.all(selected.map((file) => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      })));
      setQuickProductImages(title, images);
    } catch {
      addLog('Không đọc được ảnh tham chiếu sản phẩm.', 'error');
    }
  };

  const handleQuickEnqueueAll = async () => {
    if (scenes.length === 0) return;
    if (scenes.some((scene) => !scene.imageUrl && !scene.imageMediaId)) {
      await handleGenerateAllImages();
      return;
    }
    if (scenes.some((scene) => !scene.imageApproved)) {
      // Chuyển tới đúng chỗ duyệt (danh sách cảnh, nút Duyệt từng cảnh) thay
      // vì chỉ log cảnh báo như trước (P2-9) — nút "Kiểm tra ảnh chờ duyệt"
      // phải đưa anh tới chỗ duyệt thật.
      updateProjectById(activeProject.id, (project) => ({ ...project, studioView: 'scenes' }));
      addLog('Hãy duyệt ảnh của từng cảnh trước khi tạo clip.', 'warning');
      return;
    }
    await handleGenerateAllVideos();
  };

  const enqueueCloneVideos = async (retry?: QuickJob) => {
    setCloneSending(true);
    try {
      const count = await queueCloneProducts(api, activeProject, cloneProducts, updateProjectById, retry, characters);
      addLog(count ? '[Sao chép ý tưởng] Đã xếp hàng ' + count + ' video.'
        : '[Sao chép ý tưởng] Hãy kiểm tra kịch bản và các tác vụ đang chờ.', count ? 'info' : 'warning');
    } catch (error) {
      addLog(error instanceof Error ? error.message : 'Không xếp được việc Muse.', 'error');
    } finally {
      setCloneSending(false);
    }
  };

  const loadCloneSample = async () => {
    const projectId = activeProject.id;
    if (sampleJob) return;
    setSampleJobs((jobs) => ({ ...jobs, [projectId]: 'loading' }));
    setSampleErrors((errors) => ({ ...errors, [projectId]: undefined }));
    try {
      const saved = await api.media.pickSample(projectId);
      if (saved?.canceled) return;
      if (!saved?.ok || !saved.mediaId) throw new Error(saved?.error || 'Không lưu được video mẫu.');
      updateProjectById(projectId, (project) => ({
        ...project, cloneSampleVideo: { name: saved.name, mediaId: saved.mediaId }
      }));
      addLog('[Sao chép ý tưởng] Đã lưu video mẫu vào dự án.');
    } catch (error) {
      setSampleErrors((errors) => ({ ...errors, [projectId]: error instanceof Error ? error.message : 'Không lưu được video mẫu.' }));
    } finally {
      setSampleJobs((jobs) => ({ ...jobs, [projectId]: undefined }));
    }
  };

  const inspectCloneSample = async () => {
    if (!sampleMediaId || sampleJob) return;
    const projectId = activeProject.id;
    setSampleJobs((jobs) => ({ ...jobs, [projectId]: 'inspecting' }));
    setSampleErrors((errors) => ({ ...errors, [projectId]: undefined }));
    try {
      const { ok, durationSec, hasAudio, cutsSec, scannedSec, frames, error } = await api.media.inspectSample(projectId, sampleMediaId);
      if (!ok) throw new Error(error);
      updateProjectById(projectId, (project) => project.cloneSampleVideo?.mediaId === sampleMediaId ? {
        ...project, cloneSampleVideo: { ...project.cloneSampleVideo, inspection: { durationSec, hasAudio, cutsSec, scannedSec, frames } }
      } : project);
    } catch (error) {
      setSampleErrors((errors) => ({ ...errors, [projectId]: error instanceof Error && error.message
        ? error.message : 'Không dò được điểm cắt của video mẫu.' }));
    } finally {
      setSampleJobs((jobs) => ({ ...jobs, [projectId]: undefined }));
    }
  };

  const transcribeCloneSample = async () => {
    if (!sampleMediaId || sampleJob) return;
    const projectId = activeProject.id;
    setSampleJobs((jobs) => ({ ...jobs, [projectId]: 'transcribing' }));
    setSampleErrors((errors) => ({ ...errors, [projectId]: undefined }));
    try {
      const result = await api.media.transcribeSample(projectId, sampleMediaId, activeProject.cloneTranscriptLanguage);
      if (!result?.ok) throw new Error(result?.error || 'Không chép được lời thoại video mẫu.');
      updateProjectById(projectId, (project) => project.cloneSampleVideo?.mediaId === sampleMediaId ? {
        ...project, cloneSampleVideo: { ...project.cloneSampleVideo, transcript: result.transcript }
      } : project);
    } catch (error) {
      setSampleErrors((errors) => ({ ...errors, [projectId]: error instanceof Error ? error.message : 'Không chép được lời thoại video mẫu.' }));
    } finally {
      setSampleJobs((jobs) => ({ ...jobs, [projectId]: undefined }));
    }
  };

  const handleClonePushDraft = (confirmed = false) => {
    const parts = cloneNotes.split(/[•\n]/).map((line) => line.trim()).filter(Boolean).slice(0, 20);
    const useSampleDialogue = scriptCfg.hasDialogue && activeProject.cloneUseTranscript && Boolean(sampleTranscript?.segments.length);
    const bounds = getCloneSampleBounds(sampleInspection, useSampleDialogue ? sampleTranscript?.scannedSec : undefined);
    const count = parts.length || bounds.length - 1;
    if (count <= 0) return;
    if (scenes.length && (!confirmed || cloneReplaceRevision !== cloneSceneRevision)) {
      setCloneReplaceRevision(cloneSceneRevision);
      return;
    }
    setCloneReplaceRevision('');
    const prod = cloneNewProduct.trim() || product.title.trim() || 'Sản phẩm mới';
    const list: SceneItem[] = Array.from({ length: count }, (_, i) => ({
      id: crypto.randomUUID(),
      index: i + 1,
      visualPrompt: parts[i] || `Dựng cảnh cho ${prod}, tham khảo đoạn ${bounds[i].toFixed(1)}–${bounds[i + 1].toFixed(1)} giây trong video mẫu. Bổ sung mô tả hình ảnh trước khi tạo.`,
      dialogue: useSampleDialogue && bounds[i + 1] !== undefined ? (sampleTranscript?.segments || []).filter((segment) => {
        const midpoint = (segment.startSec + segment.endSec) / 2;
        return midpoint >= bounds[i] && midpoint < bounds[i + 1];
      }).map((segment) => segment.text).join(' ') : '',
      durationSec: bounds[i + 1] === undefined ? 10 : Math.max(0.2, Number((bounds[i + 1] - bounds[i]).toFixed(2))),
      hasProduct: true,
      muteOnMerge: false,
      imageApproved: false,
      status: 'pending'
    }));
    updateProjectById(activeProject.id, (project) => ({
      ...project, product: { ...project.product, title: prod }, scenes: list, studioView: 'scenes', studioStep: 'step1'
    }));
    setSelectedSceneId(list[0].id);
    addLog(`[Sao chép ý tưởng] Đã đưa ${list.length} cảnh nháp vào Studio.`);
  };

  const updateCfg = (patch: Partial<typeof scriptCfg>) => setScriptCfg((p) => ({ ...p, ...patch }));

  const handleVoiceNameChange = (nextVoiceName: string, region = scriptCfg.region, mood = scriptCfg.mood) => {
    const kokoro = kokoroVoiceByVoiceName(nextVoiceName);
    if (kokoro) {
      updateCfg({ region, mood, voiceName: nextVoiceName, voiceId: kokoro.code, ttsProvider: 'cit' });
      return;
    }
    const preset = resolvePresetForVoiceName(nextVoiceName, scriptCfg.ttsProvider);
    if (scriptCfg.ttsProvider === 'cit' || scriptCfg.ttsProvider === 'vieneu') {
      updateCfg({ region, mood, voiceName: nextVoiceName, voiceId: preset || DEFAULT_VOICE_ID });
      return;
    }
    updateCfg({ region, mood, voiceName: nextVoiceName, voiceId: '' });
  };

  const addStudioCharacter = (character: CharacterRef) => {
    addCharacterToCast(character.id);
    if (activeProject.mode !== 'detail' || castCharacterIds.length > 0) return;

    const mood = MOODS.includes(character.mood) ? character.mood : scriptCfg.mood;
    if (character.voiceBinding) {
      updateCfg({
        region: character.region,
        mood,
        ttsProvider: character.voiceBinding.provider,
        voiceName: character.voiceBinding.name,
        voiceId: character.voiceBinding.voiceId
      });
    } else if (character.voice.trim()) {
      handleVoiceNameChange(character.voice, character.region, mood);
    } else {
      updateCfg({ region: character.region, mood });
    }
  };

  const handleVoiceRegionChange = (region: string) => {
    const voices = VOICES_BY_REGION[region] || [];
    const isRegionalVoice = (VOICES_BY_REGION[scriptCfg.region] || []).includes(scriptCfg.voiceName);
    if (activeProject.mode !== 'detail' || !isRegionalVoice || voices.length === 0 || voices.includes(scriptCfg.voiceName)) {
      updateCfg({ region });
      return;
    }
    const gender = scriptCfg.voiceName.split(' ')[0];
    const nextVoice = voices.find((voice) => voice.startsWith(gender + ' ')) || voices[0];
    handleVoiceNameChange(nextVoice, region);
  };

  const handleProviderChange = (nextProvider: typeof scriptCfg.ttsProvider) => {
    if (kokoroVoiceByVoiceName(scriptCfg.voiceName) && nextProvider !== 'cit') {
      updateCfg({
        ttsProvider: nextProvider,
        voiceName: DEFAULT_VOICE_NAME,
        voiceId: nextProvider === 'vieneu' ? DEFAULT_VOICE_ID : ''
      });
      return;
    }
    const patch: Partial<typeof scriptCfg> = { ttsProvider: nextProvider };
    const preset = resolvePresetForVoiceName(scriptCfg.voiceName, nextProvider);
    if (preset) {
      patch.voiceId = preset;
    } else if (isOfflinePresetName(scriptCfg.voiceId)) {
      patch.voiceId = '';
    }
    updateCfg(patch);
  };

  const handleReadDetailProduct = async () => {
    const rawUrl = (product.url || '').trim();
    if (!rawUrl || detailReadingShop) return;
    setDetailReadingShop(true);
    setDetailShopStatus('Đang đọc thông tin sản phẩm từ link...');
    try {
      const res = await api?.shopRead?.(rawUrl);
      if (!res?.ok) {
        const msg = res?.error || 'Không đọc được link sản phẩm.';
        setDetailShopStatus(msg);
        addLog('[Đọc link SP] ' + msg, 'warning');
        return;
      }
      const prod = res.product || res;
      const nextImages = Array.isArray(prod.images) ? prod.images.filter(Boolean) : [];
      setProduct((prev) => {
        const mergedImages = [...new Set([...(prev.images || []), ...nextImages])];
        const lockedImages = prev.lockedImages.length > 0 ? prev.lockedImages : nextImages.slice(0, 5);
        return {
          ...prev,
          title: prod.title || prev.title,
          price: prod.price || prev.price,
          description: prod.description || prev.description,
          images: mergedImages,
          lockedImages
        };
      });
      setDetailShopStatus(`Đã nạp: ${prod.title || 'Sản phẩm'}${prod.price ? ` (${prod.price})` : ''} · ${nextImages.length} ảnh`);
      addLog(`[Đọc link SP] Đã nạp ${prod.title || rawUrl} (${nextImages.length} ảnh).`);
    } catch (err: any) {
      const msg = err?.message || 'Lỗi khi đọc link sản phẩm.';
      setDetailShopStatus(msg);
      addLog('[Đọc link SP] ' + msg, 'error');
    } finally {
      setDetailReadingShop(false);
    }
  };

  const toggleDetailProductImage = (imgUrl: string) => {
    setProduct((prev) => {
      const exists = prev.lockedImages.includes(imgUrl);
      if (exists) {
        return { ...prev, lockedImages: prev.lockedImages.filter((u) => u !== imgUrl) };
      }
      if (prev.lockedImages.length >= 5) {
        addLog('Tối đa 5 ảnh sản phẩm khóa tham chiếu.', 'warning');
        return prev;
      }
      return { ...prev, lockedImages: [...prev.lockedImages, imgUrl] };
    });
  };

  const readCloneProduct = async (projectId: string, itemId: string, url: string) => {
    try {
      const res = await api?.shopRead?.(url);
      if (!res?.ok) {
        addLog('[Sao chép ý tưởng] ' + (res?.error || 'Không đọc được link sản phẩm.'), 'warning');
        return false;
      }
      const prod = res.product || res;
      const nextImages = Array.isArray(prod.images) ? prod.images.filter(Boolean) : [];
      updateProjectById(projectId, (current) => ({
        ...current,
        cloneProducts: current.cloneProducts.map((entry) => {
          if (entry.id !== itemId || entry.url.trim() !== url) return entry;
          const images = [...new Set([...(entry.images || []), ...nextImages])];
          const selectedImages = entry.selectedImages.length > 0 ? entry.selectedImages : nextImages.slice(0, 5);
          return {
            ...entry,
            title: prod.title || entry.title,
            price: prod.price || entry.price,
            description: prod.description || entry.description,
            images,
            selectedImages
          };
        })
      }));
      addLog(`[Sao chép ý tưởng] Đã đọc ${prod.title || url} (${nextImages.length} ảnh).`);
      return true;
    } catch (err: any) {
      addLog('[Sao chép ý tưởng] ' + (err?.message || 'Lỗi đọc link sản phẩm.'), 'error');
      return false;
    }
  };

  const handleCloneReadProduct = async (itemId: string) => {
    const url = cloneProducts.find((entry) => entry.id === itemId)?.url.trim();
    if (!url || cloneReadBusy.current) return;
    cloneReadBusy.current = true;
    setCloneReadingId(itemId);
    try {
      await readCloneProduct(activeProject.id, itemId, url);
    } finally {
      cloneReadBusy.current = false;
      setCloneReadingId(null);
    }
  };

  const handleCloneReadLinks = async () => {
    if (cloneReadBusy.current) return;
    const projectId = activeProject.id;
    const report = (message: string) => setCloneLinkReports((previous) => ({ ...previous, [projectId]: message }));
    const known = new Set(cloneProducts.map(({ url }) => shopProductKey(url) || url));
    const entries = [];
    for (const line of (cloneLinkInputs[projectId] || '').split(/\r?\n/)) {
      const { url, title, price } = parseProductLine(line);
      if (!isProductPageUrl(url) && !/^https?:\/\/(?:s\.shopee\.vn|shope\.ee)\/[^\s]+$/i.test(url)) continue;
      const key = shopProductKey(url) || url;
      if (known.has(key)) continue;
      known.add(key);
      entries.push({ id: crypto.randomUUID(), title, url, price, description: '', images: [], selectedImages: [], scriptText: '' });
    }
    if (!entries.length) return report('Chưa có link sản phẩm mới. Kiểm tra link hoặc sản phẩm đã thêm.');
    if (entries.length > 10) return report('Mỗi lượt đọc tối đa 10 link mới.');
    cloneReadBusy.current = true;
    setCloneReadingId('batch');
    updateProjectById(projectId, (current) => ({ ...current, cloneProducts: [...current.cloneProducts, ...entries] }));
    let read = 0;
    try {
      for (const [index, item] of entries.entries()) {
        report(`Đang đọc link ${index + 1}/${entries.length}…`);
        if (await readCloneProduct(projectId, item.id, item.url)) read++;
      }
      report(`Đã đọc ${read}/${entries.length} link.${read < entries.length ? ' Mở từng sản phẩm chưa đọc được để thử lại.' : ''}`);
    } finally {
      cloneReadBusy.current = false;
      setCloneReadingId(null);
    }
  };

  const handleCloneProductImages = async (itemId: string, files: File[]) => {
    const valid = files.filter((file) => file.type.startsWith('image/') && file.size > 0 && file.size <= 3 * 1024 * 1024).slice(0, 5);
    if (!valid.length) return addLog('Chọn ảnh hợp lệ, tối đa 3 MB mỗi ảnh.', 'warning');
    try {
      const urls = await Promise.all(valid.map((file) => new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      })));
      updateProjectById(activeProject.id, (current) => ({
        ...current,
        cloneProducts: current.cloneProducts.map((entry) => {
          if (entry.id !== itemId) return entry;
          const images = [...new Set([...(entry.images || []), ...urls])];
          const selectedImages = [...new Set([...(entry.selectedImages || []), ...urls])].slice(0, 5);
          return { ...entry, images, selectedImages };
        })
      }));
    } catch {
      addLog('Không đọc được ảnh sản phẩm cho lô sao chép.', 'error');
    }
  };

  const handleCloneRewriteScript = async (item: typeof cloneProducts[number]) => {
    if (cloneRewritingId) return;
    setCloneRewritingId(item.id);
    const reqId = `clone-rewrite-${crypto.randomUUID()}`;
    const bounds = getCloneSampleBounds(sampleInspection, sampleTranscript?.scannedSec);
    const rhythm = bounds.slice(1).map((end, index) => {
      const start = bounds[index];
      const hasSpeech = sampleTranscript?.segments.some((segment) => segment.startSec < end && segment.endSec > start);
      return `Cảnh ${index + 1}: ${start.toFixed(1)}–${end.toFixed(1)} giây${hasSpeech ? ', có thoại trong mẫu' : ''}.`;
    }).join('\n');
    const dialogueFields = scriptCfg.hasDialogue ? '"dialogue":"...","dialogueLines":[{"speakerId":"...","text":"..."}]' : '"dialogue":"","dialogueLines":[]';
    const prompt = [
      `Viết lại kịch bản quay/dựng theo mẫu "${scriptCfg.template}" cho sản phẩm "${item.title}"${item.price ? ` (giá ${item.price})` : ''}, tham khảo nhịp của video mẫu.`,
      scriptTemplateInstruction(scriptCfg.template),
      item.description ? `Mô tả sản phẩm: ${item.description.slice(0, 400)}` : '',
      sampleInspection ? `Tệp mẫu hiện tại dài ${sampleInspection.durationSec.toFixed(1)} giây, ${sampleInspection.hasAudio ? 'có âm thanh' : 'không có luồng âm thanh'}. Chỉ lấy nhịp từ mốc đã đo bên dưới.` : '',
      rhythm ? `Nhịp tham chiếu đã đo:\n${rhythm}` : '',
      cloneNotes ? `Ghi chú cảnh video mẫu:\n${cloneNotes}` : '',
      'Viết lời và hình ảnh nguyên bản cho sản phẩm mới. Dùng thời điểm chuyển cảnh và vị trí thoại làm tham chiếu nhịp.',
      dialogueReviewInstruction({ ...scriptCfg, reviewDialogueNatural: true }),
      'Trả về DUY NHẤT 1 khối mã JSON hợp lệ theo schema sau:',
      `{"action":"create_scenes","aspectRatio":"${scriptCfg.aspectRatio}","scenes":[{"visualPrompt":"...",${dialogueFields},"durationSec":10,"hasProduct":true}]}`
    ].filter(Boolean).join('\n');
    try {
      const res = await api?.ai?.generateScript?.({
        prompt,
        includeSkills: true,
        projectId: activeProject.id,
        requestId: reqId,
        previewInStudio: true
      });
      if (!res?.ok || !res?.text) {
        addLog('[Sao chép ý tưởng] ' + (res?.error || 'Không viết lại được kịch bản qua AI.'), 'warning');
        return;
      }
      let nextScriptText = res.text;
      try {
        const parsed = JSON.parse(res.text.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi, ''));
        if (Array.isArray(parsed?.scenes) && parsed.scenes.length > 0) {
          nextScriptText = parsed.scenes.map((sc: any, i: number) =>
            `Cảnh ${i + 1} (hình): ${sc.visualPrompt || ''}${sc.dialogue ? `\nCảnh ${i + 1}: "${sc.dialogue}"` : ''}`
          ).join('\n');
        }
      } catch {
        // Fallback giữ nguyên res.text nếu không parse được JSON.
      }
      updateProjectById(activeProject.id, (current) => {
        const target = current.cloneProducts.find((entry) => entry.id === item.id);
        if (current.cloneSampleVideo?.mediaId !== sampleMediaId || (current.cloneNotes || '') !== cloneNotes ||
          !target || target.title !== item.title || target.description !== item.description ||
          target.price !== item.price || target.scriptText !== item.scriptText) return current;
        return {
          ...current,
          cloneProducts: current.cloneProducts.map((entry) =>
            entry.id === item.id ? { ...entry, scriptText: nextScriptText } : entry)
        };
      });
    } catch (err: any) {
      addLog('[Sao chép ý tưởng] ' + (err?.message || 'Lỗi viết kịch bản AI.'), 'error');
    } finally {
      setCloneRewritingId(null);
    }
  };

  const handleUploadProduct = (e: React.ChangeEvent<HTMLInputElement>) => {
    Array.from(e.target.files || []).forEach((f) => {
      const r = new FileReader();
      r.onload = () => {
        const url = String(r.result || '');
        setProduct((p) => ({ ...p, images: [...p.images, url], lockedImages: p.lockedImages.length < 5 ? [...p.lockedImages, url] : p.lockedImages }));
      };
      r.readAsDataURL(f);
    });
  };

  const handleGenerateScript = async () => {
    if (scenes.length > 0) {
      setStudioView('scenes');
      setStudioStep('step1');
      return;
    }
    if (scriptRequests.current.has(activeProject.id)) return;
    if (typeof api?.ai?.generateScript === 'function') {
      setInspectorTab('ai');
      if (await handleSendIdeaToAi()) return;
    }

    const cast = characters.filter((c) => castCharacterIds.includes(c.id));
    const charParts = cast
      .map((c) => `${c.name} (${c.appearance}${c.faceLocked ? `, FACE-LOCK seed:${c.seed}` : ''})`);
    const charAnchor =
      charParts.length > 0 && scriptCfg.cameraMode === 'Lộ mặt'
        ? charParts.join(' + ')
        : 'Góc nhìn POV tay người quay';
    const bgAnchor =
      bgMode === 'reference' && (activeProject.bgDescription || activeProject.bgName)
        ? ` Bối cảnh: ${activeProject.bgName || ''} (${activeProject.bgDescription || ''}).`
        : '';

    const count = Math.max(1, Math.min(20, scriptCfg.sceneCount || 6));
    const draftStylePrompt = `${scriptCfg.aspectRatio}, ${count * 10} giây gồm ${count} cảnh (~10s/cảnh). ${scriptCfg.visualStyle}, ${scriptCfg.mood}.${bgAnchor} Giữ đúng sản phẩm "${product.title || 'Sản phẩm'}" theo ảnh tham chiếu.`;

    const generated: SceneItem[] = Array.from({ length: count }).map((_, i) => ({
      id: `scene-${Date.now()}-${i + 1}`,
      index: i + 1,
      durationSec: 10,
      visualPrompt: `Cảnh ${i + 1}/${count}: ${charAnchor}.${bgAnchor} ${scriptTemplateScene(scriptCfg.template, i, count)}. ${product.title.trim() ? `Sản phẩm tham chiếu: ${product.title.trim()}. ` : ''}${scriptCfg.generalIdea || ''}`.trim(),
      dialogue: '',
      hasProduct: Boolean(product.title.trim() || product.lockedImages.length),
      muteOnMerge: false,
      imageApproved: false,
      status: 'pending'
    }));
    updateProjectById(activeProject.id, (project) => project.scenes.length > 0 ? project : {
      ...project, scenes: generated, commonStylePrompt: draftStylePrompt, studioView: 'scenes', studioStep: 'step1'
    });
    addLog(`[Tạo bản nháp] AI chưa sẵn sàng. Đã chuẩn bị khung cảnh theo mẫu ${scriptCfg.template}.` +
      (scriptCfg.hasDialogue ? ' Thêm lời thoại trước khi tạo video.' : ''));
  };

  const updateScene = (id: string, patch: Partial<SceneItem>) => {
    setScenes((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const addManualScene = () => {
    const id = crypto.randomUUID();
    const hasProduct = Boolean(product.title.trim() || product.lockedImages.length);
    updateProjectById(activeProject.id, (project) => ({
      ...project,
      studioView: 'scenes',
      studioStep: 'step1',
      scenes: [...project.scenes, {
        id,
        index: project.scenes.length + 1,
        durationSec: 10,
        visualPrompt: '',
        dialogue: '',
        hasProduct,
        muteOnMerge: false,
        imageApproved: false,
        status: 'pending'
      }]
    }));
    setSelectedSceneId(id);
  };

  const changeSceneMedia = (projectId: string, sceneId: string, change: (scene: SceneItem) => SceneItem) => {
    updateProjectById(projectId, (project) => ({
      ...project, scenes: project.scenes.map((scene) => scene.id === sceneId ? change(scene) : scene)
    }));
  };

  const enqueueScenes = async (selected: SceneItem[], kind: 'image' | 'video') => {
    try {
      const { count } = await queueMuseScenes(api, activeProject, characters, selected, kind, updateProjectById, undefined, backgrounds);
      addLog(count ? 'Đã xếp hàng ' + count + ' tác vụ Muse.' : 'Các cảnh đã có tác vụ đang xử lý.');
    } catch (error) {
      addLog(error instanceof Error ? error.message : 'Không xếp được hàng đợi Muse.', 'error');
    }
  };

  const handleSendToMuse = (scene: SceneItem, kind: 'image' | 'video') => enqueueScenes([scene], kind);

  const handleGenerateAllImages = async () => {
    const targets = scenes.filter((scene) => !scene.imageUrl && !scene.imageMediaId);
    updateProjectById(activeProject.id, (project) => ({ ...project, studioView: 'scenes', studioStep: 'step2' }));
    if (!targets.length) return addLog('Các cảnh đã có ảnh. Kiểm tra và duyệt ảnh trước khi tạo clip.', 'info');
    await enqueueScenes(targets, 'image');

  };

  const handleGenerateAllVideos = async () => {
    const pending = scenes.filter((scene) => !hasSceneVideo(scene));
    const targets = pending.filter((scene) => scene.imageApproved && (scene.imageUrl || scene.imageMediaId));
    updateProjectById(activeProject.id, (project) => ({ ...project, studioView: 'scenes', studioStep: 'step3' }));
    if (!pending.length) return addLog('Tất cả cảnh đã có clip.', 'info');
    if (targets.length < pending.length) addLog('Cảnh thiếu ảnh đã duyệt chưa được gửi tạo clip.', 'warning');
    if (targets.length) await enqueueScenes(targets, 'video');

  };

  const handleAutoCreate = async () => {
    const projectId = activeProject.id;
    if (autoRun?.status === 'running') {
      updateProjectById(projectId, (project) => ({
        ...project, studioAutoRun: { ...autoRun, status: 'paused', reason: 'Đã tạm dừng. Tác vụ Muse đã gửi vẫn tiếp tục.' }
      }));
      return;
    }
    if (activeProject.mode === 'quick') {
      onBackToQuick?.();
      return;
    }
    if (!canStep2) return;
    const id = crypto.randomUUID();
    updateProjectById(projectId, (project) => ({
      ...project,
      studioAutoRun: {
        ...startStudioAutoRun(id, project.quickJobs),
        sceneIds: project.cloneProduction?.sceneIds ?? (project.studioAutoRun?.status === 'paused' ? project.studioAutoRun.sceneIds : undefined),
        autoApproveImages: project.cloneProduction ? true : undefined
      }
    }));
    if (scenes.length === 0) {
      setInspectorTab('ai');
      if (pendingAiAction?.action === 'create_scenes' && pendingAiAction.targetProjectId === projectId) return;
      if (!(await handleSendIdeaToAi())) {
        updateProjectById(projectId, (project) => project.studioAutoRun?.id === id && project.studioAutoRun.status === 'running'
          ? { ...project, studioAutoRun: { ...project.studioAutoRun, status: 'paused', reason: 'Không gửi được kịch bản sang AI. Kiểm tra kết nối rồi thử lại.' } }
          : project);
      }
    }
  };

  const doneImages = (scenes || []).filter((s) => s.imageApproved).length;
  const doneVideos = (scenes || []).filter(hasSceneVideo).length;
  const hasAnyClip = doneVideos > 0 || (capturedClips || []).length > 0;
  const canStep2 = Boolean(product.title.trim() || product.lockedImages.length > 0 || scriptCfg.generalIdea.trim());
  const nextDetailStep = activeProject.mode !== 'detail' ? 0
    : scenes.length === 0 ? 1
    : doneImages < scenes.length ? 2
    : doneVideos < scenes.length ? 3 : 4;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '340px 1fr', height: '100%', overflow: 'hidden' }}>
      {/* CỘT TRÁI GIỐNG VANZO v1.4.29 */}
      <aside
        style={{
          background: '#070912',
          borderRight: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          overflow: 'hidden'
        }}
      >
        <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
          <div style={{ textAlign: 'center', marginBottom: 10 }}>
            <div style={{ fontWeight: 800, fontSize: 16, color: '#f472b6', letterSpacing: 0.5 }}>NEXUS VIDEO AI PRO</div>
            <div className="row" style={{ justifyContent: 'center', marginTop: 6 }}>
              <button className="btn" style={{ fontSize: 11, padding: '4px 10px' }} onClick={() => setShowNewProjectModal(true)}>
                DỰ ÁN MỚI (TAB MỚI)
              </button>
              <button className="btn" style={{ fontSize: 11, padding: '4px 10px' }} disabled={reloading}
                onClick={() => void handleReloadProject()}>
                {reloading ? 'Đang tải lại…' : 'Tải lại dự án này'}
              </button>
              <button className="btn btn-danger" style={{ fontSize: 11, padding: '4px 10px' }} onClick={() => {
                if (!window.confirm('Xóa toàn bộ cảnh của dự án này? Hành động này không thể hoàn tác.')) return;
                setScenes([]);
                addLog('[Studio] Đã xóa toàn bộ cảnh của dự án (đã xác nhận).', 'warning');
              }}>
                Xóa cảnh
              </button>
            </div>
            {reloadFeedback?.projectId === activeProject.id && (
              <p role={reloadFeedback.ok ? 'status' : 'alert'} style={{ fontSize: 12 }}>{reloadFeedback.text}</p>
            )}
          </div>

          {/* Tài khoản Muse */}
          <div className="card" style={{ padding: 10, marginBottom: 10 }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 12, color: museOpenCount > 0 ? '#4ade80' : '#facc15' }}>
                {museOpenCount > 0 ? `● Muse đang mở (${museOpenCount} luồng)` : '○ Muse chưa mở'}
              </span>
              <MuseAccountTrigger className="btn" style={{ padding: '3px 8px', fontSize: 11 }}>
                <Eye size={12} /> Quản lý Muse
              </MuseAccountTrigger>
            </div>
            {missingMediaScenes.length > 0 && (
              <div style={{ fontSize: 11.5, color: '#facc15', marginTop: 4 }}>
                ⚠ Thiếu file media tại: {missingMediaScenes.join(', ')}. Hãy bấm "Nạp clip" trên thẻ cảnh để chọn lại file.
              </div>
            )}
          </div>

          {activeProject.mode === 'quick' && (
            <div className="card" style={{ padding: 10, marginBottom: 10, borderColor: '#38bdf8' }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <div style={{ fontSize: 11.5, fontWeight: 800, color: '#38bdf8' }}>CHẾ ĐỘ LÀM NHANH</div>
                {onBackToQuick && (
                  <button className="btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={onBackToQuick} title="Quay lại tab Làm nhanh đầy đủ (dán link, đọc link, tạo video)">
                    Mở tab Làm nhanh
                  </button>
                )}
              </div>
              <label className="label" style={{ fontSize: 11 }}>Danh sách sản phẩm (mỗi dòng 1 SP)</label>
              <textarea
                className="textarea"
                style={{ minHeight: 58, fontSize: 12, marginBottom: 6 }}
                value={quickDraft.productLines}
                onChange={(e) => handleQuickProductLinesChange(e.target.value)}
                onKeyDown={(e) => {
                  // Ctrl+A trong ô dán link: xem ghi chú cùng tên trong QuickModeTab.
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
                    e.preventDefault();
                    e.currentTarget.select();
                  }
                }}
              />
              <div className="row" style={{ marginBottom: 6 }}>
                <span style={{ fontSize: 11.5 }}>Số biến thể/SP:</span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  className="input"
                  style={{ width: 64 }}
                  value={quickDraft.variants}
                  onChange={(e) => patchQuickDraft({ variants: Math.max(1, Math.min(5, Math.floor(Number(e.target.value)) || 1)) })}
                />
                <select
                  className="select"
                  style={{ flex: 1, fontSize: 11.5 }}
                  aria-label="Chọn biến thể Làm nhanh"
                  value={scenes.some((scene) => scene.id === selectedSceneId) ? selectedSceneId : ''}
                  onChange={(e) => setSelectedSceneId(e.target.value)}
                >
                  <option value="">Chọn sản phẩm và biến thể</option>
                  {scenes.filter((scene) => scene.quickProductTitle).map((scene) => (
                    <option key={scene.id} value={scene.id}>{scene.quickProductTitle} · Biến thể {scene.quickVariantIndex}</option>
                  ))}
                </select>
              </div>
              {quickTitles.map((title) => {
                const parsedTitle = parseProductLine(title).title;
                const imageCount = activeProject.quickProducts.find((item) => item.title.trim() === title || (parsedTitle && item.title.trim() === parsedTitle))?.selectedImages.length || 0;
                return <div className="row" key={title} style={{ gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
                  <span style={{ flex: 1, minWidth: 80 }}>{title} · {imageCount}/5 ảnh</span>
                  <label className="btn" aria-label={'Thêm ảnh cho ' + title}>
                    Thêm ảnh
                    <input type="file" hidden multiple accept="image/*" disabled={imageCount >= 5} onChange={(event) => {
                      const files = Array.from(event.target.files || []);
                      event.target.value = '';
                      if (files.length) void loadQuickProductImages(title, files.slice(0, 5 - imageCount));
                    }} />
                  </label>
                  {imageCount > 0 && <button className="btn" onClick={() => setQuickProductImages(title, [])}>Bỏ ảnh</button>}
                  <button className="btn btn-danger" aria-label={'Xóa sản phẩm ' + title} title="Xóa sản phẩm này (cả dòng đã dán và ảnh đã thêm)" onClick={() => handleRemoveQuickTitle(title)}>×</button>
                </div>;
              })}
              <div className="row" style={{ gap: 6 }}>
                <button className="btn btn-yellow" style={{ flex: 1, fontSize: 11.5 }} disabled={!onBackToQuick} onClick={onBackToQuick}>
                  Thiết lập số cảnh và tạo video
                </button>
                <button className="btn btn-primary" style={{ flex: 1, fontSize: 11.5 }} disabled={scenes.length === 0} onClick={handleQuickEnqueueAll}>
                  {scenes.some((scene) => !scene.imageUrl && !scene.imageMediaId) ? 'Xếp hàng tạo ảnh' : scenes.some((scene) => !scene.imageApproved) ? 'Kiểm tra ảnh chờ duyệt' : 'Xếp hàng tạo clip'}
                </button>
              </div>
            </div>
          )}

          {activeProject.mode === 'clone' && (
            <div className="card" style={{ padding: 10, marginBottom: 10, borderColor: '#a855f7' }}>
              <div style={{ fontSize: 11.5, fontWeight: 800, color: '#c084fc', marginBottom: 6 }}>SAO CHÉP Ý TƯỞNG</div>
              <button type="button" className="btn" disabled={Boolean(sampleJob)} onClick={() => void loadCloneSample()}
                style={{ width: '100%', justifyContent: 'center', fontSize: 11.5, marginBottom: 6 }}>
                <Upload size={12} /> {sampleJob === 'loading' ? 'Đang chọn hoặc lưu video...' : sampleVideo?.name ? 'Đổi video mẫu' : 'Nạp video mẫu (tối đa 40 MB)'}
              </button>
              {sampleVideo?.name && <div className="label">{sampleVideo.name}</div>}
              {sampleMediaId && samplePreview?.mediaId === sampleMediaId && (
                samplePreview.url ? <video
                  ref={samplePlayer}
                  key={sampleMediaId}
                  src={samplePreview.url}
                  controls
                  style={{ width: '100%', maxHeight: 120, borderRadius: 6, marginBottom: 6, background: '#000' }}
                /> : <p role="alert">Tệp video mẫu đã mất. Hãy nạp lại video.</p>
              )}
              <button className="btn" style={{ marginBottom: 6 }} disabled={!sampleMediaId || Boolean(sampleJob)} onClick={() => void inspectCloneSample()}>
                {sampleJob === 'inspecting' ? 'Đang dò điểm cắt...' : 'Dò điểm cắt video mẫu'}
              </button>
              {sampleErrors[activeProject.id] && <p role="alert">{sampleErrors[activeProject.id]}</p>}
              {sampleInspection && <div style={{ fontSize: 11.5, marginBottom: 6 }}>
                {sampleInspection.durationSec.toFixed(1)} giây · {sampleInspection.hasAudio ? 'Có luồng âm thanh' : 'Không có luồng âm thanh'}
                <div>{sampleInspection.cutsSec.length ? `Điểm cắt ước tính: ${sampleInspection.cutsSec.slice(0, 19).map((sec) => sec.toFixed(1) + ' giây').join(', ')}` : 'Chưa phát hiện điểm cắt rõ.'}</div>
                {sampleInspection.scannedSec < sampleInspection.durationSec && <div>Đã dò {sampleInspection.scannedSec} giây đầu.</div>}
                {sampleInspection.frames?.length ? <details style={{ marginTop: 8 }}>
                  <summary>Khung hình từng đoạn ({sampleInspection.frames.length})</summary>
                  <div style={{ display: 'flex', gap: 6, overflowX: 'auto', padding: '6px 0' }}>
                    {sampleInspection.frames.map((frame, index) => <button type="button" key={frame.startSec}
                      className="btn" style={{ flex: '0 0 88px', flexDirection: 'column', padding: 4, whiteSpace: 'normal' }}
                      aria-label={`Đoạn ${index + 1}, ${frame.startSec.toFixed(1)} đến ${frame.endSec.toFixed(1)} giây`}
                      onClick={() => { if (samplePlayer.current) { samplePlayer.current.pause(); samplePlayer.current.currentTime = frame.atSec; } }}>
                      {frame.imageDataUrl && <img src={frame.imageDataUrl} alt="" style={{ width: 78, height: 48, objectFit: 'contain' }} />}
                      <span>{frame.startSec.toFixed(1)}–{frame.endSec.toFixed(1)} giây</span>
                    </button>)}
                  </div>
                </details> : null}
              </div>}
              <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                <select className="select" aria-label="Ngôn ngữ lời thoại video mẫu" disabled={Boolean(sampleJob)}
                  value={activeProject.cloneTranscriptLanguage || ''} onChange={(event) => {
                    const cloneTranscriptLanguage = event.target.value as '' | 'vi' | 'en';
                    updateProjectById(activeProject.id, (project) => ({ ...project, cloneTranscriptLanguage }));
                  }}>
                  <option value="">Tự nhận ngôn ngữ</option>
                  <option value="vi">Tiếng Việt</option>
                  <option value="en">Tiếng Anh</option>
                </select>
                <button className="btn" disabled={!sampleMediaId || Boolean(sampleJob) || sampleInspection?.hasAudio === false} onClick={() => void transcribeCloneSample()}>
                  {sampleJob === 'transcribing' ? 'Đang chép lời thoại...' : 'Chép lời thoại trên máy'}
                </button>
              </div>
              {sampleTranscript && <details style={{ marginBottom: 6 }}>
                <summary>Lời chép từ video · {sampleTranscript.segments.length} đoạn</summary>
                <div style={{ maxHeight: 120, overflow: 'auto' }}>
                  {sampleTranscript.segments.length ? sampleTranscript.segments.map((segment, index) =>
                    <div key={index}>{segment.startSec.toFixed(1)}–{segment.endSec.toFixed(1)} giây · {segment.text}</div>
                  ) : <p>Không phát hiện lời thoại trong đoạn đã quét.</p>}
                </div>
                {sampleTranscript.segments.length > 0 && scriptCfg.hasDialogue && <label className="row">
                  <input type="checkbox" checked={Boolean(activeProject.cloneUseTranscript)} onChange={(event) => {
                    const cloneUseTranscript = event.target.checked;
                    updateProjectById(activeProject.id, (project) => ({ ...project, cloneUseTranscript }));
                  }} />
                  Dùng lời chép làm thoại nháp
                </label>}
              </details>}
              <label className="label" htmlFor="clone-product-links">Link sản phẩm mới</label>
              <textarea id="clone-product-links" className="textarea"
                placeholder="Mỗi dòng một link Shopee hoặc TikTok Shop, tối đa 10 link mỗi lượt"
                value={cloneLinkInputs[activeProject.id] || ''}
                onChange={(event) => {
                  const value = event.target.value;
                  setCloneLinkInputs((previous) => ({ ...previous, [activeProject.id]: value }));
                }} />
              <button className="btn" type="button" style={{ margin: '6px 0' }}
                disabled={Boolean(cloneReadingId) || !cloneLinkInputs[activeProject.id]?.trim()}
                onClick={() => void handleCloneReadLinks()}>Đọc link sản phẩm mới</button>
              {cloneLinkReports[activeProject.id] && <p role="status">{cloneLinkReports[activeProject.id]}</p>}
              <input
                className="input"
                style={{ fontSize: 12, marginBottom: 6 }}
                placeholder="Sản phẩm mới áp dụng..."
                value={cloneNewProduct}
                onChange={(event) => {
                  const cloneDraftProduct = event.target.value;
                  updateProjectById(activeProject.id, (current) => ({ ...current, cloneDraftProduct }));
                }}
              />
              <textarea
                className="textarea"
                style={{ minHeight: 50, fontSize: 11.5, marginBottom: 6 }}
                aria-label="Ghi chú hình ảnh video mẫu"
                placeholder="Ghi chú hình ảnh muốn áp dụng, mỗi dòng là một cảnh"
                value={cloneNotes}
                onChange={(event) => {
                  const cloneNotes = event.target.value;
                  updateProjectById(activeProject.id, (current) => ({ ...current, cloneNotes }));
                }}
              />
              <button className="btn btn-yellow" style={{ width: '100%', fontSize: 11.5 }} disabled={Boolean(sampleJob) || (!cloneNotes.trim() && !sampleInspection && !(scriptCfg.hasDialogue && activeProject.cloneUseTranscript && sampleTranscript?.segments.length))} onClick={() => handleClonePushDraft()}>
                Đưa bản nháp vào Studio
              </button>
              {cloneReplaceRevision === cloneSceneRevision && (
                <div className="card" role="group" aria-label="Xác nhận thay cảnh bằng bản nháp">
                  <p>Bản nháp sẽ thay {scenes.length} cảnh đang có trong Studio.</p>
                  <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                    <button type="button" className="btn" onClick={() => setCloneReplaceRevision('')}>Giữ cảnh hiện có</button>
                    <button type="button" className="btn btn-warning" disabled={Boolean(sampleJob)} onClick={() => handleClonePushDraft(true)}>Thay bằng bản nháp</button>
                  </div>
                </div>
              )}

              <button className="btn" style={{ marginTop: 6 }} disabled={!cloneNewProduct.trim()} onClick={() => {
                const title = cloneNewProduct.trim();
                updateProjectById(activeProject.id, (current) => ({ ...current, cloneDraftProduct: '', cloneProducts: [...current.cloneProducts, {
                  id: crypto.randomUUID(), title, price: '', url: '', description: '', images: [], selectedImages: [], scriptText: ''
                }] }));
              }}>Thêm sản phẩm vào lô</button>
              {cloneProducts.map((item) => <div key={item.id} className="card" style={{ marginTop: 6 }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                  <strong>{item.title}</strong>
                  <button className="btn" type="button" aria-label={'Gỡ ' + item.title + ' khỏi lô'} onClick={() =>
                    updateProjectById(activeProject.id, (current) => ({ ...current, cloneProducts: current.cloneProducts.filter((entry) => entry.id !== item.id) }))
                  }>Gỡ</button>
                </div>
                <div className="row" style={{ gap: 4, marginBottom: 4 }}>
                  <input
                    className="input"
                    style={{ flex: 1, fontSize: 11 }}
                    placeholder="Link Shopee / TikTok SP (tùy chọn)..."
                    value={item.url || ''}
                    onChange={(event) => {
                      const url = event.target.value;
                      updateProjectById(activeProject.id, (current) => ({
                        ...current,
                        cloneProducts: current.cloneProducts.map((entry) => entry.id === item.id ? { ...entry, url } : entry)
                      }));
                    }}
                  />
                  <button
                    className="btn"
                    type="button"
                    style={{ fontSize: 11, padding: '3px 7px' }}
                    disabled={!(item.url || '').trim() || cloneReadingId === item.id}
                    onClick={() => void handleCloneReadProduct(item.id)}
                  >
                    {cloneReadingId === item.id ? 'Đang đọc...' : 'Đọc link'}
                  </button>
                </div>
                <div className="row" style={{ gap: 6, marginBottom: 4, flexWrap: 'wrap' }}>
                  <label className="btn" style={{ fontSize: 11, padding: '3px 8px', cursor: 'pointer' }}>
                    + Ảnh SP ({(item.selectedImages || []).length}/5)
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      hidden
                      onChange={(event) => {
                        const files = Array.from(event.target.files || []);
                        event.target.value = '';
                        if (files.length) void handleCloneProductImages(item.id, files);
                      }}
                    />
                  </label>
                  <button
                    className="btn"
                    type="button"
                    style={{ fontSize: 11, padding: '3px 8px' }}
                    disabled={cloneRewritingId === item.id}
                    onClick={() => void handleCloneRewriteScript(item)}
                  >
                    <Sparkles size={11} /> {cloneRewritingId === item.id ? 'Đang viết...' : 'Viết kịch bản theo mẫu (AI)'}
                  </button>
                </div>
                {(item.images || []).length > 0 && (
                  <div className="row" style={{ gap: 4, flexWrap: 'wrap', marginBottom: 4 }}>
                    {(item.images || []).map((imgUrl, idx) => {
                      const chosen = (item.selectedImages || []).includes(imgUrl);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => updateProjectById(activeProject.id, (current) => ({
                            ...current,
                            cloneProducts: current.cloneProducts.map((entry) => {
                              if (entry.id !== item.id) return entry;
                              const cur = entry.selectedImages || [];
                              const next = cur.includes(imgUrl)
                                ? cur.filter((u) => u !== imgUrl)
                                : cur.length < 5 ? [...cur, imgUrl] : cur;
                              return { ...entry, selectedImages: next };
                            })
                          }))}
                          style={{
                            width: 34,
                            height: 34,
                            padding: 0,
                            borderRadius: 4,
                            overflow: 'hidden',
                            border: chosen ? '2px solid #4ade80' : '1px solid var(--border)',
                            cursor: 'pointer'
                          }}
                          title={chosen ? 'Đang chọn gửi Muse (bấm để bỏ)' : 'Bấm để chọn ảnh gửi Muse (tối đa 5)'}
                        >
                          <img src={imgUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        </button>
                      );
                    })}
                  </div>
                )}
                <textarea className="textarea" aria-label={'Kịch bản Muse cho ' + item.title} placeholder="Cảnh 1 (hình): Mô tả hình ảnh" value={item.scriptText}
                  onChange={(event) => {
                    const scriptText = event.target.value;
                    updateProjectById(activeProject.id, (current) => ({ ...current, cloneProducts: current.cloneProducts.map((entry) =>
                      entry.id === item.id ? { ...entry, scriptText } : entry) }));
                  }} />
              </div>)}
              <CloneBackgroundPicker key={activeProject.id} />
              {cloneProductionError?.projectId === activeProject.id && <p role="alert">{cloneProductionError.message}</p>}
              <button className="btn btn-ruby" disabled={cloneSending || !pendingCloneCount} onClick={() => {
                try {
                  setCloneProductionError(undefined);
                  queueCloneProductions(activeProject);
                } catch (error) {
                  setCloneProductionError({ projectId: activeProject.id, message: error instanceof Error ? error.message : 'Kịch bản chưa hợp lệ.' });
                }
              }}>
                Tạo {pendingCloneCount} video
              </button>
              {projects.filter((item) => item.cloneProduction?.parentId === activeProject.id).map((item) => (
                <button key={item.id} className="btn" onClick={() => setActiveProjectId(item.id)}>
                  {item.name} · {item.cloneProduction?.sceneIds.filter((id) =>
                    item.scenes.some((scene) => scene.id === id && hasSceneVideo(scene))).length}/{item.cloneProduction?.sceneIds.length} clip · Mở
                </button>
              ))}
            </div>
          )}

          {/* TƯ LIỆU THAM KHẢO */}
          <div style={{ fontSize: 11.5, fontWeight: 700, color: '#facc15', marginBottom: 6 }}>TƯ LIỆU THAM KHẢO</div>
          <div className="row" style={{ marginBottom: 6, flexWrap: 'nowrap', gap: 6 }}>
            <select className="select" value={castPickerId} onChange={(e) => setCastPickerId(e.target.value)}>
              <option value="">+ Chọn nhân vật thêm vào dàn...</option>
              {characters.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.gender})</option>)}
            </select>
            <button
              className="btn btn-ruby"
              style={{ padding: '6px 9px', fontSize: 11.5, whiteSpace: 'nowrap' }}
              onClick={() => {
                if (castPickerId) {
                  const character = characters.find((item) => item.id === castPickerId);
                  if (character) addStudioCharacter(character);
                  setCastPickerId('');
                } else {
                  setShowCharModal(true);
                }
              }}
            >
              + Thêm nhân vật
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
            {castCharacterIds.length === 0 ? (
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Dàn nhân vật: AI tự chọn (hoặc bấm Thư viện để thêm).</div>
            ) : (
              castCharacterIds.map((cid, idx) => {
                const ch = characters.find((c) => c.id === cid);
                if (!ch) return null;
                return (
                  <div key={cid} className="row" style={{ justifyContent: 'space-between', background: '#111420', padding: '4px 8px', borderRadius: 6, fontSize: 11.5 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {idx + 1}. <strong>{ch.name}</strong> <span style={{ color: 'var(--muted)' }}>({ch.voice})</span>
                    </span>
                    <div className="row" style={{ gap: 2 }}>
                      <button
                        className="btn"
                        style={{ padding: '1px 5px', fontSize: 10 }}
                        disabled={idx === 0}
                        onClick={() => {
                          const next = [...castCharacterIds];
                          [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                          setCastCharacterIds(next);
                        }}
                      >▲</button>
                      <button
                        className="btn"
                        style={{ padding: '1px 5px', fontSize: 10 }}
                        disabled={idx === castCharacterIds.length - 1}
                        onClick={() => {
                          const next = [...castCharacterIds];
                          [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                          setCastCharacterIds(next);
                        }}
                      >▼</button>
                      <button className="btn" style={{ padding: '1px 5px', fontSize: 10, color: '#fca5a5' }} onClick={() => removeCharacterFromCast(cid)} title="Gỡ khỏi dự án">×</button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="row" style={{ marginBottom: 8, flexWrap: 'nowrap', gap: 6 }}>
            <button className="btn btn-yellow" style={{ flex: 1, fontSize: 11.5 }} onClick={() => setShowCharModal(true)}>
              <Users size={13} /> Thư viện nhân vật ({characters.length})
            </button>
            <button className="btn" style={{ flex: 1, fontSize: 11.5 }} onClick={() => setShowBgModal(true)}>
              Bối cảnh: {bgMode === 'reference' && activeProject.bgName ? activeProject.bgName : 'AI tự chọn'}
            </button>
          </div>

          <div className="row" style={{ gap: 6, marginBottom: 8 }}>
            <label className="btn" style={{ flex: 1, justifyContent: 'center', fontSize: 11.5, cursor: 'pointer' }}>
              <Plus size={14} /> + Sản phẩm ({product.lockedImages.length}/5)
              <input type="file" accept="image/*" multiple hidden onChange={handleUploadProduct} />
            </label>
            <button className="btn" style={{ flex: 1, justifyContent: 'center', fontSize: 11.5 }} onClick={() => setShowPresetModal(true)}>
              Mẫu cài đặt
            </button>
          </div>

          <div className="row" style={{ gap: 6, marginBottom: 6 }}>
            <input
              className="input"
              style={{ flex: 1, fontSize: 11.5 }}
              placeholder="Link Shopee / TikTok sản phẩm..."
              value={product.url || ''}
              onChange={(e) => setProduct((p) => ({ ...p, url: e.target.value }))}
            />
            <button
              className="btn"
              style={{ fontSize: 11, padding: '5px 8px' }}
              disabled={!(product.url || '').trim() || detailReadingShop}
              onClick={() => void handleReadDetailProduct()}
            >
              {detailReadingShop ? 'Đang đọc...' : 'Đọc link'}
            </button>
            <button
              className="btn"
              style={{ fontSize: 11, padding: '5px 7px' }}
              onClick={() => void api?.shopShow?.(true, (product.url || '').trim() || 'https://shopee.vn/')}
              title="Mở cửa sổ trình duyệt để đăng nhập Shopee/TikTok nếu link cần đăng nhập"
            >
              Mở Shop
            </button>
          </div>
          <ShopLoginButtons disabled={detailReadingShop} />
          {detailShopStatus && (
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 6 }}>{detailShopStatus}</div>
          )}

          <div className="grid-2" style={{ gap: 6, marginBottom: 6 }}>
            <input
              className="input"
              style={{ fontSize: 12.5 }}
              placeholder="Tên sản phẩm (SP1–SP5)..."
              value={product.title}
              onChange={(e) => setProduct((p) => ({ ...p, title: e.target.value }))}
            />
            <input
              className="input"
              style={{ fontSize: 12 }}
              placeholder="Giá sản phẩm (tùy chọn)"
              value={product.price}
              onChange={(e) => setProduct((p) => ({ ...p, price: e.target.value }))}
            />
          </div>
          <textarea
            className="textarea"
            style={{ minHeight: 42, fontSize: 11.5, marginBottom: 8 }}
            placeholder="Mô tả nhanh sản phẩm (công dụng, điểm nổi bật)..."
            value={product.description}
            onChange={(e) => setProduct((p) => ({ ...p, description: e.target.value }))}
          />
          {product.images.length > 0 && (
            <div className="row" style={{ gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
              {product.images.slice(0, 12).map((imgUrl, idx) => {
                const locked = product.lockedImages.includes(imgUrl);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => toggleDetailProductImage(imgUrl)}
                    style={{
                      width: 36,
                      height: 36,
                      padding: 0,
                      borderRadius: 4,
                      overflow: 'hidden',
                      border: locked ? '2px solid #4ade80' : '1px solid var(--border)',
                      cursor: 'pointer'
                    }}
                    title={locked ? 'Đang khóa tham chiếu (bấm để bỏ)' : 'Bấm để chọn khóa ảnh sản phẩm (tối đa 5)'}
                  >
                    <img src={imgUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </button>
                );
              })}
            </div>
          )}

          {/* KIỂU VIDEO */}
          <div style={{ fontSize: 11.5, fontWeight: 700, color: '#facc15', marginBottom: 6 }}>KIỂU VIDEO</div>
          <select className="select" style={{ marginBottom: 8 }} value={scriptCfg.template} onChange={(e) => updateCfg({ template: e.target.value })}>
            {!SCRIPT_TEMPLATES.some((template) => template === scriptCfg.template) && <option value={scriptCfg.template}>{scriptCfg.template}</option>}
            {SCRIPT_TEMPLATES.map((template) => <option key={template} value={template}>{template}</option>)}
          </select>

          <div className="seg-group" style={{ marginBottom: 8 }}>
            <button className={`seg-btn ${scriptCfg.cameraMode === 'Lộ mặt' ? 'active' : ''}`} onClick={() => updateCfg({ cameraMode: 'Lộ mặt' })}>Lộ mặt</button>
            <button className={`seg-btn ${scriptCfg.cameraMode === 'POV' ? 'active' : ''}`} onClick={() => updateCfg({ cameraMode: 'POV' })}>POV</button>
          </div>

          <label className="row" style={{ cursor: 'pointer', fontSize: 12, marginBottom: 10 }}>
            <input type="checkbox" checked={scriptCfg.animalSpeaking} onChange={(e) => updateCfg({ animalSpeaking: e.target.checked })} />
            <span>Nhân vật là động vật biết nói (nhép miệng như người)</span>
          </label>

          <div className="grid-2" style={{ gap: 8, marginBottom: 8 }}>
            <select className="select" value={scriptCfg.visualStyle} onChange={(e) => updateCfg({ visualStyle: e.target.value })}>
              {VISUAL_STYLES.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
            <select className="select" value={scriptCfg.mood} onChange={(e) => updateCfg({ mood: e.target.value })}>
              {MOODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>

          <label className="label">Ý TƯỞNG VIDEO</label>
          <textarea
            className="textarea"
            style={{ minHeight: 72, marginBottom: 6 }}
            placeholder="VD: Review máy hút bụi, giữ gương mặt/áo quần nhất quán..."
            value={scriptCfg.generalIdea}
            onChange={(e) => updateCfg({ generalIdea: e.target.value })}
          />
          <div className="row" style={{ gap: 6, marginBottom: 6 }}>
            <button className="btn btn-ruby" style={{ flex: 1, fontSize: 11.5 }} disabled={isGeneratingScript} onClick={() => void handleSendIdeaToAi('create')}>
              <Sparkles size={13} /> {isGeneratingScript ? 'Đang lập kịch bản...' : 'Lập kịch bản bằng AI'}
            </button>
            {scenes.length > 0 && (
              <button className="btn" style={{ fontSize: 11.5 }} disabled={isGeneratingScript} onClick={() => void handleSendIdeaToAi('review')} title="Rà soát và tối ưu lại lời thoại + hình ảnh của các cảnh hiện tại trong tab">
                Rà kịch bản & thoại bằng AI
              </button>
            )}
          </div>
          {aiPromptStatus && aiPromptStatus.projectId === activeProject.id && (
            <div style={{ fontSize: 11, color: aiPromptStatus.ok ? '#4ade80' : '#fca5a5', marginBottom: 6 }}>
              {aiPromptStatus.ok ? '● ' : '⚠ '}
              {aiPromptStatus.message}
              {lastAiPromptText && (
                <button
                  className="btn"
                  style={{ marginLeft: 6, padding: '1px 6px', fontSize: 10 }}
                  onClick={() => { navigator.clipboard?.writeText(lastAiPromptText); addLog('Đã sao chép prompt kịch bản AI.'); }}
                >
                  Sao chép prompt
                </button>
              )}
            </div>
          )}
          <div style={{ marginBottom: 10 }}>
            <label className="label">KỊCH BẢN</label>
            <textarea
              className="textarea"
              style={{ minHeight: 120, fontSize: 11, marginBottom: 4 }}
              placeholder='Kịch bản AI sẽ hiện ở đây sau khi bấm "Lập kịch bản bằng AI" — hoặc dán JSON từ AI vào đây ({"action":"create_scenes",...}).'
              value={pastedAiJson}
              onChange={(e) => updateScriptDraft({ text: e.target.value })}
            />
            <button className="btn" style={{ width: '100%', fontSize: 11 }} disabled={!pastedAiJson.trim()} onClick={handlePreviewPastedAi}>
              Kiểm tra & Xem trước kết quả AI
            </button>
            {aiValidationErrors.length > 0 && (
              <div style={{ fontSize: 11, color: '#fca5a5', marginTop: 4 }}>
                {aiValidationErrors.map((err, i) => <div key={i}>⚠ {err}</div>)}
              </div>
            )}
          </div>

          {/* LỜI THOẠI & KỸ THUẬT */}
          <div style={{ fontSize: 11.5, fontWeight: 700, color: '#facc15', marginBottom: 6 }}>LỜI THOẠI & KỸ THUẬT</div>
          <div className="seg-group" style={{ marginBottom: 8 }}>
            <button className={`seg-btn ${!scriptCfg.hasDialogue ? 'active' : ''}`} onClick={() => updateCfg({ hasDialogue: false })}>Không thoại</button>
            <button className={`seg-btn ${scriptCfg.hasDialogue ? 'active' : ''}`} onClick={() => updateCfg({ hasDialogue: true })}>Có thoại</button>
          </div>

          {scriptCfg.hasDialogue && <div className="grid-2" style={{ gap: 8, marginBottom: 8 }}>
            <select className="select" value={scriptCfg.language} onChange={(e) => updateCfg({ language: e.target.value })}>
              {scriptCfg.language === 'Tự nhận (Tiếng Việt)' && (
                <option value="Tự nhận (Tiếng Việt)">Tự nhận (Tiếng Việt)</option>
              )}
              {LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>{lang}</option>
              ))}
            </select>
            <select className="select" value={scriptCfg.region} onChange={(e) => handleVoiceRegionChange(e.target.value)}>
              {REGIONS.map((region) => (
                <option key={region} value={region}>{region}</option>
              ))}
            </select>
          </div>}
          <div className="grid-2" style={{ gap: 8, marginBottom: 8 }}>
            {scriptCfg.hasDialogue && <select className="select" value={scriptCfg.ttsProvider} onChange={(e) => handleProviderChange(e.target.value as any)}>
              <option value="vieneu">VieNeu-TTS</option>
              <option value="elevenlabs">ElevenLabs</option>
              <option value="cit">CIT Voice</option>
              <option value="windows">Windows</option>
            </select>}
            <select
              className="select"
              value={scriptCfg.preferredAccountId || 'auto'}
              onChange={(e) => updateCfg({ preferredAccountId: e.target.value })}
              title="Chọn tài khoản Muse chạy dự án"
            >
              <option value="auto">Muse: Tự động</option>
              {museAccountsList.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          {scriptCfg.hasDialogue && <>
          <select
            className="select"
            style={{ marginBottom: 6 }}
            value={scriptCfg.voiceName}
            onChange={(e) => handleVoiceNameChange(e.target.value)}
            aria-label="Chọn giọng đọc dự án"
          >
            <optgroup label={`Giọng ${scriptCfg.region}`}>
              {(VOICES_BY_REGION[scriptCfg.region] || VOICES_BY_REGION[REGIONS[0]]).map((voiceName) => (
                <option key={voiceName} value={voiceName}>{voiceName}</option>
              ))}
            </optgroup>
            {!Object.values(VOICES_BY_REGION).flat().includes(scriptCfg.voiceName) && !kokoroVoiceByVoiceName(scriptCfg.voiceName) && (
              <option value={scriptCfg.voiceName}>{scriptCfg.voiceName}</option>
            )}
            <optgroup label="Giọng đa ngôn ngữ Kokoro">
              {KOKORO_VOICES.map((voice) => {
                const label = kokoroVoiceLabel(voice);
                return <option key={voice.code} value={label}>{label}</option>;
              })}
            </optgroup>
          </select>
          {(scriptCfg.ttsProvider === 'vieneu' || scriptCfg.ttsProvider === 'cit') && unmappedVoiceReason(scriptCfg.voiceName) && !kokoroVoiceByVoiceName(scriptCfg.voiceName) && (
            <div style={{ fontSize: 11, color: '#fca5a5', marginBottom: 6 }}>
              ⚠ {unmappedVoiceReason(scriptCfg.voiceName)} (đang dùng mặc định {DEFAULT_VOICE_NAME}).
            </div>
          )}

          <div className="row" style={{ marginBottom: 8 }}>
            <span style={{ fontSize: 11.5, color: 'var(--muted)', flex: 1 }}>
              Giọng: <strong>{scriptCfg.voiceName}</strong>
            </span>
            <button className="btn" style={{ padding: '5px 10px', fontSize: 11.5 }} disabled={voicePreviewing} onClick={() => void handlePreviewProjectVoice()} title="Đọc thử một câu mẫu bằng đúng giọng và provider đang chọn (CIT qua cổng 8001, VieNeu qua preset đã map)">
              <Volume2 size={13} /> {voicePreviewing ? 'Đang thử...' : 'Nghe thử giọng'}
            </button>
            <button className="btn btn-yellow" style={{ padding: '5px 10px', fontSize: 11.5 }} onClick={() => setShowVoiceModal(true)}>
              Thư viện giọng
            </button>
          </div>
          {voicePreview && (
            <div style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 11, color: voicePreview.error ? 'var(--danger)' : '#94a3b8', marginBottom: 4 }}>
                {voicePreview.status}{voicePreview.error ? `: ${voicePreview.error}` : ''}
              </div>
              {voicePreview.url && (
                <audio controls autoPlay src={voicePreview.url} style={{ width: '100%', height: 30 }} />
              )}
            </div>
          )}
          {dialogueVoiceHint.note && (
            <div style={{ fontSize: 11, color: '#facc15', marginBottom: 8 }}>ℹ {dialogueVoiceHint.note}</div>
          )}
          {dialogueVoiceHint.warning && (
            <div style={{ fontSize: 11, color: '#fca5a5', marginBottom: 8 }}>⚠ {dialogueVoiceHint.warning}</div>
          )}
          </>}

          <div className="grid-2" style={{ gap: 8, marginBottom: 4 }}>
            <input type="number" min={1} max={20} className="input" value={scriptCfg.sceneCount} onChange={(e) => updateCfg({ sceneCount: Number(e.target.value) || 6 })} />
            <select className="select" value={scriptCfg.aspectRatio} onChange={(e) => updateCfg({ aspectRatio: e.target.value as any })}>
              <option value="9:16">9:16</option>
              <option value="16:9">16:9 YouTube</option>
              <option value="1:1">1:1 Vuông</option>
              <option value="4:3">4:3 Ngang</option>
              <option value="3:4">3:4 Dọc</option>
            </select>
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 8 }}>
            {scenes.length ? 'Theo thời lượng từng cảnh' : 'Mỗi cảnh khoảng 10 giây'} · Tổng dự kiến <strong>{(scenes.length ? scenes.reduce((total, scene) => total + (scene.durationSec ?? 10), 0) : scriptCfg.sceneCount * 10).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} giây</strong>
          </div>

          <button className="btn" style={{ width: '100%', justifyContent: 'space-between', fontSize: 12 }} onClick={() => setShowAdvanced((v) => !v)}>
            <span>{showAdvanced ? '▾' : '▸'} NÂNG CAO • {scriptCfg.speed.toUpperCase()}</span>
          </button>
          {showAdvanced && (
            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <select className="select" value={scriptCfg.speed} onChange={(e) => updateCfg({ speed: e.target.value as any })}>
                <option value="Chậm rãi">Chậm rãi</option>
                <option value="Vừa">Vừa</option>
                <option value="Nhanh">Nhanh</option>
              </select>
              <select className="select" value={scriptCfg.hookType} onChange={(e) => updateCfg({ hookType: e.target.value })}>
                <option value="Tự chọn (AI quyết định)">Hook: Tự chọn (AI quyết định)</option>
                <option value="Câu hỏi gây tò mò">Hook: Câu hỏi gây tò mò</option>
                <option value="Nỗi đau / vấn đề">Hook: Nỗi đau / vấn đề</option>
                <option value="Kết quả / ưu đãi bất ngờ">Hook: Kết quả / ưu đãi bất ngờ</option>
                <option value="Ngược đời / cảnh báo">Hook: Ngược đời / cảnh báo</option>
                <option value="Kể chuyện">Hook: Kể chuyện</option>
              </select>
              <select className="select" value={scriptCfg.ctaType} onChange={(e) => updateCfg({ ctaType: e.target.value })}>
                <option value="Tự chọn (góc trái / ở dưới)">CTA: Tự chọn (góc trái / ở dưới)</option>
                <option value="Xem ở góc trái">CTA: Xem ở góc trái</option>
                <option value="Xem ở dưới">CTA: Xem ở dưới</option>
                <option value="Không kêu gọi">CTA: Không kêu gọi</option>
              </select>
              <select className="select" value={scriptCfg.speechStyle} onChange={(e) => updateCfg({ speechStyle: e.target.value as any })}>
                <option value="Tự nhiên">Cách nói: Tự nhiên</option>
                <option value="Lồng tiếng">Cách nói: Lồng tiếng</option>
                <option value="Nguyên văn">Cách nói: Nguyên văn</option>
              </select>
              <label className="row" style={{ fontSize: 11.5, cursor: 'pointer' }}>
                <input type="checkbox" checked={scriptCfg.reviewDialogueNatural} onChange={(e) => updateCfg({ reviewDialogueNatural: e.target.checked })} />
                <span>Yêu cầu AI rà lại lời thoại khi lập kịch bản</span>
              </label>
            </div>
          )}
        </div>

        {/* CỤM 4 BƯỚC GHIM CỐ ĐỊNH DƯỚI ĐÁY CỘT TRÁI */}
        <div style={{ borderTop: '1px solid var(--border)', padding: 12, background: '#05070e' }}>
          <button
            className="btn btn-auto-create"
            style={{ width: '100%', justifyContent: 'center', marginBottom: 8, padding: '10px 14px' }}
            disabled={activeProject.mode !== 'quick' && (!canStep2 || isGeneratingScript) && autoRun?.status !== 'running'}
            onClick={handleAutoCreate}
          >
            <Zap size={15} /> {autoRun?.status === 'running' ? 'TẠM DỪNG TỰ ĐỘNG' : autoRun?.status === 'paused' ? 'TIẾP TỤC TỰ ĐỘNG' : 'TỰ ĐỘNG TẠO'}
          </button>
          {autoRun && <div role="status" className="muted" style={{ fontSize: 11.5, marginBottom: 8 }}>
            <span>{studioAutoStatus(activeProject, autoRun)}</span>
            {autoRun.status === 'paused' && (
              <button
                type="button"
                className="btn"
                style={{ marginLeft: 6, padding: '2px 7px', fontSize: 10.5 }}
                disabled={!canStep2 || isGeneratingScript}
                onClick={handleAutoCreate}
              >
                Thử lại / Tiếp tục
              </button>
            )}
          </div>}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button
              className={`btn ${scenes.length === 0 ? 'btn-yellow' : 'btn-success'}`}
              style={{ justifyContent: 'space-between' }}
              disabled={!canStep2 || isGeneratingScript}
              onClick={activeProject.mode === 'quick' ? onBackToQuick : handleGenerateScript}
            >
              <span>{isGeneratingScript ? '1. Đang lập kịch bản...' : '1. Tạo bản nháp'}</span>
              <span>{scenes.length > 0 ? `${scenes.length} cảnh` : 'TIẾP THEO'}</span>
            </button>
            <button
              className={`btn ${nextDetailStep === 2 ? 'btn-yellow' : doneImages === scenes.length && scenes.length > 0 ? 'btn-success' : ''}`}
              style={{ justifyContent: 'space-between' }}
              disabled={scenes.length === 0}
              onClick={handleGenerateAllImages}
            >
              <span>2. Tạo ảnh tất cả cảnh</span>
              {scenes.length === 0 ? <Lock size={13} /> : <span>{doneImages}/{scenes.length}{nextDetailStep === 2 && ' · Tiếp theo'}</span>}
            </button>
            <button
              className={`btn ${nextDetailStep === 3 ? 'btn-yellow' : doneVideos === scenes.length && scenes.length > 0 ? 'btn-success' : ''}`}
              style={{ justifyContent: 'space-between' }}
              disabled={scenes.length === 0}
              onClick={handleGenerateAllVideos}
            >
              <span>3. Tạo video tất cả cảnh</span>
              {scenes.length === 0 ? <Lock size={13} /> : <span>{doneVideos}/{scenes.length}{nextDetailStep === 3 && ' · Tiếp theo'}</span>}
            </button>
            <button
              className={`btn ${studioView === 'merge' || nextDetailStep === 4 ? 'btn-yellow' : ''}`}
              style={{ justifyContent: 'space-between' }}
              disabled={!hasAnyClip}
              onClick={() => navigateToStep('step4', activeProject.id)}
            >
              <span>4. Ghép phim</span>
              {!hasAnyClip ? <Lock size={13} /> : <span>{nextDetailStep === 4 ? 'Tiếp theo' : 'Mở'}</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* VÙNG PHẢI: THANH BƯỚC + VÙNG CHÍNH + VÙNG XEM / AI + KHAY TÁC VỤ */}
      <main style={{ overflowY: 'auto', padding: 16, background: '#05070e', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Thanh bước thống nhất */}
        <div
          className="row"
          style={{
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            borderBottom: '1px solid var(--border)',
            paddingBottom: 10,
            position: 'sticky',
            top: 0,
            zIndex: 20,
            background: '#08090d'
          }}
        >
          <div className="seg-group">
            {[
              { id: 'step1', label: '1. Kịch bản' },
              { id: 'step2', label: '2. Ảnh cảnh' },
              { id: 'step3', label: '3. Video' },
              { id: 'step4', label: '4. Ghép & Xuất' }
            ].map((st) => {
              const active = (studioView === 'merge' ? 'step4' : studioStep) === st.id;
              return (
                <button
                  key={st.id}
                  className={`seg-btn ${active ? 'active' : ''}`}
                  disabled={st.id === 'step4' && !hasAnyClip}
                  onClick={() => navigateToStep(st.id, activeProject.id)}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
          <div className="row" style={{ gap: 6 }}>
            {activeProject.mode === 'detail' && studioView !== 'merge' && scenes.length > 0 && (
              <button type="button" className="btn" style={{ fontSize: 11.5 }} onClick={addManualScene}>
                + Thêm cảnh
              </button>
            )}
            <button className={`btn ${inspectorTab === 'preview' ? 'btn-yellow' : ''}`} style={{ fontSize: 11.5 }} onClick={() => setInspectorTab('preview')}>
              Xem trước
            </button>
            <button className={`btn ${inspectorTab === 'ai' ? 'btn-yellow' : ''}`} style={{ fontSize: 11.5 }} onClick={() => setInspectorTab('ai')}>
              AI theo dự án {pendingAiAction ? '●' : ''}
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: isNarrow || (activeProject.mode === 'detail' && scenes.length === 0 && inspectorTab === 'preview') ? '1fr' : '1fr 290px', gap: 14, alignItems: 'start', flex: 1 }}>
          <div>
            {studioView === 'merge' ? (
              <>
                {cloneExportJobId && <button className="btn" type="button" onClick={() => setCloneExportJobId(undefined)}>
                  Quay về ghép toàn dự án
                </button>}
                <Step4MergeExportTab key={cloneExportJobId ?? activeProject.id} cloneJobId={cloneExportJobId} />
              </>
            ) : scenes.length === 0 ? (
          <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', color: 'var(--muted)' }}>
            <Sparkles size={42} color="#831843" style={{ marginBottom: 14 }} />
            <div style={{ fontSize: 15, fontWeight: 700, color: '#60a5fa', marginBottom: 6 }}>
              Thêm tư liệu và ý tưởng, rồi chọn Tạo bản nháp
            </div>
            <div style={{ fontSize: 13 }}>
              Quy trình: 1. Lập kịch bản → 2. Tạo ảnh từng cảnh (duyệt nhân vật, sản phẩm) → 3. Tạo video → 4. Ghép phim
            </div>
            {activeProject.mode === 'detail' && <button type="button" className="btn" style={{ marginTop: 16 }} onClick={addManualScene}>
              Tạo cảnh thủ công
            </button>}
          </div>
        ) : (
          <div>
            <div className="card" style={{ borderColor: '#eab308' }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 800, color: '#facc15' }}>PHONG CÁCH CHUNG CỦA VIDEO</span>
                <button className="btn btn-yellow" onClick={() => navigateToStep('step4', activeProject.id)}>
                  <Film size={14} /> Sang Ghép phim
                </button>
              </div>
              <textarea
                aria-label="Phong cách chung của video"
                className="textarea"
                style={{ minHeight: 54 }}
                placeholder="Giọng điệu, màu sắc, ánh sáng, bối cảnh, trang phục và cách quay dùng cho mọi cảnh..."
                value={commonStylePrompt}
                onChange={(e) => setCommonStylePrompt(e.target.value)}
              />
            </div>

            <div className="grid-2">
              {scenes.map((scene, idx) => (
                <div key={scene.id} className="card" style={{ marginBottom: 0 }}>
                  <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                    <div className="row">
                      <span className="badge" style={{ background: '#eab308', color: '#000', fontWeight: 700 }}>{scene.index}</span>
                      <strong>Cảnh {scene.index}</strong>
                    </div>
                    <div className="row">
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{scene.durationSec === undefined ? 'Khoảng 10 giây' : scene.durationSec.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' giây'}</span>
                      <button
                        className="btn"
                        style={{ padding: '3px 7px', fontSize: 11 }}
                        disabled={idx === 0}
                        title="Đưa cảnh lên trước"
                        onClick={() =>
                          setScenes((prev) => {
                            if (idx <= 0) return prev;
                            const next = [...prev];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            return next.map((s, i) => ({ ...s, index: i + 1 }));
                          })
                        }
                      >
                        ▲
                      </button>
                      <button
                        className="btn"
                        style={{ padding: '3px 7px', fontSize: 11 }}
                        disabled={idx === scenes.length - 1}
                        title="Đưa cảnh xuống sau"
                        onClick={() =>
                          setScenes((prev) => {
                            if (idx >= prev.length - 1) return prev;
                            const next = [...prev];
                            [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                            return next.map((s, i) => ({ ...s, index: i + 1 }));
                          })
                        }
                      >
                        ▼
                      </button>
                      <button className="btn btn-danger" style={{ padding: '4px 8px' }} onClick={() => setScenes((p) => p.filter((x) => x.id !== scene.id).map((s, i) => ({ ...s, index: i + 1 })))}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  <div className="grid-2" style={{ gap: 8, marginBottom: 8 }}>
                    <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 6, background: '#070912' }}>
                      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                        <span style={{ fontSize: 10.5, fontWeight: 700 }}>ẢNH</span>
                        <span className={`badge ${scene.imageApproved ? 'badge-green' : (scene.imageUrl || scene.imageMediaId) ? 'badge-yellow' : ''}`}>
                          {scene.imageApproved ? 'Đã duyệt' : (scene.imageUrl || scene.imageMediaId) ? 'Chờ duyệt' : 'Chờ'}
                        </span>
                      </div>
                      <div className="studio-scene-media" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 6 }}>
                        {(scene.imageUrl || scene.imageMediaId) ? (
                          <img
                            key={`${scene.id}-${scene.imageMediaId || 'url'}-${mediaReload}`}
                            src={scene.imageUrl || `nexus-media://media/${encodeURIComponent(scene.imageMediaId || '')}`}
                            alt=""
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : (
                          <ImageIcon size={24} color="#4b5563" />
                        )}
                      </div>
                    </div>

                    <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 6, background: '#070912' }}>
                      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                        <span style={{ fontSize: 10.5, fontWeight: 700 }}>VIDEO</span>
                        <span className={`badge ${hasSceneVideo(scene) ? 'badge-green' : ''}`}>{hasSceneVideo(scene) ? 'Video xong' : 'Chờ'}</span>
                      </div>
                      <div className="studio-scene-media" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 4, overflow: 'hidden', borderRadius: 6, background: '#000' }}>
                        {scene.videoWorkName || scene.videoMediaId ? (
                          <video
                            key={`${scene.id}-${scene.videoMediaId || scene.videoWorkName}-${mediaReload}`}
                            src={
                              scene.videoMediaId
                                ? `nexus-media://media/${encodeURIComponent(scene.videoMediaId)}`
                                : `nexus-media://work/${encodeURIComponent(scene.videoWorkName || '')}`
                            }
                            controls
                            preload="metadata"
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : (
                          <>
                            <Video size={24} color="#4b5563" />
                            <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>Chưa có</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Phân vai nhiều nhân vật trong cảnh */}
                  <div style={{ marginBottom: 6, padding: 6, borderRadius: 6, background: '#090c14', border: '1px solid var(--border)' }}>
                    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#cbd5e1' }}>
                        Nhân vật trong cảnh ({(scene.characterIds || []).length})
                      </span>
                      {(scene.characterIds || []).length > 2 && (
                        <span style={{ fontSize: 10.5, color: '#facc15' }}>
                          ⚠ Vượt giới hạn 2 ảnh tham chiếu của một số provider — giữ đủ danh sách để mô tả/chia lượt.
                        </span>
                      )}
                    </div>
                    <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                      {(castCharacterIds.length > 0 ? castCharacterIds : characters.map((c) => c.id)).map((cid) => {
                        const ch = characters.find((c) => c.id === cid);
                        if (!ch) return null;
                        const checked = (scene.characterIds || []).includes(cid);
                        return (
                          <button
                            key={cid}
                            className={`btn ${checked ? 'btn-ruby' : ''}`}
                            style={{ padding: '2px 7px', fontSize: 10.5 }}
                            onClick={() => {
                              const cur = scene.characterIds || [];
                              const next = checked ? cur.filter((x) => x !== cid) : [...cur, cid];
                              updateScene(scene.id, { characterIds: next });
                            }}
                          >
                            {checked ? '✓ ' : '+ '}{ch.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Lượt thoại theo người nói (đa giọng) */}
                  <div style={{ marginBottom: 6, padding: 6, borderRadius: 6, background: '#090c14', border: '1px solid var(--border)' }}>
                    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#cbd5e1' }}>
                        Lượt thoại theo người nói ({(scene.dialogueLines || []).length})
                      </span>
                      <button
                        className="btn"
                        style={{ padding: '2px 7px', fontSize: 10.5 }}
                        onClick={() => {
                          const pool = scene.characterIds && scene.characterIds.length > 0 ? scene.characterIds : castCharacterIds;
                          const defaultSpk = pool[0] || characters[0]?.id || '';
                          const lines: SceneDialogueLine[] = [
                            ...(scene.dialogueLines || []),
                            { id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, speakerId: defaultSpk, text: '' }
                          ];
                          updateScene(scene.id, { dialogueLines: lines });
                        }}
                      >
                        + Thêm lượt thoại
                      </button>
                    </div>
                    {(scene.dialogueLines || []).map((ln, lIdx) => (
                      <div key={ln.id} className="row" style={{ gap: 4, marginBottom: 4, alignItems: 'center' }}>
                        <select
                          className="select"
                          style={{ width: 120, padding: '4px 6px', fontSize: 11 }}
                          value={ln.speakerId || ''}
                          onChange={(e) => {
                            const next = (scene.dialogueLines || []).map((x) =>
                              x.id === ln.id ? { ...x, speakerId: e.target.value } : x
                            );
                            updateScene(scene.id, { dialogueLines: next, dialogue: next.map((line) => line.text).filter(Boolean).join(' ') });
                          }}
                        >
                          <option value="">Giọng mặc định</option>
                          {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        <input
                          className="input"
                          style={{ flex: 1, padding: '4px 8px', fontSize: 11.5 }}
                          placeholder={`Lời thoại lượt #${lIdx + 1}...`}
                          value={ln.text}
                          onChange={(e) => {
                            const next = (scene.dialogueLines || []).map((x) =>
                              x.id === ln.id ? { ...x, text: e.target.value } : x
                            );
                            const joined = next.map((x) => x.text).filter(Boolean).join(' ');
                            updateScene(scene.id, { dialogueLines: next, dialogue: joined });
                          }}
                        />
                        <button
                          className="btn btn-yellow"
                          style={{ padding: '4px 7px', fontSize: 11 }}
                          onClick={() => handlePlaySceneTts(scene, ln.text, ln.speakerId)}
                          title="Nghe đúng giọng người nói này"
                        >
                          Nghe
                        </button>
                        <button
                          className="btn"
                          style={{ padding: '4px 6px', fontSize: 11, color: '#fca5a5' }}
                          onClick={() => {
                            const next = (scene.dialogueLines || []).filter((x) => x.id !== ln.id);
                            updateScene(scene.id, { dialogueLines: next, dialogue: next.map((line) => line.text).filter(Boolean).join(' ') });
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>

                  <textarea className="textarea" style={{ minHeight: 58, marginBottom: 6 }} value={scene.visualPrompt} onChange={(e) => updateScene(scene.id, { visualPrompt: e.target.value })} />
                  {(() => {
                    const wc = evaluateSceneDialogueWordCount(scene.dialogue, scene.durationSec);
                    const durLabel = wc.durationSec.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
                    return (
                      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                        <span style={{ fontSize: 11, color: 'var(--muted)' }}>Lời thoại cảnh {scene.index}</span>
                        <span
                          style={{
                            fontSize: 11,
                            color: wc.overLimit ? '#fca5a5' : 'var(--muted)',
                            fontWeight: wc.overLimit ? 700 : 400
                          }}
                        >
                          {wc.words} từ / ~{durLabel}s (gợi ý {wc.minSuggested}–{wc.maxSuggested} từ)
                          {wc.overLimit ? ' · Quá dài' : ''}
                        </span>
                      </div>
                    );
                  })()}
                  <div className="row" style={{ alignItems: 'flex-start', gap: 6, marginBottom: 6 }}>
                    <textarea className="textarea" style={{ minHeight: 46, flex: 1 }} value={scene.dialogue} onChange={(e) => updateScene(scene.id, { dialogue: e.target.value })} />
                    <button
                      className="btn btn-yellow"
                      style={{ fontSize: 11.5, padding: '6px 9px', whiteSpace: 'nowrap' }}
                      onClick={() => handlePlaySceneTts(scene)}
                      title="Có lượt thoại thì phát theo thứ tự và giọng từng người"
                    >
                      Nghe thoại cảnh
                    </button>
                    {sceneTtsState[scene.id]?.requestId && (
                      <button
                        className="btn"
                        style={{ fontSize: 11.5, padding: '6px 9px' }}
                        onClick={stopSceneVoice}
                      >
                        Dừng
                      </button>
                    )}
                  </div>
                  {sceneTtsState[scene.id] && (
                    <div style={{ marginBottom: 6 }}>
                      <div style={{ fontSize: 11, color: sceneTtsState[scene.id].error ? 'var(--danger)' : '#94a3b8', marginBottom: 4 }}>
                        {sceneTtsState[scene.id].status}
                        {sceneTtsState[scene.id].error ? `: ${sceneTtsState[scene.id].error}` : ''}
                      </div>
                      {sceneTtsState[scene.id].takes?.length ? (() => {
                        const playing = sceneTtsState[scene.id];
                        const index = playing.takeIndex ?? 0;
                        const takes = playing.takes!;
                        return <>
                          <audio
                            key={`${playing.requestId}:${index}:${playing.replay ?? 0}`}
                            controls autoPlay src={takes[index].url}
                            onEnded={() => setSceneTtsState((previous) => {
                              const current = previous[scene.id];
                              if (current?.requestId !== playing.requestId) return previous;
                              const next = index + 1;
                              return { ...previous, [scene.id]: next < takes.length
                                ? { ...current, takeIndex: next, status: `Đang phát ${next + 1}/${takes.length} · ${takes[next].label}` }
                                : { ...current, status: 'Đã phát xong' } };
                            })}
                            onError={() => {
                              if (voicePreviewRef.current?.id !== playing.requestId) return;
                              clearSceneVoice();
                              setSceneTtsState({ [scene.id]: { status: 'Lỗi phát', error: 'Không thể giải mã âm thanh.' } });
                            }}
                            style={{ width: '100%', height: 30 }}
                          />
                          {takes.length > 1 && <button className="btn" onClick={() => setSceneTtsState((previous) => ({
                            ...previous, [scene.id]: { ...playing, takeIndex: 0, replay: (playing.replay ?? 0) + 1,
                              status: `Đang phát 1/${takes.length} · ${takes[0].label}` }
                          }))}>Nghe lại từ đầu</button>}
                        </>;
                      })() : null}
                    </div>
                  )}

                  <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                    <label className="row" style={{ fontSize: 12, cursor: 'pointer' }}>
                      <input type="checkbox" checked={scene.hasProduct} onChange={(e) => updateScene(scene.id, { hasProduct: e.target.checked })} />
                      <span>Có sản phẩm</span>
                    </label>
                    <label className="row" style={{ fontSize: 12, cursor: 'pointer' }}>
                      <input type="checkbox" checked={scene.muteOnMerge} onChange={(e) => updateScene(scene.id, { muteOnMerge: e.target.checked })} />
                      <span>Tắt tiếng khi ghép</span>
                    </label>
                  </div>

                  {scene.pendingImage && (
                    <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                      <img src={scene.pendingImage.imageUrl} alt="Ảnh thay thế đang chờ duyệt" style={{ width: 100, height: 76, objectFit: 'contain' }} />
                      <button className="btn btn-success" onClick={() => changeSceneMedia(activeProject.id, scene.id, (current) => reviewSceneImage(current, scene.pendingImage, true))}>Dùng ảnh mới</button>
                      <button className="btn" onClick={() => changeSceneMedia(activeProject.id, scene.id, (current) => reviewSceneImage(current, scene.pendingImage, false))}>Giữ ảnh đang dùng</button>
                    </div>
                  )}

                  {scene.pendingVideo && (
                    <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                      <video controls preload="none" aria-label="Xem clip thay thế"
                        src={scene.pendingVideo.mediaId ? `nexus-media://media/${encodeURIComponent(scene.pendingVideo.mediaId)}` : `nexus-media://work/${encodeURIComponent(scene.pendingVideo.workName)}`}
                        style={{ width: 128, maxHeight: 100 }} />
                      <button className="btn btn-success" onClick={() => changeSceneMedia(activeProject.id, scene.id, (current) => reviewSceneVideo(current, scene.pendingVideo, true))}>Dùng clip mới</button>
                      <button className="btn" onClick={() => changeSceneMedia(activeProject.id, scene.id, (current) => reviewSceneVideo(current, scene.pendingVideo, false))}>Giữ clip đang dùng</button>
                    </div>
                  )}

                  <div className="row">
                    <button className="btn btn-yellow" style={{ fontSize: 12 }} onClick={() => handleSendToMuse(scene, 'image')}>Tạo lại ảnh</button>
                    <label className="btn" style={{ fontSize: 12, cursor: 'pointer' }}>
                      <Upload size={12} /> Nạp ảnh
                      <input type="file" accept="image/*" hidden onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const r = new FileReader();
                        r.onload = async () => {
                          const dataUrl = String(r.result || '');
                          const savedM = await api?.media?.save?.(activeProject.id, 'image', f.name, dataUrl);
                          changeSceneMedia(activeProject.id, scene.id, (current) => stageSceneImage(current, {
                            imageUrl: savedM?.ok ? (savedM.mediaUrl || dataUrl) : dataUrl,
                            mediaId: savedM?.ok ? savedM.mediaId : undefined
                          }));
                          setSelectedSceneId(scene.id);
                          addLog(`Đã nạp ảnh cho Cảnh ${scene.index} (Chờ duyệt): ${f.name}`);
                        };
                        r.readAsDataURL(f);
                      }} />
                    </label>
                    {scene.imageMediaId && <button className="btn" type="button" onClick={() => void saveSceneCopy(scene.index, scene.imageMediaId)}>
                      <Download size={12} /> Tải ảnh
                    </button>}
                    <button className="btn btn-success" disabled={scene.imageApproved || (!scene.imageUrl && !scene.imageMediaId)} style={{ fontSize: 12 }} onClick={() => {
                      updateScene(scene.id, { imageApproved: true, status: hasSceneVideo(scene) ? 'video_done' : 'image_done' });
                      setSelectedSceneId(scene.id);
                    }}>
                      <CheckCircle2 size={12} /> Duyệt
                    </button>
                    <button
                      className="btn btn-primary"
                      style={{ fontSize: 12 }}
                      disabled={!scene.imageApproved || (!scene.imageUrl && !scene.imageMediaId)}
                      onClick={() => handleSendToMuse(scene, 'video')}
                    >
                      Tạo video
                    </button>
                    <button className="btn" style={{ fontSize: 12 }} onClick={() => { setSelectedSceneId(scene.id); setInspectorTab('preview'); }}>
                      <Eye size={12} /> Xem
                    </button>
                    <label className="btn" style={{ fontSize: 12, cursor: 'pointer' }}>
                      <Upload size={12} /> Nạp clip
                      <input type="file" accept="video/*" hidden onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const r = new FileReader();
                        r.onload = async () => {
                          const wn = `scene-${scene.id}-${Date.now()}.mp4`;
                          await api.ffmpeg.write(wn, String(r.result || ''));
                          const savedM = await api.media?.save(activeProject.id, 'clip', f.name, String(r.result || ''));
                          changeSceneMedia(activeProject.id, scene.id, (current) => stageSceneVideo(current, {
                            workName: wn, mediaId: savedM?.ok ? savedM.mediaId : undefined
                          }));
                          setSelectedSceneId(scene.id);
                          addLog(`Đã nạp clip cho Cảnh ${scene.index}: ${f.name}`);
                        };
                        r.readAsDataURL(f);
                      }} />
                    </label>
                    {(scene.videoMediaId || scene.videoWorkName) && <button className="btn" type="button"
                      onClick={() => void saveSceneCopy(scene.index, scene.videoMediaId, scene.videoWorkName)}>
                      <Download size={12} /> Tải clip
                    </button>}
                    {(scene.videoMediaId || scene.videoWorkName) && <button
                      className="btn"
                      type="button"
                      title="Trích xuất khung hình cuối của clip này làm ảnh tham chiếu cho cảnh kế tiếp"
                      onClick={async () => {
                        const src = scene.videoMediaId || scene.videoWorkName || '';
                        const res = await api?.ffmpeg?.extractLastFrame?.(src);
                        if (!res?.ok || !res.dataUrl) {
                          addLog(res?.error || 'Không trích xuất được khung hình cuối.', 'warning');
                          return;
                        }
                        const saved = await api?.media?.save?.(activeProject.id, 'image', `lastframe-c${scene.index}-${Date.now()}.jpg`, res.dataUrl);
                        const nextScene = scenes[scenes.findIndex((s) => s.id === scene.id) + 1] || scene;
                        changeSceneMedia(activeProject.id, nextScene.id, (current) => stageSceneImage(current, {
                          imageUrl: saved?.ok ? (saved.mediaUrl || res.dataUrl) : res.dataUrl,
                          mediaId: saved?.ok ? saved.mediaId : undefined
                        }));
                        setSelectedSceneId(nextScene.id);
                        addLog(nextScene.id === scene.id
                          ? `Đã lấy khung hình cuối Cảnh ${scene.index} làm ảnh tham chiếu.`
                          : `Đã lấy khung hình cuối Cảnh ${scene.index} làm ảnh đầu Cảnh ${nextScene.index}.`);
                      }}
                    >
                      {scenes[scenes.findIndex((s) => s.id === scene.id) + 1] ? 'Khung cuối → Cảnh sau' : 'Lấy khung cuối'}
                    </button>}
                  </div>
                </div>
              ))}
              {activeProject.mode === 'detail' && (
                <button type="button" className="studio-add-scene" onClick={addManualScene}>
                  <span aria-hidden="true">+</span>
                  Thêm cảnh
                </button>
              )}
            </div>
          </div>
        )}
          </div>

          {/* Vùng xem / Ngăn AI theo dự án */}
          {(activeProject.mode !== 'detail' || scenes.length > 0 || inspectorTab === 'ai') && <aside className="card" style={{ marginBottom: 0, padding: 12 }}>
            {inspectorTab === 'preview' ? (
              <div>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#facc15', marginBottom: 8 }}>VÙNG XEM & THỨ TỰ GHÉP</div>
                {(() => {
                  const sel = scenes.find((s) => s.id === selectedSceneId) || scenes[0];
                  if (!sel) return <div style={{ fontSize: 12, color: 'var(--muted)' }}>Chưa có cảnh nào để xem trước.</div>;
                  return (
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Cảnh #{sel.index}</div>
                      {previewSrc ? (
                        <div style={{ marginBottom: 8 }}>
                          <video
                            key={`${activeProject.id}-${sel.id}-${previewSrc}-${mediaReload}`}
                            src={previewSrc}
                            controls
                            preload="metadata"
                            onLoadedMetadata={(e) => {
                              const d = e.currentTarget.duration;
                              if (Number.isFinite(d)) setPreviewDuration(d);
                              setPreviewError('');
                            }}
                            onError={() => setPreviewError('Không thể phát tệp video. Có thể tệp đã bị xóa hoặc sai định dạng.')}
                            style={{ width: '100%', maxHeight: 200, borderRadius: 8, background: '#000' }}
                          />
                          {previewDuration !== null && (
                            <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                              Thời lượng clip: <strong>{previewDuration.toFixed(1)}s</strong>
                            </div>
                          )}
                        </div>
                      ) : (sel.imageUrl || sel.imageMediaId) ? (
                        <img
                          src={sel.imageUrl || `nexus-media://media/${encodeURIComponent(sel.imageMediaId || '')}`}
                          alt=""
                          style={{ width: '100%', maxHeight: 160, objectFit: 'cover', borderRadius: 8, marginBottom: 8 }}
                        />
                      ) : null}
                      {previewError && (
                        <div className="card" style={{ borderColor: 'var(--danger)', padding: 8, marginBottom: 8, fontSize: 11.5, color: 'var(--danger)' }}>
                          ⚠ {previewError}
                        </div>
                      )}
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 8 }}>{sel.dialogue || sel.visualPrompt}</div>
                      <div style={{ fontSize: 11.5, marginBottom: 6 }}>
                        Clip: <strong>{sel.videoWorkName || sel.videoMediaId?.split('/').pop() || 'Chưa có'}</strong>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                        Ảnh: <strong>{sel.imageApproved ? 'Đã duyệt' : (sel.imageUrl || sel.imageMediaId) ? 'Chờ duyệt' : 'Chưa có'}</strong>
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div>
                <div style={{ fontSize: 12, fontWeight: 800, color: '#facc15', marginBottom: 8 }}>AI THEO DỰ ÁN ({activeProject.name})</div>
                {pendingAiAction && (
                  <div className="card" style={{ borderColor: '#eab308', padding: 8, marginBottom: 8 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: '#eab308', marginBottom: 4 }}>
                      Xem trước ({pendingAiAction.action}) — Đích: {pendingAiAction.targetProjectId || activeProject.id}
                    </div>
                    <div className="row">
                      <button className="btn btn-yellow" style={{ fontSize: 11 }} onClick={() => confirmAiAction()}>Xác nhận</button>
                      <button className="btn" style={{ fontSize: 11 }} onClick={() => setPendingAiAction(null)}>Hủy</button>
                    </div>
                  </div>
                )}
                <textarea
                  className="textarea"
                  style={{ minHeight: 80, fontSize: 11.5, marginBottom: 6 }}
                  placeholder='{"action":"goto_step","step":"step4"}'
                  value={studioAiJson}
                  onChange={(e) => updateScriptDraft({ command: e.target.value })}
                />
                <button
                  className="btn btn-primary"
                  style={{ width: '100%', fontSize: 11.5 }}
                  onClick={() => {
                    try {
                      const data = JSON.parse(studioAiJson);
                      setPendingAiAction({ ...data, lockedProjectId: activeProject.id, marketingTaskId: undefined, agentWorkId: undefined });
                    } catch (err: any) {
                      addLog(`JSON lỗi: ${err.message}`, 'error');
                    }
                  }}
                >
                  Xem trước lệnh AI
                </button>
              </div>
            )}
          </aside>}
        </div>

        {/* Khay tác vụ */}
        {(activeProject.quickJobs.length > 0 || projectImages.length > 0 || unscopedImages.length > 0) && (
          <div className="card" style={{ marginBottom: 0, padding: 10 }}>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#facc15' }}>
                KHAY TÁC VỤ: {(activeProject.quickJobs || []).filter((j) => j.status === 'running').length} chạy • {(activeProject.quickJobs || []).filter((j) => j.status === 'queued').length} chờ • {(activeProject.quickJobs || []).filter((j) => j.status === 'failed').length} lỗi
              </span>
              {activeProject.quickJobs.filter((job) =>
                (job.status === 'running' && job.runId && job.laneId) ||
                (job.sceneId && ['queued', 'failed', 'interrupted'].includes(job.status)) ||
                (activeProject.mode === 'clone' && job.productId && job.kind === 'video' && ['queued', 'failed', 'interrupted', 'done'].includes(job.status))
              ).map((job) => (
                <div className="row" key={job.id}>
                  <span>{job.title} — {job.status === 'queued' && !job.error ? museQueueWaitByJobId.get(job.id)?.reason || job.stepText : job.stepText}{job.error ? ' · ' + job.error : ''}</span>
                  {activeProject.mode === 'clone' && job.status === 'done' && job.workName &&
                    capturedClips.some((clip) => clip.workName === job.workName) && (
                    <button className="btn" type="button" onClick={() => {
                      setCloneExportJobId(job.id);
                      updateProjectById(activeProject.id, (project) => ({ ...project, studioView: 'merge', studioStep: 'step4' }));
                    }}>Ghép và xuất video này</button>
                  )}
                  {activeProject.mode === 'clone' && job.productId && ['failed', 'interrupted'].includes(job.status) && (
                    <button className="btn" disabled={cloneSending || !cloneProducts.some((item) => item.id === job.productId && canQueueCloneProduct(item))}
                      onClick={() => void enqueueCloneVideos(job)}>Thử lại</button>
                  )}
                  {job.sceneId && job.kind && ['failed', 'interrupted'].includes(job.status) && (() => {
                    const scene = scenes.find((item) => item.id === job.sceneId);
                    const kind = job.kind;
                    return scene && <button className="btn" onClick={() => void enqueueScenes([scene], kind)}>Thử tạo lại</button>;
                  })()}
                  <MuseJobActions job={job} imageMediaId={job.kind === 'video' ? scenes.find((scene) => scene.id === job.sceneId)?.imageMediaId : undefined} />
                </div>
              ))}
              {unscopedImages.length > 0 && <button type="button" className="btn" aria-expanded={reviewUnscopedImages}
                onClick={() => setReviewUnscopedImages((open) => !open)}>
                {reviewUnscopedImages ? 'Ẩn ảnh chưa rõ nguồn' : `Xem ảnh chưa rõ nguồn (${unscopedImages.length})`}
              </button>}
              {visiblePendingImages.length > 0 && (
                <div style={{ width: '100%' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#facc15', marginBottom: 6 }}>
                    ẢNH CHỜ GÁN ({visiblePendingImages.length})
                  </div>
                  {visiblePendingImages.map((img) => {
                    const runningImageJobs = (activeProject.quickJobs || []).filter((j) => j.kind === 'image' && j.status === 'running' && j.laneId === img.laneId && j.runId);
                    const target = runningImageJobs.find((job) => job.runId === imageAssignTarget[img.id]);
                    return (
                      <div key={img.id} className="row" style={{ gap: 8, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
                        {img.imageUrl ? <img src={img.imageUrl} alt={img.name} style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 6 }} /> : null}
                        <span style={{ fontSize: 12 }}>{img.name}{img.reason ? ` — ${img.reason}` : ''}</span>
                        {runningImageJobs.length > 0 ? (
                          <>
                            <select className="input" aria-label="Chọn tác vụ ảnh nhận kết quả" value={target?.runId || ''} onChange={(e) => setImageAssignTarget((prev) => ({ ...prev, [img.id]: e.target.value }))} style={{ maxWidth: 220 }}>
                              <option value="">Chọn tác vụ ảnh</option>
                              {runningImageJobs.map((j) => <option key={j.runId} value={j.runId}>{j.title}</option>)}
                            </select>
                            <button className="btn btn-yellow" disabled={!target?.runId} onClick={() => target?.runId && void assignUnassignedImage(img.id, target.id, target.runId)}>Gán cho cảnh này</button>
                          </>
                        ) : (
                          <span style={{ fontSize: 12, color: '#facc15' }}>Không có tác vụ ảnh nào đang chạy — ảnh nằm chờ ở đây.</span>
                        )}
                        <button className="btn" onClick={() => void discardUnassignedImage(img.id)}>Bỏ ảnh</button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <CharacterLibraryModal onUseCharacter={addStudioCharacter} open={showCharModal} onClose={() => setShowCharModal(false)} />
      <VoiceLibraryModal open={showVoiceModal} onClose={() => setShowVoiceModal(false)} />
      <BackgroundLibraryModal open={showBgModal} onClose={() => setShowBgModal(false)} />
      <PresetLibraryModal open={showPresetModal} onClose={() => setShowPresetModal(false)} />
    </div>
  );
}
