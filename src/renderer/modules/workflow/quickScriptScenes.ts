import { scriptTemplateScene } from './scriptTemplates';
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
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:3' | '3:4';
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

type LocalQuickVideoOptions = {
  template: string;
  cameraMode: string;
  visualStyle: string;
  mood: string;
  hookType?: string;
  language: string;
  idea?: string;
  description?: string;
  note?: string;
  price?: string;
  variant: number;
};

export async function prepareQuickVideoScenes(
  options: QuickScriptOptions,
  local: LocalQuickVideoOptions,
  signal: AbortSignal,
  onFallback: (error: unknown) => void
) {
  signal.throwIfAborted();
  try {
    return await generateQuickScriptScenes(options);
  } catch (error) {
    signal.throwIfAborted();
    if (!Number.isSafeInteger(options.count) || options.count < 1) throw error;
    onFallback(error);
    const { count, hasDialogue, productTitle, validCharacterIds } = options;
    const dialogue = local.language === 'English'
      ? ['Let’s take a closer look.', 'Here are the details up close.', 'See if this fits what you need.']
      : ['Cùng xem kỹ mẫu này nhé.', 'Đây là các chi tiết khi nhìn gần.', 'Bạn xem mẫu này có hợp nhu cầu của mình không nhé.'];
    const localSpeech = hasDialogue && ['English', 'Tiếng Việt', 'Tự nhận theo ý tưởng'].includes(local.language);
    const frames = ['cận chi tiết', 'trung cảnh', 'góc nghiêng', 'toàn cảnh'];
    return Array.from({ length: count }, (_, index) => {
      const beat = index === 0 ? 0 : index === count - 1 ? 2 : 1;
      const frame = frames[(index + local.variant - 1) % frames.length];
      return {
        index: index + 1,
        durationSec: 10,
        visualPrompt: [
          `Cảnh ${index + 1}/${count}, ${options.aspectRatio}. ${scriptTemplateScene(local.template, index, count)}.`,
          `Góc máy: ${frame}. ${local.cameraMode === 'POV' ? 'Góc nhìn ngôi thứ nhất, chỉ thấy tay nếu cần, không lộ người dẫn.' : 'Dùng nhân vật đã chọn nếu có.'}`,
          `Giữ đúng sản phẩm theo ảnh tham chiếu. Phong cách: ${local.visualStyle}. Biểu cảm: ${local.mood}.`,
          index === 0 && local.hookType ? `Kiểu mở đầu: ${local.hookType}.` : '',
          local.idea ? `Ý tưởng: ${local.idea}.` : '',
          local.note ? `Lưu ý: ${local.note}.` : '',
          `Sản phẩm: ${productTitle}. ${local.description?.slice(0, 450) || ''}`,
          local.price ? `Giá đã đọc: ${local.price}.` : 'Không nhắc giá.',
          'Chỉ dùng chi tiết có trong tư liệu. Không tự thêm công dụng, chất liệu hoặc ưu đãi.'
        ].filter(Boolean).join(' '),
        dialogue: localSpeech ? dialogue[beat] : '',
        characterIds: local.cameraMode === 'POV' ? undefined : validCharacterIds,
        hasProduct: true,
        muteOnMerge: false,
        imageApproved: false,
        status: 'pending' as const
      };
    });
  }
}
