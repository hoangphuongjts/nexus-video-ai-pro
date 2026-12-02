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
  kind: 'audio' | 'video'
): Promise<{ durationSec: number; hasAudio: boolean }> {
  const probe = await ffmpeg.probeDuration('@work/' + workName);
  const durationSec = probe?.durationSec;
  if (!probe?.ok || durationSec === undefined || !Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error(label + ': ' + (probe?.error || 'Không đọc được thời lượng tệp.'));
  }
  if (kind === 'audio' ? !probe.hasAudio : !probe.hasVideo) {
    throw new Error(label + ': Tệp không có luồng ' + (kind === 'audio' ? 'âm thanh.' : 'hình ảnh video.'));
  }
  return { durationSec, hasAudio: Boolean(probe.hasAudio) };
}
