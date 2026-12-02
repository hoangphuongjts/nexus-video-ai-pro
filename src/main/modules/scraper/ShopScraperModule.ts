import { BrowserWindow, session, net, type IpcMain } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { EventBus } from '../../core/EventBus';
import type { ProxyModule } from '../proxy/ProxyModule';
import type { FfmpegModule } from '../media/FfmpegModule';

const SHOP_PARTITION = 'persist:shop';

export class ShopScraperModule implements AppModule {
  id = 'shop-scraper';
  version = '1.0.0';
  private proxyModule!: ProxyModule;
  private ffmpegModule!: FfmpegModule;
  private bus!: EventBus;
  private win: BrowserWindow | null = null;
  private aborted = false;

  init(container: Container): void {
    this.proxyModule = container.resolve<ProxyModule>('proxyModule');
    this.ffmpegModule = container.resolve<FfmpegModule>('ffmpegModule');
    this.bus = container.resolve<EventBus>('bus');
    container.register('shopModule', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('shop:read', (_e, url: string) => this.readProduct(url));
    ipcMain.handle('shop:music', (_e, url: string) => this.readMusic(url));
    ipcMain.handle('shop:stop', () => this.stop());
    ipcMain.handle('shop:show', (_e, visible: boolean, url?: string) => this.show(visible, url));
    ipcMain.handle('shop:image', (_e, url: string) => this.fetchImage(url));
  }

  private emitToRenderer(channel: string, payload: unknown): void {
    this.bus.emit('renderer:send', { channel, payload });
  }

  private async _ensureWindow(show = false): Promise<BrowserWindow> {
    if (this.win && !this.win.isDestroyed()) {
      if (show) this.win.show();
      return this.win;
    }

    const ses = session.fromPartition(SHOP_PARTITION);
    await this.proxyModule.applyToSession(ses, this.proxyModule.getProxy('shop'));

    this.win = new BrowserWindow({
      width: 1100,
      height: 760,
      show,
      title: 'Trình duyệt Sản phẩm (Shopee / TikTok)',
      webPreferences: {
        partition: SHOP_PARTITION,
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    this.win.on('show', () => this.emitToRenderer('shop:visibility', { visible: true }));
    this.win.on('hide', () => this.emitToRenderer('shop:visibility', { visible: false }));
    this.win.on('close', (e) => {
      e.preventDefault();
      this.win?.hide();
    });

    return this.win;
  }

  async show(visible: boolean, targetUrl?: string) {
    const win = await this._ensureWindow(Boolean(visible));
    if (targetUrl) await win.loadURL(targetUrl);
    if (visible) {
      win.show();
      win.focus();
    } else {
      win.hide();
    }
    return { visible: Boolean(visible) };
  }

  stop() {
    this.aborted = true;
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.stop();
    }
    return { ok: true };
  }

  async readProduct(url: string) {
    if (!url || !/^https?:\/\//i.test(url)) {
      return { ok: false, error: 'URL sản phẩm không hợp lệ' };
    }

    this.aborted = false;
    const win = await this._ensureWindow(false);

    try {
      await win.loadURL(url);
      await new Promise((r) => setTimeout(r, 2500));
      if (this.aborted) return { ok: false, error: 'Đã dừng đọc sản phẩm' };

      // Link affiliate Shopee (affiliate.shopee.vn) trả về trang SPA, không redirect
      // HTTP về trang sản phẩm (đã kiểm chứng 02/12/2026: curl -L 0 redirect, về
      // /shopee-affiliate-live-vn/index.html) — chờ thêm tối đa ~8s cho JS chuyển
      // hướng về trang sản phẩm thật hoặc render xong giá trong DOM rồi mới đọc.
      if (/affiliate\.shopee\.vn/i.test(url)) {
        for (let i = 0; i < 8; i++) {
          if (this.aborted) return { ok: false, error: 'Đã dừng đọc sản phẩm' };
          const state = await win.webContents
            .executeJavaScript(
              `(() => ({ href: location.href, hasPrice: /(?:₫|đ|VND)\\s*[0-9.,]+|[0-9.,]+\\s*(?:₫|đ|VND)/i.test(document.body?.innerText || '') }))()`
            )
            .catch(() => ({ href: url, hasPrice: false }));
          if (!/affiliate\.shopee\.vn/i.test(String(state.href)) || state.hasPrice) break;
          await new Promise((r) => setTimeout(r, 1000));
        }
      }

      const result = await win.webContents.executeJavaScript(`
        (() => {
          const href = location.href;
          const bodyText = (document.body?.innerText || '').toLowerCase();
          const hasCaptcha =
            href.includes('/verify') ||
            href.includes('captcha') ||
            Boolean(document.querySelector('[class*="captcha"], iframe[src*="captcha"]')) ||
            bodyText.includes('verify to continue');

          const title =
            document.querySelector('h1')?.innerText?.trim() ||
            document.querySelector('meta[property="og:title"]')?.content?.trim() ||
            document.title || '';

          const description =
            document.querySelector('meta[property="og:description"]')?.content?.trim() ||
            document.querySelector('meta[name="description"]')?.content?.trim() ||
            '';

          const priceMatch = document.body?.innerText?.match(/(?:₫|đ|VND)\\s*[0-9.,]+|[0-9.,]+\\s*(?:₫|đ|VND)/i);
          const price = priceMatch ? priceMatch[0].trim() : '';

          const imgs = Array.from(document.querySelectorAll('img'))
            .map((img) => img.currentSrc || img.src || img.getAttribute('data-src'))
            .filter((src) => src && /^https?:\\/\\//i.test(src) && !src.includes('avatar') && !src.includes('icon'));

          const ogImg = document.querySelector('meta[property="og:image"]')?.content;
          if (ogImg) imgs.unshift(ogImg);

          return {
            url: href,
            hasCaptcha,
            title,
            description,
            price,
            images: [...new Set(imgs)].slice(0, 12)
          };
        })();
      `);

      if (result.hasCaptcha) {
        this.emitToRenderer('shop:captcha', { url: result.url });
        win.show();
        win.focus();
        return {
          ok: false,
          captcha: true,
          error: 'Trang yêu cầu xác minh Captcha hoặc đăng nhập. Hãy hoàn tất trên cửa sổ trình duyệt vừa mở rồi thử lại.'
        };
      }

      // Trang tải xong mà không đọc được gì (vd trang affiliate chưa render xong
      // hoặc yêu cầu đăng nhập Shopee): báo lỗi để phía giao diện giữ lại tên/giá
      // đã tách từ dòng dán thay vì tạo sản phẩm trống.
      if (!result.title && !result.price && result.images.length === 0) {
        return { ok: false, error: 'Không đọc được thông tin sản phẩm từ link này (trang chưa hiện tên/giá/ảnh — có thể cần đăng nhập Shopee trước). Thông tin đã dán sẽ được giữ lại.' };
      }

      return { ok: true, product: result };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  async readMusic(url: string) {
    if (!url || !/^https?:\/\//i.test(url)) {
      return { ok: false, error: 'URL TikTok không hợp lệ' };
    }

    this.aborted = false;
    const win = await this._ensureWindow(false);

    try {
      await win.loadURL(url);
      await new Promise((r) => setTimeout(r, 3000));
      if (this.aborted) return { ok: false, error: 'Đã dừng lấy nhạc' };

      const info = await win.webContents.executeJavaScript(`
        (() => {
          const href = location.href;
          const bodyText = (document.body?.innerText || '').toLowerCase();
          const hasCaptcha =
            href.includes('/verify') ||
            href.includes('captcha') ||
            Boolean(document.querySelector('[class*="captcha"], iframe[src*="captcha"]')) ||
            bodyText.includes('verify to continue');

          let audioUrl = '';
          let videoUrl = '';
          let title = document.querySelector('h1, h2')?.innerText?.trim() || document.title || 'TikTok Sound';
          let author = '';

          const audioEl = document.querySelector('audio');
          if (audioEl?.src) audioUrl = audioEl.src;

          const videoEl = document.querySelector('video');
          if (videoEl?.src) videoUrl = videoEl.src;

          const rehydration = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
          if (rehydration?.textContent) {
            try {
              const raw = rehydration.textContent;
              const playMatch = raw.match(/"playUrl":"([^"]+)"/);
              const titleMatch = raw.match(/"musicName":"([^"]+)"/) || raw.match(/"title":"([^"]+)"/);
              const authorMatch = raw.match(/"authorName":"([^"]+)"/);
              if (playMatch && !audioUrl) audioUrl = JSON.parse('"' + playMatch[1] + '"');
              if (titleMatch) title = JSON.parse('"' + titleMatch[1] + '"');
              if (authorMatch) author = JSON.parse('"' + authorMatch[1] + '"');
            } catch {}
          }

          return { href, hasCaptcha, title, author, audioUrl, videoUrl };
        })();
      `);

      if (info.hasCaptcha) {
        this.emitToRenderer('shop:captcha', { url: info.href });
        win.show();
        win.focus();
        return { ok: false, captcha: true, error: 'TikTok yêu cầu xác minh Captcha.' };
      }

      const mediaUrl = info.audioUrl || info.videoUrl;
      if (!mediaUrl) {
        return { ok: false, error: 'Không tìm thấy luồng âm thanh/video trên trang TikTok này.' };
      }

      const ses = session.fromPartition(SHOP_PARTITION);
      const buf = await new Promise<Buffer>((resolve, reject) => {
        const req = net.request({ method: 'GET', url: mediaUrl, session: ses });
        req.setHeader('Referer', 'https://www.tiktok.com/');
        req.on('response', (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => resolve(Buffer.concat(chunks)));
        });
        req.on('error', reject);
        req.end();
      });

      const isVideoOnly = !info.audioUrl && Boolean(info.videoUrl);
      const stamp = Date.now();
      const rawName = `tiktok-raw-${stamp}.${isVideoOnly ? 'mp4' : 'mp3'}`;
      this.ffmpegModule.write(rawName, buf);

      let finalName = rawName;
      if (isVideoOnly) {
        finalName = `tiktok-bgm-${stamp}.mp3`;
        const extractRes = await this.ffmpegModule.run(
          ['-i', `@work/${rawName}`, '-vn', '-acodec', 'libmp3lame', '-q:a', '2', `@work/${finalName}`],
          `bgm-${stamp}`
        );
        this.ffmpegModule.remove(rawName);
        if (!extractRes.ok) {
          return { ok: false, error: 'Không tách được nhạc nền từ video TikTok: ' + extractRes.error };
        }
      }

      const readBack = this.ffmpegModule.read(finalName);
      return {
        ok: true,
        music: {
          title: info.title,
          author: info.author || 'TikTok',
          fileName: finalName,
          path: readBack.path,
          dataUrl: `data:audio/mpeg;base64,${readBack.base64}`
        }
      };
    } catch (err: any) {
      return { ok: false, error: err.message };
    }
  }

  async fetchImage(imageUrl: string) {
    if (!imageUrl) return { ok: false, error: 'Thiếu URL ảnh' };
    const ses = session.fromPartition(SHOP_PARTITION);
    return new Promise((resolve) => {
      try {
        const req = net.request({ method: 'GET', url: imageUrl, session: ses });
        req.on('response', (res) => {
          const chunks: Buffer[] = [];
          const contentType = res.headers['content-type'] || 'image/jpeg';
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const buf = Buffer.concat(chunks);
            const mime = Array.isArray(contentType) ? contentType[0] : contentType;
            resolve({ ok: true, dataUrl: `data:${mime};base64,${buf.toString('base64')}`, size: buf.length });
          });
        });
        req.on('error', (err) => resolve({ ok: false, error: err.message }));
        req.end();
      } catch (err: any) {
        resolve({ ok: false, error: err.message });
      }
    });
  }

  dispose(): void {
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
  }
}
