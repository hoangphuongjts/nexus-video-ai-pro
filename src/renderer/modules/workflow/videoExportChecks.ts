import type { MergeConfig } from '../../core/AppContext';
import { getStudioSceneDialogue } from './studioDialogueVoice';

type Clip = Partial<Parameters<typeof getStudioSceneDialogue>[0]> & { label: string; muteOnMerge?: boolean };

export function getVideoExportChecks(
  config: Pick<MergeConfig, 'voiceSource' | 'manualVoiceFile' | 'manualVoiceMediaId' | 'caption' | 'coverImageUrl'>,
  clips: Clip[],
  missingCount: number,
  hasDialogue: boolean,
  requireAllClips: boolean
) {
  const requested = config.voiceSource ?? 'auto';
  const hasManual = Boolean(config.manualVoiceFile || config.manualVoiceMediaId);
  const spokenClips = clips.filter((clip) => getStudioSceneDialogue({ ...clip, dialogue: clip.dialogue ?? '' }).length > 0);
  const source = requested === 'auto' ? (hasManual ? 'file' : hasDialogue && spokenClips.length ? 'tts' : 'clip') : requested;
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!clips.length) errors.push('Chưa chọn clip để ghép.');
  if (missingCount > 0) {
    (requireAllClips ? errors : warnings).push(`Thiếu ${missingCount} clip cảnh.`);
  }
  if (source === 'file' && !hasManual) errors.push('Chưa nạp tệp giọng đọc.');
  if (source === 'tts' && !spokenClips.length) errors.push('Chưa có lời thoại để tạo giọng.');
  if (source === 'tts' && spokenClips.length && spokenClips.length < clips.length) {
    warnings.push(`${clips.length - spokenClips.length} clip không có lời thoại để đọc.`);
  }
  if (!config.caption?.trim()) warnings.push('Chưa có caption đi kèm.');
  if (!config.coverImageUrl) warnings.push('Chưa có ảnh bìa đi kèm.');
  return { source, errors, warnings };
}

export function canUseAutomaticVoice(provider: string, endpoint?: string): boolean {
  if (provider === 'windows') return true;
  if ((provider !== 'cit' && provider !== 'vieneu') || !endpoint) return false;
  try {
    const url = new URL(endpoint);
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      !url.username && !url.password;
  } catch {
    return false;
  }
}
