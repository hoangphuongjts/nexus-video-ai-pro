// Client gọi Google Drive + Google Sheets API bằng fetch.
// Nhận fetchFn + getToken qua tham số (không import electron) để test được
// bằng fetch giả. Mọi lỗi HTTP đều throw Error với thông điệp tiếng Việt.
import { LINK_ARCHIVE_COLUMNS, LINK_SHEET_TAB, LINK_SHEET_TITLE, linkEntryToRow, type LinkArchiveEntry } from '../../../shared/linkArchive';

export type FetchFn = (url: string, init?: any) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<any>;
  text: () => Promise<string>;
}>;

const DRIVE_BASE = 'https://www.googleapis.com/drive/v3';
const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

async function callApi(
  fetchFn: FetchFn,
  token: string,
  url: string,
  init: any,
  what: string
): Promise<any> {
  let res;
  try {
    res = await fetchFn(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers || {}) }
    });
  } catch (err: any) {
    throw new Error(`Không gọi được Google (${what}): ${err?.message || 'lỗi mạng'}. Kiểm tra mạng rồi thử lại.`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Google từ chối truy cập (${what}, HTTP ${res.status}). Hãy ngắt kết nối rồi nối lại Google Drive. Chi tiết: ${body.slice(0, 200)}`);
    }
    throw new Error(`Google trả lỗi (${what}, HTTP ${res.status}): ${body.slice(0, 200)}`);
  }
  return res.json();
}

/** Tìm Sheet kho link đã tạo trước đó (theo tên, chưa vào thùng rác). */
export async function findSpreadsheet(fetchFn: FetchFn, token: string): Promise<{ id: string; webViewLink: string } | null> {
  const q = `name = '${LINK_SHEET_TITLE.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`;
  const data = await callApi(
    fetchFn,
    token,
    `${DRIVE_BASE}/files?q=${encodeURIComponent(q)}&fields=files(id%2Cname%2CwebViewLink)&spaces=drive`,
    { method: 'GET' },
    'tìm Sheet kho link'
  );
  const file = (data?.files || [])[0];
  return file ? { id: file.id, webViewLink: file.webViewLink || '' } : null;
}

/** Tạo Sheet kho link mới. */
export async function createSpreadsheet(fetchFn: FetchFn, token: string): Promise<{ id: string; webViewLink: string }> {
  const data = await callApi(
    fetchFn,
    token,
    `${DRIVE_BASE}/files`,
    { method: 'POST', body: JSON.stringify({ name: LINK_SHEET_TITLE, mimeType: 'application/vnd.google-apps.spreadsheet' }) },
    'tạo Sheet kho link'
  );
  if (!data?.id) throw new Error('Google không trả về id của Sheet vừa tạo.');
  return { id: data.id, webViewLink: data.webViewLink || '' };
}

/** Ghi hàng tiêu đề vào tab Kho link. */
export async function ensureSheetHeader(fetchFn: FetchFn, token: string, spreadsheetId: string): Promise<void> {
  const range = `${LINK_SHEET_TAB}!A1:I1`;
  await callApi(
    fetchFn,
    token,
    `${SHEETS_BASE}/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    { method: 'PUT', body: JSON.stringify({ range, values: [LINK_ARCHIVE_COLUMNS] }) },
    'ghi tiêu đề Sheet'
  );
}

/** Đọc cột Link gốc (B) để khử trùng: trả về map khóa-chuẩn-hóa → số dòng (1-based, tính cả header). */
export async function readExistingSourceUrls(
  fetchFn: FetchFn,
  token: string,
  spreadsheetId: string
): Promise<Map<string, number>> {
  const range = `${LINK_SHEET_TAB}!B2:B2000`;
  const data = await callApi(
    fetchFn,
    token,
    `${SHEETS_BASE}/${spreadsheetId}/values/${encodeURIComponent(range)}`,
    { method: 'GET' },
    'đọc link đã có trên Sheet'
  );
  const map = new Map<string, number>();
  const rows: Array<Array<string>> = data?.values || [];
  rows.forEach((row, i) => {
    const url = String(row?.[0] || '').trim();
    if (url) map.set(url.toLowerCase(), i + 2);
  });
  return map;
}

/** Thêm 1 dòng link vào cuối Sheet; trùng link gốc thì không ghi trùng mà trả về số dòng cũ. */
export async function appendLinkRow(fetchFn: FetchFn, token: string, spreadsheetId: string, entry: LinkArchiveEntry): Promise<number> {
  const existing = await readExistingSourceUrls(fetchFn, token, spreadsheetId);
  const dupRow = existing.get(entry.sourceUrl.trim().toLowerCase());
  if (dupRow) return dupRow;
  const data = await callApi(
    fetchFn,
    token,
    `${SHEETS_BASE}/${spreadsheetId}/values/${encodeURIComponent(LINK_SHEET_TAB)}!A:I:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    { method: 'POST', body: JSON.stringify({ values: [linkEntryToRow(entry)] }) },
    'ghi dòng link lên Sheet'
  );
  const updatedRange: string = data?.updates?.updatedRange || '';
  const m = updatedRange.match(/!A(\d+):/);
  if (m) return parseInt(m[1], 10);
  // Không parse được range trả về: dòng mới nằm sau dòng cuối đã đọc.
  return existing.size + 2;
}

/** Cập nhật cột Trạng thái (I) của 1 dòng. */
export async function updateLinkStatus(
  fetchFn: FetchFn,
  token: string,
  spreadsheetId: string,
  rowNumber: number,
  status: string
): Promise<void> {
  const range = `${LINK_SHEET_TAB}!I${rowNumber}`;
  await callApi(
    fetchFn,
    token,
    `${SHEETS_BASE}/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    { method: 'PUT', body: JSON.stringify({ range, values: [[status]] }) },
    'cập nhật trạng thái trên Sheet'
  );
}
