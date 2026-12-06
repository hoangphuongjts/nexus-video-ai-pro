import React, { useEffect, useRef, useState } from 'react';
import { Film, Music, Image as ImageIcon, Play, FolderOpen, Download, Upload, Sparkles, Volume2, AlertCircle } from 'lucide-react';
import { useApp, type CompletedVideoItem, type MergeConfig, type ScriptConfig } from '../../core/AppContext';
import { getMergeClipSelection, getQuickMergeVariants, getQuickRunExportVariants } from './mergeClipSelection';
import { fitVoiceToScene, probeMergeInput } from './mergeMedia';
import { makeStudioCover, type StudioCoverStyle, type StudioCoverLayout } from './studioCover';
import { canUseAutomaticVoice, getVideoExportChecks } from './videoExportChecks';
import { CIT_DEFAULT_ENDPOINT, DEFAULT_VOICE_ID, VIENEU_DEFAULT_ENDPOINT } from '../../../shared/voiceNameMap';
import { hasSceneVideo } from '../../../shared/projectState';
import VoiceLibraryModal from '../../components/VoiceLibraryModal';
import { buildMergeFfmpegArgs, buildSrtContent, buildVoicePreparationArgs, mergeClipDuration, type ClipInputSpec, type SubtitleCue, type VoiceSegmentSpec } from '../../../shared/ffmpegPipeline';
import { getStudioSceneDialogue, resolveStudioDialogue } from './studioDialogueVoice';
import { checkAgentMuse, checkAgentProvider, getProviderPreference } from '../ai/marketingExecutor';
import { resolveDialogueVoice } from '../../../shared/kokoroVoices';

function resolveTtsSpeed(speed: ScriptConfig['speed'] | undefined): number {
  if (speed === 'Chậm rãi') return 0.85;
  if (speed === 'Nhanh') return 1.2;
  return 1;
}

export interface CaptionGenerationContext {
  projectName?: string;
  productTitle?: string;
  productPrice?: string;
  productDescription?: string;
  visualStyle?: string;
  mood?: string;
  generalIdea?: string;
  aspectRatio?: string;
  ctaType?: string;
  sceneDialogues?: string[];
}

export function buildLocalCaptionFallback(ctx: CaptionGenerationContext): string {
  const title = String(ctx.productTitle || ctx.projectName || 'Sản phẩm').trim();
  const pricePart = ctx.productPrice ? ` - Giá ${String(ctx.productPrice).trim()}` : '';
  const desc = String(ctx.productDescription || '').trim();
  return `${title}${pricePart}\n${desc}\n#review #sanphamhot #xuhuong`.trim();
}

export function buildCaptionPrompt(ctx: CaptionGenerationContext): string {
  const title = String(ctx.productTitle || ctx.projectName || 'Sản phẩm').trim();
  const scriptLines = (ctx.sceneDialogues || [])
    .map((line) => String(line || '').trim())
    .filter(Boolean)
    .slice(0, 8);
  const contextLines = [
    `Sản phẩm / Chủ đề: ${title}`,
    ctx.productPrice ? `Giá: ${String(ctx.productPrice).trim()}` : '',
    ctx.productDescription ? `Mô tả sản phẩm: ${String(ctx.productDescription).trim().slice(0, 600)}` : '',
    ctx.visualStyle ? `Phong cách: ${ctx.visualStyle}` : '',
    ctx.mood ? `Cảm xúc / Tông giọng: ${ctx.mood}` : '',
    ctx.aspectRatio ? `Định dạng video: ${ctx.aspectRatio}` : '',
    ctx.ctaType ? `Kêu gọi hành động (CTA): ${ctx.ctaType}` : '',
    ctx.generalIdea ? `Ý tưởng chính: ${String(ctx.generalIdea).trim().slice(0, 400)}` : '',
    scriptLines.length ? `Nội dung kịch bản / lời thoại các cảnh:\n- ${scriptLines.join('\n- ')}` : ''
  ].filter(Boolean);

  return [
    'Bạn là chuyên gia viết nội dung mạng xã hội tiếng Việt (TikTok, Reels, YouTube Shorts, Facebook).',
    'Hãy viết một caption tiếng Việt có dấu thật tự nhiên, cuốn hút dựa trên thông tin dự án sau:',
    ...contextLines,
    '',
    'Yêu cầu:',
    '- Mở đầu bằng 1 câu hook ngắn gây chú ý.',
    '- Thân bài ngắn gọn (2–4 dòng), nêu đúng điểm nổi bật từ sản phẩm/kịch bản và kết bằng CTA phù hợp.',
    '- Cuối bài kèm 4–6 hashtag tiếng Việt liên quan (viết liền không dấu hoặc có dấu chuẩn mạng xã hội).',
    '- Chỉ trả về nội dung caption và hashtag hoàn chỉnh, không giải thích, không bọc trong ```.'
  ].join('\n');
}

export function cleanGeneratedCaption(raw: string): string {
  return String(raw || '')
    .replace(/^```[\w-]*\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

export async function generateSocialCaption(
  api: any,
  ctx: CaptionGenerationContext
): Promise<{ ok: boolean; text: string; via: 'muse-agent' | 'openai' | 'fallback'; reason?: string }> {
  return generateStudioText(api, buildCaptionPrompt(ctx), () => buildLocalCaptionFallback(ctx));
}

async function generateStudioText(
  api: any, prompt: string, fallback: () => string
): Promise<{ ok: boolean; text: string; via: 'muse-agent' | 'openai' | 'fallback'; reason?: string }> {
  const preference = await getProviderPreference(api);
  const failures: string[] = [];

  if (preference !== 'openai') {
    const muse = await checkAgentMuse(api);
    if (muse.ready && typeof api?.museAgent?.chat === 'function') {
      try {
        const res = await api.museAgent.chat(prompt);
        const text = cleanGeneratedCaption(res?.text || '');
        if (res?.ok && text) {
          return { ok: true, text, via: 'muse-agent' };
        }
        failures.push(res?.error || 'Tài khoản Muse cho agent trả về nội dung trống.');
      } catch (err: any) {
        failures.push(err?.message || 'Không gọi được tài khoản Muse cho agent.');
      }
    } else {
      failures.push(muse.reason || 'Tài khoản Muse cho agent chưa sẵn sàng.');
    }
    if (preference === 'muse') {
      return {
        ok: false,
        text: fallback(),
        via: 'fallback',
        reason: failures.join(' ')
      };
    }
  }

  const provider = await checkAgentProvider(api);
  if (provider.ready && typeof api?.agentChat === 'function') {
    try {
      const savedModel = await api?.store?.get?.('agent:model');
      const model = String(savedModel || 'gpt-4.1-mini').trim() || 'gpt-4.1-mini';
      const res = await api.agentChat({
        model,
        role: 'coordinator',
        messages: [{ role: 'user', text: prompt }]
      });
      const text = cleanGeneratedCaption(res?.text || '');
      if (res?.ok && text) {
        return { ok: true, text, via: 'openai' };
      }
      failures.push(res?.error || 'OpenAI chưa trả về nội dung.');
    } catch (err: any) {
      failures.push(err?.message || 'Không gọi được OpenAI.');
    }
  } else {
    failures.push(provider.reason || 'Chưa cấu hình khóa OpenAI.');
  }

  return {
    ok: false,
    text: fallback(),
    via: 'fallback',
    reason: failures.filter(Boolean).join(' ') || 'Chưa cấu hình AI.'
  };
}

type MergeVariant = ReturnType<typeof getQuickMergeVariants>[number];
type BatchResult = { key: string; label: string; status: 'queued' | 'exporting' | 'saved' | 'failed' | 'skipped'; detail?: string };

function mergePreviewSignature(config: MergeConfig, clips: ReturnType<typeof getMergeClipSelection>['clips'], aspectRatio: string) {
  return JSON.stringify([
    aspectRatio, config.outputProfile ?? 'full-hd',
    clips.map((clip) => [clip.mediaId || clip.workName, Boolean(clip.muteOnMerge)]),
    config.trimSilence, config.playbackSpeed, config.audioProfile, config.voiceSource ?? 'auto',
    config.subEnabled ? [config.subStyle, config.subColor, config.subSize ?? 'medium', config.subPosition ?? 'bottom'] : null,
    config.logoMediaId || config.logoWorkName, config.logoPos,
    config.bgmMediaId || config.bgmFileName, config.bgmVolume, config.originalAudioVolume ?? 1,
    config.manualVoiceMediaId || config.manualVoiceFile, config.endCardText, config.lut?.mediaId
  ]);
}
const busyMergeProjects = new Set<string>();
const mergeActivityEvent = 'nexus:merge-activity';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

const automaticExportAttempts = new Set<string>();

export default function Step4MergeExportTab({ onExport, sceneIds, cloneJobId, automaticOnly }: {
  onExport?: (path: string) => void;
  sceneIds?: string[];
  cloneJobId?: string;
  automaticOnly?: boolean;
} = {}) {
  const {
    activeProject,
    updateProjectById,
    scenes,
    capturedClips,
    characters,
    product,
    scriptCfg,
    outputFolder,
    completedVideos,
    completedVideosLoaded,
    addCompletedVideo,
    createPublishDraftFromVideo,
    setActiveTab,
    setSelectedSceneId,
    addLog
  } = useApp();
  const api = (window as any).api;
  const cloneJob = cloneJobId ? activeProject.quickJobs.find((job) => job.id === cloneJobId) : undefined;

  const variants = activeProject.mode === 'quick' && !sceneIds && !onExport ? getQuickMergeVariants(scenes) : [];
  const selectedVariant = activeProject.quickMergeVariantKey === 'all' ? undefined
    : variants.find((item) => item.key === activeProject.quickMergeVariantKey) || variants.find((item) => item.ready) || variants[0];
  const scopedSceneIds = sceneIds || selectedVariant?.sceneIds;
  const variantPreviewSceneId = selectedVariant?.sceneIds[0];
  useEffect(() => {
    if (!automaticOnly && variantPreviewSceneId) setSelectedSceneId(variantPreviewSceneId);
  }, [automaticOnly, variantPreviewSceneId, setSelectedSceneId]);
  const mergeProductTitle = selectedVariant?.productTitle || product.title;
  const findVariantProduct = (variant: MergeVariant) => activeProject.quickProducts.find((item) =>
    variant.productId ? item.id === variant.productId : item.title.trim() === variant.productTitle
  );
  const variantProduct = selectedVariant && findVariantProduct(selectedVariant);
  const baseMergeCfg: MergeConfig = activeProject.mergeCfg || {
    trimSilence: true,
    subEnabled: true,
    subStyle: 'TikTok' as const,
    subColor: 'Trắng' as const,
    endCardText: '',
    logoWorkName: '',
    logoPos: 'top-right' as const,
    playbackSpeed: '1' as const,
    audioProfile: 'standard' as const,
    bgmTitle: '',
    bgmFileName: '',
    bgmVolume: 0.2,
    manualVoiceFile: '',
    caption: ''
  };
  const mergeConfigFor = (variant?: MergeVariant, automatic = false): MergeConfig => {
    const snapshot = automatic ? activeProject.studioAutoRun?.exportSnapshot : undefined;
    const base = snapshot?.mergeCfg ?? baseMergeCfg;
    const overrides = snapshot ? snapshot.quickMergeContent : activeProject.quickMergeContent;
    return variant ? {
      ...base, manualVoiceFile: '', manualVoiceMediaId: undefined, caption: '', coverImageUrl: undefined, endCardText: '',
      ...overrides?.[variant.key]
    } : base;
  };
  const mCfg = mergeConfigFor(selectedVariant);
  const [editOnlyVariant, setEditOnlyVariant] = useState(false);
  const patchMerge = (patch: Partial<MergeConfig>) =>
    updateProjectById(activeProject.id, (project) => {
      if (!selectedVariant) return { ...project, mergeCfg: { ...(project.mergeCfg || baseMergeCfg), ...patch } };
      const key = selectedVariant.key;
      const previous = project.quickMergeContent?.[key] || {};
      const shared = { ...patch };
      const specific = { ...previous };
      for (const field of Object.keys(patch) as (keyof MergeConfig)[]) {
        if (editOnlyVariant || ['manualVoiceFile', 'manualVoiceMediaId', 'caption', 'coverImageUrl', 'coverStyle',
          'coverLayout', 'coverHeadline', 'coverSubtitle', 'endCardText', 'voiceSource', 'originalAudioVolume', 'lut'].includes(field)) {
          Object.assign(specific, { [field]: patch[field] });
          delete shared[field];
        } else {
          delete specific[field];
        }
      }
      return {
        ...project,
        mergeCfg: { ...(project.mergeCfg || baseMergeCfg), ...shared },
        quickMergeContent: { ...project.quickMergeContent, [key]: specific }
      };
    });

  const trimSilence = mCfg.trimSilence;
  const setTrimSilence = (v: boolean) => patchMerge({ trimSilence: v });
  const subEnabled = mCfg.subEnabled;
  const setSubEnabled = (v: boolean) => patchMerge({ subEnabled: v });
  const subStyle = mCfg.subStyle;
  const setSubStyle = (v: 'TikTok' | 'Cổ điển' | 'Nền đen') => patchMerge({ subStyle: v });
  const subColor = mCfg.subColor;
  const setSubColor = (v: 'Trắng' | 'Vàng') => patchMerge({ subColor: v });
  const endCardText = mCfg.endCardText;
  const setEndCardText = (v: string) => patchMerge({ endCardText: v });
  const logoWorkName = mCfg.logoWorkName;
  const logoPos = mCfg.logoPos;
  const setLogoPos = (v: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right') => patchMerge({ logoPos: v });
  const playbackSpeed = mCfg.playbackSpeed;
  const setPlaybackSpeed = (v: '1' | '1.15' | '1.25') => patchMerge({ playbackSpeed: v });
  const audioProfile = mCfg.audioProfile;
  const setAudioProfile = (v: 'standard' | 'whiteboard') => patchMerge({ audioProfile: v });

  const [tiktokMusicUrl, setTiktokMusicUrl] = useState('');
  const bgm = { title: mCfg.bgmTitle, fileName: mCfg.bgmFileName, volume: mCfg.bgmVolume };
  const manualVoiceFile = mCfg.manualVoiceFile;
  const caption = mCfg.caption;
  const setCaption = (v: string) => patchMerge({ caption: v });

  const projectId = activeProject.id;
  const [rendering, setRendering] = useState(() => busyMergeProjects.has(projectId));
  const [batchResults, setBatchResults] = useState<BatchResult[]>([]);
  const [selectedExportKeys, setSelectedExportKeys] = useState<string[]>([]);
  const [preflightResult, setPreflightResult] = useState<{ signature: string; message: string }>();
  const [checkingInputs, setCheckingInputs] = useState(false);
  useEffect(() => {
    const update = () => setRendering(busyMergeProjects.has(projectId));
    update();
    window.addEventListener(mergeActivityEvent, update);
    return () => window.removeEventListener(mergeActivityEvent, update);
  }, [projectId]);
  const renderingJobId = useRef<string | null>(null);
  const [loadingCover, setLoadingCover] = useState(false);
  const [generatingCoverHeadline, setGeneratingCoverHeadline] = useState(false);
  const [generatingCaption, setGeneratingCaption] = useState(false);
  const [captionStatus, setCaptionStatus] = useState('');
  const [renderProgress, setRenderProgress] = useState('');
  const [renderError, setRenderError] = useState('');
  const [lastExportedItem, setLastExportedItem] = useState<CompletedVideoItem | null>(null);
  const variantKey = selectedVariant?.key;
  const matchesExport = (item: CompletedVideoItem) => item.projectId === projectId &&
    item.mergeVariantKey === variantKey && item.cloneJobId === cloneJobId;
  const exportItem = (lastExportedItem && matchesExport(lastExportedItem) ? lastExportedItem : null)
    || (!sceneIds ? completedVideos.find(matchesExport) : undefined);
  const exportedPath = exportItem?.path || '';
  const exportFolder = exportedPath.slice(0, Math.max(exportedPath.lastIndexOf('\\'), exportedPath.lastIndexOf('/')) + 1);
  const [ttsStatusMap, setTtsStatusMap] = useState<Record<string, { configured: boolean; ready?: boolean; detail: string }>>({});
  const [checkingTts, setCheckingTts] = useState(false);
  const refreshTtsStatus = async () => {
    setCheckingTts(true);
    try {
      const status = await api?.ttsStatus?.();
      if (status) setTtsStatusMap(status);
    } catch {
      setTtsStatusMap((previous) => ({ ...previous, cit: { configured: false, ready: false, detail: 'Không kiểm tra được kết nối CIT.' } }));
    } finally {
      setCheckingTts(false);
    }
  };
  const [testingTts, setTestingTts] = useState(false);
  const [ttsPreviewUrl, setTtsPreviewUrl] = useState('');
  const [ttsPreviewNote, setTtsPreviewNote] = useState('');
  const testVoiceFileRef = useRef<string | null>(null);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const useProjectSubfolder = mCfg.useProjectSubfolder ?? true;
  const excludedSceneIds = mCfg.excludedSceneIds || [];
  const outputClips = cloneJobId ? capturedClips.filter((clip) => clip.workName === cloneJob?.workName)
    .map((clip) => ({ ...clip, includeInMerge: true })) : capturedClips;
  const cloneSceneIds = activeProject.cloneProduction?.sceneIds;
  const { clips: orderedClips, extras, scopedScenes, missingScenes } = getMergeClipSelection(
    cloneJobId ? [] : scenes, outputClips, cloneSceneIds ?? scopedSceneIds, excludedSceneIds
  );
  const missingCloneClips = cloneSceneIds ? cloneSceneIds.length - orderedClips.length : 0;
  const currentMergePreview = mergePreviewSignature(mCfg, orderedClips, scriptCfg.aspectRatio);
  const mergePreviewOutdated = Boolean(exportItem?.mergePreviewSignature &&
    exportItem.mergePreviewSignature !== currentMergePreview);
  const exportChecks = getVideoExportChecks(mCfg, orderedClips, Math.max(missingScenes.length, missingCloneClips),
    scriptCfg.hasDialogue, Boolean(selectedVariant || cloneSceneIds));
  const preflightSignature = JSON.stringify([orderedClips, exportChecks.source, mCfg.playbackSpeed, mCfg.manualVoiceFile,
    mCfg.manualVoiceMediaId, mCfg.bgmFileName, mCfg.bgmMediaId, mCfg.lut?.mediaId]);
  const checkExportInputs = async () => {
    setCheckingInputs(true);
    try {
      let assembledDuration = 0;
      for (const item of orderedClips) {
        const media = item.mediaId ? await api.media.resolve(item.mediaId) : undefined;
        if (!media?.exists && !item.workName) throw new Error(item.label + ': không tìm thấy clip.');
        const { durationSec } = await probeMergeInput(api.ffmpeg, item.workName, item.label, 'video', media?.exists ? media.path : undefined);
        assembledDuration += mergeClipDuration(durationSec, Number(mCfg.playbackSpeed) || 1);
      }
      const checkAudio = async (workName: string, mediaId: string | undefined, label: string) => {
        if (!workName && !mediaId) return;
        const media = mediaId ? await api.media.resolve(mediaId) : undefined;
        if (mediaId && !media?.exists) throw new Error(label + ': không tìm thấy tệp đã lưu.');
        await probeMergeInput(api.ffmpeg, workName, label, 'audio', media?.path);
      };
      if (exportChecks.source === 'file') await checkAudio(mCfg.manualVoiceFile, mCfg.manualVoiceMediaId, 'Giọng đọc nạp tay');
      await checkAudio(mCfg.bgmFileName, mCfg.bgmMediaId, 'Nhạc nền');
      if (mCfg.lut && !(await api.media.resolve(mCfg.lut.mediaId))?.exists) throw new Error('Không tìm thấy tệp màu LUT.');
      if (exportChecks.source === 'tts') await refreshTtsStatus();
      setPreflightResult({ signature: preflightSignature, message: `FFmpeg đã đọc các tệp đã kiểm tra. Thời lượng clip sau chỉnh tốc độ: ${assembledDuration.toFixed(1)} giây.` });
    } catch (error) {
      setPreflightResult({ signature: preflightSignature, message: error instanceof Error ? error.message : 'Không đọc được clip.' });
    } finally {
      setCheckingInputs(false);
    }
  };
  const effectiveVoiceSummary = resolveDialogueVoice({
    language: scriptCfg.language,
    voiceName: scriptCfg.voiceName,
    voiceId: scriptCfg.voiceId,
    provider: scriptCfg.ttsProvider,
    sampleText: scopedScenes[0]?.dialogue || scriptCfg.generalIdea,
    defaultVoiceId: DEFAULT_VOICE_ID
  });

  const toggleScene = (id: string, included: boolean) => {
    patchMerge({ excludedSceneIds: included ? excludedSceneIds.filter((value) => value !== id) : [...excludedSceneIds, id] });
  };
  const toggleExtra = (workName: string, included: boolean) => updateProjectById(activeProject.id, (project) => ({
    ...project,
    capturedClips: project.capturedClips.map((clip) => clip.workName === workName ? { ...clip, includeInMerge: included } : clip)
  }));

  useEffect(() => {
    if (automaticOnly) return;
    void refreshTtsStatus();
    const unsub = api.onFfmpegProgress?.((p: any) => {
      if (renderingJobId.current && p?.jobId === renderingJobId.current && p.time) setRenderProgress(`Đang render... (${p.time})`);
    });
    return () => {
      unsub?.();
      if (testVoiceFileRef.current) {
        void api?.ffmpeg?.remove?.(testVoiceFileRef.current).catch(() => {});
        testVoiceFileRef.current = null;
      }
    };
  }, [automaticOnly]);

  const handleTestVoice = async () => {
    setTestingTts(true);
    setRenderError('');
    setTtsPreviewNote('');
    if (testVoiceFileRef.current) {
      void api?.ffmpeg?.remove?.(testVoiceFileRef.current).catch(() => {});
      testVoiceFileRef.current = null;
    }
    try {
      const ttsCfg = (await api.store.get('ttsCfg')) || {};
      const voiceLib: any[] = (await api.store.get('voiceLibrary')) || [];
      const text = 'Xin chào, đây là giọng đọc thử nghiệm từ Nexus Video AI Pro.';
      const voice = resolveStudioDialogue(scriptCfg, ttsCfg, voiceLib, undefined, text);
      if (voice.note) addLog('[Giọng thoại] ' + voice.note);
      if (voice.warning) addLog('[Giọng thoại] ' + voice.warning, 'warning');
      const res = await api.ttsSynthesize({
        provider: voice.provider,
        text,
        voiceId: voice.voiceId,
        language: voice.languageCode,
        speed: resolveTtsSpeed(scriptCfg.speed),
        endpoint: voice.endpoint,
        fallbackVoiceId: voice.fallbackVoiceId || undefined,
        fileName: `tts-test-${Date.now()}`
      });
      if (res?.fileName) testVoiceFileRef.current = res.fileName;
      if (res?.note) addLog('[Giọng thoại] ' + res.note, 'warning');
      const notes = [voice.note, voice.warning, res?.note].filter(Boolean).join(' · ');
      if (notes) setTtsPreviewNote(notes);
      if (!res?.ok) {
        const msg = res?.error || 'Lỗi tạo giọng đọc thử';
        setRenderError(`Lỗi TTS (${voice.provider}): ${msg}`);
        addLog(`Lỗi thử giọng ${voice.provider}: ${msg}`, 'error');
      } else {
        setTtsPreviewUrl(res.mediaUrl || res.dataUrl || '');
        addLog(`Thử giọng ${voice.provider} (${voice.voiceId || 'mặc định'}) thành công`);
      }
    } catch (err: any) {
      setRenderError(`Lỗi TTS: ${err.message}`);
    } finally {
      setTestingTts(false);
    }
  };

  const saveMergeAsset = async (kind: 'logo' | 'bgm' | 'voice', name: string, data: string) => {
    const saved = await api.media.save(activeProject.id, kind, name, data);
    if (!saved?.ok || !saved.mediaId) throw new Error('Không lưu được tệp vào dự án.');
    return String(saved.mediaId);
  };

  const handleUploadMergeAsset = async (kind: 'logo' | 'bgm' | 'voice', file?: File) => {
    if (!file) return;
    try {
      const mediaId = await saveMergeAsset(kind, file.name, await fileToBase64(file));
      if (kind === 'logo') patchMerge({ logoWorkName: file.name, logoMediaId: mediaId });
      if (kind === 'bgm') patchMerge({ bgmTitle: file.name, bgmFileName: file.name, bgmMediaId: mediaId });
      if (kind === 'voice') patchMerge({ manualVoiceFile: file.name, manualVoiceMediaId: mediaId });
      addLog(`Đã lưu tệp vào dự án: ${file.name}`);
    } catch {
      addLog(`Không nạp được tệp ${file.name}.`, 'error');
    }
  };

  const handleFetchTiktokBgm = async () => {
    if (!tiktokMusicUrl.trim()) return;
    try {
      const res = await api.shopMusic(tiktokMusicUrl.trim());
      if (!res?.ok || !res.music?.dataUrl) throw new Error(res?.error || 'Lỗi lấy nhạc TikTok');
      const mediaId = await saveMergeAsset('bgm', res.music.fileName, res.music.dataUrl);
      patchMerge({ bgmTitle: res.music.title, bgmFileName: res.music.fileName, bgmMediaId: mediaId });
      addLog(`Đã lấy nhạc TikTok: ${res.music.title}`);
    } catch (error) {
      addLog(error instanceof Error ? error.message : 'Lỗi lấy nhạc TikTok', 'error');
    }
  };

  const handleGenerateCaption = async () => {
    if (generatingCaption) return;
    setGeneratingCaption(true);
    setCaptionStatus('Đang tạo caption bằng AI trong tab...');
    try {
      const details = selectedVariant ? (variantProduct || product) : product;
      const sceneDialogues = scopedScenes
        .flatMap((scene) => {
          const lines = getStudioSceneDialogue({ dialogue: scene.dialogue || '', dialogueLines: scene.dialogueLines });
          return lines.length ? lines.map((line) => line.text) : [scene.dialogue || ''];
        })
        .map((line) => line.trim())
        .filter(Boolean);
      const result = await generateSocialCaption(api, {
        projectName: activeProject.name,
        productTitle: mergeProductTitle,
        productPrice: details?.price,
        productDescription: details?.description,
        visualStyle: scriptCfg.visualStyle,
        mood: scriptCfg.mood,
        generalIdea: scriptCfg.generalIdea,
        aspectRatio: scriptCfg.aspectRatio,
        ctaType: scriptCfg.ctaType,
        sceneDialogues
      });
      setCaption(result.text);
      if (result.ok) {
        const viaLabel = result.via === 'muse-agent' ? 'Muse agent' : 'OpenAI';
        setCaptionStatus(`Đã tạo caption + hashtag qua ${viaLabel}.`);
        addLog(`[Xuất phim] Đã tạo caption + hashtag bằng ${viaLabel}.`);
      } else {
        setCaptionStatus(`AI chưa sẵn sàng — đã dùng mẫu có sẵn${result.reason ? ` (${result.reason})` : ''}.`);
        addLog(`[Xuất phim] AI tạo caption chưa khả dụng, dùng mẫu cục bộ: ${result.reason || 'chưa cấu hình'}`, 'warning');
      }
    } finally {
      setGeneratingCaption(false);
    }
  };

  const coverProductTitle = (selectedVariant?.productTitle ||
    (cloneJob && activeProject.cloneProducts.find(({ id }) => id === cloneJob.productId)?.title) ||
    product.title).trim();
  const handleSuggestCoverHeadline = async () => {
    if (!coverProductTitle) {
      setRenderError('Bổ sung tên sản phẩm trước khi nhờ AI viết tiêu đề bìa.');
      return;
    }
    setRenderError('');
    setGeneratingCoverHeadline(true);
    try {
      const result = await generateStudioText(api, [
        'Viết một tiêu đề ảnh bìa tiếng Việt, tối đa 8 từ. Chỉ trả về một dòng, không hashtag, không giải thích.',
        'Dựa vào tên sản phẩm và nội dung cảnh. Không thêm công dụng, giá hay cam kết chưa có trong dữ liệu.',
        `Tên sản phẩm: ${coverProductTitle}`,
        `Nội dung cảnh: ${scopedScenes.slice(0, 4).map(({ visualPrompt }) => visualPrompt).filter(Boolean).join(' / ').slice(0, 700)}`
      ].join('\n'), () => coverProductTitle);
      const headline = result.text.split('\n')[0]?.trim().slice(0, 100) || coverProductTitle.slice(0, 100);
      patchMerge({ coverHeadline: headline });
      if (!result.ok) addLog('AI chưa sẵn sàng. Đã dùng tên sản phẩm làm tiêu đề ảnh bìa.', 'warning');
    } catch {
      setRenderError('Chưa tạo được tiêu đề ảnh bìa. Anh có thể nhập tiêu đề trực tiếp.');
    } finally {
      setGeneratingCoverHeadline(false);
    }
  };

  const handleCreateCover = async () => {
    const style = mCfg.coverStyle ?? 'product';
    const layout = mCfg.coverLayout ?? 'auto';
    const cloneProduct = cloneJob && activeProject.cloneProducts.find(({ id }) => id === cloneJob.productId);
    const selectedProductImages = variantProduct ? variantProduct.selectedImages
      : cloneProduct ? cloneProduct.selectedImages : product.lockedImages;
    const otherProductImages = variantProduct ? variantProduct.images : cloneProduct ? cloneProduct.images : product.images;
    const castImages = (activeProject.castCharacterIds || []).flatMap((id) =>
      characters.find((character) => character.id === id)?.faceImages || []);
    const headline = mCfg.coverHeadline?.trim() || coverProductTitle;
    if (!headline) {
      setRenderError('Nhập tiêu đề ảnh bìa hoặc bổ sung tên sản phẩm.');
      return;
    }
    setRenderError('');
    setLoadingCover(true);
    try {
      const images = [...new Set((style === 'portrait' ? castImages : [...selectedProductImages, ...otherProductImages]).filter(Boolean))];
      const png = await makeStudioCover({
        style, layout, images, headline, subtitle: mCfg.coverSubtitle || '', aspectRatio: scriptCfg.aspectRatio,
        resolveImage: async (url) => {
          if (url.startsWith('nexus-media://media/')) {
            return await api.media.readImage(decodeURIComponent(url.slice('nexus-media://media/'.length)));
          }
          if (/^https?:\/\//i.test(url)) {
            return (await api.shopImage(url))?.dataUrl || '';
          }
          return url;
        }
      });
      const saved = await api.media.save(activeProject.id, 'cover', 'anh-bia.png', png);
      if (!saved?.ok || !saved.mediaUrl) throw new Error('Không lưu được ảnh bìa vào dự án.');
      patchMerge({ coverImageUrl: saved.mediaUrl });
    } catch (error) {
      setRenderError(error instanceof Error ? error.message : 'Không tạo được ảnh bìa.');
    } finally {
      setLoadingCover(false);
    }
  };

  const handleUploadCover = async (file?: File) => {
    if (!file) return;
    setRenderError('');
    setLoadingCover(true);
    try {
      const image = await createImageBitmap(file);
      try {
        const scale = Math.min(1, 1920 / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Không đọc được ảnh bìa.');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const saved = await api.media.save(activeProject.id, 'cover', 'anh-bia.png', canvas.toDataURL('image/png'));
        if (!saved?.ok || !saved.mediaUrl) {
          setRenderError('Không lưu được ảnh bìa vào dự án. Hãy thử lại.');
          return;
        }
        patchMerge({ coverImageUrl: saved.mediaUrl });
      } finally {
        image.close();
      }
    } catch {
      setRenderError('Không mở được ảnh bìa. Hãy chọn tệp PNG, JPEG hoặc WebP hợp lệ.');
    } finally {
      setLoadingCover(false);
    }
  };

  const renderMerge = async (
    clips: typeof orderedClips, variant: MergeVariant | undefined, config: MergeConfig, studioRunId?: string,
    automatic = false
  ): Promise<CompletedVideoItem> => {
    const exportScript = automatic ? activeProject.studioAutoRun?.exportSnapshot?.scriptCfg ?? scriptCfg : scriptCfg;
    const productTitle = variant?.productTitle || product.title;
    const title = cloneJob?.title || (variant ? `${variant.productTitle} · Biến thể ${variant.variantIndex}` : productTitle);
    const checks = getVideoExportChecks(config, clips, 0, exportScript.hasDialogue, false);
    if (checks.errors.length) throw new Error(checks.errors.join(' '));
    if (automatic && checks.source === 'tts' && !activeProject.autoExportLocalVoice) {
      throw new Error('Video cần tạo giọng. Mở Ghép phim để xuất thủ công.');
    }
    const { caption: exportCaption, endCardText: exportEndCard, coverImageUrl, trimSilence, subEnabled, audioProfile } = config;
    const voiceFile = checks.source === 'file' ? config.manualVoiceFile : '';
    setRenderProgress('Đang kiểm tra các clip đầu vào...');
    const jobId = 'merge-' + crypto.randomUUID();
    renderingJobId.current = jobId;
    const speedFactor = Number(config.playbackSpeed) || 1;
    const preparedFiles: string[] = [];

    try {
      const clipSpecs: ClipInputSpec[] = [];
      const cues: SubtitleCue[] = [];
      const clipTimeline: Array<{ startSec: number; effDur: number; item: (typeof clips)[number] }> = [];
      let cursorSec = 0;

      for (const item of clips) {
        const saved = item.mediaId ? await api.media.resolve(item.mediaId) : undefined;
        const inputPath = saved?.exists ? saved.path : undefined;
        if (!inputPath && !item.workName) throw new Error(item.label + ': không tìm thấy clip đã lưu.');
        const { durationSec: dur, hasAudio } = await probeMergeInput(api.ffmpeg, item.workName, item.label, 'video', inputPath);
        clipSpecs.push({
          workName: item.workName,
          inputPath,
          durationSec: dur,
          hasAudio,
          muteOnMerge: checks.source === 'none' || (config.voiceSource === 'tts') || item.muteOnMerge
        });
        const effDur = mergeClipDuration(dur, speedFactor);
        clipTimeline.push({ startSec: cursorSec, effDur, item });
        cursorSec += effDur;
      }

      const storedInput = async (mediaId: string | undefined, label: string) => {
        if (!mediaId) return undefined;
        const media = await api.media.resolve(mediaId);
        if (!media?.exists || !media.path) throw new Error(`${label}: thiếu tệp đã lưu. Hãy nạp lại tệp.`);
        return String(media.path);
      };
      const [voiceInputPath, bgmInputPath, logoInputPath] = await Promise.all([
        storedInput(checks.source === 'file' ? config.manualVoiceMediaId : undefined, 'Giọng thoại thủ công'),
        storedInput(config.bgmMediaId, 'Nhạc nền'),
        storedInput(config.logoMediaId, 'Logo')
      ]);
      const hasManualVoice = Boolean(voiceFile || voiceInputPath);
      if (hasManualVoice) await probeMergeInput(api.ffmpeg, voiceFile, 'Giọng thoại thủ công', 'audio', voiceInputPath);
      if (config.bgmFileName || bgmInputPath) await probeMergeInput(api.ffmpeg, config.bgmFileName, 'Nhạc nền', 'audio', bgmInputPath);
      const voiceStartMs = performance.now();
      const voiceSegments: VoiceSegmentSpec[] = [];
      const addVoiceLine = async (fileName: string, text: string, startSec: number, sceneEndSec: number, label: string) => {
        let input = fileName;
        if (trimSilence || speedFactor !== 1) {
          input = 'prepared-' + jobId + '-' + (voiceSegments.length + 1) + '.wav';
          preparedFiles.push(input);
          const args = buildVoicePreparationArgs(fileName, input, speedFactor, trimSilence);
          const result = await api.ffmpeg.run(args, jobId + '-voice');
          if (!result?.ok) throw new Error(label + ': Không xử lý được giọng thoại. ' + (result?.error || ''));
        }
        const voice = await probeMergeInput(api.ffmpeg, input, label, 'audio');
        const durationSec = fitVoiceToScene(startSec, voice.durationSec, sceneEndSec, label);
        voiceSegments.push({ workName: input, startSec, durationSec, prepared: true });
        const endSec = startSec + durationSec;
        cues.push({ startSec, endSec, text });
        return endSec;
      };
      if (checks.source === 'tts') {
        const ttsCfg = (await api.store.get('ttsCfg')) || {};
        const voiceLib: any[] = (await api.store.get('voiceLibrary')) || [];
        const loggedDialogueVoiceNotes = new Set<string>();
        const logDialogueVoiceOnce = (dlg: { note: string | null; warning: string | null; voiceId: string }) => {
          if (dlg.note) {
            const key = `note:${dlg.voiceId}:${dlg.note}`;
            if (!loggedDialogueVoiceNotes.has(key)) { loggedDialogueVoiceNotes.add(key); addLog(`[Giọng thoại] ${dlg.note}`, 'info'); }
          }
          if (dlg.warning) {
            const key = `warn:${dlg.voiceId}:${dlg.warning}`;
            if (!loggedDialogueVoiceNotes.has(key)) { loggedDialogueVoiceNotes.add(key); addLog(`[Giọng thoại] ${dlg.warning}`, 'warning'); }
          }
        };

        let segCounter = 0;
        for (const entry of clipTimeline) {
          const { startSec, effDur, item } = entry;
          const lines = getStudioSceneDialogue({ dialogue: item.dialogue || '', dialogueLines: item.dialogueLines });
          let lineCursor = startSec;
          for (let li = 0; li < lines.length; li++) {
            const ln = lines[li];
            const speaker = characters.find((character) => character.id === ln.speakerId);
            const dlg = resolveStudioDialogue(exportScript, ttsCfg, voiceLib, speaker, ln.text);
            const endpoint = automatic && (dlg.provider === 'cit' || dlg.provider === 'vieneu')
              ? dlg.endpoint || (await api.store.get(`tts.${dlg.provider}.endpoint`)) ||
                (dlg.provider === 'cit' ? CIT_DEFAULT_ENDPOINT : VIENEU_DEFAULT_ENDPOINT)
              : dlg.endpoint;
            if (automatic && !canUseAutomaticVoice(dlg.provider, endpoint)) {
              throw new Error('Bộ đọc này cần xuất thủ công. Tự xuất chỉ gọi bộ đọc cục bộ.');
            }
            logDialogueVoiceOnce(dlg);
            setRenderProgress(`Đang tạo giọng Cảnh #${item.sceneIndex || '?'} (${dlg.label})...`);
            const ttsRes = await api.ttsSynthesize({
              provider: dlg.provider,
              text: ln.text,
              voiceId: dlg.voiceId,
              language: dlg.languageCode,
              speed: resolveTtsSpeed(exportScript.speed),
              fallbackVoiceId: dlg.fallbackVoiceId || undefined,
              endpoint,
              localOnly: automatic,
              fileName: `voice-${jobId}-${++segCounter}`
            });
            if (ttsRes?.note) addLog(`[Giọng thoại] ${ttsRes.note}`, 'warning');
            if (!ttsRes?.ok || !ttsRes.fileName) {
              throw new Error(`Lỗi tạo giọng ở Cảnh #${item.sceneIndex || '?'} lượt #${li + 1} (${dlg.label}): ${ttsRes?.error || 'Không tạo được âm thanh'}`);
            }
            preparedFiles.push(ttsRes.fileName);
            lineCursor = await addVoiceLine(ttsRes.fileName, ln.text, lineCursor, startSec + effDur, `${item.label} · lượt thoại ${li + 1}`);
          }
        }
      } else {
        for (const entry of clipTimeline) {
          const fallbackLine = getStudioSceneDialogue({ dialogue: entry.item.dialogue || '', dialogueLines: entry.item.dialogueLines })
            .map((line) => line.text)
            .join(' ')
            .trim();
          if (fallbackLine) {
            cues.push({
              startSec: entry.startSec,
              endSec: entry.startSec + entry.effDur,
              text: fallbackLine
            });
          }
        }
      }

      const voiceDurationMs = voiceSegments.length ? Math.round(performance.now() - voiceStartMs) : undefined;
      let srtFileName: string | undefined;
      if (subEnabled) {
        if (cues.length === 0 && productTitle?.trim()) {
          cues.push({ startSec: 0, endSec: cursorSec, text: productTitle.trim() });
        }
        const srtContent = buildSrtContent(cues);
        if (srtContent.trim()) {
          srtFileName = `subs-${jobId}.srt`;
          preparedFiles.push(srtFileName);
          const b64 = btoa(unescape(encodeURIComponent(srtContent)));
          await api.ffmpeg.write(srtFileName, b64);
        }
      }

      const fontPath = exportEndCard.trim() ? await api.systemFont() : '';
      let lutFileName: string | undefined;
      if (config.lut) {
        lutFileName = jobId + '.cube';
        preparedFiles.push(lutFileName);
        await api.ffmpeg.stageLut(config.lut.mediaId, lutFileName);
      }
      const finalWork = `final-${jobId}.mp4`;
      preparedFiles.push(finalWork);
      const { args } = buildMergeFfmpegArgs({
        clips: clipSpecs,
        aspectRatio: exportScript.aspectRatio,
        outputProfile: config.outputProfile,
        playbackSpeed: speedFactor,
        voiceWorkName: voiceSegments.length === 0 ? (voiceFile || undefined) : undefined,
        voiceInputPath,
        voiceSegments: voiceSegments.length > 0 ? voiceSegments : undefined,
        trimSilence,
        bgmWorkName: config.bgmFileName || undefined,
        bgmInputPath,
        bgmVolume: config.bgmVolume,
        originalAudioVolume: config.originalAudioVolume,
        lutFileName,
        logoWorkName: config.logoWorkName || undefined,
        logoInputPath,
        logoPos: config.logoPos,
        srtFileName,
        subStyle: config.subStyle,
        subColor: config.subColor,
        subSize: config.subSize,
        subPosition: config.subPosition,
        endCardText: exportEndCard.trim() || undefined,
        fontPath: fontPath || undefined,
        audioProfile,
        outputWorkName: finalWork
      });

      setRenderProgress('Đang ghép & xử lý FFmpeg...');
      const mergeStartMs = performance.now();
      const finRes = await api.ffmpeg.run(args, jobId);
      const mergeDurationMs = Math.round(performance.now() - mergeStartMs);
      if (!finRes.ok) throw new Error(finRes.error || 'FFmpeg render thất bại');

      const { durationSec: realDurationSec } = await probeMergeInput(api.ffmpeg, finalWork, 'Bản ghép cuối', 'video');

      const targetLufs = audioProfile === 'whiteboard' ? -16 : -14;
      const loudRes = await api.ffmpeg.measureLoudness(`@work/${finalWork}`, targetLufs);
      const lufs = loudRes?.ok && Number.isFinite(loudRes.lufs) ? loudRes.lufs : undefined;
      const truePeak = loudRes?.ok && Number.isFinite(loudRes.truePeak) ? loudRes.truePeak : undefined;
      const silentAudio = loudRes?.silent === true;
      if (loudRes?.ok && loudRes.compliant === false) {
        addLog(`Cảnh báo âm thanh lệch chuẩn (${lufs} LUFS, TP ${truePeak} dBTP; mục tiêu ${targetLufs} LUFS)`, 'warning');
      }

      const variantSuffix = variant ? '-bien-the-' + variant.variantIndex : '';
      const fileToken = studioRunId && variant ? [studioRunId, variant.sceneIds[0]].join('-').replace(/[^a-zA-Z0-9_-]/g, '_')
        : `${Date.now()}-${jobId.slice(6, 14)}`;
      const outName = `nexus${variantSuffix}-${exportScript.aspectRatio.replace(':', 'x')}-${fileToken}.mp4`;
      const coverUrlPrefix = 'nexus-media://media/';
      const coverMediaId = coverImageUrl?.startsWith(coverUrlPrefix)
        ? decodeURIComponent(coverImageUrl.slice(coverUrlPrefix.length)) : undefined;
      const exportRes = await api.ffmpeg.exportToFolder(finalWork, outputFolder, outName, {
        projectSubfolder: (config.useProjectSubfolder ?? true) ? (productTitle || activeProject.name) : undefined,
        caption: exportCaption.trim() || undefined,
        coverBase64: coverMediaId ? undefined : coverImageUrl || undefined,
        coverMediaId,
        sceneClips: config.saveSceneClips ? clips.map(({ mediaId, workName }) => ({ mediaId, workName })) : undefined
      });
      if (!exportRes?.ok) throw new Error(exportRes?.error || 'Lỗi ghi tệp MP4 ra thư mục đích');
      if (exportRes.sceneClipWarning) addLog(exportRes.sceneClipWarning, 'warning');
      const savedPath = exportRes.path;
      const doneVideoItem: CompletedVideoItem = {
        id: jobId,
        projectId: activeProject.id,
        mergeVariantKey: variant?.key,
        studioRunId,
        cloneJobId,
        mergePreviewSignature: mergePreviewSignature(config, clips, exportScript.aspectRatio),
        captionPath: exportRes.captionPath,
        coverPath: exportRes.coverPath,
        title: title || outName,
        path: savedPath,
        aspectRatio: exportScript.aspectRatio,
        durationSec: realDurationSec,
        mergeDurationMs,
        voiceDurationMs,
        lufs,
        truePeak,
        silentAudio,
        audioProfile,
        caption: exportCaption,
        createdAt: new Date().toISOString()
      };
      addCompletedVideo(doneVideoItem);
      const exportedProduct = variant?.productId ? findVariantProduct(variant) : undefined;
      const sourceUrl = exportedProduct?.sourceUrl || exportedProduct?.url;
      if (sourceUrl && !automatic) void api.driveMarkDone?.(sourceUrl, activeProject.id).catch(() => {
        addLog('Đã xuất MP4, nhưng chưa cập nhật được trạng thái kho link.', 'warning');
      });
      setLastExportedItem(doneVideoItem);
      const audioDetails = silentAudio ? 'Không có tiếng' : lufs !== undefined && truePeak !== undefined
        ? `${lufs} LUFS, TP ${truePeak} dBTP` : 'Chưa đo được âm lượng';
      addLog(`Ghép phim hoàn tất (${audioDetails}): ${savedPath}`);
      return doneVideoItem;
    } finally {
      await Promise.allSettled(preparedFiles.map((file) => api.ffmpeg.remove(file)));
      renderingJobId.current = null;
      setRenderProgress('');
    }
  };

  const runMerge = async (work: () => Promise<void>) => {
    if (busyMergeProjects.has(projectId)) return;
    busyMergeProjects.add(projectId);
    window.dispatchEvent(new Event(mergeActivityEvent));
    setRenderError('');
    try {
      await work();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Lỗi ghép phim không xác định';
      setRenderError(message);
      addLog('Lỗi ghép phim: ' + message, 'error');
    } finally {
      busyMergeProjects.delete(projectId);
      window.dispatchEvent(new Event(mergeActivityEvent));
    }
  };

  const handleMergeExport = () => runMerge(async () => {
    if (missingCloneClips || (selectedVariant && missingScenes.length)) return addLog('Biến thể chưa đủ clip để xuất.', 'warning');
    if (!orderedClips.length) return addLog('Chưa có clip được chọn để ghép.', 'warning');
    const runSceneIds = activeProject.studioAutoRun?.sceneIds;
    const runId = selectedVariant && runSceneIds && selectedVariant.sceneIds.every((id) => runSceneIds.includes(id))
      ? activeProject.studioAutoRun?.id : undefined;
    const video = await renderMerge(orderedClips, selectedVariant, mCfg, runId);
    onExport?.(video.path);
  });

  const readyCount = variants.filter((variant) => variant.ready).length;
  const studioRun = activeProject.studioAutoRun;
  const readyRun = variants.length && studioRun?.status === 'ready' && studioRun.sceneIds ? studioRun : undefined;
  const runVariants = readyRun?.sceneIds ? getQuickRunExportVariants(scenes, readyRun.sceneIds) : [];
  const savedRunVideos = new Map(completedVideos
    .filter((item) => readyRun && item.projectId === projectId && item.studioRunId === readyRun.id)
    .map((item) => [item.mergeVariantKey, item]));
  const handleBatchExport = (batch: MergeVariant[] = variants, runId?: string, automatic = false) => runMerge(async () => {
    const results: BatchResult[] = batch.map((variant) => ({
      key: variant.key,
      label: `${variant.productTitle} · Biến thể ${variant.variantIndex}`,
      status: runId && savedRunVideos.has(variant.key) ? 'saved' : variant.ready ? 'queued' : 'skipped',
      detail: runId ? savedRunVideos.get(variant.key)?.path : undefined
    }));
    setBatchResults(results);
    const readyInBatch = batch.filter((variant) => variant.ready).length;
    for (const [index, variant] of batch.entries()) {
      const item = results[index];
      if (item.status !== 'queued') continue;
      results[index] = { ...item, status: 'exporting' };
      setBatchResults([...results]);
      try {
        const { clips } = getMergeClipSelection(scenes, capturedClips, variant.sceneIds);
        if (runId && clips.length !== variant.sceneIds.length) {
          throw new Error('Biến thể có cảnh thiếu clip hoặc nhiều cảnh dùng cùng một clip. Kiểm tra trước khi xuất lô.');
        }
        const video = await renderMerge(clips, variant, mergeConfigFor(variant, automatic), runId, automatic);
        results[index] = { ...item, status: 'saved', detail: video.path };
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Không xuất được MP4.';
        results[index] = { ...item, status: 'failed', detail };
        addLog(`[Xuất biến thể] ${item.label} · ${detail}`, 'error');
      }
      setBatchResults([...results]);
    }
    const saved = results.filter((item) => item.status === 'saved').length;
    addLog(`[Xuất biến thể] Đã xuất ${saved}/${readyInBatch} biến thể đủ clip.`, saved === readyInBatch ? 'info' : 'warning');
  });

  useEffect(() => {
    if (!automaticOnly || !activeProject.autoExportQuick || !completedVideosLoaded || !outputFolder || rendering || loadingCover ||
        !studioRun?.sceneIds || !['running', 'ready'].includes(studioRun.status)) return;
    const candidates = getQuickRunExportVariants(scenes, studioRun.sceneIds).filter((variant) => {
      if (!variant.ready) return false;
      const key = JSON.stringify([projectId, studioRun.id, variant.key]);
      if (automaticExportAttempts.has(key) || completedVideos.some((item) => item.projectId === projectId &&
        item.studioRunId === studioRun.id && item.mergeVariantKey === variant.key)) return false;
      const { clips } = getMergeClipSelection(scenes, capturedClips, variant.sceneIds);
      const checks = getVideoExportChecks(mergeConfigFor(variant, true), clips, variant.sceneIds.length - clips.length,
        studioRun.exportSnapshot?.scriptCfg.hasDialogue ?? scriptCfg.hasDialogue, true);
      return (checks.source !== 'tts' || activeProject.autoExportLocalVoice) && !checks.errors.length;
    });
    if (!candidates.length || busyMergeProjects.has(projectId)) return;
    for (const variant of candidates) automaticExportAttempts.add(JSON.stringify([projectId, studioRun.id, variant.key]));
    void handleBatchExport(candidates, studioRun.id, true);
  });

  if (automaticOnly) return null;
  const selectedForExport = variants.filter((variant) => selectedExportKeys.includes(variant.key));
  const currentVoiceStatus = ttsStatusMap[effectiveVoiceSummary.provider];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Bước 4: Ghép phim, Phụ đề, Logo & Xuất</h1>
          {cloneJob && <p>{cloneJob.title}</p>}
          <div className="page-sub">Cắt khoảng lặng, phụ đề TikTok/Cổ điển/Nền đen, Logo góc, Tốc độ 1x–1.25x & chuẩn hóa -14 LUFS</div>
        </div>
        <button className="btn btn-yellow" disabled={rendering || loadingCover || exportChecks.errors.length > 0} onClick={handleMergeExport}>
          <Play size={15} /> {rendering ? 'ĐANG GHÉP PHIM...' : 'GHÉP LẠI & XUẤT MP4'}
        </button>
      </div>

      {variants.length > 0 && <div className="card">
        <label className="label" htmlFor="quick-export-variant">Phiên bản cần xuất</label>
        <select id="quick-export-variant" className="select" disabled={rendering || loadingCover} value={variantKey || 'all'} onChange={(event) => {
          const quickMergeVariantKey = event.target.value;
          setRenderError('');
          updateProjectById(activeProject.id, (project) => ({ ...project, quickMergeVariantKey }));
        }}>
          {variants.map((item) => <option key={item.key} value={item.key}>
            {item.productTitle} · Biến thể {item.variantIndex}{item.ready ? '' : ' · Thiếu clip'}
          </option>)}
          <option value="all">Ghép nhiều cảnh theo lựa chọn</option>
        </select>
        {selectedVariant && <label className="row">
          <input type="checkbox" checked={editOnlyVariant} onChange={(event) => setEditOnlyVariant(event.target.checked)} />
          Lưu thiết lập hậu kỳ chỉ cho biến thể này
        </label>}
        <button type="button" className="btn" style={{ marginTop: 8 }} disabled={rendering || loadingCover || !readyCount} onClick={() => void handleBatchExport()}>
          Xuất {readyCount} biến thể đủ clip
        </button>
        <details>
          <summary>Chọn biến thể để xuất</summary>
          {variants.map((variant) => <label className="row" key={variant.key}>
            <input type="checkbox" disabled={!variant.ready || rendering} checked={selectedExportKeys.includes(variant.key)}
              onChange={(event) => setSelectedExportKeys((keys) => event.target.checked
                ? [...keys, variant.key] : keys.filter((key) => key !== variant.key))} />
            {variant.productTitle} · Biến thể {variant.variantIndex}{variant.ready ? '' : ' · Thiếu clip'}
          </label>)}
          <button type="button" className="btn" disabled={rendering || loadingCover || !selectedForExport.some(({ ready }) => ready)}
            onClick={() => void handleBatchExport(selectedForExport)}>Xuất mục đã chọn</button>
        </details>
        {readyRun && runVariants.length > 0 && runVariants.every((variant) => variant.ready) && (
          <button type="button" className="btn" style={{ marginTop: 8 }}
            disabled={rendering || loadingCover || runVariants.every((variant) => savedRunVideos.has(variant.key))}
            onClick={() => void handleBatchExport(runVariants, readyRun.id)}>
            Xuất tiếp lô Làm nhanh ({runVariants.filter((variant) => savedRunVideos.has(variant.key)).length}/{runVariants.length} đã lưu)
          </button>
        )}
        {batchResults.length > 0 && <ul aria-label="Kết quả xuất hàng loạt" aria-live="polite">
          {batchResults.map((item) => <li key={item.key}>
            <strong>{item.label}</strong> · {{ queued: 'Chờ xuất', exporting: 'Đang xuất', saved: 'Đã lưu MP4', failed: 'Lỗi xuất', skipped: 'Thiếu clip' }[item.status]}
            {item.status === 'saved' && <button type="button" className="btn" onClick={() => api.openPath(item.detail)}>Mở MP4</button>}
            {item.status === 'failed' && item.detail && <div>{item.detail}</div>}
          </li>)}
        </ul>}
      </div>}

      <section className="card" aria-label="Kiểm tra trước khi xuất">
        <div className="card-title">Kiểm tra trước khi xuất</div>
        <div>{orderedClips.length} clip đã chọn · Nguồn lời: {{
          clip: 'Tiếng gốc', tts: effectiveVoiceSummary.provider, file: 'Tệp giọng', none: 'Không lời'
        }[exportChecks.source]}</div>
        {exportChecks.source === 'tts' && currentVoiceStatus && <p>{currentVoiceStatus.detail}</p>}
        {Object.keys(ttsStatusMap).length > 0 && <details>
          <summary>Trạng thái các bộ đọc</summary>
          <ul>{([['cit', 'CIT Voice'], ['vieneu', 'VieNeu'], ['elevenlabs', 'ElevenLabs'], ['windows', 'Windows']] as const)
            .map(([id, label]) => <li key={id}>{label} · {ttsStatusMap[id]?.detail ?? 'Chưa kiểm tra'}</li>)}</ul>
        </details>}
        {exportChecks.errors.length > 0 && <ul aria-label="Điều kiện chặn xuất">
          {exportChecks.errors.map((message) => <li key={message}>{message}</li>)}
        </ul>}
        {exportChecks.warnings.length > 0 && <ul aria-label="Mục cần rà soát">
          {exportChecks.warnings.map((message) => <li key={message}>{message}</li>)}
        </ul>}
        <button type="button" className="btn" disabled={checkingInputs || rendering || !orderedClips.length}
          onClick={() => void checkExportInputs()}>{checkingInputs ? 'Đang kiểm tra clip…' : 'Kiểm tra tệp và bộ đọc'}</button>
        {preflightResult?.signature === preflightSignature &&
          <p role="status">{preflightResult.message}</p>}
      </section>
      {renderProgress && (
        <div className="card" style={{ borderColor: 'var(--accent)' }}>
          <span className="badge badge-indigo">{renderProgress}</span>
        </div>
      )}

      {renderError && (
        <div className="card" style={{ borderColor: 'var(--danger)' }}>
          <div className="row" style={{ color: 'var(--danger)' }}>
            <AlertCircle size={16} />
            <span>{renderError}</span>
          </div>
        </div>
      )}

      <div className="card" style={{ padding: 10, marginBottom: 12 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#facc15', marginBottom: 4 }}>TÓM TẮT ĐẦU VÀO TRƯỚC KHI XUẤT</div>
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
          Dự án: <strong>{activeProject.name}</strong> • Tỷ lệ: <strong>{scriptCfg.aspectRatio}</strong> • Clip: <strong>{orderedClips.length}</strong> • Giọng: <strong>{effectiveVoiceSummary.provider}</strong> (<code>{effectiveVoiceSummary.voiceId || 'mặc định'}</code>) • Thư mục: <code>{outputFolder}</code>
        </div>
        {missingScenes.length > 0 && <p role="status">Chưa có clip cho {missingScenes.map((scene) => 'cảnh ' + scene.index).join(', ')}.</p>}
        {!scopedSceneIds && (scopedScenes.some(hasSceneVideo) || extras.length > 0) && (
          <fieldset style={{ marginTop: 10, border: '1px solid var(--border)', borderRadius: 6 }} disabled={rendering}>
            <legend>Clip ghép theo thứ tự cảnh</legend>
            {scopedScenes.filter(hasSceneVideo).map((scene) => (
              <label className="row" key={scene.id}>
                <input type="checkbox" checked={!excludedSceneIds.includes(scene.id)} onChange={(e) => toggleScene(scene.id, e.target.checked)} />
                Cảnh {scene.index} · {scene.videoWorkName || scene.videoMediaId?.split('/').pop()}
              </label>
            ))}
            {extras.length > 0 && <div className="muted" style={{ marginTop: 8 }}>Clip bổ sung được ghép sau các cảnh</div>}
            {extras.map((clip) => (
              <label className="row" key={clip.workName}>
                <input type="checkbox" checked={Boolean(clip.includeInMerge)} onChange={(e) => toggleExtra(clip.workName, e.target.checked)} />
                {clip.name || clip.workName}
              </label>
            ))}
          </fieldset>
        )}
        {orderedClips.length ? <p>Thứ tự xuất: {orderedClips.map((clip) => clip.label).join(' → ')}</p> : <p>Chưa có clip nào được chọn để xuất.</p>}
      </div>

      {exportedPath && (
        <div className="card" style={{ borderColor: 'var(--success)' }}>
          {mergePreviewOutdated && <p role="status">Đây là bản ghép trước khi đổi clip hoặc thiết lập. Chọn Ghép lại & Xuất MP4 để cập nhật.</p>}
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span>Đã lưu MP4: <strong>{exportedPath}</strong></span>
            <div className="row">
              <button className="btn" onClick={() => api.openPath(exportedPath)}>Mở MP4</button>
              <button className="btn btn-success" onClick={() => api.openPath(exportFolder || outputFolder)}>
                <FolderOpen size={14} /> Mở thư mục
              </button>
              <button className="btn" onClick={() => setActiveTab('archive')}>Mở Kho video</button>
              {exportItem?.captionPath && <button className="btn" onClick={() => api.openPath(exportItem.captionPath)}>Mở caption</button>}
              {exportItem?.coverPath && <button className="btn" onClick={() => api.openPath(exportItem.coverPath)}>Mở ảnh bìa</button>}
              {exportItem && (
                <button className="btn btn-yellow" onClick={() => createPublishDraftFromVideo(exportItem)}>
                  Tạo bản nháp đăng
                </button>
              )}
            </div>
          </div>
          <p>Gói bàn giao · Caption: {exportItem?.captionPath ? 'đã lưu' : 'chưa có'} · Ảnh bìa: {exportItem?.coverPath ? 'đã lưu' : 'chưa có'}</p>
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="card-title"><Film size={16} /> Phụ đề & Tốc độ</div>
          <label className="label" htmlFor="merge-voice-source">Nguồn lời đọc</label>
          <select id="merge-voice-source" className="select" value={mCfg.voiceSource ?? 'auto'}
            onChange={(event) => patchMerge({ voiceSource: event.target.value as MergeConfig['voiceSource'] })}>
            <option value="auto">Theo thiết lập dự án</option>
            <option value="clip">Giữ tiếng clip, không tạo giọng</option>
            <option value="tts">Tạo giọng theo lời thoại, tắt tiếng clip</option>
            <option value="file">Dùng tệp giọng nạp tay</option>
            <option value="none">Không lời, chỉ giữ nhạc nền nếu có</option>
          </select>
          <label className="label" htmlFor="original-audio-volume">Âm lượng clip gốc · {Math.round((mCfg.originalAudioVolume ?? 1) * 100)}%</label>
          <input id="original-audio-volume" type="range" min="0" max="100" value={Math.round((mCfg.originalAudioVolume ?? 1) * 100)}
            onChange={(event) => patchMerge({ originalAudioVolume: Number(event.target.value) / 100 })} />
          <label className="label" htmlFor="merge-editing-preset">Áp dụng mẫu hậu kỳ</label>
          <select id="merge-editing-preset" className="select" value="" onChange={(event) => {
            if (event.target.value === 'review') patchMerge({ subEnabled: true, subStyle: 'TikTok', subSize: 'medium', subPosition: 'bottom', originalAudioVolume: 0.25 });
            if (event.target.value === 'documentary') patchMerge({ subEnabled: true, subStyle: 'Cổ điển', subSize: 'medium', subPosition: 'bottom', originalAudioVolume: 0.65 });
          }}>
            <option value="" disabled>Chọn mẫu để áp dụng</option>
            <option value="review">Review · Phụ đề TikTok, tiếng gốc 25%</option>
            <option value="documentary">Kể chuyện · Phụ đề cổ điển, tiếng gốc 65%</option>
          </select>
          <label className="label" htmlFor="merge-color-lut">Tệp màu LUT (.cube)</label>
          <input id="merge-color-lut" type="file" accept=".cube" disabled={rendering} onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            try {
              if (!/\.cube$/i.test(file.name) || !file.size || file.size > 4 * 1024 * 1024) {
                throw new Error('Chọn tệp .cube hợp lệ, tối đa 4 MB.');
              }
              const saved = await api.media.save(projectId, 'lut', file.name, await fileToBase64(file));
              if (!saved?.ok || !saved.mediaId) throw new Error('Không lưu được tệp màu LUT.');
              patchMerge({ lut: { name: file.name, mediaId: saved.mediaId } });
            } catch (error) {
              setRenderError(error instanceof Error ? error.message : 'Không đọc được tệp màu LUT.');
            }
          }} />
          {mCfg.lut && <button type="button" className="btn" disabled={rendering}
            onClick={() => patchMerge({ lut: undefined })}>Gỡ LUT · {mCfg.lut.name}</button>}
          <div className="row" style={{ marginBottom: 12 }}>
            <label className="row" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={trimSilence} onChange={(e) => setTrimSilence(e.target.checked)} />
              <span>Tự cắt khoảng lặng đầu/cuối</span>
            </label>
            <label className="row" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={subEnabled} onChange={(e) => setSubEnabled(e.target.checked)} />
              <span>Phụ đề theo lời thoại</span>
            </label>
          </div>

          <div style={{ marginBottom: 12 }}>
            <label className="label">KIỂU PHỤ ĐỀ</label>
            <div className="seg-group">
              {(['TikTok', 'Cổ điển', 'Nền đen'] as const).map((st) => (
                <button key={st} className={`seg-btn ${subStyle === st ? 'active' : ''}`} onClick={() => setSubStyle(st)}>{st}</button>
              ))}
            </div>
          </div>

          <div style={{ marginBottom: 12 }}>
            <label className="label">MÀU CHỮ</label>
            <div className="seg-group">
              {(['Trắng', 'Vàng'] as const).map((cl) => (
                <button key={cl} className={`seg-btn ${subColor === cl ? 'active' : ''}`} onClick={() => setSubColor(cl)}>{cl}</button>
              ))}
            </div>
          </div>

          {subEnabled && <div className="grid-2" style={{ marginBottom: 12 }}>
            <label>
              <span className="label">Cỡ chữ phụ đề</span>
              <select className="select" value={mCfg.subSize ?? 'medium'} onChange={(event) =>
                patchMerge({ subSize: event.target.value as MergeConfig['subSize'] })}>
                <option value="small">Nhỏ</option>
                <option value="medium">Vừa</option>
                <option value="large">Lớn</option>
              </select>
            </label>
            <label>
              <span className="label">Vị trí phụ đề</span>
              <select className="select" value={mCfg.subPosition ?? 'bottom'} onChange={(event) =>
                patchMerge({ subPosition: event.target.value as MergeConfig['subPosition'] })}>
                <option value="top">Trên</option>
                <option value="middle">Giữa</option>
                <option value="bottom">Dưới</option>
              </select>
            </label>
          </div>}

          <div style={{ marginBottom: 12 }}>
            <label className="label">TỐC ĐỘ & CHUẨN ÂM THANH</label>
            <div className="row" style={{ gap: 8 }}>
              <div className="seg-group">
                {(['1', '1.15', '1.25'] as const).map((sp) => (
                  <button key={sp} className={`seg-btn ${playbackSpeed === sp ? 'active' : ''}`} onClick={() => setPlaybackSpeed(sp)}>{sp}x</button>
                ))}
              </div>
              <div className="seg-group">
                <button className={`seg-btn ${audioProfile === 'standard' ? 'active' : ''}`} onClick={() => setAudioProfile('standard')}>-14 LUFS Chuẩn</button>
                <button className={`seg-btn ${audioProfile === 'whiteboard' ? 'active' : ''}`} onClick={() => setAudioProfile('whiteboard')}>-16 LUFS Ngắn</button>
              </div>
            </div>
          </div>

          <label className="label">CẢNH KẾT BẰNG CHỮ (+2,5 GIÂY)</label>
          <input className="input" placeholder="Ví dụ: Mua ngay ở giỏ hàng góc trái!" value={endCardText} onChange={(e) => setEndCardText(e.target.value)} />
        </div>

        <div className="card">
          <div className="card-title"><ImageIcon size={16} /> Logo Shop & Nhạc nền</div>
          <div className="row" style={{ marginBottom: 10 }}>
            <label className="btn" style={{ cursor: 'pointer' }}>
              <Upload size={14} /> {logoWorkName ? 'Đổi Logo Shop' : 'Tải Logo Shop'}
              <input type="file" accept="image/*" hidden onChange={(e) => void handleUploadMergeAsset('logo', e.target.files?.[0])} />
            </label>
            <select className="select" style={{ width: 170 }} value={logoPos} onChange={(e) => setLogoPos(e.target.value as any)}>
              <option value="top-left">Góc trên trái</option>
              <option value="top-right">Góc trên phải</option>
              <option value="bottom-left">Góc dưới trái</option>
              <option value="bottom-right">Góc dưới phải</option>
            </select>
          </div>

          <div className="row" style={{ marginBottom: 10 }}>
            <input className="input" style={{ flex: 1 }} placeholder="Link nhạc TikTok..." value={tiktokMusicUrl} onChange={(e) => setTiktokMusicUrl(e.target.value)} />
            <button className="btn btn-primary" onClick={handleFetchTiktokBgm}><Download size={14} /> Lấy nhạc TikTok</button>
          </div>

          <div className="row" style={{ marginBottom: 10 }}>
            <label className="btn" style={{ cursor: 'pointer' }}>
              <Music size={14} /> Chọn nhạc MP3/M4A/WAV
              <input type="file" accept="audio/*" hidden onChange={(e) => void handleUploadMergeAsset('bgm', e.target.files?.[0])} />
            </label>
            {bgm.title && <span className="badge badge-green">{bgm.title}</span>}
          </div>

          <div className="row" style={{ marginBottom: 10 }}>
            <span style={{ fontSize: 12 }}>Âm lượng nhạc nền: {Math.round(bgm.volume * 100)}%</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={bgm.volume}
              onChange={(e) => patchMerge({ bgmVolume: Number(e.target.value) })}
            />
          </div>

          <div className="row" style={{ marginBottom: 10 }}>
            <span className={`badge ${(ttsStatusMap[scriptCfg.ttsProvider]?.ready ?? ttsStatusMap[scriptCfg.ttsProvider]?.configured) ? 'badge-green' : 'badge-amber'}`}>
              TTS ({scriptCfg.ttsProvider}): {ttsStatusMap[scriptCfg.ttsProvider]?.detail || 'Đang kiểm tra...'}
            </span>
            {scriptCfg.ttsProvider === 'cit' && (
              <button className="btn" disabled={checkingTts} onClick={() => void refreshTtsStatus()}>
                {checkingTts ? 'Đang kiểm tra CIT...' : 'Kiểm tra kết nối CIT'}
              </button>
            )}
            <button className="btn" disabled={testingTts} onClick={handleTestVoice}>
              <Volume2 size={14} /> {testingTts ? 'Đang tạo...' : 'Thử giọng'}
            </button>
            <button className="btn btn-yellow" onClick={() => setShowVoiceModal(true)}>
              Thư viện giọng
            </button>
          </div>

          {ttsPreviewNote && (
            <div style={{ fontSize: 11.5, color: '#facc15', marginBottom: 8 }}>ℹ {ttsPreviewNote}</div>
          )}
          {ttsPreviewUrl && (
            <audio controls src={ttsPreviewUrl} style={{ width: '100%', height: 32, marginBottom: 8 }} />
          )}

          <div className="row">
            <label className="btn" style={{ cursor: 'pointer' }}>
              <Upload size={14} /> {manualVoiceFile ? 'Đổi giọng thoại thủ công' : 'Nạp giọng thoại thủ công'}
              <input
                type="file"
                accept="audio/*"
                hidden
                onChange={(e) => void handleUploadMergeAsset('voice', e.target.files?.[0])}
              />
            </label>
            {manualVoiceFile && <span className="badge badge-indigo">Đã nạp giọng thoại</span>}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title"><FolderOpen size={16} /> Tệp xuất</div>
        <label className="row" style={{ marginBottom: 10 }}>
          <input type="checkbox" checked={useProjectSubfolder} disabled={rendering} onChange={(e) => patchMerge({ useProjectSubfolder: e.target.checked })} />
          Lưu vào thư mục con của dự án
        </label>
        <label className="row">
          <input type="checkbox" checked={mCfg.saveSceneClips === true} disabled={rendering}
            onChange={(e) => patchMerge({ saveSceneClips: e.target.checked })} />
          Lưu thêm clip gốc theo thứ tự ghép
        </label>
        <label className="label" htmlFor="studio-mp4-profile">Chất lượng tệp MP4</label>
        <select id="studio-mp4-profile" className="select" disabled={rendering}
          value={mCfg.outputProfile ?? 'full-hd'} onChange={(event) => {
            patchMerge({ outputProfile: event.target.value === 'compact' ? 'compact' : 'full-hd' });
          }}>
          <option value="full-hd">Full HD · 1080p · Âm thanh 48 kHz</option>
          <option value="compact">Gọn nhẹ · 720p · Âm thanh 44,1 kHz</option>
        </select>
        <fieldset disabled={rendering || loadingCover || generatingCoverHeadline} style={{ margin: '12px 0', minWidth: 0 }}>
          <legend>Thiết kế ảnh bìa</legend>
          <label className="label" htmlFor="studio-cover-style">Kiểu bìa</label>
          <select id="studio-cover-style" className="select" value={mCfg.coverStyle ?? 'product'}
            onChange={(event) => patchMerge({ coverStyle: event.target.value as StudioCoverStyle })}>
            <option value="product">Poster sản phẩm</option>
            <option value="portrait">Poster nhân vật</option>
            <option value="simple">Đơn giản</option>
          </select>
          <label className="label" htmlFor="studio-cover-layout">Bố cục</label>
          <select id="studio-cover-layout" className="select" value={mCfg.coverLayout ?? 'auto'}
            disabled={mCfg.coverStyle === 'simple'} onChange={(event) => patchMerge({ coverLayout: event.target.value as StudioCoverLayout })}>
            <option value="auto">Tự chọn</option>
            <option value="focus">Nổi bật chủ thể</option>
            <option value="contrast">Đối lập</option>
            <option value="before-after">Trước – sau</option>
            <option value="cause-effect">Nguyên nhân – kết quả</option>
          </select>
          <label className="label" htmlFor="studio-cover-headline">Tiêu đề ảnh bìa</label>
          <div className="row">
            <input id="studio-cover-headline" className="input" maxLength={100} placeholder={coverProductTitle || 'Nhập tiêu đề'}
              value={mCfg.coverHeadline ?? ''} onChange={(event) => patchMerge({ coverHeadline: event.target.value })} />
            <button className="btn" type="button" onClick={() => void handleSuggestCoverHeadline()}>
              {generatingCoverHeadline ? 'Đang viết…' : 'AI viết tiêu đề'}
            </button>
          </div>
          <label className="label" htmlFor="studio-cover-subtitle">Nhãn phụ</label>
          <input id="studio-cover-subtitle" className="input" maxLength={120} value={mCfg.coverSubtitle ?? ''}
            onChange={(event) => patchMerge({ coverSubtitle: event.target.value })} />
          <button className="btn" type="button" style={{ marginTop: 8 }} onClick={() => void handleCreateCover()}>
            {loadingCover ? 'Đang tạo ảnh bìa…' : 'Tạo ảnh bìa'}
          </button>
        </fieldset>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label className="btn">
            <Upload size={14} /> {loadingCover ? 'Đang đọc ảnh bìa...' : mCfg.coverImageUrl ? 'Đổi ảnh bìa' : 'Chọn ảnh bìa'}
            <input type="file" accept="image/png,image/jpeg,image/webp" disabled={rendering || loadingCover} hidden onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void handleUploadCover(file);
            }} />
          </label>
          {mCfg.coverImageUrl && <>
            <img src={mCfg.coverImageUrl} alt="Ảnh bìa xuất cùng MP4" style={{ width: 56, height: 56, objectFit: 'contain' }} />
            <button className="btn" disabled={rendering || loadingCover} onClick={() => patchMerge({ coverImageUrl: undefined })}>Bỏ ảnh bìa</button>
          </>}
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <div className="card-title" style={{ margin: 0 }}><Sparkles size={16} /> Caption & Hashtag</div>
          <button className="btn" disabled={generatingCaption} onClick={() => void handleGenerateCaption()}>
            {generatingCaption ? 'Đang tạo...' : 'Tạo Caption + Hashtag'}
          </button>
        </div>
        {captionStatus && (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>{captionStatus}</div>
        )}
        <textarea className="textarea" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Nhập caption và hashtag cho bản xuất..." />
      </div>
      <VoiceLibraryModal open={showVoiceModal} onClose={() => setShowVoiceModal(false)} />
    </div>
  );
}
