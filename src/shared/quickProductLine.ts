// Tách thông tin sản phẩm từ dòng dán trong ô "Dán link sản phẩm" (Làm nhanh).
// Dòng có thể chỉ có link, hoặc có cả tên/giá/hoa hồng + link (dạng affiliate), VD:
//   "10. Quần dài nữ SOLADO Black Pants | 189.000đ × 12% = 22.680đ https://affiliate.shopee.vn/offer/product_offer/51121796462"
// Link affiliate Shopee (affiliate.shopee.vn) trả về trang SPA, không redirect HTTP —
// phía đọc link (ShopScraperModule) chờ JS render/chuyển hướng; còn ở đây chỉ tách
// URL ra khỏi dòng và giữ tên/giá làm dữ liệu dự phòng khi đọc link thất bại.

export interface ParsedProductLine {
  /** URL đầu tiên tìm thấy trong dòng ('' nếu dòng không có link). */
  url: string;
  /** Tên sản phẩm tách từ dòng ('' nếu không tách được). */
  title: string;
  /** Giá bán — số tiền đầu tiên trong dòng, VD "189.000đ" ('' nếu không có). */
  price: string;
  /** Hoa hồng affiliate — VD "12% = 22.680đ" ('' nếu dòng không ghi %). Không gửi cho Muse. */
  commission: string;
}

const MONEY_RE = /(\d{1,3}(?:[.,]\d{3})+|\d{4,})\s*(?:₫|đ|VND)/gi;

/** Tiêu đề trang chung chung (không phải tên sản phẩm) mà trang affiliate trả về. */
export const GENERIC_SHOP_TITLE = /shopee affiliate program/i;

/** Ưu tiên tên đọc được từ shop; tên chung chung hoặc rỗng thì dùng tên đã tách từ dòng dán. */
export function pickProductTitle(readTitle: string, fallbackTitle: string): string {
  if (readTitle && !GENERIC_SHOP_TITLE.test(readTitle)) return readTitle;
  return fallbackTitle || readTitle || 'Sản phẩm';
}

export function parseProductLine(line: string): ParsedProductLine {
  const urlMatch = line.match(/https?:\/\/[^\s"'<>]+/i);
  const url = urlMatch ? urlMatch[0].replace(/[),.;]+$/, '') : '';
  const text = line
    .replace(/https?:\/\/[^\s"'<>]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const money = [...text.matchAll(MONEY_RE)].map((m) => m[0].trim());
  const price = money[0] || '';
  const pct = text.match(/(\d+(?:[.,]\d+)?)\s*%/);
  const commission = pct ? `${pct[1]}%${money.length > 1 ? ` = ${money[money.length - 1]}` : ''}` : '';
  let title = text.replace(/^\s*\d+\s*[.)]\s*/, '');
  const barIdx = title.indexOf('|');
  if (barIdx >= 0) {
    title = title.slice(0, barIdx).replace(MONEY_RE, ' ');
  } else {
    title = title
      .replace(MONEY_RE, ' ')
      .replace(/×.*$/, '')
      .replace(/=.*$/, '');
  }
  title = title.replace(/\s+/g, ' ').trim();
  return { url, title, price, commission };
}
