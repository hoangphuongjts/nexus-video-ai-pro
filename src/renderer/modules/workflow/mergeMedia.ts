interface MediaProbe {
  ok: boolean;
  durationSec?: number;
  hasAudio?: boolean;
  hasVideo?: boolean;
  error?: string;
}

export async function probeMergeInput(
  ffmpeg: { probeDuration: (target: string) => Promise<MediaProbe> },
  workName: string,
  label: string,
  kind: 'audio' | 'video',
  inputPath?: string
): Promise<{ durationSec: number; hasAudio: boolean }> {
  const probe = await ffmpeg.probeDuration(inputPath || '@work/' + workName);
  const durationSec = probe?.durationSec;
  if (!probe?.ok || durationSec === undefined || !Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error(label + ': ' + (probe?.error || 'Không đọc được thời lượng tệp.'));
  }
  if (kind === 'audio' ? !probe.hasAudio : !probe.hasVideo) {
    throw new Error(label + ': Tệp không có luồng ' + (kind === 'audio' ? 'âm thanh.' : 'hình ảnh video.'));
  }
  return { durationSec, hasAudio: Boolean(probe.hasAudio) };
}

export function fitVoiceToScene(startSec: number, measuredSec: number, sceneEndSec: number, label: string): number {
  const timeLeft = sceneEndSec - startSec;
  // FFmpeg báo thời lượng đã làm tròn đến centigiây.
  if (timeLeft <= 0 || measuredSec > timeLeft + 0.01) {
    throw new Error(label + ': lời thoại dài hơn thời gian còn lại của cảnh. Hãy rút ngắn lời thoại hoặc dùng clip dài hơn.');
  }
  return Math.min(measuredSec, timeLeft);
}
