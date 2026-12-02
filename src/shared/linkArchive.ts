// Kho link làm nhanh — bản ghi link dán + map sang dòng Google Sheet.
// Thuần (không import electron) để test được bằng node.
// Sheet "Nexus — Kho link làm nhanh", tab "Kho link".
// Một link = một dòng; trùng link gốc thì không ghi trùng.

export type LinkStatus = 'chưa làm' | 'đã làm video';

export interface LinkArchiveEntry {
  /** Link gốc đã dán (khóa khử trùng). */
  sourceUrl: string;
  /** Link sản phẩm sau resolve (trang thật). */
  resolvedUrl: string;
  /** Ngày dán, ISO. */
  pastedAt: string;
  title: string;
  price: string;
  priceValue: number | null;
  /** VD "10%" — chuỗi như trên thẻ sản phẩm. */
  commission: string;
  /** Hoa hồng ước tính / đơn (đồng), null khi chưa tính được. */
  commissionValue: number | null;
  projectId: string;
  projectName: string;
  status: LinkStatus;
  /** Đã đồng bộ lên Sheet chưa. */
  synced: boolean;
  /** Dòng trên Sheet (1-based, tính cả header) nếu đã đồng bộ. */
  sheetRow?: number;
}

export const LINK_SHEET_TITLE = 'Nexus — Kho link làm nhanh';
export const LINK_SHEET_TAB = 'Kho link';
export const LINK_ARCHIVE_COLUMNS = [
  'Ngày dán',
  'Link gốc đã dán',
  'Link sản phẩm (sau resolve)',
  'Tên sản phẩm',
  'Giá',
  '% hoa hồng',
  'Hoa hồng ước tính / đơn (đồng)',
  'Dự án',
  'Trạng thái'
] as const;

export function normalizeLinkKey(url: string): string {
  const raw = String(url || '').trim();
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}${u.pathname}${u.search}`.toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

/** Hoa hồng ước tính / đơn = giá × % / 100 (làm tròn đồng). */
export function estimateCommission(priceValue: number | null, commission: string): number | null {
  if (!priceValue || priceValue <= 0) return null;
  const m = String(commission || '').replace(',', '.').match(/([\d.]+)\s*%/);
  if (!m) return null;
  const pct = parseFloat(m[1]);
  if (!Number.isFinite(pct) || pct <= 0) return null;
  return Math.round((priceValue * pct) / 100);
}

export function linkEntryToRow(entry: LinkArchiveEntry): string[] {
  return [
    entry.pastedAt ? new Date(entry.pastedAt).toLocaleDateString('vi-VN') : '',
    entry.sourceUrl,
    entry.resolvedUrl || entry.sourceUrl,
    entry.title,
    entry.price,
    entry.commission,
    entry.commissionValue != null ? String(entry.commissionValue) : '',
    entry.projectName,
    entry.status
  ];
}

export function buildLinkEntry(input: {
  sourceUrl: string;
  resolvedUrl?: string;
  title?: string;
  price?: string;
  priceValue?: number | null;
  commission?: string;
  projectId?: string;
  projectName?: string;
}): LinkArchiveEntry {
  const priceValue = typeof input.priceValue === 'number' && Number.isFinite(input.priceValue) ? input.priceValue : null;
  const commission = String(input.commission || '').trim();
  return {
    sourceUrl: String(input.sourceUrl || '').trim(),
    resolvedUrl: String(input.resolvedUrl || input.sourceUrl || '').trim(),
    pastedAt: new Date().toISOString(),
    title: String(input.title || '').trim(),
    price: String(input.price || '').trim(),
    priceValue,
    commission,
    commissionValue: estimateCommission(priceValue, commission),
    projectId: String(input.projectId || ''),
    projectName: String(input.projectName || ''),
    status: 'chưa làm',
    synced: false
  };
}
