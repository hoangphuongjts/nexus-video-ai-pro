import type { CharacterRef, CloneProduct, ProjectData, QuickJob } from '../../core/AppContext';
import type { BatchJobInput } from '../../../main/modules/automation/MuseLaneModule';
import { resolveCastIds } from '../../../shared/projectState';

type UpdateProject = (id: string, updater: (project: ProjectData) => ProjectData) => void;
type QueueApi = { museEnqueueBatch: (jobs: BatchJobInput[]) => Promise<{ ok: boolean; queuedCount: number }> };
const submitting = new Set<string>();

export function canQueueCloneProduct(product: CloneProduct): boolean {
  return Boolean(product.title.trim() && product.scriptText.trim());
}

export function getCloneVideoCount(project: ProjectData, products: CloneProduct[]): number {
  return products.filter(canQueueCloneProduct).length * Math.max(1, project.cloneBackgrounds?.length ?? 0);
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
  if (retry && !['failed', 'interrupted'].includes(retry.status)) return 0;
  const backgrounds = retry ? [retry.cloneBackground]
    : project.cloneBackgrounds?.length ? project.cloneBackgrounds : [undefined];
  const keyFor = (productId: string, backgroundId?: string) => JSON.stringify([project.id, productId, backgroundId ?? null]);
  const selected = Array.from(new Map(products.map((product) => [product.id, product])).values())
    .filter((product) => canQueueCloneProduct(product) && (!retry || retry.productId === product.id))
    .flatMap((product) => backgrounds.map((background) => ({
      product, background, key: keyFor(product.id, background?.id)
    })))
    .filter(({ product, background, key }) => !submitting.has(key) && !project.quickJobs.some((job) =>
      job.productId === product.id && job.cloneBackground?.id === background?.id && job.kind === 'video' &&
      (job.status === 'queued' || job.status === 'running')
    ));
  if (!selected.length) return 0;
  const jobs: QuickJob[] = selected.map(({ product, background }) => ({
    id: retry?.id ?? crypto.randomUUID(),
    productId: product.id,
    cloneBackground: background,
    kind: 'video',
    title: background ? `${product.title.trim()} · ${background.description}` : product.title.trim(),
    prompt: product.scriptText.trim(),
    status: 'queued',
    progress: 0,
    eta: 'Đang chờ lane',
    stepText: 'Chờ tài khoản Muse'
  }));
  const payloads: BatchJobInput[] = jobs.map((job, index) => {
    const { product, background } = selected[index];
    return {
      jobId: job.id,
      projectId: project.id,
      productId: job.productId,
      kind: job.kind,
      title: job.title,
      slotId: background ? selected[index].key : job.productId,
      aspectRatio: project.scriptCfg.aspectRatio,
      preferredAccountId: project.scriptCfg.preferredAccountId || 'auto',
      prompt: [
        job.prompt || '',
        product.selectedImages?.length ? 'Dùng ảnh sản phẩm đã đính kèm làm tham chiếu, giữ đúng sản phẩm trong ảnh.' : '',
        background ? `Bối cảnh cho video này: ${background.description}. Nếu kịch bản có bối cảnh khác, ưu tiên bối cảnh này.`
          : project.bgMode === 'reference' ? project.bgDescription || project.bgName : ''
      ].filter(Boolean).join('\n'),
      backgroundRef: background ? (background.mediaId ? { mediaId: background.mediaId } : undefined)
        : project.bgMode === 'reference' ? { image: project.bgImage, mediaId: project.bgMediaId } : undefined,
      lockedCharacters: characters.filter((c) => resolveCastIds(project).includes(c.id)),
      lockedProductImages: product.selectedImages
    };
  });
  const ids = new Set(jobs.map((job) => job.id));
  for (const item of selected) submitting.add(item.key);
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
    for (const item of selected) submitting.delete(item.key);
  }
}
