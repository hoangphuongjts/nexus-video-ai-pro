import type { CompletedVideoItem, ProjectData } from '../../core/AppContext';

const calendarKey = (date: Date): string =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');

export function summarizeArchive(videos: CompletedVideoItem[], projects: ProjectData[], now = new Date()) {
  const days = Array.from({ length: 14 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (13 - index));
    return { key: calendarKey(date), label: date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }), count: 0 };
  });
  const daysByKey = new Map(days.map((day) => [day.key, day]));
  const durations = { script: [] as number[], image: [] as number[], video: [] as number[], voice: [] as number[], merge: [] as number[] };
  const addMeasure = (values: number[], duration: unknown) => {
    if (typeof duration === 'number' && Number.isFinite(duration) && duration >= 0) values.push(duration);
  };
  for (const video of videos) {
    const day = daysByKey.get(calendarKey(new Date(video.createdAt)));
    if (day) day.count++;
    addMeasure(durations.voice, video.voiceDurationMs);
    addMeasure(durations.merge, video.mergeDurationMs);
  }

  const accounts = new Map<string, { id: string; active: number; done: number; failed: number; other: number }>();
  for (const project of projects) {
    for (const sample of project.scriptResponseTimings || []) addMeasure(durations.script, sample.durationMs);
    for (const job of project.quickJobs || []) {
      const id = job.accountId || job.laneId?.split('~')[0];
      if (id && job.status !== 'queued') {
        const account = accounts.get(id) || { id, active: 0, done: 0, failed: 0, other: 0 };
        if (job.status === 'running') account.active++;
        else if (job.status === 'done') account.done++;
        else if (job.status === 'failed') account.failed++;
        else account.other++;
        accounts.set(id, account);
      }
      if (job.status === 'done' && job.kind && typeof job.startedAtMs === 'number' && typeof job.finishedAtMs === 'number') {
        addMeasure(durations[job.kind], job.finishedAtMs - job.startedAtMs);
      }
    }
  }
  const stages = [
    { label: 'AI trả kịch bản', values: durations.script },
    { label: 'Tạo ảnh Muse', values: durations.image },
    { label: 'Tạo clip Muse', values: durations.video },
    { label: 'Tổng hợp và xử lý giọng', values: durations.voice },
    { label: 'Ghép phim FFmpeg', values: durations.merge }
  ].map(({ label, values }) => ({
    label, count: values.length,
    seconds: values.length ? values.reduce((total, value) => total + value, 0) / values.length / 1000 : undefined
  }));
  return {
    days, today: days[13].count, lastSevenDays: days.slice(-7).reduce((total, day) => total + day.count, 0),
    accounts: [...accounts.values()], stages
  };
}
