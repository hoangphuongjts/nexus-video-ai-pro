// Hàm thuần (chạy được cả main + renderer + node test) cho đường đọc link shop.
// Tách ra khỏi ShopScraperModule để kiểm thử được mà không cần mở Electron:
// giá, URL trang sản phẩm, lọc/xếp hạng ảnh. Không chứa logic DOM — phần đọc
// DOM vẫn nằm trong script tiêm của ShopScraperModule, chỉ trả "ứng viên" về
// đây để chọn/chuẩn hoá.

/** Chuỗi tiền Việt, VD "189.000đ", "1.840.000đ", "₫189.000", "12,500 VND", "500đ". */
const MONEY_AFTER_RE = /(\d[\d.,]*)\s*(?:₫|đ|VND)/i;
const MONEY_BEFORE_RE = /(?:₫|đ|VND)\s*(\d[\d.,]*)/i;

/** Đọc số tiền từ một chuỗi. Trả null nếu không có số tiền (VD "12%" không phải giá). */
export function normalizePriceValue(text: string): number | null {
  if (!text) return null;
  const m = String(text).match(MONEY_AFTER_RE) || String(text).match(MONEY_BEFORE_RE);
  if (!m) return null;
  const digits = (m[1] || '').replace(/[.,]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const value = Number(digits);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Chuẩn hoá số tiền về dạng hiển thị "189.000đ" (ngàn cách bằng dấu chấm). */
export function formatPriceVnd(value: number): string {
  return `${Math.round(value).toLocaleString('vi-VN')}đ`;
}

/**
 * Chọn giá từ danh sách ứng viên đã xếp theo độ tin cậy (JSON-LD/meta/selector
 * trước, regex toàn trang sau). Trả null nếu không ứng viên nào đọc được giá.
 */
export function pickPriceFromCandidates(
  candidates: Array<string | null | undefined>
): { display: string; value: number } | null {
  for (const raw of candidates) {
    if (!raw) continue;
    const value = normalizePriceValue(String(raw));
    if (value !== null) return { display: formatPriceVnd(value), value };
  }
  return null;
}

export function isAffiliateShopeeUrl(raw: string): boolean {
  return /affiliate\.shopee\.vn/i.test(raw || '');
}

/**
 * Chỉ nhận URL trang sản phẩm Shopee / TikTok Shop (kể cả link affiliate và
 * link rút gọn vt.tiktok.com — loại này chỉ kiểm chứng được sau khi resolve).
 * Link tìm kiếm, link shop, link danh mục, link đăng nhập đều bị loại.
 */
export function isProductPageUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol)) return false;
  const host = u.hostname.toLowerCase();
  const path = u.pathname;
  if (host === 'affiliate.shopee.vn') return /\/offer\/product_offer\//i.test(path);
  if (host === 'shopee.vn' || host.endsWith('.shopee.vn')) {
    if (/^\/(buyer|search|shop|category|mall|flash_sale|daily_discover|collection|user|cart|checkout)\b/i.test(path)) return false;
    return /-i\.\d+\.\d+\/?$/.test(path) || /^\/product\/\d+\/\d+/.test(path);
  }
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    if (host === 'vt.tiktok.com') return true; // link rút gọn: kiểm chứng sau khi resolve
    return /\/view\/product\/\d+/.test(path) || /\/product\/\d+/.test(path);
  }
  return false;
}

/** Mã sản phẩm sau khi đã mở link trực tiếp hoặc resolve link rút gọn. */
export function shopProductKey(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    const host = url.hostname;
    const path = url.pathname;
    if (host === 'shopee.vn' || host.endsWith('.shopee.vn')) {
      if (host === 'affiliate.shopee.vn') return '';
      const id = path.match(/-i[.](\d+)[.](\d+)\/?$/i) || path.match(/^\/product\/(\d+)\/(\d+)\/?$/i);
      return id ? 'shopee:' + id[1] + ':' + id[2] : '';
    }
    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
      const id = path.match(/\/product\/(\d+)(?:\/|$)/i);
      return id ? 'tiktok:' + id[1] : '';
    }
    return '';
  } catch {
    return '';
  }
}

const SHOPEE_IMAGE_HOST = /(?:^|[.])img[.]susercontent[.]com$/i;
const KNOWN_SHOPEE_INTERFACE_ASSETS = new Set([
  'vn-11134004-81ztc-mvd45h1848hvf3', // Logo Modolivio
  'vn-11134258-81ztc-mvyr74gkwlc3e3', // Khung ưu đãi 12.12
  'vn-11134258-81ztc-mvyr4e8lce8781',
  'vn-11134258-81ztc-mvyqcyp9337q4c'
]);

function shopeeImageAsset(url: URL): string | undefined {
  if (!SHOPEE_IMAGE_HOST.test(url.hostname) || !url.pathname.startsWith('/file/')) return;
  return url.pathname.slice('/file/'.length).replace(/(?:_tn|_cover|@.*|[.](?:jpe?g|png|webp|avif))+$/gi, '');
}

export function isShopInterfaceImage(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.hostname === 'deo.shopeemobile.com' && /^\/shopee\/shopee-pcmall-/i.test(url.pathname)) return true;
    return KNOWN_SHOPEE_INTERFACE_ASSETS.has(shopeeImageAsset(url) || '');
  } catch {
    return false;
  }
}

const IMAGE_JUNK_RE = /avatar|icon|logo|badge|banner|promo|suggest|recommend|placeholder|sprite|pixel|tracking|advert|qrcode|qr-code|download-app/i;

/**
 * Lọc ảnh rác theo URL (avatar/icon/logo/badge/banner/ảnh gợi ý...), khử trùng,
 * giữ nguyên thứ tự ưu tiên mà phía DOM đã xếp (ảnh gallery chính trước).
 */
export function rankImageUrls(urls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    if (!raw || typeof raw !== 'string') continue;
    const url = raw.trim();
    if (!/^https?:\/\//i.test(url) || IMAGE_JUNK_RE.test(url)) continue;
    if (isShopInterfaceImage(url)) continue;
    let parsed: URL;
    try { parsed = new URL(url); } catch { continue; }
    const key = shopeeImageAsset(parsed) || url;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(url);
  }
  return out;
}
