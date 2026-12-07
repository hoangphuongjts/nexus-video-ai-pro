import React, { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, Search, Square, Play, Eye, RotateCw, Sparkles, ChevronDown, ChevronRight } from 'lucide-react';
import { useApp, type QuickProduct, type QuickJob, type SceneItem, type ProjectData } from '../../core/AppContext';
import CharacterLibraryModal from '../../components/CharacterLibraryModal';
import ShopLoginButtons from '../../components/ShopLoginButtons';
import MuseJobActions from './MuseJobActions';
import { MuseJobClipReview } from './UnassignedClipTray';
import { getQuickMergeVariants } from './mergeClipSelection';
import { queueMuseScenes } from './museSceneJobs';
import { startStudioAutoRun, studioAutoStatus } from './studioAutoCreate';
import { SCRIPT_TEMPLATES, scriptTemplateInstruction } from './scriptTemplates';
import { hasSceneVideo, markUnacknowledgedQuickJobs, validateCreateScenesPayload } from '../../../shared/projectState';
import { generateQuickScriptScenes, parseQuickSceneCount, prepareQuickVideoScenes } from './quickScriptScenes';
import { loadShopProductImages } from './shopProductImages';
import { abortable } from '../../../shared/abortable';
import { isShopInterfaceImage, shopProductKey } from '../../../shared/shopScrape';
import { parseProductLine, pickProductTitle } from '../../../shared/quickProductLine';
import { parseBatchPrompts } from '../../../shared/promptBatch';
import { DEFAULT_VOICE_ID, DEFAULT_VOICE_NAME, isOfflinePresetName, resolvePresetForVoiceName } from '../../../shared/voiceNameMap';
import { KOKORO_VOICES, kokoroVoiceByVoiceName, kokoroVoiceLabel } from '../../../shared/kokoroVoices';

const QUICK_VISUAL_STYLES = ['Vlog thực tế', 'Điện ảnh', 'Review sản phẩm', 'Livestream bán hàng', 'Hoài cổ 90s', 'Hoạt hình 3D'];
const QUICK_MOODS = ['Tự nhiên, điềm đạm', 'Vui tươi, năng động', 'Chuyên gia, điềm tĩnh'];
const QUICK_HOOK_TYPES = ['Câu hỏi gây tò mò', 'Nêu vấn đề thực tế', 'So sánh bất ngờ', 'Review chân thực', 'Cảnh báo / lưu ý'];
const QUICK_LANGUAGES = [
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
const QUICK_REGIONS = ['Miền Bắc (Hà Nội)', 'Miền Nam (Sài Gòn)', 'Miền Tây'];
type ReadLink = Pick<ReturnType<typeof parseProductLine>, 'url' | 'title'>;
type BatchLink = ReadLink & { stage: 'pending' | 'page' | 'images' | 'complete' };
const QUICK_LINK_CONCURRENCY = 4;

function matchesProductLink(product: QuickProduct, url: string): boolean {
  const key = shopProductKey(url);
  return product.sourceUrl === url || product.url === url || Boolean(key && shopProductKey(product.url) === key);
}

type LinkReadProgress = { kind: 'batch'; projectId: string; stage: 'reading' | 'stopping'; links: BatchLink[] };
type RetryStage = 'page' | 'images';
const retryLinkKey = (url: string) => shopProductKey(url) || url;

function QuickLinkProgress({ stage, position }: { stage: BatchLink['stage'] | 'stopping'; position?: string }) {
  if (stage === 'complete') return null;
  if (stage === 'pending') return <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>Chờ đọc link</div>;
  const action = stage === 'stopping' ? 'Đang dừng đọc link' :
    stage === 'images' ? 'Đang tải ảnh từ link' :
    position ? 'Đang đọc link' : 'Đang đọc lại sản phẩm';
  const label = position ? `${action} ${position}` : action;
  return (
    <div className="quick-link-progress">
      <div role="status">{label}…</div>
      <div className="quick-link-progress-track" role="progressbar" aria-label={label}><span /></div>
    </div>
  );
}

const QUICK_VOICES_BY_REGION: Record<string, string[]> = {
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

export default function QuickModeTab({ onOpenStudio }: { onOpenStudio?: () => void }) {
  const {
    activeProject,
    completedVideos,
    setProduct,
    updateProjectById,
    characters,
    castCharacterIds,
    addCharacterToCast,
    removeCharacterFromCast,
    scriptCfg,
    setScriptCfg,
    museQueueWaitByJobId,
    navigateToStep,
    addLog,
    bgMode,
    setBgMode,
    bgImage,
    setBgImage,
    backgrounds,
    setBackgrounds,
    presets,
    setPresets
  } = useApp();
  const mergeCfg = activeProject.mergeCfg;
  const setMergeCfg = (updater: (prev: typeof activeProject.mergeCfg) => typeof activeProject.mergeCfg) =>
    updateProjectById(activeProject.id, (p) => ({ ...p, mergeCfg: updater(p.mergeCfg) }));
  const api = (window as any).api;

  const products = activeProject.quickProducts || [];
  // Hiện cả job quick cũ (không có variantIndex, id không bắt đầu bằng qjob-)
  // miễn là còn trỏ tới một sản phẩm trong dự án (P2-4) — trước đây filter
  // ẩn mất các job này khỏi danh sách.
  const jobs = (activeProject.quickJobs || []).filter((job) => job.variantIndex !== undefined || job.id.startsWith('qjob-') || products.some((p) => p.id === job.productId));
  const setProducts = (updater: (prev: QuickProduct[]) => QuickProduct[]) =>
    updateProjectById(activeProject.id, (p) => ({ ...p, quickProducts: updater(p.quickProducts || []) }));
  const setJobs = (updater: (prev: QuickJob[]) => QuickJob[]) =>
    updateProjectById(activeProject.id, (p) => ({ ...p, quickJobs: updater(p.quickJobs || []) }));

  useEffect(() => {
    if (!products.some(({ images, selectedImages }) => [...images, ...selectedImages].some(isShopInterfaceImage))) return;
    setProducts((items) => items.map((item) => ({
      ...item,
      images: item.images.filter((url) => !isShopInterfaceImage(url)),
      selectedImages: item.selectedImages.filter((url) => !isShopInterfaceImage(url))
    })));
  }, [activeProject.id, products]);

  const linksText = activeProject.product.quickLinks ?? '';
  const setLinksText = (quickLinks: string) =>
    setProduct((product) => ({ ...product, quickLinks }));
  const [draftingProjectId, setDraftingProjectId] = useState('');
  const draftController = useRef<AbortController>();
  const [draftProgress, setDraftProgress] = useState('');
  useEffect(() => () => draftController.current?.abort(new Error('Đã dừng lập kịch bản.')), []);
  const [sceneCountDraft, setSceneCountDraft] = useState<{ projectId: string; text: string }>();
  const sceneCountText = sceneCountDraft?.projectId === activeProject.id ? sceneCountDraft.text : String(scriptCfg.sceneCount);
  const requestedSceneCount = parseQuickSceneCount(sceneCountText);
  const [draftError, setDraftError] = useState<{ projectId: string; message: string; forVideo?: boolean }>();
  const [draftForVideo, setDraftForVideo] = useState(false);
  const manualScriptText = activeProject.quickScriptInput || '';
  const [museAccounts, setMuseAccounts] = useState<Array<{ id: string; name: string }>>([]);
  const draftPreviewRef = useRef<HTMLElement>(null);
  const latestQuickProjectId = useRef(activeProject.id);
  latestQuickProjectId.current = activeProject.id;
  const quickDraft = activeProject.quickScriptDraft;
  useEffect(() => {
    let live = true;
    const update = ({ accounts = [] }: { accounts?: Array<{ id: string; name: string; enabled?: boolean; isAgentAccount?: boolean }> } = {}) => {
      if (live) setMuseAccounts(accounts.filter((account) => account.enabled && !account.isAgentAccount));
    };
    void api.museAccounts?.getState?.().then(update).catch(() => {});
    const unsubscribe = api.museAccounts?.onChanged?.(update);
    return () => { live = false; unsubscribe?.(); };
  }, [api]);
  const autoRun = activeProject.studioAutoRun;
  const [linkRead, setLinkRead] = useState<LinkReadProgress>();
  const linkReadBusy = useRef(false);
  const ownedBatch = useRef(false);
  const reading = linkRead?.kind === 'batch';
  const [retryStages, setRetryStages] = useState<Record<string, RetryStage>>({});
  const retryKeys = useRef(new Set<string>());
  const retrySession = useRef<Promise<boolean>>();
  const closingRetrySession = useRef<Promise<void>>();
  const retrying = Object.keys(retryStages).length > 0;
  const visibleLinkRead = linkRead?.projectId === activeProject.id ? linkRead : undefined;
  const visibleBatch = visibleLinkRead?.kind === 'batch' ? visibleLinkRead : undefined;
  const renderBatchLinkProgress = (link: BatchLink, index: number) => visibleBatch && (
    <QuickLinkProgress
      stage={visibleBatch.stage === 'stopping' && link.stage !== 'pending' && link.stage !== 'complete' ? 'stopping' : link.stage}
      position={`${index + 1}/${visibleBatch.links.length}`}
    />
  );
  const renderProductReadProgress = (product: QuickProduct) => {
    const retryStage = retryStages[retryLinkKey(product.sourceUrl || product.url)];
    if (retryStage) return <QuickLinkProgress stage={retryStage} />;
    if (!visibleBatch) return null;
    const index = visibleBatch.links.findIndex((link) => link.stage !== 'complete' && matchesProductLink(product, link.url));
    return index === -1 ? null : renderBatchLinkProgress(visibleBatch.links[index], index);
  };
  const [noPriceMention, setNoPriceMention] = useState(true);
  const [variantsPerProd, setVariantsPerProd] = useState(1);
  const [showCharModal, setShowCharModal] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [showBatchPrompt, setShowBatchPrompt] = useState(false);
  const [batchPromptMode, setBatchPromptMode] = useState<'line' | 'block'>('line');
  const [batchPromptPlatform, setBatchPromptPlatform] = useState<'muse' | 'flow'>('muse');
  const [batchPromptText, setBatchPromptText] = useState('');
  const [confirmedSceneScope, setConfirmedSceneScope] = useState('');
  const [batchImageMode, setBatchImageMode] = useState<'shared' | 'pair'>('shared');
  const [batchImages, setBatchImages] = useState<{ name: string; url: string }[]>([]);
  const [batchInputBusy, setBatchInputBusy] = useState(false);
  const [batchInputError, setBatchInputError] = useState('');
  useEffect(() => {
    setBatchPromptText('');
    setBatchImages([]);
    setBatchImageMode('shared');
    setBatchInputError('');
    setBatchInputBusy(false);
  }, [activeProject.id]);
  // Lỗi đọc link hiện ngay trên tab (link nào, lỗi gì) — không chỉ nằm trong
  // Logs (P1-3): mỗi mục {url, title, error, kind} — kind 'error' (đỏ) hoặc
  // 'warning' (vàng, VD thiếu giá/ảnh nhưng vẫn tạo được sản phẩm).
  const [readErrors, setReadErrors] = useState<Array<{ url: string; title: string; error: string; kind: 'error' | 'warning' }>>([]);
  const failedReadUrls = [...new Map(readErrors
    .filter(({ kind, url }) => kind === 'error' && url)
    .map(({ url }) => [retryLinkKey(url), url])).values()];
  const retryFailedLink = (url: string) => {
    const original = linksText.split(/\r?\n/).find((line) => parseProductLine(line).url === url);
    return handleReadLinks(original || url, url);
  };
  // Sản phẩm đang chọn trong mục kiểm tra — nút "Mở trang sàn" mở đúng sản
  // phẩm này thay vì luôn mở sản phẩm đầu tiên (P2-1).
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [shopVisible, setShopVisible] = useState(false);
  const [shopToggling, setShopToggling] = useState(false);
  const [shopError, setShopError] = useState('');
  useEffect(() => {
    let receivedUpdate = false;
    let active = true;
    const unsubscribe = api.onShopVisibility?.(({ visible }: { visible: boolean }) => {
      receivedUpdate = true;
      setShopVisible(visible);
    });
    void api.shopStatus?.().then(({ visible }: { visible: boolean }) => {
      if (active && !receivedUpdate) setShopVisible(visible);
    }).catch(() => {});
    return () => { active = false; unsubscribe?.(); };
  }, [api]);

  const toggleShop = async () => {
    if (shopToggling) return;
    const selected = products.find((product) => product.id === selectedProductId);
    const lastUrl = [...products].reverse().find((product) => product.url)?.url;
    setShopToggling(true);
    setShopError('');
    try {
      const result = shopVisible ? await api.shopShow(false)
        : await api.shopShow(true, selected?.url || lastUrl);
      if (typeof result?.visible === 'boolean') setShopVisible(result.visible);
    } catch {
      setShopError('Không tải được trang sàn. Anh kiểm tra kết nối rồi thử lại.');
    } finally {
      setShopToggling(false);
    }
  };
  const submittingProjects = useRef(new Set<string>());
  const [submitting, setSubmitting] = useState(false);
  const [retryingJobIds, setRetryingJobIds] = useState<string[]>([]);
  const retryingMuseJobs = useRef(new Set<string>());
  // Cờ dừng do nút "Dừng đọc link" đặt — vòng lặp đọc kiểm tra sau mỗi link
  // (P0-2). Dùng ref để vòng lặp đang chạy đọc được giá trị mới nhất.
  const stopRequestedRef = useRef(false);

  // Dàn nhân vật Làm nhanh (không giới hạn số lượng): nhân vật đầu làm chính,
  // các nhân vật còn lại vẫn kèm vào prompt + payload để Muse giữ đúng mặt.
  // Trước đây dropdown chỉ chọn 1 nhân vật mà payload không hề mang theo
  // lockedCharacters — nay toàn bộ dàn đã chọn đều được gửi kèm.
  const cast = characters.filter((c) => castCharacterIds.includes(c.id));
  const castAnchor = cast.length > 0 && scriptCfg.cameraMode === 'Lộ mặt'
    ? ` Nhân vật: ${cast.map((c) => `${c.name} (${c.appearance}${c.faceLocked ? `, FACE-LOCK seed:${c.seed}` : ''})`).join(' + ')}.`
    : '';

  const applyShopPictureSet = (existing: QuickProduct | undefined, fetched: string[]) => {
    const uploads = existing?.uploadedImages ?? existing?.images.filter((image) => image.startsWith('data:image/')) ?? [];
    const images = Array.from(new Set([...uploads, ...fetched]));
    const kept = existing?.selectedImages.filter((image) => images.includes(image)) || [];
    return { images, uploadedImages: uploads, selectedImages: kept.length ? kept.slice(0, 5) : images.slice(0, 5) };
  };

  const removeBrokenPicture = (productId: string, url: string) => {
    setProducts((previous) => previous.map((item) => item.id !== productId || !item.images.includes(url) ? item : {
      ...item,
      images: item.images.filter((image) => image !== url),
      uploadedImages: item.uploadedImages?.filter((image) => image !== url),
      selectedImages: item.selectedImages.filter((image) => image !== url)
    }));
  };

  const runLinkRetry = async (url: string, work: (setStage: (stage: RetryStage) => void) => Promise<void>) => {
    const key = retryLinkKey(url);
    if (linkReadBusy.current || retryKeys.current.has(key)) return;
    retryKeys.current.add(key);
    const setStage = (stage: RetryStage) => setRetryStages((previous) => ({ ...previous, [key]: stage }));
    setStage('page');
    try {
      await closingRetrySession.current;
      stopRequestedRef.current = false;
      retrySession.current ??= Promise.resolve().then(async () => {
        const begin = await api.shopBeginRead?.();
        if (begin?.ok === false) throw new Error(begin.error || 'Chưa thể bắt đầu đọc lại link.');
        return true;
      });
      await retrySession.current;
      await work(setStage);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không đọc lại được link.';
      setReadErrors((previous) => [...previous.filter((item) => retryLinkKey(item.url) !== key),
        { url, title: '', error: message, kind: 'error' }]);
    } finally {
      retryKeys.current.delete(key);
      if (!retryKeys.current.size && retrySession.current) {
        const session = retrySession.current;
        retrySession.current = undefined;
        closingRetrySession.current = session.then(async () => { await api.shopEndRead?.(); })
          .catch(() => {});
        await closingRetrySession.current;
      }
      if (!retryKeys.current.has(key)) setRetryStages((previous) => {
        const next = { ...previous };
        delete next[key];
        return next;
      });
    }
  };

  const handleReadLinks = async (text = linksText, retryUrl?: string) => {
    if (linkReadBusy.current || (!retryUrl && Object.keys(retryStages).length)) return;
    // Mỗi dòng có thể chứa cả tên/giá/hoa hồng + link (dạng affiliate) — tách URL
    // ra khỏi dòng, giữ tên/giá làm dữ liệu dự phòng khi đọc link thất bại.
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return addLog('Hãy dán ít nhất 1 link Shopee / TikTok Shop hợp lệ.', 'warning');
    const entries = lines.map(parseProductLine);
    const seenLinks = new Set<string>();
    const withUrl = entries.filter(({ url }) => {
      if (!url) return false;
      const key = shopProductKey(url) || url;
      if (seenLinks.has(key)) return false;
      seenLinks.add(key);
      return true;
    });
    const withoutUrl = entries.filter((e) => !e.url);
    // Dòng không có link: thêm làm sản phẩm nhập tay với tên/giá đã tách từ dòng.
    for (const entry of withoutUrl) {
      if (!entry.title && !entry.price) {
        setReadErrors((prev) => [...prev, { url: '', title: '', error: 'Dòng không có link và không tách được tên/giá nên đã bỏ qua.', kind: 'error' }]);
        continue;
      }
      setProducts((prev) => [
        ...prev,
        {
          id: `qp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          url: '',
          title: entry.title || 'Sản phẩm',
          price: entry.price,
          description: '',
          images: [],
          selectedImages: [],
          note: '',
          commission: entry.commission
        }
      ]);
    }
    if (!withUrl.length) return;


    const setLinkStage = (index: number, stage: BatchLink['stage']) => setLinkRead((progress) => progress?.kind === 'batch' ? {
      ...progress,
      links: progress.links.map((link, position) => position === index ? { ...link, stage } : link)
    } : progress);
    const linkPositions = new Map(withUrl.map(({ url }, index) => [shopProductKey(url) || url, index]));
    const insertProduct = (items: QuickProduct[], product: QuickProduct, index: number) => {
      const before = items.findIndex(({ sourceUrl, url }) => {
        const position = (sourceUrl ? linkPositions.get(shopProductKey(sourceUrl) || sourceUrl) : undefined) ??
          linkPositions.get(shopProductKey(url) || url);
        return position !== undefined && position > index;
      });
      return before === -1 ? [...items, product] : [...items.slice(0, before), product, ...items.slice(before)];
    };

    const readLink = async (entry: typeof withUrl[number], index: number, retryStage?: (stage: RetryStage) => void) => {
      addLog(`[Làm nhanh] Đang đọc link: ${entry.url}`);
      let res: any;
      try {
        res = retryStage ? await api.shopRead(entry.url, true, true) : await api.shopRead(entry.url, withUrl.length > 1);
      } catch (err: any) {
        res = { ok: false, error: err?.message || 'Lỗi không xác định khi đọc link.' };
      }
      if (stopRequestedRef.current) return;
      // Kho link (Drive): ghi 1 dòng cho link vừa dán/đọc xong — dùng dữ
      // liệu thật đã đọc được, không thì tên/giá đã tách từ dòng dán.
      // Ghi local luôn, đồng bộ lên Sheet nếu đã nối; lỗi đồng bộ không
      // chặn luồng đọc link.
      const recordLink = (resolvedUrl: string, title: string, price: string, priceValue: number | null) => {
        void api.driveRecordLink?.({
          sourceUrl: entry.url,
          resolvedUrl,
          title,
          price,
          priceValue,
          commission: entry.commission,
          projectId: activeProject.id,
          projectName: activeProject.name
        }).catch(() => {});
      };
      if (res?.ok && res.product) {
        const p = res.product;
        if (p.images?.length) {
          if (retryStage) retryStage('images');
          else setLinkStage(index, 'images');
        }
        const photos = await loadShopProductImages(p.images || [], api.shopImage, () => stopRequestedRef.current);
        if (stopRequestedRef.current) return;
        if (!photos.length && p.images?.length) {
          setReadErrors((prev) => [...prev, { url: entry.url, title: p.title, error: 'Đã bỏ qua ảnh trống hoặc không tải được.', kind: 'warning' }]);
        }
        if (Array.isArray(p.warnings)) {
          for (const w of p.warnings) {
            setReadErrors((prev) => [...prev, { url: p.url || entry.url, title: p.title || entry.title, error: String(w), kind: 'warning' }]);
          }
        }
        setProducts((prev) => {
          const saved = prev.find((item) => matchesProductLink(item, entry.url) || matchesProductLink(item, p.url || entry.url));
          const next = {
            id: saved?.id || crypto.randomUUID(),
            url: p.url || entry.url,
            sourceUrl: entry.url,
            title: pickProductTitle(p.title, entry.title || saved?.title),
            price: p.price || entry.price || (saved?.priceValue === undefined ? saved?.price : '') || '',
            priceValue: p.priceValue,
            description: p.description || saved?.description || '',
            ...applyShopPictureSet(saved, photos),
            note: saved?.note || '',
            commission: entry.commission || saved?.commission
          };
          return saved ? prev.map((item) => item.id === saved.id ? next : item) : insertProduct(prev, next, index);
        });
        recordLink(p.url || entry.url, pickProductTitle(p.title, entry.title), p.price || entry.price, p.priceValue ?? null);
      } else {
        const errorKind = res?.errorKind;
        const errorMsg = res?.error || 'Không đọc được link.';
        setReadErrors((prev) => [...prev, { url: entry.url, title: entry.title, error: errorMsg, kind: 'error' }]);
        addLog(`[Làm nhanh] Lỗi đọc link ${entry.url}: ${errorMsg}`, 'error');
        // Trang lỗi (404) hoặc link không phải trang sản phẩm: KHÔNG tạo sản
        // phẩm (P1-6) — chỉ giữ lại tên/giá khi đọc thất bại vì trang chưa
        // render/captcha, để anh thêm ảnh tay rồi vẫn tạo video được.
        if (errorKind === 'error-page' || errorKind === 'not-product' || (!entry.title && !entry.price)) {
          recordLink(entry.url, entry.title || 'Sản phẩm', entry.price, null);
          return;
        }
        setProducts((prev) => prev.some((item) => matchesProductLink(item, entry.url)) ? prev : insertProduct(prev, {
          id: crypto.randomUUID(),
          url: entry.url,
          sourceUrl: entry.url,
          title: entry.title || 'Sản phẩm',
          price: entry.price,
          description: '',
          images: [],
          selectedImages: [],
          note: '',
          commission: entry.commission
        }, index));
        recordLink(entry.url, entry.title || 'Sản phẩm', entry.price, null);
      }
    };

    if (retryUrl) {
      await runLinkRetry(retryUrl, async (setStage) => {
        setReadErrors((errors) => errors.filter((error) => retryLinkKey(error.url) !== retryLinkKey(retryUrl)));
        await readLink(withUrl[0], 0, setStage);
      });
      return;
    }

    setReadErrors([]);
    stopRequestedRef.current = false;
    linkReadBusy.current = true;
    setLinkRead({ kind: 'batch', projectId: activeProject.id, stage: 'reading', links: withUrl.map((entry) => ({ ...entry, stage: 'pending' })) });
    let nextIndex = 0;
    const readWorker = async () => {
      while (!stopRequestedRef.current && nextIndex < withUrl.length) {
        const index = nextIndex++;
        const entry = withUrl[index];
        setLinkStage(index, 'page');
        try {
          await readLink(entry, index);
        } catch (error) {
          if (!stopRequestedRef.current) {
            const message = error instanceof Error ? error.message : 'Không xử lý được dữ liệu của link.';
            setReadErrors((prev) => [...prev, { url: entry.url, title: entry.title, error: message, kind: 'error' }]);
          }
        } finally {
          if (!stopRequestedRef.current) setLinkStage(index, 'complete');
        }
      }
    };

    try {
      const begin = await api.shopBeginRead?.();
      if (begin?.ok === false) throw new Error(begin.error || 'Chưa thể bắt đầu đọc link.');
      ownedBatch.current = true;
      await Promise.allSettled(Array.from({ length: Math.min(QUICK_LINK_CONCURRENCY, withUrl.length) }, readWorker));
      if (stopRequestedRef.current) addLog('[Làm nhanh] Đã dừng đọc link theo yêu cầu.', 'warning');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Chưa thể bắt đầu đọc link.';
      setReadErrors((prev) => [...prev, { url: '', title: '', error: message, kind: 'error' }]);
    } finally {
      if (ownedBatch.current) await api.shopEndRead?.().catch(() => {});
      ownedBatch.current = false;
      linkReadBusy.current = false;
      setLinkRead(undefined);
    }
  };

  const stopReadingLinks = () => {
    stopRequestedRef.current = true;
    setLinkRead((progress) => progress?.kind === 'batch' ? { ...progress, stage: 'stopping' } : progress);
    if (ownedBatch.current) void api.shopStop().catch(() => {});
  };

  const handleAddManual = () => {
    setProducts((prev) => [
      ...prev,
      {
        id: `qp-${Date.now()}`,
        url: '',
        title: '',
        price: '',
        description: '',
        images: [],
        selectedImages: [],
        note: ''
      }
    ]);
  };

  // Đọc lại 1 sản phẩm đã có link (như Vanzo): cập nhật tên/giá/mô tả/ảnh mới nhất,
  // giữ nguyên ghi chú của người dùng; ảnh đã chọn tay giữ lại nếu vẫn còn trong danh sách mới.
  const handleRereadProduct = async (prod: QuickProduct) => {
    if (!prod.url) return;
    await runLinkRetry(prod.sourceUrl || prod.url, async (setStage) => {
      setReadErrors((errors) => errors.filter((entry) => !matchesProductLink(prod, entry.url)));
      addLog(`[Làm nhanh] Đang đọc lại link: ${prod.url}`);
      const res = await api.shopRead(prod.sourceUrl || prod.url, true, true);
      if (res?.ok && res.product) {
        const p = res.product;
        if (p.images?.length) setStage('images');
        const pictures = await loadShopProductImages(p.images || [], api.shopImage);
        if (!pictures.length && p.images?.length) {
          setReadErrors((prev) => [...prev, { url: prod.url, title: prod.title, error: 'Đã bỏ qua ảnh trống hoặc không tải được.', kind: 'warning' }]);
        }
        if (Array.isArray(p.warnings)) {
          for (const w of p.warnings) {
            setReadErrors((prev) => [...prev, { url: p.url || prod.url, title: p.title || prod.title, error: String(w), kind: 'warning' }]);
          }
        }
        setProducts((prev) =>
          prev.map((x) =>
            x.id === prod.id
              ? {
                  ...x,
                  url: p.url || x.url,
                  title: pickProductTitle(p.title, x.title),
                  price: p.price || (x.priceValue === undefined ? x.price : ''),
                  priceValue: p.priceValue,
                  description: p.description || x.description,
                  ...applyShopPictureSet(x, pictures)
                }
              : x
          )
        );
        addLog(`[Làm nhanh] Đã đọc lại: ${p.title || prod.title}`);
      } else {
        setReadErrors((prev) => [...prev, { url: prod.url, title: prod.title, error: res?.error || 'Không đọc lại được link.', kind: 'error' }]);
        addLog(`[Làm nhanh] Lỗi đọc lại link ${prod.url}: ${res?.error}`, 'error');
      }
    });
  };

  const handleUploadBg = (file?: File) => {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => {
      setBgImage(String(r.result || ''));
      setBgMode('reference');
    };
    r.readAsDataURL(file);
  };

  const toggleImage = (prodId: string, img: string) => {
    setProducts((prev) =>
      prev.map((p) => {
        if (p.id !== prodId) return p;
        const exists = p.selectedImages.includes(img);
        if (exists) return { ...p, selectedImages: p.selectedImages.filter((x) => x !== img) };
        if (p.selectedImages.length >= 5) return p; // tối đa 5 ảnh gửi Muse
        return { ...p, selectedImages: [...p.selectedImages, img] };
      })
    );
  };

  // Xóa 1 sản phẩm đã dán: xóa cả sản phẩm và các việc đang chờ của nó
  // (tránh việc mồ côi chạy tiếp); ô dán link không bị ảnh hưởng.
  const removeProduct = (id: string) => {
    setProducts((p) => p.filter((x) => x.id !== id));
    setJobs((js) => js.filter((j) => !(j.productId === id && j.status === 'queued')));
    setSelectedProductId((cur) => (cur === id ? '' : cur));
  };

  const handleUploadProdImg = (prodId: string, files: FileList | null) => {
    if (!files) return;
    Array.from(files).forEach((f) => {
      const r = new FileReader();
      r.onload = () => {
        const url = String(r.result || '');
        setProducts((prev) =>
          prev.map((p) =>
            p.id === prodId
              ? {
                  ...p,
                  images: [...p.images, url],
                  uploadedImages: [...(p.uploadedImages ?? p.images.filter((image) => image.startsWith('data:image/'))), url],
                  selectedImages: p.selectedImages.length < 5 ? [...p.selectedImages, url] : p.selectedImages
                }
              : p
          )
        );
      };
      r.readAsDataURL(f);
    });
  };

  const validProducts = products.filter((p) => p.title.trim() && p.selectedImages.length > 0);
  const [videoSelection, setVideoSelection] = useState<Record<string, string[]>>({});
  const selectedVideoIds = videoSelection[activeProject.id] || [];
  const selectedVideoProducts = validProducts.filter((product) => selectedVideoIds.includes(product.id));
  const toggleVideoProduct = (id: string) => setVideoSelection((selection) => {
    const ids = selection[activeProject.id] || [];
    return { ...selection, [activeProject.id]: ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id] };
  });
  const canStartVideo = Boolean(requestedSceneCount && !reading && !retrying && !submitting && autoRun?.status !== 'running');

  const buildQueueEntry = (job: QuickJob, product: QuickProduct) => {
    if (job.promptBatch) {
      return {
        jobId: job.id,
        sceneId: job.sceneId,
        projectId: activeProject.id,
        productId: product.id,
        variantIndex: 1,
        title: job.title,
        slotId: product.id,
        aspectRatio: job.promptBatch.aspectRatio,
        preferredAccountId: job.promptBatch.preferredAccountId,
        prompt: `${job.prompt}\nTỷ lệ ${job.promptBatch.aspectRatio}. Tạo và gửi tệp video ngay.`,
        lockedProductImages: job.promptBatch.images
      };
    }
    const prodBg = product.backgroundId ? backgrounds.find((b) => b.id === product.backgroundId) : undefined;
    const resolvedBgRef = prodBg
      ? { image: prodBg.imageUrl, mediaId: prodBg.mediaId }
      : activeProject.bgMode === 'reference'
        ? { image: activeProject.bgImage, mediaId: activeProject.bgMediaId }
        : undefined;
    const bgDesc = prodBg
      ? `\nBối cảnh: ${prodBg.description || prodBg.name}`
      : activeProject.bgMode === 'reference'
        ? `\n${activeProject.bgDescription || activeProject.bgName}`
        : '';
    const voiceRule = scriptCfg.hasDialogue
      ? `Có lời thoại bằng ${scriptCfg.language}, vùng ${scriptCfg.region}, giọng ${scriptCfg.voiceName} (${scriptCfg.speechStyle}, nhịp ${scriptCfg.speed}).`
      : 'Không có lời thoại.';
    const priceRule = noPriceMention ? 'KHÔNG nhắc giá trong video.' : (product.price ? `Giá: ${product.price}.` : '');
    const richPrompt = [
      `Tạo 1 clip video ${scriptCfg.aspectRatio} (~10 giây) hoàn chỉnh cho sản phẩm: ${product.title}.`,
      `Mẫu kịch bản: ${scriptCfg.template}. Kiểu mở đầu (hook): ${scriptCfg.hookType || QUICK_HOOK_TYPES[0]}. Phong cách hình ảnh: ${scriptCfg.visualStyle}. Biểu cảm: ${scriptCfg.mood}.`,
      scriptTemplateInstruction(scriptCfg.template),
      product.description ? `Mô tả: ${product.description}` : '',
      priceRule,
      product.note ? `Lưu ý riêng: ${product.note}` : '',
      scriptCfg.generalIdea ? `Ý tưởng chung: ${scriptCfg.generalIdea}` : '',
      voiceRule,
      castAnchor ? `Nhân vật cố định:${castAnchor}` : '',
      bgDesc ? bgDesc.trim() : '',
      'QUY TẮC BẮT BUỘC: Giữ ĐÚNG sản phẩm và gương mặt/trang phục nhân vật theo ảnh tham chiếu đính kèm suốt video, không biến thành mẫu khác; cảnh kết gọn rõ. Tạo và gửi FILE VIDEO ngay (dùng công cụ tạo video), KHÔNG chỉ trả lời văn bản hay JSON.'
    ].filter(Boolean).join('\n');
    return {
    jobId: job.id,
    sceneId: job.sceneId,
    projectId: activeProject.id,
    productId: product.id,
    variantIndex: job.variantIndex || 1,
    title: product.title,
    slotId: `${product.id}-v${job.variantIndex || 1}`,
    aspectRatio: scriptCfg.aspectRatio,
    preferredAccountId: scriptCfg.preferredAccountId || 'auto',
    // Mẫu kịch bản + số cảnh đã nối vào payload (P1-5): trước đây 2 control
    // này chỉ ghi scriptCfg, không đi vào việc Muse. Prompt cũng ghi rõ để
    // lane nào chưa đọc 2 trường này vẫn làm đúng.
    template: scriptCfg.template,
    sceneCount: scriptCfg.sceneCount,
    visualStyle: scriptCfg.visualStyle,
    mood: scriptCfg.mood,
    language: scriptCfg.language,
    voiceName: scriptCfg.voiceName,
    ttsProvider: scriptCfg.ttsProvider,
    hookType: scriptCfg.hookType,
    speed: scriptCfg.speed,
    speechStyle: scriptCfg.speechStyle,
    // Giá chỉ nhắc khi tắt checkbox "Không nhắc giá" và giá đọc được (P2-2:
    // trước đây giá rỗng vẫn sinh ra "Giá: ." trong prompt).
    prompt: richPrompt,
    backgroundRef: resolvedBgRef,
    lockedCharacters: cast,
    lockedProductImages: product.selectedImages
    };
  };

  const submitJobs = async (entries: { job: QuickJob; product: QuickProduct }[], fresh: boolean, defer = false) => {
    const targetProjectId = activeProject.id;
    if (!entries.length || submittingProjects.current.has(targetProjectId)) return;
    submittingProjects.current.add(targetProjectId);
    setSubmitting(true);
    const submittedJobs = entries.map(({ job }) => !defer && job.heldForStart
      ? { ...job, heldForStart: false, stepText: 'Đang gửi vào hàng đợi Muse' }
      : job);
    const submittedIds = submittedJobs.map((job) => job.id);
    const submittedIdSet = new Set(submittedIds);
    try {
      if (fresh) {
        updateProjectById(targetProjectId, (project) => {
          const nextScenes = syncQuickScenes(project.scenes || [], entries);
          const activeSceneIds = new Set(nextScenes.map((scene) => scene.id));
          const replacedSceneIds = new Set(entries.map(({ job }) => job.sceneId).filter(Boolean));
          const replacedProductIds = new Set(entries.map(({ product }) => product.id));
          return {
            ...project,
            quickJobs: [
              ...submittedJobs,
              ...project.quickJobs.filter((job) => {
                if (submittedIdSet.has(job.id)) return false;
                if (job.sceneId && !activeSceneIds.has(job.sceneId)) return false;
                if (job.status !== 'running' && job.status !== 'queued') {
                  if (job.sceneId && replacedSceneIds.has(job.sceneId)) return false;
                  if (job.productId && replacedProductIds.has(job.productId)) return false;
                }
                return true;
              })
            ],
            scenes: nextScenes,
            ...migrateQuickMergeSettings(project, entries)
          };
        });
      }
      if (defer) {
        addLog(`[Làm nhanh] Đã lưu ${submittedJobs.length} tác vụ. Chọn “Chạy tiếp” để gửi sang Muse.`);
        return;
      }
      if (!fresh && entries.some(({ job }) => job.heldForStart)) {
        const jobsById = new Map(submittedJobs.map((job) => [job.id, job]));
        updateProjectById(targetProjectId, (project) => ({
          ...project,
          quickJobs: project.quickJobs.map((job) => jobsById.get(job.id) || job)
        }));
      }
      const receipt = await api.museEnqueueBatch(entries.map(({ job, product }) => buildQueueEntry(job, product)));
      if (!receipt?.ok || !Array.isArray(receipt.acknowledgedJobIds)) throw new Error('Không nhận được xác nhận từ hàng đợi Muse.');
      const acknowledgedIds = new Set<string>(receipt.acknowledgedJobIds);
      const confirmed = submittedIds.filter((id) => acknowledgedIds.has(id));
      if (confirmed.length < submittedIds.length) {
        updateProjectById(targetProjectId, (project) => ({
          ...project,
          quickJobs: markUnacknowledgedQuickJobs(project.quickJobs, submittedJobs, confirmed)
        }));
      }
      addLog(`[Làm nhanh] Muse xác nhận ${confirmed.length}/${submittedIds.length} việc (${receipt.queuedCount} mới xếp).`,
        confirmed.length < submittedIds.length ? 'warning' : 'info');
    } catch {
      updateProjectById(targetProjectId, (project) => ({
        ...project,
        quickJobs: markUnacknowledgedQuickJobs(project.quickJobs, submittedJobs, [])
      }));
      addLog('[Làm nhanh] Không nhận được xác nhận từ hàng đợi Muse. Kiểm tra các việc cần thử lại.', 'error');
    } finally {
      submittingProjects.current.delete(targetProjectId);
      setSubmitting(submittingProjects.current.size > 0);
    }
  };

  const handleStartBatch = async (targetProducts: QuickProduct[]) => {
    if (!canStartVideo || requestedSceneCount !== 1) return;
    if (!targetProducts.length) {
      return addLog('Sản phẩm chưa có tên hoặc chưa chọn ảnh sẽ bị bỏ qua.', 'warning');
    }
    const countVariants = Math.max(1, Math.min(3, variantsPerProd || 1));
    const existingScenes = activeProject.scenes || [];
    const entries = targetProducts.flatMap((product) => Array.from({ length: countVariants }, (_, index) => {
      const variantIndex = index + 1;
      const existingScene = existingScenes.find((scene) =>
        scene.quickProductId === product.id && (scene.quickVariantIndex || 1) === variantIndex
      ) || existingScenes.find((scene) =>
        !scene.quickProductId && (scene.quickVariantIndex || 1) === variantIndex &&
        jobs.some((job) => job.sceneId === scene.id && job.productId === product.id) &&
        !jobs.some((job) => job.sceneId === scene.id && job.productId && job.productId !== product.id)
      );
      const job: QuickJob = {
        id: crypto.randomUUID(),
        productId: product.id,
        sceneId: existingScene?.id || crypto.randomUUID(),
        variantIndex,
        title: countVariants > 1 ? `${product.title} (Biến thể ${variantIndex})` : product.title,
        status: 'queued',
        progress: 0,
        eta: 'Đang chờ tài khoản Muse',
        stepText: 'Đang gửi vào hàng đợi'
      };
      return { job, product };
    }));
    await submitJobs(entries, true);

  };

  const startQuickDraftVideo = (
    project: ProjectData, draft: NonNullable<ProjectData['quickScriptDraft']>, id: string, replaceExisting: boolean
  ): ProjectData => {
    const groupKey = (scene: SceneItem) => JSON.stringify([scene.quickProductId, scene.quickVariantIndex || 1]);
    const affected = new Set(draft.scenes.map(groupKey));
    const keep = project.scenes.filter((scene) => !affected.has(groupKey(scene)));
    if (!replaceExisting && keep.length !== project.scenes.length) return { ...project, quickScriptDraft: draft };
    return {
      ...project,
      quickScriptDraft: undefined,
      scenes: [...keep, ...draft.scenes].map((scene, index) => ({ ...scene, index: index + 1 })),
      studioView: 'scenes',
      studioStep: 'step2',
      studioAutoRun: {
        ...startStudioAutoRun(id, project.quickJobs), sceneIds: draft.scenes.map(({ id }) => id), autoApproveImages: true,
        exportSnapshot: { scriptCfg: project.scriptCfg, mergeCfg: project.mergeCfg, quickMergeContent: project.quickMergeContent }
      }
    };
  };

  const confirmSceneReplacement = (scenes: SceneItem[], confirmed = false) => {
    if (!scenes.length) return true;
    const scope = JSON.stringify([activeProject.id, scenes.map(({ id }) => id)]);
    if (!confirmed || scope !== confirmedSceneScope) {
      setConfirmedSceneScope(scope);
      return false;
    }
    setConfirmedSceneScope('');
    return true;
  };

  const handleDraftBatch = async (startVideo = false, batchProducts = validProducts, confirmed = false) => {
    if (!requestedSceneCount || draftController.current || !batchProducts.length || quickDraft || autoRun?.status === 'running') return;
    const variantCount = Math.min(3, Math.max(1, variantsPerProd || 1));
    const targetProductIds = new Set(batchProducts.map(({ id }) => id));
    const targetedScene = (scene: SceneItem) => scene.quickProductId &&
      targetProductIds.has(scene.quickProductId) && (scene.quickVariantIndex || 1) <= variantCount;
    const existingScenes = startVideo ? activeProject.scenes.filter(targetedScene) : [];
    if (!confirmSceneReplacement(existingScenes, confirmed)) return;
    const projectId = activeProject.id;
    const controller = new AbortController();
    draftController.current = controller;
    setDraftingProjectId(projectId);
    setDraftForVideo(startVideo);
    setDraftProgress('Đang chuẩn bị sản phẩm…');
    setDraftError(undefined);
    try {
      const sceneCount = requestedSceneCount;
      const scenes: SceneItem[] = [];
      let useLocalStoryboard = false;
      for (const product of batchProducts) {
        for (let variant = 1; variant <= variantCount; variant++) {
          const direction = [
            `Mẫu: ${scriptCfg.template}. Phong cách: ${scriptCfg.visualStyle}. Biểu cảm: ${scriptCfg.mood}.`,
            scriptTemplateInstruction(scriptCfg.template),
            `Mô tả sản phẩm: ${product.description}. Ghi chú: ${product.note}.`,
            'Chỉ nêu thông tin sản phẩm có trong tên, mô tả và ghi chú. Không tự thêm công dụng, chất liệu hoặc ưu đãi.',
            noPriceMention ? 'Không nhắc giá.' : (product.price ? `Giá đã đọc: ${product.price}.` : 'Không tự thêm giá.'),
            scriptCfg.hasDialogue ? `Viết lời thoại bằng ${scriptCfg.language}, vùng ${scriptCfg.region}, vừa với thời lượng từng cảnh.` : 'Không có lời thoại; dialogue để trống.',
            scriptCfg.generalIdea, castAnchor
          ];
          let part = 0;
          const options: Parameters<typeof generateQuickScriptScenes>[0] = {
            count: sceneCount,
            productTitle: `${product.title}, biến thể ${variant}`,
            direction,
            aspectRatio: scriptCfg.aspectRatio,
            hasDialogue: scriptCfg.hasDialogue,
            validCharacterIds: cast.map((character) => character.id),
            generate: async (prompt) => {
              if (useLocalStoryboard) return { ok: false };
              const requestId = crypto.randomUUID();
              const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]);
              part++;
              setDraftProgress(product.title + ' · Bản ' + variant + '/' + variantCount + ' · Lượt ' + part);
              try {
                return await abortable(() => api.ai.generateScript({
                  prompt, projectId, requestId, includeSkills: true, previewInStudio: true, quickDraft: true
                }), signal);
              } catch (error) {
                if (!signal.aborted) throw error;
                void api.ai.cancelTask(requestId).catch(() => {});
                if (controller.signal.aborted) throw controller.signal.reason;
                throw new Error('AI chưa phản hồi cho sản phẩm ' + product.title + '. Anh có thể bấm lập kịch bản lại.');
              }
            }
          };
          const generated = startVideo ? await prepareQuickVideoScenes(options, {
            template: scriptCfg.template,
            cameraMode: scriptCfg.cameraMode,
            visualStyle: scriptCfg.visualStyle,
            mood: scriptCfg.mood,
            hookType: scriptCfg.hookType,
            language: scriptCfg.language,
            idea: scriptCfg.generalIdea,
            description: product.description,
            note: product.note,
            price: noPriceMention ? undefined : product.price,
            variant
          }, controller.signal, (error) => {
            if (!useLocalStoryboard) {
              useLocalStoryboard = true;
              addLog('[Làm nhanh] Dùng mẫu cảnh có sẵn để tiếp tục tạo video. ' +
                (error instanceof Error ? error.message : 'AI lập kịch bản chưa sẵn sàng.'), 'warning');
            }
          }) : await generateQuickScriptScenes(options);
          scenes.push(...generated.map((scene) => ({
            ...scene, id: crypto.randomUUID(), quickProductId: product.id, quickProductTitle: product.title, quickVariantIndex: variant
          })));
        }
      }
      controller.signal.throwIfAborted();
      const draft = { scenes, sceneCount, aspectRatio: scriptCfg.aspectRatio, hasDialogue: scriptCfg.hasDialogue };
      const runId = startVideo ? crypto.randomUUID() : undefined;
      updateProjectById(projectId, (project) => {
        if (project.studioAutoRun?.status === 'running' || project.quickScriptDraft) return project;
        const inputsUnchanged = project.scriptCfg === scriptCfg && batchProducts.every((product) =>
          project.quickProducts.find(({ id }) => id === product.id) === product);
        const currentScenes = runId ? project.scenes.filter(targetedScene) : [];
        const scenesUnchanged = currentScenes.length === existingScenes.length &&
          currentScenes.every((scene, index) => scene === existingScenes[index]);
        return runId && inputsUnchanged && scenesUnchanged
          ? startQuickDraftVideo(project, draft, runId, existingScenes.length > 0)
          : { ...project, quickScriptDraft: draft };
      });
    } catch (error) {
      if (!controller.signal.aborted) setDraftError({ projectId, forVideo: startVideo, message: error instanceof Error ? error.message : 'Không chuẩn bị được cảnh.' });
    } finally {
      draftController.current = undefined;
      setDraftingProjectId('');
      setDraftProgress('');
    }
  };

  const handleApplyQuickDraft = (confirmed = false) => {
    if (!quickDraft || autoRun?.status === 'running') return;
    const draftProductIds = new Set(quickDraft.scenes.map((scene) => scene.quickProductId));
    if (!requestedSceneCount || (quickDraft.sceneCount !== undefined && quickDraft.sceneCount !== requestedSceneCount) ||
        quickDraft.aspectRatio !== scriptCfg.aspectRatio || quickDraft.hasDialogue !== scriptCfg.hasDialogue ||
        [...draftProductIds].some((id) => !products.some((product) => product.id === id && product.selectedImages.length))) {
      setDraftError({ projectId: activeProject.id, message: 'Số cảnh, tỷ lệ, lời thoại hoặc ảnh sản phẩm đã thay đổi. Hãy bỏ đề xuất và lập lại.' });
      return;
    }
    const affected = new Set(quickDraft.scenes.map((scene) => JSON.stringify([scene.quickProductId, scene.quickVariantIndex || 1])));
    const existingScenes = activeProject.scenes.filter((scene) => affected.has(JSON.stringify([scene.quickProductId, scene.quickVariantIndex || 1])));
    if (!confirmSceneReplacement(existingScenes, confirmed)) return;
    const replaces = existingScenes.length > 0;
    const id = crypto.randomUUID();
    updateProjectById(activeProject.id, (project) => {
      if (project.quickScriptDraft !== quickDraft || project.studioAutoRun?.status === 'running') return project;
      return startQuickDraftVideo(project, quickDraft, id, replaces);
    });
  };

  const canDraft = Boolean(requestedSceneCount && validProducts.length && !draftingProjectId && !quickDraft && autoRun?.status !== 'running');
  const quickScenes = activeProject.scenes.filter((scene) => scene.quickProductId);
  const imageTargets = quickScenes.filter((scene) => !scene.imageUrl && !scene.imageMediaId && !hasSceneVideo(scene));
  const videoTargets = quickScenes.filter((scene) => !hasSceneVideo(scene) && scene.imageApproved && (scene.imageUrl || scene.imageMediaId));
  const hasMergeClip = activeProject.scenes.some(hasSceneVideo) || activeProject.capturedClips.length > 0;
  const openDraftPreview = () => draftPreviewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const importQuickScript = () => {
    if (!canDraft || !requestedSceneCount || !manualScriptText.trim()) return;
    const product = validProducts.find(({ id }) => id === selectedProductId) || (validProducts.length === 1 ? validProducts[0] : undefined);
    const projectId = activeProject.id;
    try {
      if (!product) throw new Error('Chọn sản phẩm nhận kịch bản ở bảng bên phải.');
      const payload = JSON.parse(manualScriptText);
      if (!Array.isArray(payload?.scenes) || payload.scenes.length !== requestedSceneCount) {
        throw new Error('Kịch bản phải có đúng ' + requestedSceneCount + ' cảnh.');
      }
      const scenes: SceneItem[] = [];
      for (let start = 0; start < payload.scenes.length; start += 20) {
        const checked = validateCreateScenesPayload({ ...payload, scenes: payload.scenes.slice(start, start + 20) }, {
          expectedAspectRatio: scriptCfg.aspectRatio, hasDialogue: scriptCfg.hasDialogue,
          validCharacterIds: cast.map(({ id }) => id)
        });
        if (!checked.ok || !checked.normalizedScenes) throw new Error(checked.errors.join(' '));
        for (const scene of checked.normalizedScenes) {
          scenes.push({ ...scene, id: crypto.randomUUID(), index: scenes.length + 1,
            quickProductId: product.id, quickProductTitle: product.title, quickVariantIndex: 1 });
        }
      }
      setDraftError(undefined);
      updateProjectById(projectId, (project) => ({ ...project, quickScriptDraft: {
        scenes, sceneCount: requestedSceneCount, aspectRatio: scriptCfg.aspectRatio, hasDialogue: scriptCfg.hasDialogue
      } }));
    } catch (error) {
      setDraftError({ projectId, message: error instanceof SyntaxError ? 'Kịch bản không phải JSON hợp lệ.' :
        error instanceof Error ? error.message : 'Không đọc được kịch bản.' });
    }
  };

  const handleQuickAuto = () => {
    if (autoRun?.status === 'running') {
      updateProjectById(activeProject.id, (project) => ({
        ...project, studioAutoRun: { ...autoRun, status: 'paused', reason: 'Đã tạm dừng. Tác vụ đã gửi vẫn tiếp tục.' }
      }));
    } else if (quickDraft) {
      openDraftPreview();
    } else if (quickScenes.length) {
      updateProjectById(activeProject.id, (project) => ({
        ...project, studioAutoRun: {
          ...startStudioAutoRun(project.studioAutoRun?.status === 'paused' ? project.studioAutoRun.id : crypto.randomUUID(), project.quickJobs),
          autoApproveImages: autoRun?.autoApproveImages,
          exportSnapshot: project.studioAutoRun?.status === 'paused' && project.studioAutoRun.exportSnapshot
            ? project.studioAutoRun.exportSnapshot
            : { scriptCfg: project.scriptCfg, mergeCfg: project.mergeCfg, quickMergeContent: project.quickMergeContent },
          sceneIds: autoRun?.status === 'paused' && autoRun.sceneIds ? autoRun.sceneIds : quickScenes.map(({ id }) => id)
        }
      }));
    } else {
      void handleDraftBatch();
    }
  };

  const sendQuickScenes = async (kind: 'image' | 'video') => {
    const scenes = kind === 'image' ? imageTargets : videoTargets;
    if (!scenes.length || autoRun?.status === 'running') return;
    try {
      const { count } = await queueMuseScenes(api, activeProject, characters, scenes, kind, updateProjectById, undefined, backgrounds);
      updateProjectById(activeProject.id, (project) => ({
        ...project, studioView: 'scenes', studioStep: kind === 'image' ? 'step2' : 'step3'
      }));
      addLog(count ? 'Đã xếp hàng ' + count + ' tác vụ Muse.' : 'Các cảnh đang có tác vụ xử lý.');
      if (latestQuickProjectId.current === activeProject.id) onOpenStudio?.();
    } catch (error) {
      setDraftError({ projectId: activeProject.id, forVideo: true, message: error instanceof Error ? error.message : 'Không xếp được tác vụ Muse.' });
    }
  };

  const findJobProduct = (job: QuickJob): QuickProduct | undefined => job.promptBatch && job.productId
    ? {
      id: job.productId,
      url: '',
      title: job.title,
      price: '',
      description: job.prompt || '',
      images: job.promptBatch.images,
      selectedImages: job.promptBatch.images,
      note: ''
    }
    : products.find((item) => item.id === job.productId);

  const batchPrompts = parseBatchPrompts(batchPromptText, batchPromptMode);
  const orderedBatchImages = [...batchImages].sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }));
  const invalidBatchImages = batchImageMode === 'pair'
    ? batchImages.length !== batchPrompts.length
    : batchImages.length > 6;
  const canSubmitPromptBatch = batchPrompts.length > 0 && !submitting && !batchInputBusy
    && (batchPromptPlatform === 'flow' || !invalidBatchImages);

  const importBatchFile = async (file: File) => {
    const projectId = activeProject.id;
    setBatchInputBusy(true);
    setBatchInputError('');
    try {
      const bytes = await file.arrayBuffer();
      const text = new TextDecoder(bytes.byteLength >= 2 && new DataView(bytes).getUint16(0) === 0xfffe
        ? 'utf-16le' : bytes.byteLength >= 2 && new DataView(bytes).getUint16(0) === 0xfeff ? 'utf-16be' : 'utf-8',
      { fatal: true }).decode(bytes);
      if (latestQuickProjectId.current !== projectId) return;
      setBatchPromptText(text);
      if (/^[ \t]*===[ \t]*\r?$/m.test(text) || /\r?\n[ \t]*\r?\n/.test(text)) setBatchPromptMode('block');
    } catch {
      if (latestQuickProjectId.current === projectId) setBatchInputError('Không đọc được tệp TXT. Hãy lưu tệp dưới dạng UTF-8 hoặc UTF-16 có BOM.');
    } finally {
      if (latestQuickProjectId.current === projectId) setBatchInputBusy(false);
    }
  };

  const importBatchImages = async (files: File[]) => {
    const projectId = activeProject.id;
    setBatchInputError('');
    if (batchImageMode === 'shared' && files.length + batchImages.length > 6) {
      setBatchInputError('Chế độ dùng chung nhận tối đa 6 ảnh.');
      return;
    }
    setBatchInputBusy(true);
    try {
      const added: typeof batchImages = [];
      for (const file of files) {
        if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Hãy chọn ảnh PNG, JPG hoặc WebP.');
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
        const saved = await api.media.save(projectId, 'image', `${crypto.randomUUID()}-${file.name}`, data);
        if (!saved?.ok || !saved.mediaUrl) throw new Error(`Không lưu được ảnh ${file.name}.`);
        added.push({ name: file.name, url: saved.mediaUrl });
      }
      if (latestQuickProjectId.current === projectId) setBatchImages((previous) => [...previous, ...added]);
    } catch (error) {
      if (latestQuickProjectId.current === projectId) setBatchInputError(error instanceof Error ? error.message : 'Không nhập được ảnh.');
    } finally {
      if (latestQuickProjectId.current === projectId) setBatchInputBusy(false);
    }
  };

  const startPromptBatch = async (defer: boolean) => {
    if (!canSubmitPromptBatch) return;
    if (batchPromptPlatform === 'flow') {
      await api?.flowEnsure?.();
      await api?.flowShow?.(true);
      addLog(`Đã mở Google Flow cho ${batchPrompts.length} prompt. Gửi prompt trực tiếp trên cửa sổ Flow.`);
      return;
    }
    const projectId = activeProject.id;
    const entries = batchPrompts.flatMap((prompt, index) => {
      const job: QuickJob = {
        id: crypto.randomUUID(),
        productId: `prompt-batch-${crypto.randomUUID()}`,
        sceneId: crypto.randomUUID(),
        variantIndex: 1,
        title: `Prompt ${index + 1} · ${prompt.slice(0, 40)}`,
        prompt,
        promptBatch: {
          images: (batchImageMode === 'pair' ? orderedBatchImages.slice(index, index + 1) : batchImages).map(({ url }) => url),
          aspectRatio: scriptCfg.aspectRatio,
          preferredAccountId: scriptCfg.preferredAccountId || 'auto'
        },
        heldForStart: defer,
        status: 'queued',
        progress: 0,
        eta: defer ? '' : 'Đang chờ tài khoản Muse',
        stepText: defer ? 'Chờ chạy' : 'Đang gửi vào hàng đợi'
      };
      const product = findJobProduct(job);
      return product ? [{ job, product }] : [];
    });
    await submitJobs(entries, true, defer);
    if (latestQuickProjectId.current !== projectId) return;
    setBatchPromptText('');
    setBatchImages([]);
  };

  const handleRetryJob = async (job: QuickJob) => {
    if (retryingMuseJobs.current.has(job.id)) return;
    retryingMuseJobs.current.add(job.id);
    setRetryingJobIds((prev) => [...prev, job.id]);
    const targetProjectId = activeProject.id;
    let retriedJob: QuickJob | undefined;
    try {
      const scene = activeProject.scenes.find((item) => item.id === job.sceneId);
      if (job.awaitingReconcile && job.status === 'running') {
        if (!job.runId) throw new Error('Thiếu mã lượt chạy để thử lại tác vụ đang đối soát.');
        const result = await api.museCancelJob(job.id, job.runId);
        if (!result?.ok) throw new Error(result?.error || 'Không giải phóng được lượt Muse đang đối soát.');
      }
      if (scene && job.kind && scene.quickProductId && !job.prompt?.startsWith('Review sản phẩm:') && !job.prompt?.startsWith('Tạo video ')) {
        try {
          const projectForRetry = {
            ...activeProject,
            quickJobs: activeProject.quickJobs.filter((item) => item.id !== job.id)
          };
          const { count } = await queueMuseScenes(api, projectForRetry, characters, [scene], job.kind, updateProjectById, undefined, backgrounds);
          if (count) {
            updateProjectById(activeProject.id, (project) => ({
              ...project,
              quickJobs: project.quickJobs.filter((item) => item.id !== job.id)
            }));
          }
        }
        catch (error) { addLog(error instanceof Error ? error.message : 'Không thử lại được tác vụ cảnh.', 'error'); }
        return;
      }
      const product = findJobProduct(job);
      if (!product) {
        addLog('Không tìm thấy sản phẩm nguồn để thử lại.', 'warning');
        return;
      }
      const queuedJob: QuickJob = {
        ...job,
        runId: undefined,
        awaitingReconcile: undefined,
        laneId: undefined,
        status: 'queued',
        progress: 0,
        error: undefined,
        eta: 'Đang chờ tài khoản Muse',
        stepText: 'Đang gửi lại'
      };
      retriedJob = queuedJob;
      updateProjectById(targetProjectId, (project) => ({
        ...project,
        quickJobs: [queuedJob, ...project.quickJobs.filter((item) => item.id !== queuedJob.id)],
        scenes: syncQuickScenes(project.scenes || [], [{ job: queuedJob, product }]),
        ...migrateQuickMergeSettings(project, [{ job: queuedJob, product }])
      }));
      const receipt = await api.museEnqueueBatch([buildQueueEntry(queuedJob, product)]);
      if (!receipt?.ok || !receipt.acknowledgedJobIds?.includes(queuedJob.id)) {
        throw new Error('Không nhận được xác nhận từ hàng đợi Muse.');
      }
    } catch (error) {
      const unacknowledgedJob = retriedJob;
      if (unacknowledgedJob) {
        updateProjectById(targetProjectId, (project) => ({
          ...project,
          quickJobs: markUnacknowledgedQuickJobs(project.quickJobs, [unacknowledgedJob], [])
        }));
      }
      addLog(error instanceof Error ? error.message : '[Làm nhanh] Không gửi được yêu cầu thử lại.', 'error');
    } finally {
      retryingMuseJobs.current.delete(job.id);
      setRetryingJobIds((prev) => prev.filter((id) => id !== job.id));
    }
  };

  const handleResumeQueued = async () => {
    const queued = jobs.filter((job) => job.status === 'queued' && !activeProject.scenes.some((scene) => scene.id === job.sceneId && scene.quickProductId && job.kind));
    const entries = queued.flatMap((job) => {
      const product = findJobProduct(job);
      return product ? [{ job, product }] : [];
    });
    if (entries.length < queued.length) addLog('[Làm nhanh] Bỏ qua việc có sản phẩm nguồn đã bị xóa.', 'warning');
    await submitJobs(entries, false);
  };

  function migrateQuickMergeSettings(project: typeof activeProject, entries: { job: QuickJob; product: QuickProduct }[]) {
    const quickMergeContent = { ...project.quickMergeContent };
    let quickMergeVariantKey = project.quickMergeVariantKey;
    for (const { job, product } of entries) {
      const oldScene = project.scenes.find((scene) => scene.id === job.sceneId && !scene.quickProductId);
      if (!oldScene?.quickProductTitle || project.quickProducts.filter((item) => item.title.trim() === oldScene.quickProductTitle.trim()).length !== 1) continue;
      const variant = job.variantIndex || 1;
      const oldKey = JSON.stringify([oldScene.quickProductTitle.trim(), variant]);
      const newKey = JSON.stringify(['product', product.id, variant]);
      if (quickMergeContent[oldKey] && !quickMergeContent[newKey]) quickMergeContent[newKey] = quickMergeContent[oldKey];
      if (quickMergeVariantKey === oldKey) quickMergeVariantKey = newKey;
    }
    return { quickMergeContent, quickMergeVariantKey };
  }

  function syncQuickScenes(currentScenes: SceneItem[], entries: { job: QuickJob; product: QuickProduct }[]): SceneItem[] {
    const next = [...currentScenes];
    for (const { job, product } of entries) {
      if (!job.sceneId) continue;
      const idx = next.findIndex((scene) => scene.id === job.sceneId);
      const variantIndex = job.variantIndex || 1;
      const basePrompt = `Làm nhanh: ${job.title}. ${scriptCfg.visualStyle}, ${scriptCfg.aspectRatio}. ${product.description ? product.description.slice(0, 200) : ''}`;
      if (idx >= 0) {
        next[idx] = {
          ...next[idx],
          quickProductId: product.id,
          quickProductTitle: product.title,
          quickVariantIndex: variantIndex,
          hasProduct: !job.promptBatch,
          imageApproved: true
        };
      } else {
        next.push({
          id: job.sceneId,
          index: next.length + 1,
          quickProductId: product.id,
          quickProductTitle: product.title,
          quickVariantIndex: variantIndex,
          visualPrompt: job.promptBatch ? job.prompt || '' : basePrompt,
          dialogue: !job.promptBatch && scriptCfg.hasDialogue ? `Hôm nay mình giới thiệu ${product.title}.` : '',
          hasProduct: !job.promptBatch,
          muteOnMerge: false,
          imageApproved: true,
          status: 'pending'
        });
      }
    }
    return next.map((scene, index) => ({ ...scene, index: index + 1 }));
  }

  const handleQuickVoiceChange = (voiceName: string) => {
    const kokoro = kokoroVoiceByVoiceName(voiceName);
    if (kokoro) {
      setScriptCfg((s) => ({ ...s, voiceName, voiceId: kokoro.code, ttsProvider: 'cit' }));
      return;
    }
    setScriptCfg((s) => {
      const preset = resolvePresetForVoiceName(voiceName, s.ttsProvider);
      return {
        ...s,
        voiceName,
        voiceId: s.ttsProvider === 'cit' || s.ttsProvider === 'vieneu' ? (preset || DEFAULT_VOICE_ID) : ''
      };
    });
  };

  const handleQuickProviderChange = (ttsProvider: typeof scriptCfg.ttsProvider) => {
    setScriptCfg((s) => {
      if (kokoroVoiceByVoiceName(s.voiceName) && ttsProvider !== 'cit') {
        return {
          ...s,
          ttsProvider,
          voiceName: DEFAULT_VOICE_NAME,
          voiceId: ttsProvider === 'vieneu' ? DEFAULT_VOICE_ID : ''
        };
      }
      const preset = resolvePresetForVoiceName(s.voiceName, ttsProvider);
      if (preset) return { ...s, ttsProvider, voiceId: preset };
      if (isOfflinePresetName(s.voiceId)) return { ...s, ttsProvider, voiceId: '' };
      return { ...s, ttsProvider };
    });
  };

  const runSceneIds = autoRun?.sceneIds && new Set(autoRun.sceneIds);
  const videoGroups = getQuickMergeVariants(runSceneIds ? quickScenes.filter(({ id }) => runSceneIds.has(id)) : quickScenes);
  const sceneById = new Map(quickScenes.map((scene) => [scene.id, scene]));
  const jobByScene = new Map(jobs.filter(({ sceneId }) => sceneId).map((job) => [job.sceneId, job]));
  const draftVideos = quickDraft?.scenes || [];
  const draftProductCount = new Set(draftVideos.map(({ quickProductId }) => quickProductId)).size;
  const draftVideoCount = new Set(draftVideos.map(({ quickProductId, quickVariantIndex }) =>
    JSON.stringify([quickProductId, quickVariantIndex]))).size;
  const videoProducts = selectedVideoProducts.length ? selectedVideoProducts : validProducts;
  const runVariantCount = Math.min(3, Math.max(1, variantsPerProd || 1));
  const selectedRunScenes = activeProject.scenes.filter((scene) => videoProducts.some(({ id }) => id === scene.quickProductId)
    && (scene.quickVariantIndex || 1) <= runVariantCount);
  const canReuseVideoScenes = !quickDraft && selectedRunScenes.length > 0
    && selectedRunScenes.every((scene) => !hasSceneVideo(scene) && !scene.imageUrl && !scene.imageMediaId && !scene.pendingImage)
    && !activeProject.quickJobs.some((job) => (job.status === 'queued' || job.status === 'running')
      && selectedRunScenes.some(({ id }) => id === job.sceneId))
    && videoProducts.every(({ id }) => Array.from({ length: runVariantCount }, (_, index) => index + 1).every((variant) =>
      selectedRunScenes.filter((scene) => scene.quickProductId === id && (scene.quickVariantIndex || 1) === variant).length === requestedSceneCount
    ));
  const runExistingVideoScenes = () => {
    if (!canReuseVideoScenes || !canStartVideo) return;
    const ids = new Set(selectedRunScenes.map(({ id }) => id));
    const characterIds = scriptCfg.cameraMode === 'POV' ? [] : cast.map(({ id }) => id);
    const runId = crypto.randomUUID();
    setConfirmedSceneScope('');
    updateProjectById(activeProject.id, (project) => ({
      ...project,
      scenes: project.scenes.map((scene) => ids.has(scene.id) ? { ...scene, characterIds } : scene),
      studioAutoRun: {
        ...startStudioAutoRun(runId, project.quickJobs),
        sceneIds: [...ids],
        autoApproveImages: true,
        exportSnapshot: { scriptCfg: project.scriptCfg, mergeCfg: project.mergeCfg, quickMergeContent: project.quickMergeContent }
      }
    }));
  };
  const videoCount = quickDraft ? draftVideoCount : videoProducts.length * variantsPerProd;
  const savedRunVideos = completedVideos.filter((video) =>
    autoRun && video.projectId === activeProject.id && video.studioRunId === autoRun.id);
  const canQuickMerge = (activeProject.capturedClips || []).length > 0 || jobs.some((job) => job.status === 'done');

  const handleOpenQuickMerge = () => {
    updateProjectById(activeProject.id, (project) => ({
      ...project,
      studioView: 'merge',
      studioStep: 'step4'
    }));
    onOpenStudio?.();
  };


  return (
    <>
      {onOpenStudio && (
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <strong>Làm nhanh</strong>
          <div className="row" style={{ gap: 6 }}>
            {canQuickMerge && (
              <button className="btn btn-ruby" onClick={handleOpenQuickMerge}>
                Ghép & Xuất MP4
              </button>
            )}
            <button className="btn" onClick={onOpenStudio}>Mở Studio chỉnh cảnh</button>
          </div>
        </div>
      )}
      <div className="quick-production-layout">
      {/* Cột trái Làm nhanh */}
      <aside className="quick-production-sidebar card">
        <div className="quick-production-settings">
        <details style={{ marginBottom: 12 }}>
        <summary>Trang sàn</summary>
        <ShopLoginButtons disabled={reading || retrying} />
        <div className="row">
          <button
            className="btn"
            style={{ flex: 1, fontSize: 11.5 }}
            title="Hiện cửa sổ trang sàn theo sản phẩm đang chọn hoặc ẩn cửa sổ đang mở"
            disabled={shopToggling}
            onClick={() => void toggleShop()}
          >
            {shopVisible ? 'Ẩn trang sàn' : 'Mở trang sàn'}
          </button>
          {shopError && <div role="alert" style={{ width: '100%', fontSize: 11.5 }}>{shopError}</div>}
        </div>
        </details>

        <label className="label">KIỂU QUAY</label>
        <div className="seg-group" style={{ marginBottom: 8 }}>
          <button className={`seg-btn ${scriptCfg.cameraMode === 'Lộ mặt' ? 'active' : ''}`} onClick={() => setScriptCfg((s) => ({ ...s, cameraMode: 'Lộ mặt' }))}>Có người review</button>
          <button className={`seg-btn ${scriptCfg.cameraMode === 'POV' ? 'active' : ''}`} onClick={() => setScriptCfg((s) => ({ ...s, cameraMode: 'POV' }))}>POV (chỉ tay)</button>
        </div>

        {scriptCfg.cameraMode !== 'POV' && (
          <div style={{ marginBottom: 12 }}>
            <label className="label" htmlFor="quick-cast-picker">NHÂN VẬT</label>
            <div className="row" style={{ gap: 6 }}>
              <select id="quick-cast-picker" className="select" style={{ flex: 1 }} value=""
                onChange={(event) => { if (event.target.value) addCharacterToCast(event.target.value); }}>
                <option value="">{castCharacterIds.length ? '+ Thêm nhân vật' : 'AI tự chọn'}</option>
                {characters.filter(({ id }) => !castCharacterIds.includes(id)).map(({ id, name }) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
              <button className="btn" type="button" onClick={() => setShowCharModal(true)}>Thư viện</button>
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              {cast.map(({ id, name, faceImages }) => (
                <button key={id} className="btn" type="button" onClick={() => removeCharacterFromCast(id)}
                  aria-label={`Gỡ ${name} khỏi dàn`} title={`${faceImages?.length || 0} ảnh tham chiếu`}>
                  {name} · {faceImages?.length || 0} ảnh <span aria-hidden="true">×</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: '#facc15', marginBottom: 6 }}>BỐI CẢNH</div>
          <div className="row" style={{ marginBottom: 6 }}>
            <button className={`btn ${bgMode === 'ai' ? 'btn-primary' : ''}`} style={{ flex: 1, fontSize: 11.5 }} onClick={() => setBgMode('ai')}>
              Bối cảnh: AI tự chọn
            </button>
            <label className={`btn ${bgMode === 'reference' ? 'btn-success' : ''}`} style={{ flex: 1, fontSize: 11.5, cursor: 'pointer', justifyContent: 'center' }}>
              + Bối cảnh (Chọn ảnh)
              <input type="file" accept="image/*" hidden onChange={(e) => handleUploadBg(e.target.files?.[0])} />
            </label>
          </div>
          {bgMode === 'reference' && bgImage ? (
            <img src={bgImage} alt="Bối cảnh tham chiếu" style={{ width: '100%', maxHeight: 110, objectFit: 'cover', borderRadius: 8, marginBottom: 6 }} />
          ) : null}
          <details>
            <summary>Thư viện bối cảnh ({backgrounds.length})</summary>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <label className="btn" style={{ fontSize: 11, padding: '3px 8px', cursor: 'pointer' }}>
                + Tải ảnh
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = async () => {
                      const dataUrl = String(reader.result || '');
                      let mediaId = '';
                      let imageUrl = dataUrl;
                      try {
                        const saved = await api?.media?.save?.('shared-backgrounds', 'image', file.name, dataUrl);
                        if (saved?.ok) {
                          mediaId = saved.mediaId || '';
                          imageUrl = saved.mediaUrl || dataUrl;
                        }
                      } catch {}
                      const newBg = {
                        id: `bg-${Date.now()}`,
                        name: file.name.replace(/\.[^.]+$/, '') || 'Bối cảnh mới',
                        description: file.name.replace(/\.[^.]+$/, '') || 'Bối cảnh tham chiếu',
                        imageUrl,
                        mediaId
                      };
                      setBackgrounds([newBg, ...backgrounds]);
                      addLog(`Đã thêm bối cảnh "${newBg.name}" vào danh sách.`);
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            </div>
            <select
              className="select"
              style={{ fontSize: 11.5, marginBottom: 6 }}
              value=""
              onChange={(e) => {
                const chosen = backgrounds.find((b) => b.id === e.target.value);
                if (!chosen) return;
                setBgMode('reference');
                setBgImage(chosen.imageUrl || '');
                updateProjectById(activeProject.id, (p) => ({
                  ...p,
                  bgMode: 'reference',
                  bgImage: chosen.imageUrl || '',
                  bgMediaId: chosen.mediaId || '',
                  bgName: chosen.name,
                  bgDescription: chosen.description || chosen.name
                }));
              }}
            >
              <option value="">+ Thêm từ thư viện bối cảnh ({backgrounds.length})</option>
              {backgrounds.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </details>
        </div>

        <label className="label">MẪU KỊCH BẢN</label>
        <select className="select" style={{ marginBottom: 8 }} value={scriptCfg.template} onChange={(e) => setScriptCfg((s) => ({ ...s, template: e.target.value }))}>
          {!SCRIPT_TEMPLATES.some((template) => template === scriptCfg.template) && <option value={scriptCfg.template}>{scriptCfg.template}</option>}
          {SCRIPT_TEMPLATES.map((template) => <option key={template} value={template}>{template}</option>)}
        </select>

        <div className="grid-2" style={{ marginBottom: 8 }}>
          <div>
            <label className="label" htmlFor="quick-scene-count">SỐ CẢNH / VIDEO</label>
            <input id="quick-scene-count" className="input" inputMode="numeric" value={sceneCountText}
              aria-invalid={requestedSceneCount === undefined} aria-describedby="quick-scene-count-help"
              onChange={(event) => {
                const text = event.target.value;
                const count = parseQuickSceneCount(text);
                if (count === undefined) setSceneCountDraft({ projectId: activeProject.id, text });
                else {
                  setSceneCountDraft(undefined);
                  setScriptCfg((config) => ({ ...config, sceneCount: count }));
                }
              }} />
            <small id="quick-scene-count-help" className="muted">
              {requestedSceneCount ? `~${(requestedSceneCount * 10).toLocaleString('vi-VN')} giây khi lập kịch bản nhiều cảnh` : 'Nhập số nguyên từ 1 trở lên.'}
            </small>
            <label className="label" htmlFor="quick-target-duration">Thời lượng dự kiến</label>
            <select id="quick-target-duration" className="select"
              value={requestedSceneCount === 2 || requestedSceneCount === 3 || requestedSceneCount === 6 ? requestedSceneCount : 0}
              onChange={(event) => {
                setSceneCountDraft(undefined);
                const sceneCount = Number(event.target.value);
                setScriptCfg((config) => ({ ...config, sceneCount }));
              }}>
              <option disabled value={0}>Theo số cảnh tự nhập</option>
              <option value={2}>Khoảng 20 giây</option>
              <option value={3}>Khoảng 30 giây</option>
              <option value={6}>Khoảng 60 giây</option>
            </select>
          </div>
          <div>
            <label className="label">TỶ LỆ</label>
            <select className="select" value={scriptCfg.aspectRatio} onChange={(e) => setScriptCfg((s) => ({ ...s, aspectRatio: e.target.value as any }))}>
              <option value="9:16">9:16</option>
              <option value="16:9">16:9 YouTube</option>
              <option value="1:1">1:1 Vuông</option>
              <option value="4:3">4:3 Ngang</option>
              <option value="3:4">3:4 Dọc</option>
            </select>
          </div>
        </div>

        <label className="label">SỐ PHIÊN BẢN MỖI SẢN PHẨM</label>
        <select className="select" style={{ marginBottom: 8 }} value={variantsPerProd} onChange={(e) => setVariantsPerProd(Number(e.target.value))}>
          <option value={1}>1 video</option>
          <option value={2}>2 video</option>
          <option value={3}>3 video</option>
        </select>

        <div className="grid-2" style={{ marginBottom: 8 }}>
          <div>
            <label className="label">PHONG CÁCH</label>
            <select className="select" value={scriptCfg.visualStyle} onChange={(e) => setScriptCfg((s) => ({ ...s, visualStyle: e.target.value }))}>
              {QUICK_VISUAL_STYLES.map((style) => (
                <option key={style} value={style}>{style}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">BIỂU CẢM</label>
            <select className="select" value={scriptCfg.mood} onChange={(e) => setScriptCfg((s) => ({ ...s, mood: e.target.value }))}>
              {QUICK_MOODS.map((mood) => (
                <option key={mood} value={mood}>{mood}</option>
              ))}
            </select>
          </div>
        </div>

        <label className="label" htmlFor="quick-video-idea">Ý TƯỞNG VIDEO</label>
        <textarea id="quick-video-idea" className="textarea" style={{ minHeight: 70, marginBottom: 8 }}
          value={scriptCfg.generalIdea} onChange={(event) => {
            const generalIdea = event.target.value;
            setScriptCfg((config) => ({ ...config, generalIdea }));
          }} placeholder="Nhập ý tưởng chung cho các sản phẩm trong lô…" />
        <button className="btn btn-ruby" type="button" disabled={!canDraft}
          style={{ width: '100%', marginBottom: 8 }} onClick={() => void handleDraftBatch()}>
          <Sparkles size={14} /> {draftingProjectId === activeProject.id ? 'Đang lập kịch bản…' : 'Lập kịch bản'}
        </button>
        {draftingProjectId === activeProject.id && !draftForVideo && (
          <div className="row" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
            <span role="status">{draftProgress}</span>
            <button className="btn" type="button"
              onClick={() => draftController.current?.abort(new Error('Đã dừng lập kịch bản.'))}>Dừng lập kịch bản</button>
          </div>
        )}
        {draftError?.projectId === activeProject.id && !draftError.forVideo && <p role="alert">{draftError.message}</p>}
        <details style={{ marginBottom: 12 }}>
          <summary>Nhập kịch bản thủ công</summary>
        <label className="label" htmlFor="quick-script-json">Nội dung kịch bản</label>
        <textarea id="quick-script-json" className="textarea" style={{ minHeight: 76, marginBottom: 6 }}
          value={manualScriptText} onChange={(event) => {
            const quickScriptInput = event.target.value;
            updateProjectById(activeProject.id, (project) => ({ ...project, quickScriptInput }));
          }}
          placeholder="Dán JSON create_scenes cho sản phẩm đã chọn. Bản nháp AI hiển thị bên phải." />
        <button type="button" className="btn" style={{ marginBottom: 12 }}
          disabled={!quickDraft && (!canDraft || !manualScriptText.trim())}
          onClick={quickDraft ? openDraftPreview : importQuickScript}>Kiểm tra &amp; xem trước kịch bản</button>
        </details>

        <div className="card-title" style={{ color: '#facc15' }}>LỜI THOẠI &amp; KỸ THUẬT</div>
        <div className="seg-group" style={{ marginBottom: 8 }}>
          {[false, true].map((enabled) => (
            <button key={String(enabled)} type="button" aria-pressed={scriptCfg.hasDialogue === enabled}
              className={'seg-btn' + (scriptCfg.hasDialogue === enabled ? ' active' : '')}
              onClick={() => setScriptCfg((config) => ({ ...config, hasDialogue: enabled }))}>
              {enabled ? 'Có thoại' : 'Không thoại'}
            </button>
          ))}
        </div>
        <label className="label" htmlFor="quick-muse-account">TÀI KHOẢN MUSE</label>
        <select id="quick-muse-account" className="select" style={{ marginBottom: 8 }}
          value={scriptCfg.preferredAccountId || 'auto'} onChange={(event) => {
            const preferredAccountId = event.target.value;
            setScriptCfg((config) => ({ ...config, preferredAccountId }));
          }}>
          <option value="auto">Muse: Tự động</option>
          {scriptCfg.preferredAccountId && scriptCfg.preferredAccountId !== 'auto' &&
            !museAccounts.some(({ id }) => id === scriptCfg.preferredAccountId) &&
            <option value={scriptCfg.preferredAccountId}>Tài khoản đang chọn chưa sẵn sàng</option>}
          {museAccounts.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>

        <div className="grid-2" style={{ marginBottom: 8 }}>
          <div>
            <label className="label">NGÔN NGỮ</label>
            <select className="select" value={scriptCfg.language} onChange={(e) => setScriptCfg((s) => ({ ...s, language: e.target.value }))}>
              {scriptCfg.language === 'Tự nhận (Tiếng Việt)' && (
                <option value="Tự nhận (Tiếng Việt)">Tự nhận (Tiếng Việt)</option>
              )}
              {QUICK_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>{lang}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">VÙNG MIỀN</label>
            <select className="select" value={scriptCfg.region} onChange={(e) => setScriptCfg((s) => ({ ...s, region: e.target.value }))}>
              {QUICK_REGIONS.map((region) => (
                <option key={region} value={region}>{region}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid-2" style={{ marginBottom: 10 }}>
          <div>
            <label className="label">BỘ ĐỌC TTS</label>
            <select className="select" value={scriptCfg.ttsProvider} onChange={(e) => handleQuickProviderChange(e.target.value as any)}>
              <option value="vieneu">VieNeu-TTS</option>
              <option value="elevenlabs">ElevenLabs</option>
              <option value="cit">CIT Voice</option>
              <option value="windows">Windows</option>
            </select>
          </div>
          <div>
            <label className="label">GIỌNG ĐỌC</label>
            <select className="select" value={scriptCfg.voiceName} onChange={(e) => handleQuickVoiceChange(e.target.value)}>
              <optgroup label={`Giọng ${scriptCfg.region}`}>
                {(QUICK_VOICES_BY_REGION[scriptCfg.region] || QUICK_VOICES_BY_REGION[QUICK_REGIONS[0]]).map((voiceName) => (
                  <option key={voiceName} value={voiceName}>{voiceName}</option>
                ))}
              </optgroup>
              {!Object.values(QUICK_VOICES_BY_REGION).flat().includes(scriptCfg.voiceName) && !kokoroVoiceByVoiceName(scriptCfg.voiceName) && (
                <option value={scriptCfg.voiceName}>{scriptCfg.voiceName}</option>
              )}
              <optgroup label="Giọng đa ngôn ngữ Kokoro">
                {KOKORO_VOICES.map((voice) => {
                  const label = kokoroVoiceLabel(voice);
                  return <option key={voice.code} value={label}>{label}</option>;
                })}
              </optgroup>
            </select>
          </div>
        </div>

        <label className="row" style={{ cursor: 'pointer', fontSize: 12.5, marginBottom: 10 }}>
          <input type="checkbox" checked={noPriceMention} onChange={(e) => setNoPriceMention(e.target.checked)} />
          <span>Không nhắc giá trong video (affiliate)</span>
        </label>

        <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 8, marginBottom: 10, background: 'var(--bg)' }}>
          <button
            type="button"
            className="row"
            style={{ width: '100%', justifyContent: 'space-between', background: 'transparent', border: 'none', color: '#facc15', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', padding: 0 }}
            onClick={() => setShowAdvanced((v) => !v)}
          >
            <span className="row" style={{ gap: 4 }}>
              {showAdvanced ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              TÙY CHỈNH THÊM (KHÔNG BẮT BUỘC)
            </span>
          </button>
          {showAdvanced && (
            <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
              <div className="row" style={{ gap: 6 }}>
                <select
                  className="select"
                  style={{ flex: 1, fontSize: 11.5 }}
                  value={selectedPresetId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedPresetId(id);
                    const preset = presets.find((x) => x.id === id);
                    if (!preset) return;
                    setScriptCfg((s) => ({ ...s, ...preset.scriptCfgPatch }));
                    if (preset.mergeCfgPatch) setMergeCfg((m) => ({ ...m, ...preset.mergeCfgPatch }));
                    addLog(`Đã áp dụng mẫu cài đặt "${preset.name}".`);
                  }}
                >
                  <option value="">Chọn mẫu cài đặt...</option>
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn"
                  style={{ fontSize: 11.5 }}
                  onClick={() => {
                    const name = window.prompt('Tên mẫu cài đặt mới:', `${scriptCfg.template} · ${scriptCfg.visualStyle}`);
                    if (!name?.trim()) return;
                    const item = {
                      id: `preset-${Date.now()}`,
                      name: name.trim(),
                      scriptCfgPatch: {
                        template: scriptCfg.template,
                        visualStyle: scriptCfg.visualStyle,
                        mood: scriptCfg.mood,
                        speechStyle: scriptCfg.speechStyle,
                        speed: scriptCfg.speed,
                        hookType: scriptCfg.hookType,
                        language: scriptCfg.language,
                        region: scriptCfg.region
                      },
                      mergeCfgPatch: {
                        subEnabled: mergeCfg.subEnabled,
                        subStyle: mergeCfg.subStyle,
                        endCardText: mergeCfg.endCardText,
                        logoEnabled: mergeCfg.logoEnabled
                      }
                    };
                    setPresets([item, ...presets]);
                    setSelectedPresetId(item.id);
                    addLog(`Đã lưu mẫu cài đặt "${item.name}".`);
                  }}
                >Lưu mẫu</button>
              </div>

              <div className="seg-group">
                {(['Tự nhiên', 'Lồng tiếng'] as const).map((style) => (
                  <button
                    key={style}
                    type="button"
                    className={`seg-btn ${scriptCfg.speechStyle === style ? 'active' : ''}`}
                    onClick={() => setScriptCfg((s) => ({ ...s, speechStyle: style }))}
                  >
                    {style}
                  </button>
                ))}
              </div>

              <div className="seg-group">
                {(['Chậm rãi', 'Vừa', 'Nhanh'] as const).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    className={`seg-btn ${scriptCfg.speed === sp ? 'active' : ''}`}
                    onClick={() => setScriptCfg((s) => ({ ...s, speed: sp }))}
                  >
                    {sp}
                  </button>
                ))}
              </div>

              <div>
                <label className="label">KIỂU MỞ ĐẦU (HOOK)</label>
                <select
                  className="select"
                  value={scriptCfg.hookType || QUICK_HOOK_TYPES[0]}
                  onChange={(e) => setScriptCfg((s) => ({ ...s, hookType: e.target.value }))}
                >
                  {!QUICK_HOOK_TYPES.includes(scriptCfg.hookType) && scriptCfg.hookType ? (
                    <option value={scriptCfg.hookType}>{scriptCfg.hookType}</option>
                  ) : null}
                  {QUICK_HOOK_TYPES.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
              </div>

              <label className="row" style={{ cursor: 'pointer', fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={mergeCfg.subEnabled && mergeCfg.subStyle === 'TikTok'}
                  onChange={(e) => setMergeCfg((m) => ({ ...m, subEnabled: e.target.checked, subStyle: e.target.checked ? 'TikTok' : m.subStyle }))}
                />
                <span>Có phụ đề kiểu TikTok</span>
              </label>

              <label className="row" style={{ cursor: 'pointer', fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={Boolean(mergeCfg.endCardText)}
                  onChange={(e) => setMergeCfg((m) => ({ ...m, endCardText: e.target.checked ? (m.endCardText || 'Xem ngay ở giỏ hàng!') : '' }))}
                />
                <span>Cảnh kết bằng chữ (+ giá)</span>
              </label>

              <label className="row" style={{ cursor: 'pointer', fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={mergeCfg.logoEnabled !== false && Boolean(mergeCfg.logoWorkName || mergeCfg.logoMediaId)}
                  disabled={!mergeCfg.logoWorkName && !mergeCfg.logoMediaId}
                  onChange={(e) => setMergeCfg((m) => ({ ...m, logoEnabled: e.target.checked }))}
                />
                <span>Đóng logo shop (nếu đã tải logo)</span>
              </label>
            </div>
          )}
        </div>

        </div>
      </aside>

      {/* Cột phải Làm nhanh */}
      <div>
        <div className="card">
          <div className="card-title" style={{ color: '#facc15' }}>1. DÁN LINK SẢN PHẨM</div>
          <textarea
            className="textarea"
            style={{ marginBottom: 10 }}
            placeholder={"Mỗi dòng 1 link, VD:\nhttps://shopee.vn/...\nhttps://www.tiktok.com/view/product/..."}
            value={linksText}
            onChange={(e) => setLinksText(e.target.value)}
            onKeyDown={(e) => {
              // Ctrl+A trong ô dán link: Electron trên máy anh không chọn hết
              // text (không có menu Edit với role selectAll) nên xử lý trực
              // tiếp tại ô — chọn toàn bộ text trong ô, Delete/Backspace sau
              // đó xóa hết như textarea thường.
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
                e.preventDefault();
                e.currentTarget.select();
              }
            }}
          />
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row">
              <button className="btn btn-yellow" disabled={reading || retrying} onClick={() => void handleReadLinks()}><Search size={14} /> {reading ? 'Đang đọc link…' : 'Đọc link'}</button>
              {visibleLinkRead?.kind === 'batch' && <button className="btn btn-danger" disabled={visibleLinkRead.stage === 'stopping'} onClick={stopReadingLinks}><Square size={14} /> Dừng đọc link</button>}
              {failedReadUrls.length > 0 && <button className="btn" type="button" disabled={reading || retrying}
                onClick={() => void Promise.allSettled(failedReadUrls.map(retryFailedLink))}>
                Đọc lại {failedReadUrls.length} link lỗi
              </button>}
              <button className="btn" onClick={handleAddManual}><Plus size={14} /> Nhập tay 1 sản phẩm</button>
              <button
                className="btn"
                disabled={!linksText.trim()}
                title="Xóa toàn bộ link đã dán trong ô này — các sản phẩm đã đọc xong KHÔNG bị ảnh hưởng"
                onClick={() => {
                  if (window.confirm('Xóa toàn bộ link đã dán trong ô này?\n(Các sản phẩm đã đọc xong không bị ảnh hưởng.)')) setLinksText('');
                }}
              ><Trash2 size={14} /> Xóa tất cả</button>
            </div>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>{products.length} sản phẩm</span>
          </div>
          {readErrors.length > 0 && (
            <div style={{ marginTop: 10 }}>
              {readErrors.map((e, i) => (
                <div key={i} style={{ fontSize: 12, color: e.kind === 'error' ? '#fca5a5' : '#facc15', marginBottom: 4 }}>
                  {e.kind === 'error' ? '✕ ' : '⚠ '}{e.title ? `${e.title} — ` : ''}{e.url ? `${e.url}: ` : ''}{e.error}
                  {e.kind === 'error' && e.url && <button type="button" className="btn" style={{ marginLeft: 6 }}
                    disabled={reading || Boolean(retryStages[retryLinkKey(e.url)])}
                    onClick={() => void retryFailedLink(e.url)}>Đọc lại link</button>}
                </div>
              ))}
              <button className="btn" style={{ fontSize: 11, marginTop: 4 }} onClick={() => setReadErrors([])}>Ẩn thông báo</button>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-title" style={{ color: '#facc15' }}>2. KIỂM TRA SẢN PHẨM</div>
          {products.length > 0 && (
            <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 8 }}>
              <button
                className="btn btn-danger"
                title="Xóa tất cả sản phẩm đã đọc (kèm các việc đang chờ) — ô dán link không bị ảnh hưởng"
                onClick={() => {
                  if (window.confirm(`Xóa tất cả ${products.length} sản phẩm đã đọc (kèm các việc đang chờ của chúng)?\nÔ dán link không bị ảnh hưởng.`)) {
                    setProducts(() => []);
                    setJobs((js) => js.filter((j) => j.status !== 'queued'));
                    setSelectedProductId('');
                  }
                }}
              ><Trash2 size={13} /> Xóa tất cả sản phẩm</button>
            </div>
          )}
          {products.map((prod, idx) => (
            <div
              key={prod.id}
              onClick={() => setSelectedProductId(prod.id)}
              title="Bấm vào thẻ để chọn sản phẩm này (nút Mở trang sản sẽ mở đúng sản phẩm đã chọn)"
              style={{ border: selectedProductId === prod.id ? '1px solid #eab308' : '1px solid var(--border)', borderRadius: 10, padding: 12, marginBottom: 10, background: 'var(--bg)' }}
            >
              <div className="row" style={{ marginBottom: 10 }}>
                <input type="checkbox" aria-label={`Chọn tạo video cho sản phẩm ${idx + 1}: ${prod.title}`}
                  title="Chọn sản phẩm để tạo video" disabled={!prod.title.trim() || !prod.selectedImages.length}
                  checked={selectedVideoIds.includes(prod.id) && Boolean(prod.title.trim() && prod.selectedImages.length)}
                  onChange={() => toggleVideoProduct(prod.id)} />
                <span className="badge" style={{ background: '#eab308', color: '#000', fontWeight: 700 }}>{idx + 1}</span>
                <input className="input" style={{ flex: 1 }} placeholder="Tên sản phẩm" value={prod.title} onChange={(e) => setProducts((p) => p.map((x) => x.id === prod.id ? { ...x, title: e.target.value } : x))} />
                <input className="input" style={{ width: 130 }} placeholder="Giá" value={prod.price} onChange={(e) => setProducts((p) => p.map((x) => x.id === prod.id ? { ...x, price: e.target.value, priceValue: undefined } : x))} />
                {prod.url ? (
                  <>
                    <button className="btn" title="Đọc lại link để cập nhật tên/giá/mô tả/ảnh mới nhất" disabled={reading || Boolean(retryStages[retryLinkKey(prod.sourceUrl || prod.url)])} onClick={() => void handleRereadProduct(prod)}>
                      <RotateCw size={13} /> {retryStages[retryLinkKey(prod.sourceUrl || prod.url)] ? 'Đang đọc…' : 'Đọc lại'}
                    </button>
                    <button className="btn" title="Mở link sản phẩm trên cửa sổ trang sản" onClick={() => api.shopShow(true, prod.url)}>
                      <Eye size={13} /> Xem
                    </button>
                  </>
                ) : null}
                <button className="btn btn-danger" title="Xóa sản phẩm này (cả link đã dán và các việc đang chờ của nó)" onClick={() => removeProduct(prod.id)}><Trash2 size={13} /></button>
              </div>

              {renderProductReadProgress(prod)}
              {prod.commission ? (
                <div style={{ fontSize: 11.5, color: '#4ade80', marginBottom: 8 }}>Hoa hồng: {prod.commission}</div>
              ) : null}

              <div className="row" style={{ marginBottom: 10 }}>
                {prod.images.map((img, i) => {
                  const selIdx = prod.selectedImages.indexOf(img);
                  const selected = selIdx >= 0;
                  return (
                    <div
                      key={i}
                      onClick={() => toggleImage(prod.id, img)}
                      style={{
                        position: 'relative',
                        width: 78,
                        height: 78,
                        borderRadius: 8,
                        overflow: 'hidden',
                        cursor: 'pointer',
                        border: `2px solid ${selected ? '#eab308' : 'var(--border)'}`,
                        background: '#d5d8df'
                      }}
                    >
                      <img src={img} alt="" onError={() => removeBrokenPicture(prod.id, img)} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                      {selected && (
                        <span style={{ position: 'absolute', top: 4, right: 4, background: '#eab308', color: '#000', borderRadius: 999, width: 18, height: 18, fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {selIdx + 1}
                        </span>
                      )}
                    </div>
                  );
                })}
                <label className="btn" style={{ width: 78, height: 78, flexDirection: 'column', justifyContent: 'center', cursor: 'pointer' }} title="Thêm 4–5 ảnh để giữ đúng sản phẩm: 1 chính diện, 1 bên hông, 1 mặt sau hoặc nhãn, 1 cận cảnh chi tiết (logo, chất liệu, khóa...). Thêm ảnh so kích thước hoặc ảnh đang dùng nếu cần. Ảnh phải cùng một sản phẩm, cùng màu, cùng phiên bản.">
                  <Plus size={16} />
                  <span style={{ fontSize: 11 }}>Ảnh</span>
                  <input type="file" accept="image/*" multiple hidden onChange={(e) => handleUploadProdImg(prod.id, e.target.files)} />
                </label>
              </div>

              <input
                className="input"
                placeholder="Lưu ý cho Muse (không bắt buộc), VD: chỉ quay màu hồng, nhấn mạnh freeship..."
                value={prod.note}
                onChange={(e) => setProducts((p) => p.map((x) => x.id === prod.id ? { ...x, note: e.target.value } : x))}
              />
              <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 8, marginBottom: 4 }}>
                Mô tả sản phẩm · {prod.description.length} ký tự
              </div>
              <textarea
                className="textarea"
                style={{ minHeight: 52, fontSize: 12, marginBottom: backgrounds.length ? 8 : 0 }}
                placeholder="Chưa có mô tả. Bấm Đọc lại hoặc nhập mô tả tại đây."
                value={prod.description}
                onChange={(e) => setProducts((p) => p.map((x) => x.id === prod.id ? { ...x, description: e.target.value } : x))}
              />
              {backgrounds.length > 0 && (
                <select
                  className="select"
                  style={{ fontSize: 11.5 }}
                  value={prod.backgroundId || ''}
                  onChange={(e) => {
                    const backgroundId = e.target.value || undefined;
                    setProducts((p) => p.map((x) => x.id === prod.id ? { ...x, backgroundId } : x));
                  }}
                >
                  <option value="">Bối cảnh: Dùng cài đặt chung</option>
                  {backgrounds.map((b) => (
                    <option key={b.id} value={b.id}>Bối cảnh riêng: {b.name}</option>
                  ))}
                </select>
              )}
            </div>
          ))}
          {visibleBatch?.links.map((link, index) => {
            if (link.stage === 'complete' || products.some((product) => matchesProductLink(product, link.url))) return null;
            return (
              <div className="quick-link-placeholder" key={link.url}>
                <div className="row" style={{ marginBottom: 8 }}>
                  <strong>{link.title || `Link ${index + 1}`}</strong>
                  <span className="muted" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>{link.url}</span>
                </div>
                {renderBatchLinkProgress(link, index)}
              </div>
            );
          })}

          {quickDraft && <section ref={draftPreviewRef} className="card" aria-label="Bản nháp kịch bản">
            <details>
            <summary>Xem kịch bản · {quickDraft.scenes.length} cảnh</summary>
            <ol>{quickDraft.scenes.map((scene) => <li key={scene.id}>
              <strong>{scene.quickProductTitle} · Biến thể {scene.quickVariantIndex}</strong> · {scene.visualPrompt}
              {scene.dialogue && <p>{scene.dialogue}</p>}
            </li>)}</ol>
            </details>
            <button className="btn" type="button" onClick={() => updateProjectById(activeProject.id, (project) => ({ ...project, quickScriptDraft: undefined }))}>Bỏ đề xuất</button>
          </section>}
          {products.length > validProducts.length && (
            <p className="muted">{products.length - validProducts.length} sản phẩm chưa có tên hoặc ảnh đã chọn.</p>
          )}
        </div>

        {/* Nút chính to, rõ ngay dưới bước Kiểm tra sản phẩm (giống Vanzo) */}
        <section className="card" aria-label="Dựng video" style={{ padding: 12 }}>
          <button
            className="btn btn-yellow"
            type="button"
            style={{
              width: '100%',
              justifyContent: 'center',
              padding: '13px 16px',
              fontSize: 15,
              fontWeight: 800,
              letterSpacing: 0.3
            }}
            disabled={!canStartVideo || !videoCount || Boolean(draftingProjectId)}
            onClick={() => quickDraft ? handleApplyQuickDraft() : void handleDraftBatch(true, videoProducts)}
          >
            <Play size={16} />{' '}
            {autoRun?.status === 'running'
              ? 'ĐANG TẠO VIDEO…'
              : videoCount
                ? `3. TẠO ${videoCount} VIDEO CHO ${quickDraft ? draftProductCount : videoProducts.length} SẢN PHẨM`
                : '3. TẠO VIDEO'}
          </button>
          <div style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
            {!videoCount
              ? 'Sản phẩm chưa có tên hoặc chưa chọn ảnh sẽ bị bỏ qua.'
              : `${requestedSceneCount || scriptCfg.sceneCount} cảnh/video · ${selectedVideoProducts.length ? 'Sản phẩm đã đánh dấu' : 'Tất cả sản phẩm đủ tên & ảnh'}`}
          </div>
          {confirmedSceneScope && (
            <div className="card" role="group" aria-label="Xác nhận thay cảnh" style={{ marginTop: 10, marginBottom: 0 }}>
              <p style={{ marginBottom: 8 }}>Các phiên bản đã chọn đã có cảnh. Anh có thể giữ cảnh hoặc tạo lại kịch bản.</p>
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                <button type="button" className="btn" onClick={() => setConfirmedSceneScope('')}>Hủy</button>
                {canReuseVideoScenes && (
                  <button type="button" className="btn btn-primary" disabled={!canStartVideo} onClick={runExistingVideoScenes}>
                    Dùng lại {selectedRunScenes.length} cảnh với dàn nhân vật hiện tại
                  </button>
                )}
                <button type="button" className="btn btn-warning" disabled={!canStartVideo || !videoCount || Boolean(draftingProjectId)}
                  onClick={() => quickDraft ? handleApplyQuickDraft(true) : void handleDraftBatch(true, videoProducts, true)}>
                  Thay cảnh và tạo video
                </button>
              </div>
            </div>
          )}
          {draftForVideo && draftingProjectId === activeProject.id && (
            <div className="row" style={{ marginTop: 8, justifyContent: 'center' }}>
              <span role="status">Đang chuẩn bị cảnh để tạo video. {draftProgress}</span>
              <button className="btn" type="button" onClick={() => draftController.current?.abort()}>Dừng chuẩn bị</button>
            </div>
          )}
          {draftError?.projectId === activeProject.id && draftError.forVideo && (
            <p role="alert" style={{ marginTop: 8, color: '#fca5a5' }}>{draftError.message}</p>
          )}
        </section>

        <div className="card">
          <details className="quick-production-extras">
          <summary>Công cụ Nexus &amp; Chạy từng bước</summary>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 10, marginBottom: 10 }}>
            <button className="btn" type="button" disabled={!canDraft && !quickDraft}
              onClick={quickDraft ? openDraftPreview : () => void handleDraftBatch()}>1. Tạo bản nháp</button>
            <button className="btn" type="button" disabled={!imageTargets.length || autoRun?.status === 'running'}
              onClick={() => void sendQuickScenes('image')}>2. Tạo ảnh tất cả cảnh</button>
            <button className="btn" type="button" disabled={!videoTargets.length || autoRun?.status === 'running'}
              onClick={() => void sendQuickScenes('video')}>3. Tạo video tất cả cảnh</button>
            <button className="btn" type="button" disabled={!hasMergeClip} onClick={() => {
              const result = navigateToStep('step4', activeProject.id);
              if (result.ok) onOpenStudio?.();
              else setDraftError({ projectId: activeProject.id, message: result.reason || 'Chưa mở được bước Ghép phim.' });
            }}>4. Ghép phim</button>
          </div>
          <label className="row" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={Boolean(activeProject.autoExportQuick)} onChange={(event) => {
              const autoExportQuick = event.target.checked;
              updateProjectById(activeProject.id, (project) => ({ ...project, autoExportQuick }));
            }} />
            Tự ghép và lưu từng video đủ clip
          </label>
          {activeProject.autoExportQuick && <label className="row">
            <input type="checkbox" checked={Boolean(activeProject.autoExportLocalVoice)} onChange={(event) => {
              const autoExportLocalVoice = event.target.checked;
              updateProjectById(activeProject.id, (project) => ({ ...project, autoExportLocalVoice }));
            }} />
            Cho phép tạo giọng cục bộ khi tự xuất
          </label>}
          {activeProject.autoExportQuick && scriptCfg.hasDialogue && (
            <p className="muted">{activeProject.autoExportLocalVoice
              ? 'Tự xuất dùng bộ đọc cục bộ. Nếu bộ đọc chưa sẵn sàng, mở Ghép và xuất trên kết quả để xử lý giọng.'
              : 'Video cần tạo giọng sẽ chờ ở bước Ghép và xuất.'}</p>
          )}
          {requestedSceneCount === 1 && selectedVideoProducts.length > 0 && (
            <button className="btn" type="button" style={{ marginTop: 8 }}
              disabled={!canStartVideo || Boolean(quickDraft) || Boolean(draftingProjectId)}
              onClick={() => void handleStartBatch(selectedVideoProducts)}>
              Tạo clip trực tiếp cho sản phẩm đã chọn ({selectedVideoProducts.length * variantsPerProd} video)
            </button>
          )}
          <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <button
              type="button"
              className="btn"
              style={{ width: '100%', justifyContent: 'space-between', fontSize: 12 }}
              onClick={() => setShowBatchPrompt((v) => !v)}
            >
              <span>Tạo hàng loạt từ danh sách Prompt</span>
              {showBatchPrompt ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            {showBatchPrompt && (
              <div style={{ marginTop: 8, display: 'grid', gap: 8 }}>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <div className="seg-group">
                    <button type="button" className={`seg-btn ${batchPromptMode === 'line' ? 'active' : ''}`} onClick={() => setBatchPromptMode('line')}>
                      1 dòng / prompt
                    </button>
                    <button type="button" className={`seg-btn ${batchPromptMode === 'block' ? 'active' : ''}`} onClick={() => setBatchPromptMode('block')}>
                      Nhiều dòng / 1 prompt
                    </button>
                  </div>
                  <select className="select" style={{ width: 'auto', fontSize: 12 }} value={batchPromptPlatform} onChange={(e) => setBatchPromptPlatform(e.target.value as 'muse' | 'flow')}>
                    <option value="muse">Nền tảng: Muse AI</option>
                    <option value="flow">Nền tảng: Google Flow (Veo 3.1)</option>
                  </select>
                </div>
                <label className="muted">
                  Nhập tệp TXT
                  <input type="file" accept=".txt,text/plain" disabled={batchInputBusy || submitting} onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (file) void importBatchFile(file);
                  }} />
                </label>
                <textarea
                  aria-label="Danh sách prompt"
                  className="textarea"
                  style={{ minHeight: 84, fontSize: 12 }}
                  placeholder={batchPromptMode === 'line'
                    ? 'Mỗi dòng một prompt tạo video…'
                    : 'Tách các prompt bằng dòng === hoặc dòng trống…'}
                  value={batchPromptText}
                  onChange={(event) => setBatchPromptText(event.target.value)}
                />
                {batchPromptPlatform === 'muse' ? (
                  <>
                    <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <select className="select" aria-label="Cách gán ảnh" style={{ width: 'auto' }} value={batchImageMode}
                        disabled={batchInputBusy} onChange={(event) => {
                          setBatchImageMode(event.target.value === 'pair' ? 'pair' : 'shared');
                          setBatchInputError('');
                        }}>
                        <option value="shared">Ảnh dùng chung (tối đa 6)</option>
                        <option value="pair">Ghép ảnh 1–1 theo tên tệp</option>
                      </select>
                      <label className="muted">
                        Thêm ảnh tham chiếu
                        <input type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={batchInputBusy || submitting}
                          onChange={(event) => {
                            const files = Array.from(event.currentTarget.files || []);
                            event.currentTarget.value = '';
                            if (files.length) void importBatchImages(files);
                          }} />
                      </label>
                    </div>
                    {orderedBatchImages.length > 0 && (
                      <ol>
                        {orderedBatchImages.map(({ name, url }, index) => (
                          <li key={url}>
                            {batchImageMode === 'pair' && batchPrompts[index] ? `Prompt ${index + 1} · ` : ''}{name}{' '}
                            <button type="button" className="btn" disabled={batchInputBusy} aria-label={`Bỏ ảnh ${name}`}
                              onClick={() => {
                                setBatchImages((previous) => previous.filter((image) => image.url !== url));
                                setBatchInputError('');
                              }}><Trash2 size={12} /></button>
                          </li>
                        ))}
                      </ol>
                    )}
                    {batchImageMode === 'pair' && invalidBatchImages && (
                      <small role="status">Cần đúng một ảnh cho mỗi prompt. Hiện có {batchImages.length} ảnh và {batchPrompts.length} prompt.</small>
                    )}
                    {batchImageMode === 'shared' && batchImages.length > 6 && <small role="status">Hãy bỏ bớt ảnh để còn tối đa 6 ảnh dùng chung.</small>}
                  </>
                ) : <small>Mở Google Flow để gửi prompt và thêm ảnh trực tiếp.</small>}
                {batchInputError && <small role="alert">{batchInputError}</small>}
                <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <button type="button" className="btn btn-primary" disabled={!canSubmitPromptBatch} onClick={() => void startPromptBatch(false)}>
                    <Play size={14} /> {batchPromptPlatform === 'flow' ? 'Mở Google Flow' : `Tạo và chạy ngay (${batchPrompts.length})`}
                  </button>
                  {batchPromptPlatform === 'muse' && (
                    <button type="button" className="btn" disabled={!canSubmitPromptBatch} onClick={() => void startPromptBatch(true)}>
                      Chỉ xếp hàng ({batchPrompts.length})
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          </details>
        </div>

        {videoGroups.length > 0 && (() => {
          const doneGroupsCount = videoGroups.filter((group) => {
            const saved = savedRunVideos.find((v) => v.mergeVariantKey === group.key);
            return Boolean(saved || group.ready);
          }).length;
          const totalScenes = videoGroups.reduce((acc, g) => acc + g.sceneIds.length, 0);
          const doneScenes = videoGroups.reduce((acc, g) => acc + g.sceneIds.filter((id) => {
            const s = sceneById.get(id);
            return s ? hasSceneVideo(s) : false;
          }).length, 0);
          const overallPct = totalScenes > 0 ? Math.round((doneScenes / totalScenes) * 100) : 0;
          return (
          <section className="card" aria-label="Tiến độ video theo sản phẩm">
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 10 }}>
              <strong style={{ color: '#facc15' }}>VIDEO ĐANG LÀM ({doneGroupsCount}/{videoGroups.length} XONG)</strong>
              <div className="row" style={{ gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: overallPct === 100 ? '#4ade80' : '#facc15' }}>
                  {overallPct}%
                </span>
                {(autoRun?.status === 'running' || autoRun?.status === 'paused') && (
                  <button className="btn" type="button" disabled={Boolean(quickDraft) || Boolean(draftingProjectId)} onClick={handleQuickAuto}>
                    {autoRun.status === 'running' ? 'Tạm dừng' : 'Chạy tiếp'}
                  </button>
                )}
              </div>
            </div>
            {autoRun?.sceneIds && <p role="status" style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>{studioAutoStatus(activeProject, autoRun)}</p>}
            {videoGroups.map((group) => {
              const savedVideo = savedRunVideos.find((video) => video.mergeVariantKey === group.key);
              const scenes = group.sceneIds.map((id) => sceneById.get(id)!).filter(Boolean);
              const clips = scenes.filter(hasSceneVideo).length;
              const pct = scenes.length > 0 ? Math.round((clips / scenes.length) * 100) : 0;
              const issue = group.sceneIds.map((id) => jobByScene.get(id)).find((job) =>
                job?.status === 'failed' || job?.status === 'interrupted' || job?.awaitingReconcile
              );
              const isDone = Boolean(savedVideo || group.ready);
              return (
                <div key={group.key} style={{ padding: '10px 0', borderTop: '1px solid var(--border)' }}>
                  <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <span className={`badge ${isDone ? 'badge-green' : issue ? 'badge-red' : 'badge-amber'}`}>
                        {savedVideo ? 'Xong' : group.ready ? 'Sẵn sàng ghép' : issue ? 'Cần xử lý' : 'Đang làm'}
                      </span>
                      <strong>{group.productTitle}{group.variantIndex > 1 ? ` · Bản ${group.variantIndex}` : ''}</strong>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: isDone ? '#4ade80' : '#facc15' }}>{pct}%</span>
                      {!isDone && issue?.laneId && (
                        <button className="btn" type="button" style={{ padding: '3px 9px', fontSize: 11.5 }}
                          onClick={() => void api.museShow(issue.laneId, true)}>
                          Mở phiên Muse
                        </button>
                      )}
                      {savedVideo ? (
                        <button className="btn" type="button" style={{ padding: '3px 9px', fontSize: 11.5 }} onClick={() => api.openPath(savedVideo.path)}>
                          Mở
                        </button>
                      ) : group.ready && onOpenStudio && (
                        <button className="btn btn-primary" type="button" style={{ padding: '3px 9px', fontSize: 11.5 }} onClick={() => {
                          updateProjectById(activeProject.id, (project) => ({
                            ...project, studioView: 'merge', studioStep: 'step4', quickMergeVariantKey: group.key
                          }));
                          onOpenStudio();
                        }}>
                          Ghép &amp; Xuất MP4
                        </button>
                      )}
                    </div>
                  </div>
                  <div style={{ width: '100%', height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden', marginBottom: 8 }}>
                    <div
                      style={{
                        width: `${pct}%`,
                        height: '100%',
                        background: isDone ? '#22c55e' : issue ? '#ef4444' : '#facc15',
                        transition: 'width 0.25s ease'
                      }}
                    />
                  </div>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {scenes.map((scene, idx) => {
                      const sceneJob = jobByScene.get(scene.id);
                      const sceneDone = hasSceneVideo(scene);
                      const sceneImg = !sceneDone && Boolean(scene.imageMediaId || scene.imageUrl);
                      const sceneErr = sceneJob?.status === 'failed' || sceneJob?.status === 'interrupted';
                      const sceneRunning = sceneJob?.status === 'running';
                      const label = sceneDone ? 'xong'
                        : sceneErr ? 'lỗi'
                        : sceneJob?.awaitingReconcile ? 'chờ đối soát'
                        : sceneRunning && sceneJob.progress === 25 ? 'đã gửi · chờ kết quả'
                        : sceneRunning ? `${sceneJob.progress || 0}%`
                        : sceneImg ? 'đã có ảnh'
                        : 'chờ';
                      const cls = sceneDone ? 'badge-green' : sceneErr ? 'badge-red' : (sceneRunning || sceneImg) ? 'badge-amber' : '';
                      return (
                        <span key={scene.id} className={`badge ${cls}`} style={{ fontSize: 11 }}>
                          Cảnh {idx + 1}: {label}
                        </span>
                      );
                    })}
                  </div>
                  {!group.ready && issue && (
                    <div role="status" style={{ fontSize: 11.5, color: '#fca5a5', marginTop: 6 }}>
                      {issue.error || issue.stepText || 'Có cảnh cần xử lý'}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
          );
        })()}

        {jobs.length > 0 && (() => {
          const doneCount = jobs.filter((j) => j.status === 'done').length;
          const totalPct = Math.round(jobs.reduce((acc, j) => acc + (j.status === 'done' ? 100 : j.status === 'running' ? Math.min(100, Math.max(0, j.progress || 0)) : 0), 0) / jobs.length);
          const hasQueued = jobs.some((j) => j.status === 'queued');
          const retryableJobs = jobs.filter(({ status, awaitingReconcile }) =>
            status === 'failed' || status === 'interrupted' || status === 'canceled' ||
            (status === 'running' && awaitingReconcile)
          );
          return (
          <details className="card" open={!runSceneIds && jobs.some(({ status }) => status === 'queued' || status === 'running')}>
            <summary>Chi tiết tác vụ Muse · {doneCount}/{jobs.length} xong</summary>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, margin: '10px 0' }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 13 }}>{totalPct}%</strong>
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>Theo dõi từng tác vụ Muse</span>
                <button
                  className="btn btn-success"
                  disabled={submitting || !hasQueued}
                  onClick={handleResumeQueued}
                >
                  Chạy tiếp
                </button>
                <button
                  className="btn btn-danger"
                  disabled={submitting}
                  onClick={async () => {
                    setJobs((previous) => previous.map((job) => job.status === 'queued' && job.heldForStart
                      ? { ...job, status: 'canceled', heldForStart: false, stepText: 'Đã hủy' }
                      : job));
                    try {
                      await Promise.all(jobs.filter((job) => !job.heldForStart && (job.status === 'queued' || job.status === 'running'))
                        .map((job) => api.museCancelJob(job.id)));
                    } catch {
                      addLog('[Làm nhanh] Không gửi được yêu cầu hủy hàng đợi.', 'error');
                    }
                  }}
                >
                  Buộc dừng tất cả
                </button>
                <button
                  className="btn btn-warning"
                  disabled={submitting || !retryableJobs.length || retryingJobIds.length > 0}
                  onClick={() => void Promise.all(retryableJobs.map(handleRetryJob))}
                >
                  <RotateCw size={13} /> Chạy lại tất cả
                </button>
                <button
                  className="btn"
                  disabled={submitting || !jobs.some((j) => j.status !== 'queued' && j.status !== 'running')}
                  onClick={() => setJobs((p) => p.filter((x) => x.status === 'queued' || x.status === 'running'))}
                  title="Xóa toàn bộ tác vụ lỗi, đã hủy hoặc đã xong"
                >
                  <Trash2 size={13} /> Xoá việc đã dừng
                </button>
              </div>
            </div>
            {jobs.map((j) => {
              const labelMap: Record<string, string> = {
                queued: 'Đang chờ',
                running: 'Đang chạy',
                done: 'Hoàn tất',
                failed: 'Lỗi',
                canceled: 'Đã hủy',
                interrupted: 'Cần xử lý'
              };
              const badgeClass =
                j.status === 'done'
                  ? 'badge-green'
                  : j.status === 'failed' || j.status === 'interrupted'
                    ? 'badge-amber'
                    : j.status === 'canceled'
                      ? 'badge-red'
                      : '';
              const pct = j.status === 'done' ? 100 : j.status === 'running' ? Math.min(100, Math.max(0, j.progress || 0)) : 0;
              return (
                <div key={j.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginBottom: 8, background: 'var(--bg)' }}>
                  <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                    <div className="row">
                      <span className={`badge ${badgeClass}`} style={j.status === 'running' ? { background: '#eab308', color: '#000' } : undefined}>
                        {j.heldForStart ? 'Chờ chạy' : labelMap[j.status] || j.status}
                      </span>
                      <strong>{j.title}</strong>
                      {j.laneId && <span className="badge">{j.laneId}</span>}
                    </div>
                    <div className="row">
                      <span style={{ fontSize: 12, fontWeight: 700 }}>{pct}%</span>
                      {(j.status === 'failed' || j.status === 'interrupted') && (
                        <button className="btn btn-warning" disabled={retryingJobIds.includes(j.id)} onClick={() => void handleRetryJob(j)}><RotateCw size={13} /> Thử lại</button>
                      )}
                      {!j.heldForStart && (j.status === 'interrupted' || j.status === 'queued') && <MuseJobActions job={j} />}
                      {j.status === 'running' && <MuseJobClipReview job={j} />}
                      {j.status === 'running' && (
                        <button className="btn" onClick={() => api.museCancelJob(j.id)}>Hủy</button>
                      )}
                      <button className="btn" onClick={() => api.museShow(j.laneId || 'lane-1', true)}><Eye size={13} /> Mở</button>
                      <button className="btn btn-danger" onClick={() => setJobs((p) => p.filter((x) => x.id !== j.id))}>Xoá</button>
                    </div>
                  </div>
                  <div style={{ width: '100%', height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden', marginBottom: 6 }}>
                    <div
                      style={{
                        width: `${pct}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: j.status === 'done' ? '#4ade80' : j.status === 'failed' ? '#f87171' : '#eab308',
                        transition: 'width 0.25s ease'
                      }}
                    />
                  </div>
                  <div className="row" style={{ justifyContent: 'space-between', fontSize: 12, color: j.error ? 'var(--danger)' : 'var(--muted)' }}>
                    <span>{j.error ? `${j.stepText}: ${j.error}` : j.status === 'queued' ? museQueueWaitByJobId.get(j.id)?.reason || j.stepText : j.stepText}</span>
                    <span>{j.eta}</span>
                  </div>
                </div>
              );
            })}
          </details>
          );
        })()}
      </div>

      <CharacterLibraryModal open={showCharModal} onClose={() => setShowCharModal(false)} />
      </div>
    </>
  );
}
