import type { CharacterRef, CloneProduct, ProjectData, QuickJob } from '../../core/AppContext';
import { resolveCastIds } from '../../../shared/projectState';

type UpdateProject = (id: string, updater: (project: ProjectData) => ProjectData) => void;
type QueueApi = { museEnqueueBatch: (jobs: unknown[]) => Promise<{ ok: boolean; queuedCount: number }> };
const submitting = new Set<string>();

export function canQueueCloneProduct(product: CloneProduct): boolean {
  if (!product.title.trim()) return false;
  if (!product.scriptScenes?.length) return Boolean(product.scriptText.trim());
  return product.scriptScenes.every((scene) => scene.visualPrompt.trim() && scene.durationSec >= 2 && scene.durationSec <= 60);
}

export async function queueCloneProducts(
  api: QueueApi,
  project: ProjectData,
  products: CloneProduct[],
  update: UpdateProject,
  retry?: QuickJob,
  // Dàn nhân vật đã chọn (không giới hạn số lượng) — gửi kèm lockedCharacters
  // để Muse giữ đúng mặt; bỏ trống = không kèm nhân vật nào.
  characters: CharacterRef[] = []
): Promise<number> {
  const keyFor = (productId: string) => JSON.stringify([project.id, productId]);
  const selected = Array.from(new Map(products.map((product) => [product.id, product])).values()).filter((product) =>
    canQueueCloneProduct(product) && !submitting.has(keyFor(product.id)) &&
    !project.quickJobs.some((job) => job.productId === product.id && job.kind === 'video' && ['queued', 'running'].includes(job.status)) &&
    (!retry || (retry.productId === product.id && ['failed', 'interrupted'].includes(retry.status)))
  );
  if (!selected.length) return 0;
  const jobs: QuickJob[] = selected.map((product) => ({
    id: retry?.id ?? crypto.randomUUID(),
    productId: product.id,
    kind: 'video',
    title: product.title.trim(),
    prompt: product.scriptScenes?.length
      ? product.scriptScenes.map((scene, index) => [
        `Cảnh ${index + 1} · ${scene.durationSec} giây`,
        scene.visualPrompt,
        scene.hasProduct ? 'Có sản phẩm trong cảnh.' : 'Không đưa sản phẩm vào cảnh.',
        ...(scene.dialogueLines?.length
          ? scene.dialogueLines.filter((line) => line.text.trim()).map((line) => `${line.speakerName || line.speakerId || 'Lời thoại'}: ${line.text}`)
          : scene.dialogue ? [`Lời thoại: ${scene.dialogue}`] : [])
      ].join('\n')).join('\n\n')
      : product.scriptText.trim(),
    status: 'queued',
    progress: 0,
    eta: 'Đang chờ lane',
    stepText: 'Chờ tài khoản Muse'
  }));
  const payloads = jobs.map((job, index) => ({
    jobId: job.id,
    projectId: project.id,
    productId: job.productId,
    kind: job.kind,
    title: job.title,
    slotId: job.productId,
    aspectRatio: project.scriptCfg.aspectRatio,
    preferredAccountId: project.scriptCfg.preferredAccountId || 'auto',
    // Nhắc Muse dùng ảnh sản phẩm đã đính kèm làm tham chiếu (ảnh không tự
    // đính kèm — người dùng vẫn đính kèm tay trong cửa sổ Muse).
    prompt: [
      job.prompt,
      selected[index].selectedImages?.length ? 'Dùng ảnh sản phẩm đã đính kèm làm tham chiếu, giữ đúng sản phẩm trong ảnh.' : '',
      project.bgMode === 'reference' ? project.bgDescription || project.bgName : ''
    ].filter(Boolean).join('\n'),
    backgroundRef: project.bgMode === 'reference' ? { image: project.bgImage, mediaId: project.bgMediaId } : undefined,
    lockedCharacters: characters.filter((c) => resolveCastIds(project).includes(c.id)),
    lockedProductImages: selected[index].selectedImages
  }));
  const ids = new Set(jobs.map((job) => job.id));
  for (const item of selected) submitting.add(keyFor(item.id));
  try {
    update(project.id, (current) => ({ ...current, quickJobs: [...jobs, ...current.quickJobs.filter((job) => !ids.has(job.id))] }));
    const result = await api.museEnqueueBatch(payloads);
    if (!result.ok || result.queuedCount !== jobs.length) throw new Error('Một hoặc nhiều video chưa được xếp hàng.');
    return result.queuedCount;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Không kết nối được hàng đợi Muse.';
    update(project.id, (current) => ({
      ...current,
      quickJobs: current.quickJobs.map((job) => ids.has(job.id) && job.status === 'queued' && !job.runId
        ? { ...job, status: 'failed', stepText: 'Không xếp được việc', error: message } : job)
    }));
    throw error;
  } finally {
    for (const item of selected) submitting.delete(keyFor(item.id));
  }
}
