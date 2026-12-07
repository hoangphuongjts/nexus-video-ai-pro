import type { ProjectData, SceneItem } from '../../core/AppContext';
import { resolveCastIds } from '../../../shared/projectState';
import { startStudioAutoRun } from './studioAutoCreate';

function readScenes(script: string): Pick<SceneItem, 'visualPrompt' | 'dialogue' | 'durationSec' | 'hasProduct'>[] {
  const text = script.trim();
  const json = text.replace(/^```(?:json)?\s*|\s*```$/gi, '');
  if (json.startsWith('{')) {
    const { scenes } = JSON.parse(json);
    if (Array.isArray(scenes) && scenes.length && scenes.every((scene) => typeof scene?.visualPrompt === 'string' && scene.visualPrompt.trim())) {
      return scenes.map((scene) => ({
        visualPrompt: scene.visualPrompt.trim(),
        dialogue: typeof scene.dialogue === 'string' ? scene.dialogue : '',
        durationSec: Number.isFinite(scene.durationSec) && scene.durationSec > 0 ? scene.durationSec : undefined,
        hasProduct: scene.hasProduct !== false
      }));
    }
    return [];
  }

  const scenes = new Map<number, { visualPrompt: string; dialogue: string; hasProduct: boolean }>();
  let current: ReturnType<typeof scenes.get>;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^\s*(?:#{1,6}\s*|[-*]\s*)?Cảnh\s+(\d+)\s*(?:\((hình|thoại)\))?\s*:\s*(.*)$/i.exec(line);
    if (heading) {
      const [, number, label, value] = heading;
      const index = Number(number);
      current = scenes.get(index) ?? { visualPrompt: '', dialogue: '', hasProduct: true };
      scenes.set(index, current);
      if (label?.toLowerCase() === 'thoại' || /^["“]/.test(value) && !label) {
        current.dialogue = value.replace(/^["“]|["”]$/g, '');
      } else {
        current.visualPrompt = value;
      }
    } else if (current && line.trim()) {
      current.visualPrompt = [current.visualPrompt, line.trim()].filter(Boolean).join('\n');
    }
  }
  const ordered = [...scenes.entries()].sort(([a], [b]) => a - b).map(([, scene]) => scene);
  return ordered.every(({ visualPrompt }) => visualPrompt.trim()) ? ordered : [];
}

export function buildCloneProductions(
  source: ProjectData,
  createProject: (id: string, name: string, mode: 'detail') => ProjectData,
  existingProjects: ProjectData[] = []
): ProjectData[] {
  const backgrounds = source.cloneBackgrounds?.length ? source.cloneBackgrounds : [undefined];
  return source.cloneProducts.filter((product) => product.title.trim() && product.scriptText.trim()).flatMap((product) => {
    const pendingBackgrounds = backgrounds.filter((background) =>
      !hasCloneProduction(existingProjects, source.id, product.id, background?.id));
    if (!pendingBackgrounds.length) return [];
    let drafts: ReturnType<typeof readScenes>;
    try {
      drafts = readScenes(product.scriptText);
    } catch {
      drafts = [];
    }
    if (!drafts.length) throw new Error(
      'Kịch bản của ' + product.title + ' cần ít nhất một mô tả theo mẫu “Cảnh 1 (hình): …”.'
    );
    return pendingBackgrounds.map((background) => {
      const id = 'proj-' + crypto.randomUUID();
      const title = product.title.trim();
      const project = createProject(id, background ? title + ' · ' + background.description : title, 'detail');
      const scenes: SceneItem[] = drafts.map((draft, index) => ({
        ...draft,
        dialogue: source.scriptCfg.hasDialogue ? draft.dialogue : '',
        id: crypto.randomUUID(),
        index: index + 1,
        imageApproved: false,
        muteOnMerge: false,
        status: 'pending'
      }));
      const sceneIds = scenes.map((scene) => scene.id);
      return {
        ...project,
        product: {
          ...project.product, title, url: product.url ?? '', price: product.price,
          description: product.description ?? '', images: product.images, lockedImages: product.selectedImages
        },
        scriptCfg: { ...source.scriptCfg },
        mergeCfg: { ...source.mergeCfg },
        commonStylePrompt: source.commonStylePrompt,
        castCharacterIds: source.scriptCfg.cameraMode === 'POV' ? [] : resolveCastIds(source),
        bgMode: background ? 'reference' : source.bgMode,
        bgName: background ? '' : source.bgName,
        bgDescription: background?.description ?? source.bgDescription,
        bgImage: background ? '' : source.bgImage,
        bgMediaId: background ? background.mediaId ?? '' : source.bgMediaId,
        scenes,
        studioStep: 'step2',
        studioAutoRun: { ...startStudioAutoRun(crypto.randomUUID(), []), sceneIds, autoApproveImages: true },
        cloneProduction: { parentId: source.id, productId: product.id, backgroundId: background?.id, sceneIds }
      };
    });
  });
}

export function hasCloneProduction(projects: ProjectData[], parentId: string, productId: string, backgroundId?: string): boolean {
  return projects.some(({ cloneProduction }) =>
    cloneProduction?.parentId === parentId && cloneProduction.productId === productId &&
    cloneProduction.backgroundId === backgroundId);
}
