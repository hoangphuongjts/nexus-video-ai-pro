import type { BackgroundRef, CharacterRef, ProjectData, QuickJob, SceneItem } from '../../core/AppContext';
import { markUnacknowledgedQuickJobs, resolveCastIds } from '../../../shared/projectState';

type UpdateProject = (id: string, update: (project: ProjectData) => ProjectData) => void;
type Kind = 'image' | 'video';
const submitting = new Set<string>();

type MuseApi = { museEnqueueBatch: (jobs: unknown[]) => Promise<{ ok: boolean; queuedCount: number; acknowledgedJobIds?: string[] }> };

export async function queueMuseScenes(
  api: MuseApi,
  project: ProjectData,
  characters: CharacterRef[],
  scenes: SceneItem[],
  kind: Kind,
  update: UpdateProject,
  commonStyle = project.commonStylePrompt || '',
  backgrounds: BackgroundRef[] = []
): Promise<{ count: number; jobIds: string[] }> {
  const keyFor = (id: string) => JSON.stringify([project.id, id, kind]);
  const payloads = scenes.filter((scene) => !submitting.has(keyFor(scene.id)) && !project.quickJobs.some((job) =>
    job.sceneId === scene.id && job.kind === kind && (job.status === 'queued' || job.status === 'running')
  ) && (kind !== 'video' || (scene.imageApproved && (scene.imageUrl || scene.imageMediaId)))).map((scene) => {
    // Dàn nhân vật của cảnh: ưu tiên characterIds riêng của cảnh, rồi dàn
    // nhân vật của dự án (không giới hạn số lượng, thứ tự cố định theo danh
    // sách). Cảnh không chọn ai thì cũng không có nhân vật (POV).
    const castIds = scene.characterIds?.length ? scene.characterIds : resolveCastIds(project);
    const cast = scene.quickProductId && project.scriptCfg.cameraMode === 'POV'
      ? [] : characters.filter((character) => castIds.includes(character.id));
    const anchors = cast.map((character) => [character.name, character.appearance, character.faceLocked ? character.faceDescription : ''].filter(Boolean).join(' — '));
    // Job ảnh: viết thành lệnh tạo ảnh trực tiếp (chỉ trả về ảnh, không mô tả
    // bằng chữ), dùng lại cơ chế khóa nhân vật đã có (faceLocked + seed) và
    // nhắc dùng ảnh tham chiếu đã đính kèm. Lưu ý: không có cách ép buộc —
    // Muse là web bên thứ ba, tự quyết tạo ảnh hay trả lời bằng chữ; vòng
    // canh ở main sẽ gửi lại có giới hạn rồi đánh dấu job lỗi nếu vẫn không
    // thấy ảnh.
    const lockedCast = cast.filter((character) => character.faceLocked);
    const hasFaceRefs = cast.some((character) => (character.faceImages || []).length > 0);
    const quickProduct = scene.quickProductId
      ? project.quickProducts?.find((item) => item.id === scene.quickProductId)
      : project.quickProducts?.find((item) => item.title.trim() === scene.quickProductTitle);
    const productBackground = backgrounds.find(({ id }) => id === quickProduct?.backgroundId);
    const backgroundRef = productBackground
      ? { image: productBackground.imageUrl, mediaId: productBackground.mediaId }
      : project.bgMode === 'reference' ? { image: project.bgImage, mediaId: project.bgMediaId } : undefined;
    const backgroundDescription = productBackground
      ? productBackground.description || productBackground.name
      : project.bgMode === 'reference' ? project.bgDescription || project.bgName : '';
    const scriptedClip = Boolean(quickProduct || project.cloneProduction);
    const lockedProductImages = !scene.hasProduct ? []
      : quickProduct ? quickProduct.selectedImages
      : !scene.quickProductTitle || scene.quickProductTitle === project.product.title?.trim() ? project.product.lockedImages || [] : [];
    const hasProductRefs = lockedProductImages.length > 0;
    const imageDirective = kind === 'image'
      ? 'TẠO NGAY một ảnh duy nhất theo mô tả bên dưới. Chỉ trả về ảnh — không mô tả bằng chữ, không giải thích, không hỏi lại.'
      : '';
    const faceLockLines = lockedCast.map((character) =>
      `Nhân vật "${character.name}" đã KHÓA CỨNG (FACE-LOCK seed:${character.seed}) — tạo đúng khuôn mặt và tạo hình trong ảnh tham chiếu đã đính kèm.`);
    const imageRefReminder = kind === 'image' && (hasFaceRefs || hasProductRefs)
      ? 'Dùng ảnh tham chiếu đã đính kèm (ảnh mặt nhân vật / ảnh sản phẩm) để giữ đúng nhân vật và sản phẩm trong ảnh.'
      : '';
    return {
      jobId: crypto.randomUUID(), projectId: project.id, sceneId: scene.id, kind,
      productId: scene.quickProductId || '',
      variantIndex: scene.quickVariantIndex,
      preferredAccountId: project.scriptCfg.preferredAccountId || 'auto',
      aspectRatio: project.scriptCfg.aspectRatio,
      prompt: [
        imageDirective,
        kind === 'video' && scriptedClip ? 'TẠO NGAY một clip video chuyển động theo cảnh bên dưới. Trả về tệp video.' : '',
        commonStyle, scene.visualPrompt, ...anchors, ...faceLockLines, imageRefReminder,
        kind === 'video' && scene.durationSec && Number.isFinite(scene.durationSec) && scene.durationSec > 0
          ? `Thời lượng mục tiêu của cảnh: ${scene.durationSec} giây.` : '',
        kind === 'video' && scriptedClip && !project.scriptCfg.hasDialogue ? 'Không lời thoại.' : '',
        kind === 'video' && scriptedClip && project.scriptCfg.hasDialogue
          ? scene.dialogue || scene.dialogueLines?.length
            ? `Lời thoại (${project.scriptCfg.language}): ${scene.dialogueLines?.length ? scene.dialogueLines.map(({ text }) => text).join(' ') : scene.dialogue}`
            : `Dùng lời thoại ngắn bằng ${project.scriptCfg.language} từ tư liệu của cảnh, không tự thêm công dụng hoặc ưu đãi.`
          : '',
        backgroundDescription,
        // Clip dùng đúng ảnh cảnh đã duyệt: nhắc Muse dùng ảnh đính kèm làm ảnh đầu cảnh.
        // (Ảnh tham chiếu không tự đính kèm — người dùng vẫn đính kèm tay trong cửa sổ Muse.)
        kind === 'video' && scene.imageApproved ? 'Dùng ảnh tham chiếu đã đính kèm làm ảnh đầu cảnh này, giữ đúng nhân vật và bối cảnh trong ảnh.' : ''
      ].filter(Boolean).join('\n'),
      referenceImageUrl: kind === 'video' && scene.imageApproved ? scene.imageUrl : undefined,
      referenceImageMediaId: kind === 'video' && scene.imageApproved ? scene.imageMediaId : undefined,
      lockedCharacters: cast,
      lockedProductImages,
      backgroundRef
    };
  });
  if (!payloads.length) return { count: 0, jobIds: [] };
  const jobs: QuickJob[] = payloads.map((item) => ({
    id: item.jobId, kind, sceneId: item.sceneId, prompt: item.prompt, productId: item.productId, variantIndex: item.variantIndex,
    title: (kind === 'image' ? 'Ảnh cảnh ' : 'Clip cảnh ') + scenes.find((scene) => scene.id === item.sceneId)?.index,
    status: 'queued', progress: 0, eta: '', stepText: 'Chờ tài khoản Muse'
  }));
  payloads.forEach((item) => submitting.add(keyFor(item.sceneId)));
  let acknowledgedIds: string[] = [];
  try {
    update(project.id, (current) => ({ ...current, quickJobs: [...current.quickJobs, ...jobs] }));
    const result = await api.museEnqueueBatch(payloads);
    if (result.ok) {
      const received = new Set(result.acknowledgedJobIds ?? (result.queuedCount === jobs.length ? jobs.map((job) => job.id) : []));
      acknowledgedIds = jobs.filter((job) => received.has(job.id)).map((job) => job.id);
    }
    if (acknowledgedIds.length !== jobs.length) {
      throw new Error(`Muse xác nhận ${acknowledgedIds.length}/${jobs.length} việc tạo cảnh. Kiểm tra các việc cần thử lại.`);
    }
    return { count: acknowledgedIds.length, jobIds: acknowledgedIds };
  } catch (error) {
    update(project.id, (current) => ({
      ...current, quickJobs: markUnacknowledgedQuickJobs(current.quickJobs, jobs, acknowledgedIds)
    }));
    throw error;
  } finally {
    payloads.forEach((item) => submitting.delete(keyFor(item.sceneId)));
  }
}
