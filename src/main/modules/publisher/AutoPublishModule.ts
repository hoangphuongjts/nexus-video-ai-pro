import fs from 'fs';
import type { IpcMain } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { ConfigStore } from '../../core/ConfigStore';
import type { SecretStore } from '../../core/SecretStore';
import { showNotification } from '../../core/SysUtils';

export interface PublishItem {
  id: string;
  title: string;
  description: string;
  hashtags: string;
  videoPath: string;
  platform: 'facebook' | 'tiktok' | 'youtube';
  scheduledAt: string;
  status: 'queued' | 'publishing' | 'ready_1tap' | 'published' | 'failed';
  externalPostId?: string;
  metrics?: { views: number; likes: number; comments: number };
  error?: string;
}

export class AutoPublishModule implements AppModule {
  id = 'autopublish';
  version = '1.0.0';
  private store!: ConfigStore;
  private secrets?: SecretStore;
  private timer: NodeJS.Timeout | null = null;
  private inFlightIds = new Set<string>();

  init(container: Container): void {
    this.store = container.resolve<ConfigStore>('store');
    try { this.secrets = container.resolve<SecretStore>('secretStore'); } catch {}
    container.register('autoPublishModule', this);
    this._recoverInterruptedPublishing();
    this.timer = setInterval(() => this._tickScheduler(), 30000);
  }

  private _recoverInterruptedPublishing(): void {
    const queue = this.listQueue();
    let changed = false;
    for (const item of queue) {
      if (item.status === 'publishing') {
        item.status = 'failed';
        item.error = 'Tiến trình đăng bị gián đoạn khi tắt app — kiểm tra nền tảng trước khi thử lại';
        changed = true;
      }
    }
    if (changed) this._saveQueue(queue);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('publish:list', () => this.listQueue());
    ipcMain.handle('publish:add', (_e, item: Omit<PublishItem, 'id' | 'status'>) => this.addToQueue(item));
    ipcMain.handle('publish:remove', (_e, id: string) => this.removeFromQueue(id));
    ipcMain.handle('publish:runNow', (_e, id: string) => this.publishItem(id));
    ipcMain.handle('publish:syncMetrics', (_e, id: string) => this.syncFacebookMetrics(id));
  }

  listQueue(): PublishItem[] {
    return this.store.get<PublishItem[]>('publish:queue') || [];
  }

  private _saveQueue(items: PublishItem[]): void {
    this.store.set('publish:queue', items);
  }

  addToQueue(input: Omit<PublishItem, 'id' | 'status'>) {
    const item: PublishItem = {
      ...input,
      id: `pub-${Date.now()}`,
      status: 'queued',
      metrics: { views: 0, likes: 0, comments: 0 }
    };
    const next = [item, ...this.listQueue()];
    this._saveQueue(next);
    return { ok: true, item };
  }

  removeFromQueue(id: string) {
    const next = this.listQueue().filter((x) => x.id !== id);
    this._saveQueue(next);
    return { ok: true };
  }

  private async _tickScheduler() {
    const now = Date.now();
    const queue = this.listQueue();
    for (const item of queue) {
      if (item.status === 'queued' && item.scheduledAt && new Date(item.scheduledAt).getTime() <= now) {
        await this.publishItem(item.id);
      }
    }
  }

  async publishItem(id: string) {
    if (this.inFlightIds.has(id)) {
      return { ok: false, duplicatePrevented: true, error: 'Bài đăng đang được gửi lên, bỏ qua yêu cầu trùng lặp' };
    }
    const queue = this.listQueue();
    const item = queue.find((x) => x.id === id);
    if (!item) return { ok: false, error: 'Không tìm thấy bài trong hàng đợi' };
    if (item.status === 'publishing' || item.status === 'published') {
      return { ok: false, duplicatePrevented: true, error: `Bài đã ở trạng thái "${item.status}", không gửi lại` };
    }

    if (item.platform === 'tiktok') {
      item.status = 'ready_1tap';
      this._saveQueue(queue);
      showNotification('TikTok sẵn sàng đăng (1 chạm)', `${item.title} — Đã chuẩn bị sẵn caption & hashtag.`);
      return { ok: true, mode: 'semi_auto_1tap', item };
    }

    const endpoints = this.store.get<{ fbBase?: string; ytUploadUrl?: string }>('publish:endpoints') || {};
    this.inFlightIds.add(id);
    item.status = 'publishing';
    item.error = undefined;
    this._saveQueue(queue);

    try {
      if (item.platform === 'youtube') {
        const ytCfg = this.store.get<{ privacyStatus?: string }>('publish:youtube') || {};
        const ytToken = this.secrets?.getSecret('publish.yt.accessToken') || '';
        if (!ytToken) {
          throw new Error(
            this.secrets?.needsReentry('publish.yt.accessToken')
              ? 'YouTube Token cũ chưa được mã hóa an toàn — vui lòng nhập lại token mới'
              : 'Thiếu YouTube OAuth2 Access Token'
          );
        }
        if (!fs.existsSync(item.videoPath)) {
          throw new Error(`Không tìm thấy file video: ${item.videoPath}`);
        }

        const meta = {
          snippet: {
            title: item.title.slice(0, 100),
            description: `${item.description}\n\n${item.hashtags}`.trim(),
            tags: item.hashtags.split(/\s+/).map((t) => t.replace(/^#/, '')).filter(Boolean)
          },
          status: { privacyStatus: ytCfg.privacyStatus || 'public' }
        };
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
        form.append('file', new Blob([fs.readFileSync(item.videoPath)], { type: 'video/mp4' }), 'video.mp4');

        const ytUrl = endpoints.ytUploadUrl || 'https://www.googleapis.com/upload/youtube/v3/videos?part=snippet,status&uploadType=multipart';
        const res = await fetch(ytUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ytToken}` },
          body: form
        });
        const json: any = await res.json();
        if (!res.ok || json.error) throw new Error(json.error?.message || `HTTP ${res.status}`);

        const latestQueue = this.listQueue();
        const target = latestQueue.find((x) => x.id === id) || item;
        target.status = 'published';
        target.externalPostId = json.id;
        target.error = undefined;
        this._saveQueue(latestQueue);
        return { ok: true, item: target };
      }

      const fbCfg = this.store.get<{ pageId?: string }>('publish:facebook') || {};
      const fbToken = this.secrets?.getSecret('publish.fb.pageToken') || '';
      if (!fbCfg.pageId || !fbToken) {
        throw new Error(
          this.secrets?.needsReentry('publish.fb.pageToken')
            ? 'Facebook Token cũ chưa được mã hóa an toàn — vui lòng nhập lại token mới'
            : 'Thiếu Facebook Page ID hoặc Graph API Access Token'
        );
      }
      if (!fs.existsSync(item.videoPath)) {
        throw new Error(`Không tìm thấy file video: ${item.videoPath}`);
      }

      const form = new FormData();
      const buf = fs.readFileSync(item.videoPath);
      form.append('source', new Blob([buf], { type: 'video/mp4' }), 'video.mp4');
      form.append('title', item.title);
      form.append('description', `${item.description}\n\n${item.hashtags}`.trim());
      form.append('access_token', fbToken);

      const fbBase = endpoints.fbBase || 'https://graph-video.facebook.com/v20.0';
      const res = await fetch(`${fbBase}/${encodeURIComponent(fbCfg.pageId)}/videos`, {
        method: 'POST',
        body: form
      });
      const json: any = await res.json();
      if (!res.ok || json.error) {
        throw new Error(json.error?.message || `HTTP ${res.status}`);
      }

      const latestQueue = this.listQueue();
      const target = latestQueue.find((x) => x.id === id) || item;
      target.status = 'published';
      target.externalPostId = json.id;
      target.error = undefined;
      this._saveQueue(latestQueue);
      return { ok: true, item: target };
    } catch (err: any) {
      const latestQueue = this.listQueue();
      const target = latestQueue.find((x) => x.id === id) || item;
      target.status = 'failed';
      target.error = err.message;
      this._saveQueue(latestQueue);
      return { ok: false, error: err.message };
    } finally {
      this.inFlightIds.delete(id);
    }
  }

  async syncFacebookMetrics(id: string) {
    const queue = this.listQueue();
    const item = queue.find((x) => x.id === id);
    if (!item?.externalPostId) return { ok: false, error: 'Chưa có Post/Video ID để đồng bộ' };

    const endpoints = this.store.get<{ ytStatsUrl?: string; fbGraphBase?: string }>('publish:endpoints') || {};

    if (item.platform === 'youtube') {
      const ytToken = this.secrets?.getSecret('publish.yt.accessToken') || '';
      if (!ytToken) {
        return {
          ok: false,
          error: this.secrets?.needsReentry('publish.yt.accessToken')
            ? 'YouTube Token cũ chưa được mã hóa an toàn — vui lòng nhập lại token mới'
            : 'Thiếu YouTube Access Token'
        };
      }
      try {
        const ytStatsBase = endpoints.ytStatsUrl || 'https://www.googleapis.com/youtube/v3/videos';
        const res = await fetch(`${ytStatsBase}?part=statistics&id=${encodeURIComponent(item.externalPostId)}`, {
          headers: { Authorization: `Bearer ${ytToken}` }
        });
        const json: any = await res.json();
        const stats = json.items?.[0]?.statistics;
        if (!res.ok || !stats) throw new Error(json.error?.message || 'Không lấy được thống kê YouTube');
        item.metrics = {
          views: Number(stats.viewCount || 0),
          likes: Number(stats.likeCount || 0),
          comments: Number(stats.commentCount || 0)
        };
        this._saveQueue(queue);
        return { ok: true, metrics: item.metrics, item };
      } catch (err: any) {
        return { ok: false, error: err.message };
      }
    }

    const fbToken = this.secrets?.getSecret('publish.fb.pageToken') || '';
    if (!fbToken) {
      return {
        ok: false,
        error: this.secrets?.needsReentry('publish.fb.pageToken')
          ? 'Facebook Token cũ chưa được mã hóa an toàn — vui lòng nhập lại token mới'
          : 'Thiếu Facebook Access Token'
      };
    }

    try {
      const fbGraphBase = endpoints.fbGraphBase || 'https://graph.facebook.com/v20.0';
      const url = `${fbGraphBase}/${encodeURIComponent(item.externalPostId)}?fields=views,likes.summary(true),comments.summary(true)&access_token=${encodeURIComponent(fbToken)}`;
      const res = await fetch(url);
      const json: any = await res.json();
      if (!res.ok || json.error) throw new Error(json.error?.message || `HTTP ${res.status}`);

      item.metrics = {
        views: Number(json.views || 0),
        likes: Number(json.likes?.summary?.total_count || 0),
        comments: Number(json.comments?.summary?.total_count || 0)
      };
      this._saveQueue(queue);
      return { ok: true, metrics: item.metrics, item };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
