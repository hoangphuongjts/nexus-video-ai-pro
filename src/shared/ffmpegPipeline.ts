export interface ClipInputSpec {
  workName: string;
  inputPath?: string;
  durationSec: number;
  hasAudio: boolean;
  muteOnMerge?: boolean;
}

export interface SubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

export interface VoiceSegmentSpec {
  workName: string;
  startSec: number;
  durationSec?: number;
  prepared?: boolean;
}

export interface MergePipelineOptions {
  clips: ClipInputSpec[];
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:3' | '3:4';
  outputProfile?: 'full-hd' | 'compact';
  playbackSpeed: number;
  voiceWorkName?: string;
  voiceInputPath?: string;
  voiceSegments?: VoiceSegmentSpec[];
  trimSilence?: boolean;
  bgmWorkName?: string;
  bgmInputPath?: string;
  bgmVolume?: number;
  originalAudioVolume?: number;
  lutFileName?: string;
  logoWorkName?: string;
  logoInputPath?: string;
  logoPos?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  srtFileName?: string;
  subStyle?: 'TikTok' | 'Cổ điển' | 'Nền đen';
  subColor?: 'Trắng' | 'Vàng';
  subSize?: 'small' | 'medium' | 'large';
  subPosition?: 'top' | 'middle' | 'bottom';
  endCardText?: string;
  fontPath?: string;
  audioProfile?: 'standard' | 'whiteboard';
  outputWorkName: string;
}

function formatSrtTime(sec: number): string {
  const totalMs = Math.round(Math.max(0, sec) * 1000);
  const h = Math.floor(totalMs / 3_600_000);
  const m = Math.floor(totalMs / 60_000) % 60;
  const whole = Math.floor(totalMs / 1000) % 60;
  const ms = totalMs % 1000;
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(whole)},${pad(ms, 3)}`;
}

export function buildSrtContent(cues: SubtitleCue[]): string {
  return cues
    .filter((c) => c.text.trim().length > 0 && c.endSec > c.startSec)
    .map((c, idx) => `${idx + 1}\n${formatSrtTime(c.startSec)} --> ${formatSrtTime(c.endSec)}\n${c.text.trim()}\n`)
    .join('\n');
}

function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/\n/g, ' ');
}

function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

const MERGE_FPS = 30;
const TRIM_VOICE_START = 'silenceremove=start_periods=1:start_threshold=-45dB';

export function mergeClipFrameCount(durationSec: number, speed: number): number {
  return Math.max(1, Math.round(durationSec * MERGE_FPS / speed));
}

export function mergeClipDuration(durationSec: number, speed: number): number {
  return mergeClipFrameCount(durationSec, speed) / MERGE_FPS;
}

/** Xây chuỗi bộ lọc `atempo` (FFmpeg giới hạn mỗi nút [0.5, 2.0]). */
function buildAtempoChain(speed: number): string {
  const clamped = Math.max(0.25, Math.min(4.0, speed));
  const steps: string[] = [];
  let rem = clamped;
  while (rem > 2.0) {
    steps.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.5) {
    steps.push('atempo=0.5');
    rem /= 0.5;
  }
  steps.push('atempo=' + rem.toFixed(2));
  return steps.join(',');
}

export function buildVoicePreparationArgs(input: string, output: string, speed: number, trimSilence: boolean): string[] {
  // Đảo tiếng để cắt đuôi bằng cùng bộ lọc, giữ nguyên các khoảng nghỉ giữa câu.
  const filters = trimSilence ? [TRIM_VOICE_START, 'areverse', TRIM_VOICE_START, 'areverse'] : [];
  if (speed !== 1) filters.push(buildAtempoChain(speed));
  return ['-i', '@work/' + input, '-vn', ...(filters.length ? ['-af', filters.join(',')] : []), '-c:a', 'pcm_s16le', '@work/' + output];
}

export function buildMergeFfmpegArgs(opts: MergePipelineOptions): { args: string[]; expectedDurationSec: number } {
  const compact = opts.outputProfile === 'compact';
  const shortSide = compact ? 720 : 1080;
  const longSide = compact ? 1280 : 1920;
  const [w, h] = opts.aspectRatio === '16:9'
    ? [longSide, shortSide]
    : opts.aspectRatio === '1:1'
      ? [shortSide, shortSide]
      : opts.aspectRatio === '4:3'
        ? [compact ? 960 : 1440, shortSide]
        : opts.aspectRatio === '3:4'
          ? [shortSide, compact ? 960 : 1440]
          : [shortSide, longSide];
  const speed = opts.playbackSpeed > 0 ? opts.playbackSpeed : 1;
  const ptsExpr = speed !== 1 ? `,setpts=${(1 / speed).toFixed(4)}*PTS` : '';
  const atempoExpr = speed !== 1 ? `,${buildAtempoChain(speed)}` : '';

  const args: string[] = [];
  const filterParts: string[] = [];

  opts.clips.forEach((c) => {
    args.push('-i', c.inputPath || `@work/${c.workName}`);
  });

  let nextInputIdx = opts.clips.length;
  const voiceSegs = (opts.voiceSegments || []).filter((v) => Boolean(v.workName));
  const voiceSegIndices: Array<VoiceSegmentSpec & { idx: number }> = [];
  if (voiceSegs.length > 0) {
    for (const seg of voiceSegs) {
      voiceSegIndices.push({ ...seg, idx: nextInputIdx++, startSec: Math.max(0, seg.startSec || 0) });
      args.push('-i', `@work/${seg.workName}`);
    }
  }
  const voiceInput = opts.voiceInputPath || (opts.voiceWorkName ? `@work/${opts.voiceWorkName}` : '');
  const voiceIdx = voiceSegIndices.length === 0 && voiceInput ? nextInputIdx++ : -1;
  if (voiceIdx >= 0) args.push('-i', voiceInput);

  const bgmInput = opts.bgmInputPath || (opts.bgmWorkName ? `@work/${opts.bgmWorkName}` : '');
  const bgmIdx = bgmInput ? nextInputIdx++ : -1;
  if (bgmInput) args.push('-stream_loop', '-1', '-i', bgmInput);

  const logoInput = opts.logoInputPath || (opts.logoWorkName ? `@work/${opts.logoWorkName}` : '');
  const logoIdx = logoInput ? nextInputIdx++ : -1;
  if (logoInput) args.push('-i', logoInput);

  let baseDurationSec = 0;
  const clipVolume = Number.isFinite(opts.originalAudioVolume) ? Math.max(0, Math.min(1, opts.originalAudioVolume!)) : 1;
  const clipVolumeFilter = clipVolume === 1 ? '' : `,volume=${clipVolume.toFixed(3)}`;
  opts.clips.forEach((c, i) => {
    const frames = mergeClipFrameCount(c.durationSec, speed);
    const effDur = frames / MERGE_FPS;
    baseDurationSec += effDur;
    filterParts.push(
      `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,setpts=PTS-STARTPTS${ptsExpr},fps=${MERGE_FPS},tpad=stop_mode=clone:stop=-1,trim=end_frame=${frames},setpts=PTS-STARTPTS[v${i}]`
    );
    if (c.hasAudio && !c.muteOnMerge) {
      filterParts.push(
        `[${i}:a]aformat=sample_rates=44100:channel_layouts=stereo${atempoExpr}${clipVolumeFilter},apad,atrim=duration=${effDur.toFixed(6)},asetpts=PTS-STARTPTS[a${i}]`
      );
    } else {
      filterParts.push(
        `anullsrc=channel_layout=stereo:sample_rate=44100:duration=${effDur.toFixed(6)}[a${i}]`
      );
    }
  });

  const concatInputs = opts.clips.map((_, i) => `[v${i}][a${i}]`).join('');
  filterParts.push(`${concatInputs}concat=n=${opts.clips.length}:v=1:a=1[cv][ca]`);

  let currentV = 'cv';
  let totalDurationSec = baseDurationSec;

  if (opts.lutFileName) {
    if (!/^[a-zA-Z0-9_-]+\.cube$/.test(opts.lutFileName)) throw new Error('Tên tệp LUT không hợp lệ.');
    filterParts.push(`[${currentV}]lut3d=file=${opts.lutFileName}[vlut]`);
    currentV = 'vlut';
  }

  if (opts.srtFileName) {
    const colorHex = opts.subColor === 'Vàng' ? '&H0000FFFF' : '&H00FFFFFF';
    const borderStyle = opts.subStyle === 'Nền đen' ? 3 : 1;
    const outline = opts.subStyle === 'TikTok' ? 2 : 1;
    const fontSize = opts.subSize === 'small' ? 14 : opts.subSize === 'large' ? 23 : 18;
    const alignment = opts.subPosition === 'top' ? 8 : opts.subPosition === 'middle' ? 5 : 2;
    const style = `FontSize=${fontSize},PrimaryColour=${colorHex},BorderStyle=${borderStyle},Outline=${outline},Alignment=${alignment},MarginV=36`;
    filterParts.push(`[${currentV}]subtitles=${opts.srtFileName}:force_style='${style}'[vsub]`);
    currentV = 'vsub';
  }

  if (logoIdx >= 0) {
    const posMap: Record<string, string> = {
      'top-left': '24:24',
      'top-right': 'W-w-24:24',
      'bottom-left': '24:H-h-24',
      'bottom-right': 'W-w-24:H-h-24'
    };
    const xy = posMap[opts.logoPos || 'top-right'] || 'W-w-24:24';
    filterParts.push(`[${logoIdx}:v]scale=140:-1[logoscaled]`);
    filterParts.push(`[${currentV}][logoscaled]overlay=${xy}[vlogo]`);
    currentV = 'vlogo';
  }

  if (opts.endCardText && opts.endCardText.trim()) {
    const endStart = baseDurationSec;
    totalDurationSec = Number((baseDurationSec + 2.5).toFixed(2));
    const fontArg = opts.fontPath ? `fontfile='${escapeFilterPath(opts.fontPath)}':` : '';
    const txt = escapeDrawtext(opts.endCardText.trim());
    filterParts.push(
      `[${currentV}]tpad=stop_mode=clone:stop_duration=2.5,drawbox=enable='gte(t,${endStart.toFixed(2)})':color=black@0.72:t=fill,drawtext=${fontArg}text='${txt}':fontcolor=white:fontsize=46:x=(w-text_w)/2:y=(h-text_h)/2:enable='gte(t,${endStart.toFixed(2)})'[vend]`
    );
    currentV = 'vend';
  }

  // Audio mixing: always pad to totalDurationSec so shorter voiceover NEVER truncates video
  const audioStreams: string[] = [];
  filterParts.push(`[ca]apad=whole_dur=${totalDurationSec.toFixed(3)}[capad]`);
  audioStreams.push('[capad]');

  if (voiceSegIndices.length > 0) {
    const segPads: string[] = [];
    const sil = opts.trimSilence
      ? 'silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_duration=0.4:stop_threshold=-45dB,'
      : '';
    voiceSegIndices.forEach((vs, k) => {
      const delayMs = Math.max(0, Math.round(vs.startSec * 1000));
      const delayFilter = delayMs > 0 ? `,adelay=${delayMs}|${delayMs}` : '';
      const voiceFilters = vs.prepared ? '' : atempoExpr;
      const durationFilter = vs.prepared && vs.durationSec ? ',atrim=duration=' + vs.durationSec.toFixed(6) : '';
      filterParts.push(
        `[${vs.idx}:a]${vs.prepared ? '' : sil}aformat=sample_rates=44100:channel_layouts=stereo${voiceFilters}${durationFilter}${delayFilter}[vseg${k}]`
      );
      segPads.push(`[vseg${k}]`);
    });
    if (segPads.length === 1) {
      filterParts.push(`${segPads[0]}apad=whole_dur=${totalDurationSec.toFixed(3)}[vopad]`);
    } else {
      filterParts.push(
        `${segPads.join('')}amix=inputs=${segPads.length}:duration=longest:normalize=0,apad=whole_dur=${totalDurationSec.toFixed(3)}[vopad]`
      );
    }
    audioStreams.push('[vopad]');
  } else if (voiceIdx >= 0) {
    const sil = opts.trimSilence
      ? 'silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_duration=0.4:stop_threshold=-45dB,'
      : '';
    filterParts.push(
      `[${voiceIdx}:a]${sil}aformat=sample_rates=44100:channel_layouts=stereo${atempoExpr},apad=whole_dur=${totalDurationSec.toFixed(3)}[vopad]`
    );
    audioStreams.push('[vopad]');
  }

  if (bgmIdx >= 0) {
    const vol = typeof opts.bgmVolume === 'number' ? opts.bgmVolume : 0.2;
    filterParts.push(
      `[${bgmIdx}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${vol.toFixed(2)}[bgmv]`
    );
    audioStreams.push('[bgmv]');
  }

  const targetLufs = opts.audioProfile === 'whiteboard' ? -16 : -14;

  // loudnorm can output non-finite samples on silence shorter than its three-second window.
  // Pad the analysis input only; the output's -t still follows the actual video duration.
  const loudnorm = (totalDurationSec < 3.1 ? 'apad=whole_dur=3.1,' : '') + `loudnorm=I=${targetLufs}:TP=-1.5:LRA=11`;
  const audioInput = audioStreams.length === 1 ? audioStreams[0]
    : `${audioStreams.join('')}amix=inputs=${audioStreams.length}:duration=first:normalize=0,`;
  filterParts.push(`${audioInput}${loudnorm}[aout]`);

  args.push(
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    `[${currentV}]`,
    '-map',
    '[aout]',
    '-t',
    totalDurationSec.toFixed(3),
    '-c:v',
    'libx264',
    ...(compact ? ['-b:v', '1100k'] : ['-crf', '18']),
    '-preset',
    'fast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    compact ? '160k' : '192k',
    '-ar',
    compact ? '44100' : '48000',
    '-movflags',
    '+faststart',
    `@work/${opts.outputWorkName}`
  );

  return { args, expectedDurationSec: Number(totalDurationSec.toFixed(2)) };
}
