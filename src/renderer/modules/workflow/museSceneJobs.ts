import type { CharacterRef, ProjectData, QuickJob, SceneItem } from '../../core/AppContext';

type UpdateProject = (id: string, update: (project: ProjectData) => ProjectData) => void;
type Kind = 'image' | 'video';
const submitting = new Set<string>();

type MuseApi = { museEnqueueBatch: (jobs: unknown[]) => Promise<{ ok: boolean; queuedCount: number }> };

export async function queueMuseScenes(
  api: MuseApi,
  project: ProjectData,
  characters: CharacterRef[],
  scenes: SceneItem[],
  kind: Kind,
  update: UpdateProject,
  commonStyle = project.commonStylePrompt || ''
) {
  const keyFor = (id: string) => JSON.stringify([project.id, id, kind]);
  const payloads = scenes.filter((scene) => !submitting.has(keyFor(scene.id)) && !project.quickJobs.some((job) =>
    job.sceneId === scene.id && job.kind === kind && (job.status === 'queued' || job.status === 'running')
  ) && (kind !== 'video' || (scene.imageApproved && (scene.imageUrl || scene.imageMediaId)))).map((scene) => {
    const castIds = scene.characterIds ?? project.castCharacterIds ?? [project.selectedChar1Id, project.selectedChar2Id];
    const cast = characters.filter((character) => castIds.includes(character.id));
    const anchors = cast.map((character) => [character.name, character.appearance, character.faceLocked ? character.faceDescription : ''].filter(Boolean).join(' — '));
    return {
      jobId: crypto.randomUUID(), projectId: project.id, sceneId: scene.id, kind,
      preferredAccountId: project.scriptCfg.preferredAccountId || 'auto',
      aspectRatio: project.scriptCfg.aspectRatio,
      prompt: [
        commonStyle, scene.visualPrompt, ...anchors,
        project.bgMode === 'reference' ? project.bgDescription || project.bgName : '',
        // Clip dùng đúng ảnh cảnh đã duyệt: nhắc Muse dùng ảnh đính kèm làm ảnh đầu cảnh.
        // (Ảnh tham chiếu không tự đính kèm — người dùng vẫn đính kèm tay trong cửa sổ Muse.)
        kind === 'video' && scene.imageApproved ? 'Dùng ảnh tham chiếu đã đính kèm làm ảnh đầu cảnh này, giữ đúng nhân vật và bối cảnh trong ảnh.' : ''
      ].filter(Boolean).join('\n'),
      referenceImageUrl: kind === 'video' && scene.imageApproved ? scene.imageUrl : undefined,
      referenceImageMediaId: kind === 'video' && scene.imageApproved ? scene.imageMediaId : undefined,
      lockedCharacters: cast,
      lockedProductImages: scene.hasProduct ? project.product.lockedImages : [],
      backgroundRef: project.bgMode === 'reference' ? { image: project.bgImage, mediaId: project.bgMediaId } : undefined
    };
  });
  if (!payloads.length) return 0;
  const jobs: QuickJob[] = payloads.map((item) => ({
    id: item.jobId, kind, sceneId: item.sceneId, prompt: item.prompt, productId: '',
    title: (kind === 'image' ? 'Ảnh cảnh ' : 'Clip cảnh ') + scenes.find((scene) => scene.id === item.sceneId)?.index,
    status: 'queued', progress: 0, eta: '', stepText: 'Chờ tài khoản Muse'
  }));
  payloads.forEach((item) => submitting.add(keyFor(item.sceneId)));
  try {
    update(project.id, (current) => ({ ...current, quickJobs: [...current.quickJobs, ...jobs] }));
    const result = await api.museEnqueueBatch(payloads);
    if (!result.ok || result.queuedCount !== jobs.length) throw new Error('Một hoặc nhiều cảnh chưa được xếp hàng.');
    return result.queuedCount;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Không kết nối được hàng đợi Muse.';
    update(project.id, (current) => ({
      ...current, quickJobs: current.quickJobs.map((job) => jobs.some((item) => item.id === job.id) && job.status === 'queued'
        ? { ...job, status: 'failed', error: message, stepText: message } : job)
    }));
    throw error;
  } finally {
    payloads.forEach((item) => submitting.delete(keyFor(item.sceneId)));
  }
}
