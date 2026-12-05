import { BrowserWindow, Menu, dialog, session, net, type IpcMain } from 'electron';
import { openBrowserLogin } from '../../core/SysUtils';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';
import type { EventBus } from '../../core/EventBus';
import type { ProxyModule } from '../proxy/ProxyModule';
import type { FfmpegModule } from '../media/FfmpegModule';
import {
  isProductPageUrl,
  pickPriceFromCandidates,
  rankImageUrls,
  shopProductKey
} from '../../../shared/shopScrape';

const SHOP_PARTITION = 'persist:shop';
const TIKTOK_PHONE_LOGIN = 'https://www.tiktok.com/login/phone-or-email';
const SHOP_LOGIN = {
  shopee: { url: 'https://shopee.vn/buyer/login', domain: 'shopee.vn' },
  tiktok: { url: 'https://www.tiktok.com/login', domain: 'tiktok.com' }
} as const;
type ShopPlatform = keyof typeof SHOP_LOGIN;

export class ShopScraperModule implements AppModule {
  id = 'shop-scraper';
  version = '1.0.0';
  private proxyModule!: ProxyModule;
  private ffmpegModule!: FfmpegModule;
  private bus!: EventBus;
  private win: BrowserWindow | null = null;
  private readonly batchWindows = new Set<BrowserWindow>();
  private aborted = false;
  private loginWatch?: { timer?: ReturnType<typeof setTimeout> };
  private windowViewRevision = 0;
  /** Đang trong một lượt đọc link hàng loạt (từ QuickModeTab). Khi true,
   * readProduct không reset cờ dừng — cờ chỉ reset ở beginBatch(). */
  private batchActive = false;

  init(container: Container): void {
    this.proxyModule = container.resolve<ProxyModule>('proxyModule');
    this.ffmpegModule = container.resolve<FfmpegModule>('ffmpegModule');
    this.bus = container.resolve<EventBus>('bus');
    container.register('shopModule', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('shop:read', (_e, url: string, parallel?: boolean, interactiveRetry?: boolean) => this.readProduct(url, parallel === true, interactiveRetry === true));
    ipcMain.handle('shop:music', (_e, url: string) => this.readMusic(url));
    ipcMain.handle('shop:stop', () => this.stop());
    ipcMain.handle('shop:beginRead', () => this.beginBatch());
    ipcMain.handle('shop:endRead', () => this.endBatch());
    ipcMain.handle('shop:status', () => this.windowStatus());
    ipcMain.handle('shop:show', (_e, visible: boolean, url?: string) => this.show(visible, url));
    ipcMain.handle('shop:login', (_e, platform: ShopPlatform) => this.openLogin(platform));
    ipcMain.handle('shop:image', (_e, url: string) => this.fetchImage(url));
  }

  private emitToRenderer(channel: string, payload: unknown): void {
    this.bus.emit('renderer:send', { channel, payload });
  }

  private windowStatus() {
    const win = this.win;
    return { visible: !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() };
  }

  private async _ensureWindow(show = false): Promise<BrowserWindow> {
    if (this.win && !this.win.isDestroyed()) {
      if (show) this.win.show();
      return this.win;
    }

    const ses = session.fromPartition(SHOP_PARTITION);
    await this.proxyModule.applyToSession(ses, this.proxyModule.getProxy('shop'));

    if (this.win && !this.win.isDestroyed()) {
      if (show) this.win.show();
      return this.win;
    }

    this.win = this.createWindow(show);
    const reportVisibility = () => this.emitToRenderer('shop:visibility', this.windowStatus());
    this.win.on('show', reportVisibility);
    this.win.on('minimize', reportVisibility);
    this.win.on('restore', reportVisibility);
    this.win.on('hide', () => {
      this.stopLoginWatch();
      this.emitToRenderer('shop:visibility', { visible: false });
    });
    this.win.on('close', (e) => {
      e.preventDefault();
      this.win?.hide();
    });
    return this.win;
  }

  private createWindow(show: boolean): BrowserWindow {
    return new BrowserWindow({
      width: 1100,
      height: 760,
      show,
      title: 'Trình duyệt Sản phẩm (Shopee / TikTok)',
      webPreferences: {
        partition: SHOP_PARTITION,
        // Shopee renders product details and thumbnails after the initial page load.
        backgroundThrottling: false,
        contextIsolation: true,
        nodeIntegration: false
      }
    });

  }

  async show(visible: boolean, targetUrl?: string) {
    const revision = ++this.windowViewRevision;
    this.stopLoginWatch();
    if (!visible) {
      this.win?.hide();
      return this.windowStatus();
    }
    const win = await this._ensureWindow(false);
    if (revision !== this.windowViewRevision) return this.windowStatus();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    const currentUrl = win.webContents.getURL();
    const url = targetUrl || (!currentUrl || currentUrl === 'about:blank' ? 'https://shopee.vn/' : '');
    if (url && url !== currentUrl) {
      win.setMenu(Menu.getApplicationMenu());
      await win.loadURL(url);
    }
    return this.windowStatus();
  }

  private stopLoginWatch() {
    if (this.loginWatch?.timer) clearTimeout(this.loginWatch.timer);
    this.loginWatch = undefined;
  }

  private async isShopSignedIn(win: BrowserWindow, platform: ShopPlatform): Promise<boolean> {
    const wc = win.webContents;
    const url = new URL(wc.getURL() || 'about:blank');
    const domain = SHOP_LOGIN[platform].domain;
    if (url.protocol !== 'https:' || (url.hostname !== domain && !url.hostname.endsWith('.' + domain)) ||
        /(?:^|\/)(?:login|sign-?in|auth|captcha|verify)(?:\/|$)/i.test(url.pathname) || wc.isLoadingMainFrame()) return false;
    const signedIn = await wc.executeJavaScript(`(() => {
      const visible = (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
      const shown = (selector) => Array.from(document.querySelectorAll(selector)).some(visible);
      if (shown('input[type="password"], iframe[src*="captcha"], [id*="captcha" i][role="dialog"]')) return false;
      const signedInSelector = ${JSON.stringify(platform === 'shopee'
        ? 'header a[href*="/user/account/profile"], header a[href*="/user/purchase"], a[href*="/buyer/logout"]'
        : 'header [data-e2e="profile-icon"], [data-e2e="top-avatar"], [data-e2e="logout"]')};
      if (shown(signedInSelector)) return true;
      return Array.from(document.querySelectorAll('button, a, [role="menuitem"]')).some((element) =>
        visible(element) && /^(đăng xuất|log out|sign out)$/i.test((element.getAttribute('aria-label') || element.textContent || '').trim()));
    })()`);
    return signedIn === true && !win.isDestroyed() && wc.getURL() === url.href && !wc.isLoadingMainFrame();
  }

  async openLogin(platform: ShopPlatform, usePhone = false) {
    if (platform !== 'shopee' && platform !== 'tiktok') return { ok: false, error: 'Sàn đăng nhập không hợp lệ.' };
    if (this.batchActive) return { ok: false, error: 'Đang đọc link. Hãy chờ hoặc dừng lượt đọc trước khi mở đăng nhập.' };
    const revision = ++this.windowViewRevision;
    this.stopLoginWatch();
    const watch: { timer?: ReturnType<typeof setTimeout> } = {};
    this.loginWatch = watch;
    try {
      const win = await this._ensureWindow(false);
      if (this.loginWatch !== watch || this.windowViewRevision !== revision) return { ok: false };
      if (win.isMinimized()) win.restore();
      win.setMenu(platform === 'tiktok' ? Menu.buildFromTemplate([{
        label: 'Đăng nhập TikTok',
        submenu: [
          { label: 'Tải lại mã QR', click: () => {
            const current = new URL(win.webContents.getURL() || 'about:blank');
            if (current.origin === 'https://www.tiktok.com' && current.pathname === '/login/qrcode') {
              win.webContents.reloadIgnoringCache();
            } else {
              void this.openLogin('tiktok');
            }
          } },
          { label: 'Dùng số điện thoại hoặc email', click: () => void this.openLogin('tiktok', true) },
          { label: 'Đăng nhập bằng Google trên trình duyệt', click: () => {
            void openBrowserLogin(SHOP_LOGIN.tiktok.url).then((result) => {
              if (win.isDestroyed()) return;
              void dialog.showMessageBox(win, {
                type: result.ok ? 'info' : 'warning',
                message: result.ok ? 'Chọn “Tiếp tục với Google” trên trang TikTok vừa mở.' : 'Không mở được trình duyệt.',
                detail: result.ok ? 'Phiên TikTok này sẽ dùng trên trình duyệt.' : SHOP_LOGIN.tiktok.url
              });
            });
          } }
        ]
      }]) : Menu.getApplicationMenu());
      win.show();
      win.focus();
      const url = platform === 'tiktok' && usePhone ? TIKTOK_PHONE_LOGIN : SHOP_LOGIN[platform].url;
      await this.loadWithTimeout(win, url, 20_000);
      const isWatching = () => this.loginWatch === watch && !win.isDestroyed() && win.isVisible();
      const deadline = Date.now() + 10 * 60_000;
      const check = async () => {
        if (!isWatching()) return;
        const ready = await this.isShopSignedIn(win, platform).catch(() => false);
        if (!isWatching()) return;
        if (ready) {
          this.stopLoginWatch();
          win.hide();
          this.emitToRenderer('shop:loginStatus', { platform, status: 'ready' });
        } else if (Date.now() < deadline) {
          watch.timer = setTimeout(() => void check(), 1000);
          watch.timer.unref?.();
        } else {
          this.stopLoginWatch();
        }
      };
      void check();
      return { ok: true };
    } catch {
      if (this.loginWatch === watch) this.stopLoginWatch();
      return { ok: false, error: 'Không mở được trang đăng nhập. Hãy kiểm tra kết nối rồi thử lại.' };
    }
  }

  stop() {
    this.aborted = true;
    if (this.batchWindows.size) {
      for (const win of this.batchWindows) if (!win.isDestroyed()) win.destroy();
    } else if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.stop();
    }
    return { ok: true };
  }

  /** Bắt đầu một lượt đọc link mới: cờ dừng được reset Ở ĐÂY, không reset ở
   * đầu mỗi lần readProduct — nếu không, bấm "Dừng đọc link" giữa lượt sẽ bị
   * lần readProduct tiếp theo xóa cờ và lượt vẫn đọc hết (P0-2). */
  async beginBatch() {
    if (this.batchActive) return { ok: false, error: 'Một lượt đọc link đang chạy.' };
    this.aborted = false;
    this.batchActive = true;
    try {
      await this.proxyModule.applyToSession(session.fromPartition(SHOP_PARTITION), this.proxyModule.getProxy('shop'));
      return { ok: true };
    } catch {
      this.batchActive = false;
      return { ok: false, error: 'Không chuẩn bị được phiên đọc link.' };
    }
  }

  endBatch() {
    this.batchActive = false;
    return { ok: true };
  }

  private loadWithTimeout(win: BrowserWindow, url: string, timeoutMs: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Tải trang quá lâu (${Math.round(timeoutMs / 1000)}s)`)),
        timeoutMs
      );
      win.loadURL(url).then(
        () => {
          clearTimeout(timer);
          resolve();
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  /** Chờ ảnh và mô tả của đúng sản phẩm khi trang tải hai phần này sau tiêu đề. */
  private async waitForProductReady(win: BrowserWindow, timeoutMs: number) {
    const deadline = Date.now() + timeoutMs;
    let contentReadyAt: number | undefined;
    let latest: Awaited<ReturnType<ShopScraperModule['extractProduct']>> | undefined;
    while (Date.now() < deadline) {
      if (this.aborted || win.isDestroyed()) return;
      const state = await this.extractProduct(win).catch(() => undefined);
      if (state) {
        latest = state;
        if (state.verifyKind || state.isErrorPage) return state;
        if (shopProductKey(state.url) && state.title && state.hasDescription && state.images.length) {
          contentReadyAt ??= Date.now();
          const hasMultiplePhotos = rankImageUrls(state.images).length > 1;
          if ((state.priceCandidates.length && hasMultiplePhotos) || Date.now() - contentReadyAt >= 2000) return state;
        }
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    return latest;
  }

  private async extractProduct(win: BrowserWindow): Promise<{
    url: string;
    verifyKind: 'captcha' | 'login' | 'blocked' | null;
    isErrorPage: boolean;
    title: string;
    description: string;
    hasDescription: boolean;
    priceCandidates: string[];
    originalPriceCandidates: string[];
    images: string[];
  }> {
    return win.webContents.executeJavaScript(`
      (() => {
        const href = location.href;
        const bodyText = (document.body?.innerText || '');
        const lower = bodyText.toLowerCase();
        const titleNode = document.querySelector('h1');
        const titleText = (titleNode?.innerText || '').trim();
        const docTitle = document.title || '';
        const hasPasswordInput = Boolean(document.querySelector('input[type="password"]'));
        const isLoginUrl = /\\/buyer\\/login/i.test(href) || /(^|\\/)login(\\/|$|\\?)/i.test(href);
        const looksCaptcha =
          href.includes('/verify') || href.includes('captcha') ||
          Boolean(document.querySelector('[class*="captcha"], iframe[src*="captcha"]')) ||
          lower.includes('verify to continue') || lower.includes('verify you are a human') ||
          lower.includes('please verify') || lower.includes('xác minh bạn không phải robot') ||
          lower.includes("i'm not a robot") || lower.includes('not a robot');
        const verifyKind = looksCaptcha ? 'captcha'
          : (isLoginUrl || hasPasswordInput || /^(đăng nhập|login|sign in)/i.test(docTitle.trim())) ? 'login'
          : (lower.includes('unusual traffic') || lower.includes('truy cập bất thường')) ? 'blocked'
          : null;
        const isErrorPage = /404|không tìm thấy|page not found|trang không tồn tại/i.test(docTitle) ||
          /^\\s*404\\b/.test(bodyText) || lower.includes('trang này không tồn tại');
        const metaTitle = document.querySelector('meta[property="og:title"]')?.content?.trim() || docTitle;
        const title = titleText || (/^shopee(?: affiliate program| việt nam|\\s*[|–-]|$)/i.test(metaTitle) ? '' : metaTitle);
        const productKeyFor = (${shopProductKey.toString()});
        const pageKey = productKeyFor(href);
        const normalizeName = (value) => String(value || '').normalize('NFC').trim().replace(/\\s+/g, ' ').toLowerCase();
        const pageTitle = normalizeName(title);
        const productRecords = [];
        document.querySelectorAll('script[type="application/ld+json"]').forEach((el) => {
          try {
            const data = JSON.parse(el.textContent || '');
            const items = [data].flat();
            for (const item of items.flatMap((entry) => [entry, ...[entry?.['@graph']].flat()])) {
              const types = [item?.['@type']].flat();
              if (!types.some((type) => typeof type === 'string' && /(?:^|[/])Product$/i.test(type))) continue;
              const refs = [item.url, item['@id'], item.mainEntityOfPage];
              const keys = refs.map((ref) => {
                const value = typeof ref === 'string' ? ref : ref?.['@id'] || ref?.url;
                if (!value) return '';
                try { return productKeyFor(new URL(value, href).href); } catch { return ''; }
              }).filter(Boolean);
              if (keys.some((key) => key !== pageKey)) continue;
              if (keys.length || (pageTitle && normalizeName(item.name) === pageTitle)) {
                productRecords.push({ item, exact: keys.length > 0 });
              }
            }
          } catch {}
        });
        const exactRecords = productRecords.filter((record) => record.exact);
        const productRecord = exactRecords[0]?.item || (productRecords.length === 1 ? productRecords[0].item : undefined);
        const excluded = 'header, nav, footer, aside, [class*="recommend" i], [class*="related" i], [class*="review" i], [class*="shop-info" i], [class*="shop-avatar" i], [class*="seller-info" i], [class*="seller-avatar" i], [class*="banner" i], [class*="qrcode" i], [class*="qr-code" i]';
        const belongsToProduct = (node) => {
          if (node.closest(excluded)) return false;
          const link = node.closest('a[href]');
          const key = link ? productKeyFor(link.href) : '';
          return !key || key === pageKey;
        };
        const descriptionSelector = '[data-testid="product-description"], [data-e2e="product-description"], [class*="product-description" i], [id="product-description"]';
        const descriptionNode = [...document.querySelectorAll(descriptionSelector)].find(belongsToProduct);
        const headings = [...document.querySelectorAll('h2,h3,[role="heading"]')];
        const sectionText = (pattern) => {
          const heading = headings.find((node) => pattern.test(normalizeName(node.innerText)) && belongsToProduct(node));
          if (!heading) return '';
          for (let node = heading, depth = 0; depth < 3 && node?.parentElement; node = node.parentElement, depth++) {
            const parts = [];
            for (let sibling = node.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
              if (!belongsToProduct(sibling) || sibling.matches('h2,[role="heading"][aria-level="2"]') || sibling.querySelector('h2,[role="heading"][aria-level="2"]')) break;
              const text = sibling.innerText?.trim();
              if (text) parts.push(text);
            }
            if (parts.length) return parts.join('\\n');
            if (node.nextElementSibling) break;
          }
          return '';
        };
        const rawDescription = typeof productRecord?.description === 'string' ? productRecord.description.trim() : '';
        const metadataDescription = rawDescription && /[<&]/.test(rawDescription)
          ? new DOMParser().parseFromString(rawDescription, 'text/html').body.textContent.trim()
          : rawDescription;
        const mainDescription = sectionText(/^(?:mô tả sản phẩm|product description)$/i) || descriptionNode?.innerText?.trim() || metadataDescription;
        const specifications = sectionText(/^(?:chi tiết sản phẩm|thông số sản phẩm|product specifications)$/i);
        const description = [specifications && '[Chi tiết sản phẩm]\\n' + specifications, mainDescription]
          .filter(Boolean).join('\\n\\n');
        const priceCandidates = [];
        const pricePart = /^(?:(?:₫|đ|VND)\\s*)?(?:\\d{1,3}(?:[., \\u00a0\\u202f]\\d{3})+|\\d+)(?:[.,]\\d{1,2})?(?:\\s*(?:₫|đ|VND))?$/i;
        const explicitPrice = (text) => {
          const parts = text.split(/\\s*(?:[-–—]|đến)\\s*/i);
          return parts.length <= 2 && /₫|đ|VND/i.test(parts.join('')) && parts.every((part) => pricePart.test(part.trim()));
        };
        const wholeVnd = (value) => {
          const amount = String(value ?? '').trim();
          return /^\\d+(?:[.]0+)?$/.test(amount) && Number.isSafeInteger(Number(amount)) ? Number(amount) : undefined;
        };
        const addStructuredPrice = (value, currency) => {
          if (value == null || (currency && String(currency).toUpperCase() !== 'VND')) return;
          const amount = String(value).trim();
          if (explicitPrice(amount)) priceCandidates.push(amount);
          else if (wholeVnd(amount) !== undefined) priceCandidates.push(wholeVnd(amount) + 'đ');
        };
        const offers = productRecord?.offers;
        for (const offer of [offers].flat()) {
          const low = wholeVnd(offer?.lowPrice);
          const high = wholeVnd(offer?.highPrice);
          if (low && high && high >= low && (!offer.priceCurrency || String(offer.priceCurrency).toUpperCase() === 'VND')) {
            priceCandidates.push(low + 'đ – ' + high + 'đ');
          } else {
            addStructuredPrice(offer?.price ?? offer?.lowPrice, offer?.priceCurrency);
          }
          for (const spec of [offer?.priceSpecification].flat()) {
            if (spec && !spec.referenceQuantity && !/strike|list|original/i.test(String(spec.priceType || ''))) {
              addStructuredPrice(spec.price, spec.priceCurrency || offer?.priceCurrency);
            }
          }
        }
        document.querySelectorAll('meta[property="product:price:amount"], meta[property="og:price:amount"]').forEach((m) => {
          addStructuredPrice(m.getAttribute('content'), document.querySelector('meta[property="product:price:currency"], meta[property="og:price:currency"]')?.content);
        });
        const originalPriceCandidates = [];
        const oldPriceSelector = 's,del,[class*="original" i],[class*="strike" i],[class*="line-through" i]';
        let galleryRoot;
        const isShopeePhoto = (src) => /^https?:\\/\\/[^/]+[.]img[.]susercontent[.]com\\/file\\//i.test(src);
        if (pageKey.startsWith('shopee:')) {
          const hasShopeePhotos = (region) => [...region.querySelectorAll('img')].some((img) =>
            belongsToProduct(img) && isShopeePhoto(img.currentSrc || img.src || img.getAttribute('data-src') || ''));
          const sectionHeadings = headings.filter((heading) => /^(?:chi tiết sản phẩm|mô tả sản phẩm|product specifications|product description)$/i.test(normalizeName(heading.innerText)));
          for (let branch = titleNode, depth = 0; branch?.parentElement && depth < 7; branch = branch.parentElement, depth++) {
            const region = branch.parentElement;
            if (region.matches('main,body') || sectionHeadings.some((heading) => region.contains(heading))) break;
            if (!priceCandidates.length) {
              for (const el of region.querySelectorAll('[itemprop="price"], [class*="price" i], div, span')) {
                if (!belongsToProduct(el)) continue;
                const amount = (el.innerText || '').replace(/\\s+/g, ' ').trim();
                if (!explicitPrice(amount)) continue;
                if (el.closest(oldPriceSelector)) originalPriceCandidates.push(amount);
                else priceCandidates.push(amount);
              }
            }
            for (let sibling = branch.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
              if (!hasShopeePhotos(sibling)) continue;
              galleryRoot = sibling;
              break;
            }
            if (galleryRoot) break;
          }
        }
        if (!priceCandidates.length) {
          for (const el of document.querySelectorAll('[itemprop="price"], [data-testid="product-price"], [data-e2e="product-price"]')) {
            if (!belongsToProduct(el) || el.closest(oldPriceSelector)) continue;
            addStructuredPrice(el.getAttribute('content') || el.getAttribute('aria-label') || el.innerText,
              el.closest('[itemscope]')?.querySelector('[itemprop="priceCurrency"]')?.getAttribute('content'));
          }
        }
        const gallerySelector = '[data-testid="product-gallery"], [data-e2e="product-gallery"], [class*="product-gallery" i], [class*="product-image" i]';
        const galleryImages = [];
        const junk = /avatar|icon|logo|badge|banner|promo|suggest|recommend|placeholder|sprite|pixel|tracking|advert|qrcode|qr-code|download-app/i;
        for (const img of document.querySelectorAll('img')) {
          if (!belongsToProduct(img)) continue;
          if (/^(avatar|logo|mã qr|qr code)(?:$| )/i.test((img.alt || '').trim())) continue;
          const lazySrc = img.getAttribute('data-src') || img.getAttribute('data-original') || '';
          const src = img.complete && !img.naturalWidth ? lazySrc : img.currentSrc || img.src || lazySrc;
          if (!src || !/^https?:\\/\\//i.test(src) || junk.test(src)) continue;
          if (!img.closest(gallerySelector) && !(galleryRoot?.contains(img) && isShopeePhoto(src))) continue;
          const width = img.naturalWidth || img.getBoundingClientRect().width;
          const height = img.naturalHeight || img.getBoundingClientRect().height;
          if ((width && width < 80) || (height && height < 80)) continue;
          galleryImages.push(src);
        }
        const metadataImages = [productRecord?.image].flat()
          .map((ref) => typeof ref === 'string' ? ref : ref?.contentUrl || ref?.url)
          .filter((src) => typeof src === 'string' && /^https?:\\/\\//i.test(src) && !junk.test(src));
        const images = [...metadataImages, ...galleryImages];
        return { url: href, verifyKind, isErrorPage, title: title || productRecord?.name || '', description,
          hasDescription: Boolean(mainDescription), priceCandidates, originalPriceCandidates, images };
      })();
    `);
  }

  private isEmptyExtract(result: { title: string; description: string; priceCandidates: string[]; images: string[] }): boolean {
    const usableTitle = result.title && !/shopee affiliate program/i.test(result.title);
    return !usableTitle && !result.description && result.priceCandidates.length === 0 && result.images.length === 0;
  }

  /** Sau khi mở cửa sổ xác minh tay (captcha/đăng nhập), chờ tối đa ~120s cho
   * người dùng xác minh xong: trang rời khỏi màn hình xác minh và hiện dữ liệu
   * sản phẩm thì trả true để tự đọc lại link đang dở. */
  private async waitForManualVerify(win: BrowserWindow, timeoutMs = 120000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.aborted || win.isDestroyed()) return false;
      const state = await win.webContents
        .executeJavaScript(
          `(() => ({ href: location.href, hasPrice: /(?:₫|đ|VND)\\s*[0-9.,]+|[0-9.,]+\\s*(?:₫|đ|VND)/i.test(document.body?.innerText || ''), hasPassword: Boolean(document.querySelector('input[type="password"]')), title: (document.querySelector('h1')?.innerText || document.title || '').trim() }))()`
        )
        .catch(() => null);
      if (state) {
        const stillVerify =
          /\/verify|captcha/i.test(state.href) ||
          /\/buyer\/login/i.test(state.href) ||
          /(^|\/)login(\/|$|\?)/i.test(state.href) ||
          state.hasPassword;
        if (!stillVerify && (state.hasPrice || (state.title && !/shopee affiliate program/i.test(state.title)))) return true;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    return false;
  }

  async readProduct(url: string, parallel = false, interactiveRetry = false) {
    if (!url || !/^https?:\/\//i.test(url)) {
      return { ok: false, error: 'URL sản phẩm không hợp lệ' };
    }
    // Chỉ nhận URL trang sản phẩm (kể cả affiliate.shopee.vn và link rút gọn
    // vt.tiktok.com) — link tìm kiếm/shop/danh mục/đăng nhập không tạo sản phẩm rác.
    if (!isProductPageUrl(url)) {
      return { ok: false, errorKind: 'not-product', error: 'Link không phải trang sản phẩm Shopee / TikTok Shop.' };
    }
    if (this.loginWatch) return { ok: false, error: 'Hãy hoàn tất hoặc đóng cửa sổ đăng nhập trước khi đọc link.' };
    if (parallel && !this.batchActive) return { ok: false, error: 'Lượt đọc link chưa được mở hoặc đã kết thúc.' };
    // Chỉ reset cờ dừng khi đọc lẻ; trong lượt đọc hàng loạt, cờ dừng do nút
    // "Dừng đọc link" đặt phải sống qua mọi link trong lượt (xem beginBatch).
    if (!this.batchActive) this.aborted = false;
    if (this.aborted) return { ok: false, error: 'Đã dừng đọc sản phẩm' };
    const win = parallel ? this.createWindow(false) : await this._ensureWindow(false);
    if (parallel) this.batchWindows.add(win);

    try {
      const readPage = async () => {
        await this.loadWithTimeout(win, url, 20000);
        if (this.aborted) return;
        const result = await this.waitForProductReady(win, 10000);
        if (!this.aborted) return result || this.extractProduct(win);
      };
      let result;
      let retried = false;
      try {
        result = await readPage();
      } catch (error) {
        if (this.aborted) return { ok: false, error: 'Đã dừng đọc sản phẩm' };
        retried = true;
        result = await readPage();
      }
      if (!result || this.aborted) return { ok: false, error: 'Đã dừng đọc sản phẩm' };
      if (!retried && !result.verifyKind && !result.isErrorPage && this.isEmptyExtract(result)) {
        result = await readPage();
        if (!result || this.aborted) return { ok: false, error: 'Đã dừng đọc sản phẩm' };
      }
      // Keep the loaded product page alive when only the header has rendered.
      // Reloading here would cancel the description and gallery requests.
      if (!result.verifyKind && !result.isErrorPage && shopProductKey(result.url) &&
          !result.hasDescription && rankImageUrls(result.images).length === 0) {
        const later = await this.waitForProductReady(win, 6000);
        if (later && (later.verifyKind || shopProductKey(later.url) === shopProductKey(result.url))) result = later;
      }
      // Captcha / đăng nhập / chặn: mở cửa sổ cho người dùng xác minh tay rồi
      // tự đọc lại link đang dở, thay vì bắt bấm "Đọc lại" tay từng sản phẩm.
      if (result.verifyKind && (!parallel || interactiveRetry) && !this.aborted) {
        this.emitToRenderer('shop:captcha', { url: result.url, kind: result.verifyKind });
        const autoOpened = !win.isVisible();
        const revision = this.windowViewRevision;
        win.show();
        win.focus();
        const verified = await this.waitForManualVerify(win);
        if (verified && !this.aborted) {
          const verifiedResult = await readPage();
          if (verifiedResult) result = verifiedResult;
          if (!this.aborted && autoOpened && !result.verifyKind && !this.isEmptyExtract(result) &&
              this.windowViewRevision === revision && !win.isDestroyed()) win.hide();
        }
      }
      if (this.aborted) return { ok: false, error: 'Đã dừng đọc sản phẩm' };

      if (result.verifyKind) {
        return {
          ok: false,
          captcha: true,
          errorKind: 'verify',
          error: parallel && !interactiveRetry ? 'Sàn yêu cầu xác minh. Bấm Đọc lại ở link này để mở phiên xác minh.' : result.verifyKind === 'login'
            ? 'Trang yêu cầu đăng nhập Shopee/TikTok để xem giá. Hãy đăng nhập trên cửa sổ trình duyệt vừa mở rồi bấm "Đọc lại".'
            : result.verifyKind === 'blocked'
              ? 'Trang chặn xem giá (nghi ngờ truy cập tự động). Hãy xác minh trên cửa sổ trình duyệt vừa mở rồi bấm "Đọc lại".'
              : 'Trang yêu cầu xác minh Captcha. Hãy hoàn tất trên cửa sổ trình duyệt vừa mở rồi bấm "Đọc lại".'
        };
      }

      // Trang lỗi (404/trang không tồn tại): không tạo sản phẩm rác từ h1/giá
      // của trang lỗi — báo lỗi để phía giao diện bỏ link này.
      if (result.isErrorPage) {
        return { ok: false, errorKind: 'error-page', error: 'Trang sản phẩm không tồn tại hoặc đã bị gỡ.' };
      }

      // Trang tải xong mà không đọc được gì (vd trang affiliate chưa render xong
      // hoặc yêu cầu đăng nhập Shopee): báo lỗi để phía giao diện giữ lại tên/giá
      // đã tách từ dòng dán thay vì tạo sản phẩm trống.
      if (this.isEmptyExtract(result)) {
        return { ok: false, errorKind: 'empty', error: 'Không đọc được thông tin sản phẩm từ link này (trang chưa hiện tên/giá/ảnh — có thể cần đăng nhập Shopee trước). Thông tin đã dán sẽ được giữ lại.' };
      }

      const requestedKey = shopProductKey(url);
      const resolvedKey = shopProductKey(result.url);
      if (!resolvedKey || (requestedKey && requestedKey !== resolvedKey)) {
        return { ok: false, errorKind: 'not-product', error: 'Link không mở được đúng trang sản phẩm cần đọc.' };
      }
      const picked = pickPriceFromCandidates(result.priceCandidates);
      const original = pickPriceFromCandidates(result.originalPriceCandidates);
      const images = rankImageUrls(result.images).slice(0, 12);
      const warnings: string[] = [];
      if (!picked) warnings.push('Trang sàn chưa hiển thị giá. Hãy đăng nhập trang sàn nếu trang yêu cầu, rồi bấm Đọc lại.');
      if (!images.length) warnings.push('Không đọc được ảnh');
      if (!result.description) warnings.push('Không đọc được mô tả');
      return {
        ok: true,
        product: {
          url: result.url,
          sourceUrl: url,
          title: result.title,
          description: result.description || '',
          price: picked ? picked.display : '',
          priceValue: picked ? picked.value : undefined,
          originalPrice: original && (!picked || original.value !== picked.value) ? original.display : undefined,
          images,
          selectedImages: images.slice(0, 5),
          note: '',
          warnings
        }
      };
    } catch (err: any) {
      return { ok: false, error: this.aborted ? 'Đã dừng đọc sản phẩm' : err.message };
    } finally {
      if (parallel) {
        this.batchWindows.delete(win);
        if (!win.isDestroyed()) win.destroy();
      }
    }
  }

  async readMusic(url: string) {
    if (this.batchActive) return { ok: false, error: 'Hãy chờ lượt đọc sản phẩm kết thúc trước khi đọc nhạc.' };
    if (this.loginWatch) return { ok: false, error: 'Hãy hoàn tất hoặc đóng cửa sổ đăng nhập trước khi đọc nhạc.' };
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

  async fetchImage(imageUrl: string): Promise<{ ok: boolean; dataUrl?: string; error?: string }> {
    let url: URL;
    try {
      url = new URL(imageUrl);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    } catch {
      return { ok: false, error: 'URL ảnh không hợp lệ.' };
    }
    const ses = session.fromPartition(SHOP_PARTITION);
    return new Promise((resolve) => {
      try {
        const req = net.request({ method: 'GET', url: url.href, session: ses });
        const finish = (result: { ok: boolean; dataUrl?: string; error?: string }) => {
          clearTimeout(timer);
          resolve(result);
        };
        const abort = () => {
          finish({ ok: false, error: 'Không tải được ảnh sản phẩm.' });
          req.abort();
        };
        const timer = setTimeout(abort, 6000);
        req.on('response', (res) => {
          const mediaType = res.headers['content-type'];
          const mime = (Array.isArray(mediaType) ? mediaType[0] : mediaType || '').split(';')[0].toLowerCase();
          if (res.statusCode < 200 || res.statusCode >= 300 || !/^image\/(jpeg|png|webp|gif|avif)$/.test(mime)) {
            abort();
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > 8 * 1024 * 1024) abort();
            else chunks.push(chunk);
          });
          res.on('end', () => {
            if (!size) return finish({ ok: false, error: 'Ảnh sản phẩm trống.' });
            finish({ ok: true, dataUrl: 'data:' + mime + ';base64,' + Buffer.concat(chunks).toString('base64') });
          });
          res.on('error', abort);
        });
        req.on('error', () => finish({ ok: false, error: 'Không tải được ảnh sản phẩm.' }));
        req.end();
      } catch {
        resolve({ ok: false, error: 'Không tải được ảnh sản phẩm.' });
      }
    });
  }

  dispose(): void {
    this.stopLoginWatch();
    this.aborted = true;
    for (const win of this.batchWindows) if (!win.isDestroyed()) win.destroy();
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
  }
}
