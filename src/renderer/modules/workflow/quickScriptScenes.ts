import { validateCreateScenesPayload } from '../../../shared/projectState';

const SCENES_PER_REQUEST = 20;

export function parseQuickSceneCount(raw: string): number | undefined {
  if (!/^\d+$/.test(raw)) return;
  const count = Number(raw);
  return Number.isSafeInteger(count) && count > 0 ? count : undefined;
}

type QuickScriptOptions = {
  count: number;
  productTitle: string;
  direction: string[];
  aspectRatio: '9:16' | '16:9';
  hasDialogue: boolean;
  validCharacterIds: string[];
  generate: (prompt: string) => Promise<{ ok: boolean; text?: string; error?: string }>;
};

export async function generateQuickScriptScenes(options: QuickScriptOptions) {
  const { count, productTitle, direction, aspectRatio, hasDialogue, validCharacterIds, generate } = options;
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('Số cảnh phải là số nguyên dương.');
  const scenes: NonNullable<ReturnType<typeof validateCreateScenesPayload>['normalizedScenes']> = [];
  for (let start = 1; start <= count; start += SCENES_PER_REQUEST) {
    const partCount = Math.min(SCENES_PER_REQUEST, count - start + 1);
    const end = start + partCount - 1;
    const range = count > SCENES_PER_REQUEST ? ' (cảnh ' + start + '–' + end + ')' : '';
    const previous = scenes[scenes.length - 1];
    const prompt = [
      'Viết đúng ' + partCount + ' cảnh cho video sản phẩm "' + productTitle + '", tỷ lệ ' + aspectRatio + '.',
      range ? 'Video có tổng cộng ' + count + ' cảnh. Lượt này chỉ viết cảnh ' + start + ' đến ' + end + '.' : '',
      previous ? 'Nối tiếp cảnh trước: ' + previous.visualPrompt.slice(0, 450) + ' | Thoại: ' + previous.dialogue.slice(0, 200) : '',
      end < count ? 'Giữ mạch để tiếp tục ở phần sau. Chưa kết thúc video.' : '',
      ...direction,
      'Chỉ trả JSON với action create_scenes, aspectRatio, scenes gồm visualPrompt, dialogue, durationSec và hasProduct.'
    ].filter(Boolean).join('\n');
    const result = await generate(prompt);
    const label = productTitle + range;
    if (!result?.ok || !result.text) throw new Error(label + ': ' + (result?.error || 'Không nhận được kịch bản AI.'));
    let payload: unknown;
    try { payload = JSON.parse(result.text); }
    catch { throw new Error(label + ': AI trả về JSON không hợp lệ.'); }
    const checked = validateCreateScenesPayload(payload, { expectedAspectRatio: aspectRatio, hasDialogue, validCharacterIds });
    if (!checked.ok || checked.normalizedScenes?.length !== partCount) {
      throw new Error(label + ': ' + (checked.errors[0] || 'Kịch bản cần đúng ' + partCount + ' cảnh.'));
    }
    scenes.push(...checked.normalizedScenes.map((scene, index) => ({ ...scene, index: start + index })));
  }
  return scenes;
}
