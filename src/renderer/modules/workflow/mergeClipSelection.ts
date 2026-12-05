import { hasSceneVideo, type CapturedProjectClip, type ProjectSceneLike, type SceneDialogueLine } from '../../../shared/projectState';

interface MergeClip {
  workName: string;
  mediaId?: string;
  label: string;
  muteOnMerge?: boolean;
  dialogue?: string;
  sceneIndex?: number;
  dialogueLines?: SceneDialogueLine[];
}

export function getQuickMergeVariants(scenes: ProjectSceneLike[]) {
  const groups = new Map<string, {
    key: string; productId?: string; productTitle: string; variantIndex: number; sceneIds: string[]; ready: boolean;
  }>();
  for (const scene of scenes) {
    const productTitle = scene.quickProductTitle?.trim();
    const variantIndex = scene.quickVariantIndex;
    if (!productTitle || typeof variantIndex !== 'number' || !Number.isInteger(variantIndex) || variantIndex < 1) continue;
    const productId = scene.quickProductId;
    const key = JSON.stringify(productId ? ['product', productId, variantIndex] : [productTitle, variantIndex]);
    const group = groups.get(key);
    if (group) {
      group.sceneIds.push(scene.id);
      group.ready = group.ready && hasSceneVideo(scene);
    } else {
      groups.set(key, { key, productId, productTitle, variantIndex, sceneIds: [scene.id], ready: hasSceneVideo(scene) });
    }
  }
  return [...groups.values()];
}

export function getQuickRunExportVariants(scenes: ProjectSceneLike[], sceneIds: string[]) {
  const ids = new Set(sceneIds);
  const scopedScenes = scenes.filter(({ id }) => ids.has(id));
  if (!ids.size || scopedScenes.length !== ids.size) return [];
  const variants = getQuickMergeVariants(scopedScenes);
  return variants.reduce((count, variant) => count + variant.sceneIds.length, 0) === ids.size ? variants : [];
}

export function getMergeClipSelection(
  scenes: ProjectSceneLike[],
  capturedClips: CapturedProjectClip[],
  sceneIds?: string[],
  excludedSceneIds: string[] = []
) {
  const filter = sceneIds ? new Set(sceneIds) : undefined;
  const excluded = new Set(excludedSceneIds);
  const scopedScenes = scenes.filter((scene) => !filter || filter.has(scene.id));
  const assignedNames = new Set(scenes.map((scene) => scene.videoWorkName).filter(Boolean));
  const assignedMedia = new Set(scenes.map((scene) => scene.videoMediaId).filter(Boolean));
  const clips: MergeClip[] = [];
  const extras: CapturedProjectClip[] = [];
  const seen = new Set<string>();

  for (const scene of scopedScenes) {
    const workName = scene.videoWorkName || '';
    if (!hasSceneVideo(scene) || (!filter && excluded.has(scene.id))) continue;
    const keys = [workName, scene.videoMediaId && 'media:' + scene.videoMediaId].filter(Boolean);
    if (keys.some((key) => seen.has(key))) continue;
    keys.forEach((key) => seen.add(key));
    clips.push({
      workName, mediaId: scene.videoMediaId, label: "Cảnh " + scene.index, sceneIndex: scene.index,
      muteOnMerge: scene.muteOnMerge, dialogue: scene.dialogue, dialogueLines: scene.dialogueLines
    });
  }

  if (!filter) {
    for (const clip of capturedClips) {
      if (!clip.workName || clip.sceneId || assignedNames.has(clip.workName) || assignedMedia.has(clip.mediaId) || seen.has(clip.workName)) continue;
      seen.add(clip.workName);
      extras.push(clip);
      if (clip.includeInMerge) clips.push({ workName: clip.workName, mediaId: clip.mediaId, label: clip.name || clip.workName });
    }
  }

  return { clips, extras, scopedScenes, missingScenes: scopedScenes.filter((scene) => !hasSceneVideo(scene)) };
}
