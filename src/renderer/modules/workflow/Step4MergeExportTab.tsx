import React, { useEffect, useRef, useState } from 'react';
import { Film, Music, Image as ImageIcon, Play, FolderOpen, Download, Upload, Sparkles, Volume2, AlertCircle } from 'lucide-react';
import { useApp, type CompletedVideoItem, type MergeConfig } from '../../core/AppContext';
import { getMergeClipSelection, getQuickMergeVariants } from './mergeClipSelection';
import { fitVoiceToScene, probeMergeInput } from './mergeMedia';
import VoiceLibraryModal from '../../components/VoiceLibraryModal';
import { buildMergeFfmpegArgs, buildSrtContent, buildVoicePreparationArgs, mergeClipDuration, type ClipInputSpec, type SubtitleCue, type VoiceSegmentSpec } from '../../../shared/ffmpegPipeline';
import { resolvePresetForVoiceName, isKnownBrokenVoiceId, DEFAULT_VOICE_ID } from '../../../shared/voiceNameMap';
import { resolveDialogueVoice } from '../../../shared/kokoroVoices';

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
  const variantProduct = selectedVariant && activeProject.quickProducts.find((item) => item.title.trim() === selectedVariant.productTitle);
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
  const setLogoWorkName = (v: string) => patchMerge({ logoWorkName: v });
  const logoPos = mCfg.logoPos;
  const setLogoPos = (v: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right') => patchMerge({ logoPos: v });
  const playbackSpeed = mCfg.playbackSpeed;
  const setPlaybackSpeed = (v: '1' | '1.15' | '1.25') => patchMerge({ playbackSpeed: v });
  const audioProfile = mCfg.audioProfile;
  const setAudioProfile = (v: 'standard' | 'whiteboard') => patchMerge({ audioProfile: v });

  const [tiktokMusicUrl, setTiktokMusicUrl] = useState('');
  const bgm = { title: mCfg.bgmTitle, fileName: mCfg.bgmFileName, volume: mCfg.bgmVolume };
  const setBgm = (updater: (p: { title: string; fileName: string; volume: number }) => { title: string; fileName: string; volume: number }) => {
    const next = updater(bgm);
    patchMerge({ bgmTitle: next.title, bgmFileName: next.fileName, bgmVolume: next.volume });
  };
  const manualVoiceFile = mCfg.manualVoiceFile;
  const setManualVoiceFile = (v: string) => patchMerge({ manualVoiceFile: v });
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
  const [renderProgress, setRenderProgress] = useState('');
  const [renderError, setRenderError] = useState('');
  const [lastExportedItem, setLastExportedItem] = useState<CompletedVideoItem | null>(null);
  const variantKey = selectedVariant?.key;
  const exportItem = (lastExportedItem?.mergeVariantKey === variantKey ? lastExportedItem : null)
    || (!sceneIds ? completedVideos.find((item) => item.projectId === activeProject.id && item.mergeVariantKey === variantKey) : undefined);
  const exportedPath = exportItem?.path || '';
  const exportFolder = exportedPath.slice(0, Math.max(exportedPath.lastIndexOf('\\'), exportedPath.lastIndexOf('/')) + 1);
  const [ttsStatusMap, setTtsStatusMap] = useState<Record<string, { configured: boolean; detail: string }>>({});
  const [testingTts, setTestingTts] = useState(false);
  const [ttsPreviewUrl, setTtsPreviewUrl] = useState('');
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const useProjectSubfolder = mCfg.useProjectSubfolder ?? true;
  const excludedSceneIds = mCfg.excludedSceneIds || [];
  const { clips: orderedClips, extras, scopedScenes, missingScenes } = getMergeClipSelection(scenes, capturedClips, scopedSceneIds, excludedSceneIds);

  const toggleScene = (id: string, included: boolean) => {
    patchMerge({ excludedSceneIds: included ? excludedSceneIds.filter((value) => value !== id) : [...excludedSceneIds, id] });
  };
  const toggleExtra = (workName: string, included: boolean) => updateProjectById(activeProject.id, (project) => ({
    ...project,
    capturedClips: project.capturedClips.map((clip) => clip.workName === workName ? { ...clip, includeInMerge: included } : clip)
  }));

  useEffect(() => {
    api.ttsStatus?.().then((s: any) => { if (s) setTtsStatusMap(s); }).catch(() => {});
    const unsub = api.onFfmpegProgress?.((p: any) => {
      if (renderingJobId.current && p?.jobId === renderingJobId.current && p.time) setRenderProgress(`Đang render... (${p.time})`);
    });
    return () => { unsub?.(); };
  }, []);

  const resolveVoiceId = (provider: string, ttsCfg: any): string => {
    // 1. voiceId đã lưu theo dự án mà dùng được thì giữ (preset thư viện đã chọn).
    // Loại voiceId hỏng của bản cũ ('vieneu-hn-nu'...) và trường hợp voiceId vô tình
    // là tên hiển thị — gửi tên hiển thị cho VieNeu/CIT sẽ lỗi "Voice not found".
    if (scriptCfg.voiceId && !isKnownBrokenVoiceId(scriptCfg.voiceId) && scriptCfg.voiceId !== scriptCfg.voiceName) {
      return scriptCfg.voiceId;
    }
    // 2. Tra map tên giọng vùng miền -> preset thật (VieNeu/CIT dùng chung engine VieNeu).
    const mapped = resolvePresetForVoiceName(scriptCfg.voiceName, provider);
    if (mapped) return mapped;
    // 3. Fallback global ttsCfg của dự án cũ (bỏ qua voiceId hỏng đã lưu trước đây).
    const globalVoice =
      provider === 'elevenlabs' ? ttsCfg.elevenlabsVoice
      : provider === 'cit' ? ttsCfg.citVoice
      : provider === 'vieneu' ? ttsCfg.vieneuVoice
      : ttsCfg.windowsVoice;
    if (globalVoice && !isKnownBrokenVoiceId(globalVoice)) return globalVoice;
    return '';
  };

  const handleTestVoice = async () => {
    setTestingTts(true);
    setRenderError('');
    try {
      const ttsCfg = (await api.store.get('ttsCfg')) || {};
      const res = await api.ttsSynthesize({
        provider: scriptCfg.ttsProvider,
        text: 'Xin chào, đây là giọng đọc thử nghiệm từ Nexus Video AI Pro.',
        voiceId: resolveVoiceId(scriptCfg.ttsProvider, ttsCfg),
        endpoint: scriptCfg.ttsProvider === 'vieneu' ? ttsCfg.vieneuEndpoint : ttsCfg.citEndpoint,
        fileName: `tts-test-${Date.now()}`
      });
      if (!res?.ok) {
        const msg = res?.error || 'Lỗi tạo giọng đọc thử';
        setRenderError(`Lỗi TTS (${scriptCfg.ttsProvider}): ${msg}`);
        addLog(`Lỗi thử giọng ${scriptCfg.ttsProvider}: ${msg}`, 'error');
      } else {
        setTtsPreviewUrl(res.dataUrl || '');
        addLog(`Thử giọng ${scriptCfg.ttsProvider} thành công`);
      }
    } catch (err: any) {
      setRenderError(`Lỗi TTS: ${err.message}`);
    } finally {
      setTestingTts(false);
    }
  };

  const handleUploadLogo = async (file?: File) => {
    if (!file) return;
    const b64 = await fileToBase64(file);
    const workName = `logo-${Date.now()}.png`;
    await api.ffmpeg.write(workName, b64);
    setLogoWorkName(workName);
    addLog(`Đã nạp logo shop: ${file.name}`);
  };

  const handleUploadBgm = async (file?: File) => {
    if (!file) return;
    const b64 = await fileToBase64(file);
    const workName = `bgm-${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    await api.ffmpeg.write(workName, b64);
    setBgm((p) => ({ ...p, title: file.name, fileName: workName }));
    addLog(`Đã nạp nhạc nền: ${file.name}`);
  };

  const handleFetchTiktokBgm = async () => {
    if (!tiktokMusicUrl.trim()) return;
    const res = await api.shopMusic(tiktokMusicUrl.trim());
    if (res?.ok && res.music) {
      setBgm((p) => ({ ...p, title: res.music.title, fileName: res.music.fileName }));
      addLog(`Đã lấy nhạc TikTok: ${res.music.title}`);
    } else {
      addLog(res?.error || 'Lỗi lấy nhạc TikTok', 'error');
    }
  };

  const handleGenerateCaption = () => {
    const details = selectedVariant && selectedVariant.productTitle !== product.title.trim() ? variantProduct : product;
    const text = `${mergeProductTitle || 'Sản phẩm'} ${details?.price ? `- Giá ${details.price}` : ''}\n${details?.description || ''}\n#review #sanphamhot #xuhuong`;
    setCaption(text.trim());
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
        patchMerge({ coverImageUrl: canvas.toDataURL('image/png') });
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
        const { durationSec: dur, hasAudio } = await probeMergeInput(api.ffmpeg, item.workName, item.label, 'video');
        clipSpecs.push({
          workName: item.workName,
          durationSec: dur,
          hasAudio,
          muteOnMerge: item.muteOnMerge
        });
        const effDur = mergeClipDuration(dur, speedFactor);
        clipTimeline.push({ startSec: cursorSec, effDur, item });
        cursorSec += effDur;
      }

      // Tạo giọng TTS (hỗ trợ nhiều giọng theo phân vai từng lượt thoại) hoặc dùng giọng thoại thủ công
      if (voiceFile) await probeMergeInput(api.ffmpeg, voiceFile, 'Giọng thoại thủ công', 'audio');
      if (bgm.fileName) await probeMergeInput(api.ffmpeg, bgm.fileName, 'Nhạc nền', 'audio');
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
      if (!voiceFile && scriptCfg.hasDialogue) {
        const ttsCfg = (await api.store.get('ttsCfg')) || {};
        const voiceLib: any[] = (await api.store.get('voiceLibrary')) || [];
        const defaultVoiceId = resolveVoiceId(scriptCfg.ttsProvider, ttsCfg);

        const resolveSpeakerTts = (speakerId?: string): { provider: string; voiceId: string; label: string } => {
          if (speakerId) {
            const ch = characters.find((c) => c.id === speakerId);
            if (ch?.voice) {
              const matchedPreset = voiceLib.find(
                (v) => v.voiceId === ch.voice || v.name === ch.voice || ch.voice.includes(v.name)
              );
              if (matchedPreset) {
                return { provider: matchedPreset.provider, voiceId: matchedPreset.voiceId, label: ch.name };
              }
              // Không gửi tên hiển thị của nhân vật làm voiceId (VieNeu/CIT trả lỗi
              // "Voice not found" — báo cáo test giọng 30/11/2026 §2): tra map tên
              // vùng miền -> preset thật; không có thì dùng giọng mặc định + cảnh báo.
              const mapped = resolvePresetForVoiceName(ch.voice, scriptCfg.ttsProvider);
              if (mapped) {
                return { provider: scriptCfg.ttsProvider, voiceId: mapped, label: ch.name };
              }
              addLog(`Cảnh báo: giọng nhân vật "${ch.voice}" chưa có ở Engine ${scriptCfg.ttsProvider}, dùng giọng mặc định của dự án cho ${ch.name}.`, 'warning');
              return { provider: scriptCfg.ttsProvider, voiceId: defaultVoiceId, label: ch.name };
            }
          }
          return { provider: scriptCfg.ttsProvider, voiceId: defaultVoiceId, label: scriptCfg.voiceName || 'Mặc định' };
        };

        // Tự chọn giọng theo ngôn ngữ thoại (Kokoro): điểm nối duy nhất — giọng cuối
        // cùng + mã language + preset Việt dự phòng đều đi qua đây. Ghi chú/cảnh báo
        // chỉ log một lần cho mỗi giọng (không spam theo từng lượt thoại).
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
          const lines = (item.dialogueLines || []).filter((l) => l.text.trim().length > 0);
          if (lines.length > 0) {
            let lineCursor = startSec;
            for (let li = 0; li < lines.length; li++) {
              const ln = lines[li];
              const spec = resolveSpeakerTts(ln.speakerId);
              const dlg = resolveDialogueVoice({
                language: scriptCfg.language,
                voiceName: scriptCfg.voiceName,
                voiceId: spec.voiceId,
                provider: spec.provider,
                sampleText: ln.text,
                defaultVoiceId: defaultVoiceId || DEFAULT_VOICE_ID
              });
              logDialogueVoiceOnce(dlg);
              setRenderProgress(`Đang tạo giọng Cảnh #${item.sceneIndex || '?'} (${spec.label})...`);
              const ttsRes = await api.ttsSynthesize({
                provider: dlg.provider,
                text: ln.text,
                voiceId: dlg.voiceId,
                language: dlg.languageCode,
                fallbackVoiceId: dlg.fallbackVoiceId || undefined,
                endpoint: dlg.provider === 'vieneu' ? ttsCfg.vieneuEndpoint : ttsCfg.citEndpoint,
                fileName: `voice-${jobId}-${++segCounter}`
              });
              if (ttsRes?.note) addLog(`[Giọng thoại] ${ttsRes.note}`, 'warning');
              if (!ttsRes?.ok || !ttsRes.fileName) {
                throw new Error(`Lỗi tạo giọng ở Cảnh #${item.sceneIndex || '?'} lượt #${li + 1} (${spec.label}): ${ttsRes?.error || 'Không tạo được âm thanh'}`);
              }
              lineCursor = await addVoiceLine(ttsRes.fileName, ln.text, lineCursor, startSec + effDur, `${item.label} · lượt thoại ${li + 1}`);
            }
          } else if (item.dialogue?.trim()) {
            setRenderProgress(`Đang tạo giọng Cảnh #${item.sceneIndex || '?'}...`);
            const dlg = resolveDialogueVoice({
              language: scriptCfg.language,
              voiceName: scriptCfg.voiceName,
              voiceId: defaultVoiceId,
              provider: scriptCfg.ttsProvider,
              sampleText: item.dialogue,
              defaultVoiceId: defaultVoiceId || DEFAULT_VOICE_ID
            });
            logDialogueVoiceOnce(dlg);
            const ttsRes = await api.ttsSynthesize({
              provider: dlg.provider,
              text: item.dialogue,
              voiceId: dlg.voiceId,
              language: dlg.languageCode,
              fallbackVoiceId: dlg.fallbackVoiceId || undefined,
              endpoint: dlg.provider === 'vieneu' ? ttsCfg.vieneuEndpoint : ttsCfg.citEndpoint,
              fileName: `voice-${jobId}-${++segCounter}`
            });
            if (ttsRes?.note) addLog(`[Giọng thoại] ${ttsRes.note}`, 'warning');
            if (!ttsRes?.ok || !ttsRes.fileName) {
              throw new Error(`Lỗi tạo giọng Cảnh #${item.sceneIndex || '?'}: ${ttsRes?.error || 'Không tạo được âm thanh'}`);
            }
            await addVoiceLine(ttsRes.fileName, item.dialogue, startSec, startSec + effDur, `${item.label} · giọng thoại`);
          }
        }
      } else {
        for (const entry of clipTimeline) {
          if (entry.item.dialogue?.trim()) {
            cues.push({
              startSec: entry.startSec,
              endSec: entry.startSec + entry.effDur,
              text: entry.item.dialogue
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
        voiceSegments: voiceSegments.length > 0 ? voiceSegments : undefined,
        trimSilence,
        bgmWorkName: bgm.fileName || undefined,
        bgmVolume: bgm.volume,
        logoWorkName: logoWorkName || undefined,
        logoPos,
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
      const exportRes = await api.ffmpeg.exportToFolder(finalWork, outputFolder, outName, {
        projectSubfolder: useProjectSubfolder ? (productTitle || activeProject.name) : undefined,
        caption: exportCaption.trim() || undefined,
        coverBase64: coverImageUrl || undefined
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
          Dự án: <strong>{activeProject.name}</strong> • Tỷ lệ: <strong>{scriptCfg.aspectRatio}</strong> • Clip: <strong>{orderedClips.length}</strong> • Giọng: <strong>{scriptCfg.ttsProvider}</strong> (<code>{scriptCfg.voiceId || 'mặc định'}</code>) • Thư mục: <code>{outputFolder}</code>
        </div>
        {missingScenes.length > 0 && <p role="status">Chưa có clip cho {missingScenes.map((scene) => 'cảnh ' + scene.index).join(', ')}.</p>}
        {!scopedSceneIds && (scopedScenes.some((scene) => scene.videoWorkName) || extras.length > 0) && (
          <fieldset style={{ marginTop: 10, border: '1px solid var(--border)', borderRadius: 6 }} disabled={rendering}>
            <legend>Clip ghép theo thứ tự cảnh</legend>
            {scopedScenes.filter((scene) => scene.videoWorkName).map((scene) => (
              <label className="row" key={scene.id}>
                <input type="checkbox" checked={!excludedSceneIds.includes(scene.id)} onChange={(e) => toggleScene(scene.id, e.target.checked)} />
                Cảnh {scene.index} · {scene.videoWorkName}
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
              <input type="file" accept="image/*" hidden onChange={(e) => handleUploadLogo(e.target.files?.[0])} />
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
              <input type="file" accept="audio/*" hidden onChange={(e) => handleUploadBgm(e.target.files?.[0])} />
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
              onChange={(e) => setBgm((p) => ({ ...p, volume: Number(e.target.value) }))}
            />
          </div>

          <div className="row" style={{ marginBottom: 10 }}>
            <span className={`badge ${ttsStatusMap[scriptCfg.ttsProvider]?.configured ? 'badge-green' : 'badge-amber'}`}>
              TTS ({scriptCfg.ttsProvider}): {ttsStatusMap[scriptCfg.ttsProvider]?.detail || 'Đang kiểm tra...'}
            </span>
            <button className="btn" disabled={testingTts} onClick={handleTestVoice}>
              <Volume2 size={14} /> {testingTts ? 'Đang tạo...' : 'Thử giọng'}
            </button>
            <button className="btn btn-yellow" onClick={() => setShowVoiceModal(true)}>
              Thư viện giọng
            </button>
          </div>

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
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const b64 = await fileToBase64(f);
                  const wn = `manual-voice-${Date.now()}.mp3`;
                  await api.ffmpeg.write(wn, b64);
                  setManualVoiceFile(wn);
                  addLog(`Đã nạp giọng thoại thủ công: ${f.name}`);
                }}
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
          <button className="btn" onClick={handleGenerateCaption}>Tạo Caption + Hashtag</button>
        </div>
        <textarea className="textarea" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Nhập caption và hashtag cho bản xuất..." />
      </div>
      <VoiceLibraryModal open={showVoiceModal} onClose={() => setShowVoiceModal(false)} />
    </div>
  );
}
