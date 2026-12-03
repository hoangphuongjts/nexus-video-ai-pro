import React, { useEffect, useRef, useState } from 'react';
import { Film, Music, Image as ImageIcon, Play, FolderOpen, Download, Upload, Sparkles, Volume2, AlertCircle } from 'lucide-react';
import { useApp, type CompletedVideoItem, type MergeConfig, type ScriptConfig } from '../../core/AppContext';
import { getMergeClipSelection, getQuickMergeVariants } from './mergeClipSelection';
import { fitVoiceToScene, probeMergeInput } from './mergeMedia';
import { hasSceneVideo } from '../../../shared/projectState';
import VoiceLibraryModal from '../../components/VoiceLibraryModal';
import { buildMergeFfmpegArgs, buildSrtContent, buildVoicePreparationArgs, mergeClipDuration, type ClipInputSpec, type SubtitleCue, type VoiceSegmentSpec } from '../../../shared/ffmpegPipeline';
import { getStudioSceneDialogue, resolveStudioDialogue } from './studioDialogueVoice';
import { checkAgentMuse, checkAgentProvider, getProviderPreference } from '../ai/marketingExecutor';
import { DEFAULT_VOICE_ID } from '../../../shared/voiceNameMap';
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
  const prompt = buildCaptionPrompt(ctx);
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
        text: buildLocalCaptionFallback(ctx),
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
      failures.push(res?.error || 'OpenAI chưa trả về caption.');
    } catch (err: any) {
      failures.push(err?.message || 'Không gọi được OpenAI.');
    }
  } else {
    failures.push(provider.reason || 'Chưa cấu hình khóa OpenAI.');
  }

  return {
    ok: false,
    text: buildLocalCaptionFallback(ctx),
    via: 'fallback',
    reason: failures.filter(Boolean).join(' ') || 'Chưa cấu hình AI.'
  };
}

type MergeVariant = ReturnType<typeof getQuickMergeVariants>[number];
type BatchResult = { key: string; label: string; status: 'queued' | 'exporting' | 'saved' | 'failed' | 'skipped'; detail?: string };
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

export default function Step4MergeExportTab({ onExport, sceneIds }: { onExport?: (path: string) => void; sceneIds?: string[] } = {}) {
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
    addCompletedVideo,
    createPublishDraftFromVideo,
    setActiveTab,
    setSelectedSceneId,
    addLog
  } = useApp();
  const api = (window as any).api;

  const variants = activeProject.mode === 'quick' && !sceneIds && !onExport ? getQuickMergeVariants(scenes) : [];
  const selectedVariant = activeProject.quickMergeVariantKey === 'all' ? undefined
    : variants.find((item) => item.key === activeProject.quickMergeVariantKey) || variants.find((item) => item.ready) || variants[0];
  const scopedSceneIds = sceneIds || selectedVariant?.sceneIds;
  const variantPreviewSceneId = selectedVariant?.sceneIds[0];
  useEffect(() => {
    if (variantPreviewSceneId) setSelectedSceneId(variantPreviewSceneId);
  }, [variantPreviewSceneId, setSelectedSceneId]);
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
  const mergeConfigFor = (variant?: MergeVariant): MergeConfig => variant ? {
    ...baseMergeCfg, manualVoiceFile: '', manualVoiceMediaId: undefined, caption: '', coverImageUrl: undefined, endCardText: '',
    ...activeProject.quickMergeContent?.[variant.key]
  } : baseMergeCfg;
  const mCfg = mergeConfigFor(selectedVariant);
  const patchMerge = (patch: Partial<MergeConfig>) =>
    updateProjectById(activeProject.id, (project) => {
      const { manualVoiceFile, manualVoiceMediaId, caption, coverImageUrl, endCardText, ...common } = patch;
      if (!selectedVariant) return { ...project, mergeCfg: { ...(project.mergeCfg || baseMergeCfg), ...patch } };
      const key = selectedVariant.key;
      const previous = project.quickMergeContent?.[key] || {};
      return {
        ...project,
        mergeCfg: { ...(project.mergeCfg || baseMergeCfg), ...common },
        quickMergeContent: { ...project.quickMergeContent, [key]: {
          ...previous,
          ...('manualVoiceFile' in patch ? { manualVoiceFile } : {}),
          ...('manualVoiceMediaId' in patch ? { manualVoiceMediaId } : {}),
          ...('caption' in patch ? { caption } : {}),
          ...('coverImageUrl' in patch ? { coverImageUrl } : {}),
          ...('endCardText' in patch ? { endCardText } : {})
        } }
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
  useEffect(() => {
    const update = () => setRendering(busyMergeProjects.has(projectId));
    update();
    window.addEventListener(mergeActivityEvent, update);
    return () => window.removeEventListener(mergeActivityEvent, update);
  }, [projectId]);
  const renderingJobId = useRef<string | null>(null);
  const [loadingCover, setLoadingCover] = useState(false);
  const [generatingCaption, setGeneratingCaption] = useState(false);
  const [captionStatus, setCaptionStatus] = useState('');
  const [renderProgress, setRenderProgress] = useState('');
  const [renderError, setRenderError] = useState('');
  const [lastExportedItem, setLastExportedItem] = useState<CompletedVideoItem | null>(null);
  const variantKey = selectedVariant?.key;
  const exportItem = (lastExportedItem?.mergeVariantKey === variantKey ? lastExportedItem : null)
    || (!sceneIds ? completedVideos.find((item) => item.projectId === activeProject.id && item.mergeVariantKey === variantKey) : undefined);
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
  const { clips: orderedClips, extras, scopedScenes, missingScenes } = getMergeClipSelection(scenes, capturedClips, scopedSceneIds, excludedSceneIds);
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
  }, []);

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
    clips: typeof orderedClips, variant: MergeVariant | undefined, config: MergeConfig
  ): Promise<CompletedVideoItem> => {
    const productTitle = variant?.productTitle || product.title;
    const title = variant ? `${variant.productTitle} · Biến thể ${variant.variantIndex}` : productTitle;
    const { manualVoiceFile: voiceFile, caption: exportCaption, endCardText: exportEndCard, coverImageUrl } = config;
    setRenderProgress('Đang kiểm tra các clip đầu vào...');
    const jobId = 'merge-' + crypto.randomUUID();
    renderingJobId.current = jobId;
    const speedFactor = Number(playbackSpeed) || 1;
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
          muteOnMerge: item.muteOnMerge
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
        storedInput(config.manualVoiceMediaId, 'Giọng thoại thủ công'),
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
      if (!hasManualVoice && scriptCfg.hasDialogue) {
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
            const dlg = resolveStudioDialogue(scriptCfg, ttsCfg, voiceLib, speaker, ln.text);
            logDialogueVoiceOnce(dlg);
            setRenderProgress(`Đang tạo giọng Cảnh #${item.sceneIndex || '?'} (${dlg.label})...`);
            const ttsRes = await api.ttsSynthesize({
              provider: dlg.provider,
              text: ln.text,
              voiceId: dlg.voiceId,
              language: dlg.languageCode,
              speed: resolveTtsSpeed(scriptCfg.speed),
              fallbackVoiceId: dlg.fallbackVoiceId || undefined,
              endpoint: dlg.endpoint,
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
      const finalWork = `final-${jobId}.mp4`;
      preparedFiles.push(finalWork);
      const { args } = buildMergeFfmpegArgs({
        clips: clipSpecs,
        aspectRatio: scriptCfg.aspectRatio,
        playbackSpeed: speedFactor,
        voiceWorkName: voiceSegments.length === 0 ? (voiceFile || undefined) : undefined,
        voiceInputPath,
        voiceSegments: voiceSegments.length > 0 ? voiceSegments : undefined,
        trimSilence,
        bgmWorkName: config.bgmFileName || undefined,
        bgmInputPath,
        bgmVolume: config.bgmVolume,
        logoWorkName: config.logoWorkName || undefined,
        logoInputPath,
        logoPos: config.logoPos,
        srtFileName,
        subStyle,
        subColor,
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
      const outName = `nexus${variantSuffix}-${scriptCfg.aspectRatio.replace(':', 'x')}-${Date.now()}-${jobId.slice(6, 14)}.mp4`;
      const coverUrlPrefix = 'nexus-media://media/';
      const coverMediaId = coverImageUrl?.startsWith(coverUrlPrefix)
        ? decodeURIComponent(coverImageUrl.slice(coverUrlPrefix.length)) : undefined;
      const exportRes = await api.ffmpeg.exportToFolder(finalWork, outputFolder, outName, {
        projectSubfolder: useProjectSubfolder ? (productTitle || activeProject.name) : undefined,
        caption: exportCaption.trim() || undefined,
        coverBase64: coverMediaId ? undefined : coverImageUrl || undefined,
        coverMediaId
      });
      if (!exportRes?.ok) throw new Error(exportRes?.error || 'Lỗi ghi tệp MP4 ra thư mục đích');
      const savedPath = exportRes.path;
      const doneVideoItem: CompletedVideoItem = {
        id: jobId,
        projectId: activeProject.id,
        mergeVariantKey: variant?.key,
        captionPath: exportRes.captionPath,
        coverPath: exportRes.coverPath,
        title: title || outName,
        path: savedPath,
        aspectRatio: scriptCfg.aspectRatio,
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
      if (sourceUrl) void api.driveMarkDone?.(sourceUrl, activeProject.id).catch(() => {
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
    if (selectedVariant && missingScenes.length) return addLog('Biến thể chưa đủ clip để xuất.', 'warning');
    if (!orderedClips.length) return addLog('Chưa có clip được chọn để ghép.', 'warning');
    const video = await renderMerge(orderedClips, selectedVariant, mCfg);
    onExport?.(video.path);
  });

  const readyCount = variants.filter((variant) => variant.ready).length;
  const handleBatchExport = () => runMerge(async () => {
    const results: BatchResult[] = variants.map((variant) => ({
      key: variant.key,
      label: `${variant.productTitle} · Biến thể ${variant.variantIndex}`,
      status: variant.ready ? 'queued' : 'skipped'
    }));
    setBatchResults(results);
    let saved = 0;
    for (const [index, variant] of variants.entries()) {
      if (!variant.ready) continue;
      const item = results[index];
      results[index] = { ...item, status: 'exporting' };
      setBatchResults([...results]);
      try {
        const { clips } = getMergeClipSelection(scenes, capturedClips, variant.sceneIds);
        const video = await renderMerge(clips, variant, mergeConfigFor(variant));
        results[index] = { ...item, status: 'saved', detail: video.path };
        saved++;
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Không xuất được MP4.';
        results[index] = { ...item, status: 'failed', detail };
        addLog(`[Xuất biến thể] ${item.label} · ${detail}`, 'error');
      }
      setBatchResults([...results]);
    }
    addLog(`[Xuất biến thể] Đã xuất ${saved}/${readyCount} biến thể đủ clip.`, saved === readyCount ? 'info' : 'warning');
  });

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Bước 4: Ghép phim, Phụ đề, Logo & Xuất</h1>
          <div className="page-sub">Cắt khoảng lặng, phụ đề TikTok/Cổ điển/Nền đen, Logo góc, Tốc độ 1x–1.25x & chuẩn hóa -14 LUFS</div>
        </div>
        <button className="btn btn-yellow" disabled={rendering || loadingCover || orderedClips.length === 0 || Boolean(selectedVariant && missingScenes.length)} onClick={handleMergeExport}>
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
        <button type="button" className="btn" style={{ marginTop: 8 }} disabled={rendering || loadingCover || !readyCount} onClick={handleBatchExport}>
          Xuất {readyCount} biến thể đủ clip
        </button>
        {batchResults.length > 0 && <ul aria-label="Kết quả xuất hàng loạt" aria-live="polite">
          {batchResults.map((item) => <li key={item.key}>
            <strong>{item.label}</strong> · {{ queued: 'Chờ xuất', exporting: 'Đang xuất', saved: 'Đã lưu MP4', failed: 'Lỗi xuất', skipped: 'Thiếu clip' }[item.status]}
            {item.status === 'saved' && <button type="button" className="btn" onClick={() => api.openPath(item.detail)}>Mở MP4</button>}
            {item.status === 'failed' && item.detail && <div>{item.detail}</div>}
          </li>)}
        </ul>}
      </div>}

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
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span>Đã lưu video: <strong>{exportedPath}</strong></span>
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
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="card-title"><Film size={16} /> Phụ đề & Tốc độ</div>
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
