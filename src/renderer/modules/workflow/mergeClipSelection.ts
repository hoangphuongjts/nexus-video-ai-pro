import type { CapturedProjectClip, ProjectSceneLike, SceneDialogueLine } from '../../../shared/projectState';

interface MergeClip {
  workName: string;
  label: string;
  muteOnMerge?: boolean;
  dialogue?: string;
  sceneIndex?: number;
  dialogueLines?: SceneDialogueLine[];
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
      workName, label: "Cảnh " + scene.index, sceneIndex: scene.index,
      muteOnMerge: scene.muteOnMerge, dialogue: scene.dialogue, dialogueLines: scene.dialogueLines
    });
  }

  if (!filter) {
    for (const clip of capturedClips) {
      if (!clip.workName || assignedNames.has(clip.workName) || seen.has(clip.workName)) continue;
      seen.add(clip.workName);
      extras.push(clip);
      if (clip.includeInMerge) clips.push({ workName: clip.workName, label: clip.name || clip.workName });
    }
  }

  return { clips, extras, scopedScenes, missingScenes: scopedScenes.filter((scene) => !scene.videoWorkName) };
}
