import type { CapturedProjectClip, ProjectSceneLike, SceneDialogueLine } from '../../../shared/projectState';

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
    key: string; productTitle: string; variantIndex: number; sceneIds: string[]; ready: boolean;
  }>();
  for (const scene of scenes) {
    const productTitle = scene.quickProductTitle?.trim();
    const variantIndex = scene.quickVariantIndex;
    if (!productTitle || typeof variantIndex !== 'number' || !Number.isInteger(variantIndex) || variantIndex < 1) continue;
    const key = JSON.stringify([productTitle, variantIndex]);
    const group = groups.get(key);
    if (group) {
      group.sceneIds.push(scene.id);
      group.ready = group.ready && Boolean(scene.videoWorkName);
    } else {
      groups.set(key, { key, productTitle, variantIndex, sceneIds: [scene.id], ready: Boolean(scene.videoWorkName) });
    }
  }
  return [...groups.values()];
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
  const clips: MergeClip[] = [];
  const extras: CapturedProjectClip[] = [];
  const seen = new Set<string>();

  for (const scene of scopedScenes) {
    const workName = scene.videoWorkName;
    if (!workName || seen.has(workName) || (!filter && excluded.has(scene.id))) continue;
    seen.add(workName);
    clips.push({
      workName, mediaId: scene.videoMediaId, label: "Cảnh " + scene.index, sceneIndex: scene.index,
      muteOnMerge: scene.muteOnMerge, dialogue: scene.dialogue, dialogueLines: scene.dialogueLines
    });
  }

  if (!filter) {
    for (const clip of capturedClips) {
      if (!clip.workName || clip.sceneId || assignedNames.has(clip.workName) || seen.has(clip.workName)) continue;
      seen.add(clip.workName);
      extras.push(clip);
      if (clip.includeInMerge) clips.push({ workName: clip.workName, mediaId: clip.mediaId, label: clip.name || clip.workName });
    }
  }

  return { clips, extras, scopedScenes, missingScenes: scopedScenes.filter((scene) => !scene.videoWorkName) };
}
