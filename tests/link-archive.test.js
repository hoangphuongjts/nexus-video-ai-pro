const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');

async function bundle(entry, name) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `nexus-${name}-`));
  const outFile = path.join(tmpDir, `${name}.cjs`);
  await esbuild.build({
    entryPoints: [path.join(ROOT, entry)],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: outFile
  });
  return require(outFile);
}

let archive;
let storeMod;
let apiMod;

test.before(async () => {
  archive = await bundle('src/shared/linkArchive.ts', 'linkArchive');
  storeMod = await bundle('src/main/modules/google/linkArchiveStore.ts', 'linkArchiveStore');
  apiMod = await bundle('src/main/modules/google/googleSheetsApi.ts', 'googleSheetsApi');
});

test('normalizeLinkKey: cùng link khác hoa/thường và khoảng trắng thì trùng nhau', () => {
  assert.equal(
    archive.normalizeLinkKey('  HTTPS://Affiliate.Shopee.vn/offer/product_offer/123  '),
    archive.normalizeLinkKey('https://affiliate.shopee.vn/offer/product_offer/123')
  );
  assert.notEqual(
    archive.normalizeLinkKey('https://affiliate.shopee.vn/offer/1'),
    archive.normalizeLinkKey('https://affiliate.shopee.vn/offer/2')
  );
});

test('estimateCommission: giá × % làm tròn đồng; thiếu giá hoặc thiếu % thì null', () => {
  assert.equal(archive.estimateCommission(189000, '12%'), 22680);
  assert.equal(archive.estimateCommission(189000, 'Hoa hồng 10%'), 18900);
  assert.equal(archive.estimateCommission(null, '12%'), null);
  assert.equal(archive.estimateCommission(189000, ''), null);
  assert.equal(archive.estimateCommission(189000, 'không rõ'), null);
});

test('buildLinkEntry + linkEntryToRow: đủ 9 cột theo đúng thứ tự tiêu đề', () => {
  const entry = archive.buildLinkEntry({
    sourceUrl: 'https://affiliate.shopee.vn/offer/product_offer/51121796462',
    resolvedUrl: 'https://shopee.vn/quan-dai-nu-i.123.456',
    title: 'Quần dài nữ SOLADO',
    price: '189.000đ',
    priceValue: 189000,
    commission: '12%',
    projectId: 'p1',
    projectName: 'Dự án 2'
  });
  assert.equal(entry.status, 'chưa làm');
  assert.equal(entry.synced, false);
  assert.equal(entry.commissionValue, 22680);
  const row = archive.linkEntryToRow(entry);
  assert.equal(row.length, archive.LINK_ARCHIVE_COLUMNS.length);
  assert.equal(row[0], new Date(entry.pastedAt).toLocaleDateString('vi-VN'));
  assert.equal(row[1], 'https://affiliate.shopee.vn/offer/product_offer/51121796462');
  assert.equal(row[2], 'https://shopee.vn/quan-dai-nu-i.123.456');
  assert.equal(row[3], 'Quần dài nữ SOLADO');
  assert.equal(row[4], '189.000đ');
  assert.equal(row[5], '12%');
  assert.equal(row[6], '22680');
  assert.equal(row[7], 'Dự án 2');
  assert.equal(row[8], 'chưa làm');
});

test('LinkArchiveStore: ghi trùng link gốc thì cập nhật, không thêm dòng', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-linkstore-'));
  const store = new storeMod.LinkArchiveStore(path.join(dir, 'link-archive.json'));
  const e1 = archive.buildLinkEntry({ sourceUrl: 'https://shopee.vn/a', title: 'A cũ', price: '100.000đ', priceValue: 100000, commission: '10%' });
  store.record(e1);
  const e2 = archive.buildLinkEntry({ sourceUrl: '  https://shopee.vn/a ', title: 'A mới', price: '120.000đ', priceValue: 120000, commission: '10%' });
  const merged = store.record(e2);
  const all = store.load();
  assert.equal(all.length, 1);
  assert.equal(all[0].title, 'A mới');
  assert.equal(all[0].price, '120.000đ');
  assert.equal(merged.pastedAt, e1.pastedAt); // giữ ngày dán đầu tiên
  assert.equal(store.pending().length, 1);
});

test('LinkArchiveStore: markDone đổi trạng thái, markSynced đánh dấu dòng Sheet', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-linkstore-'));
  const store = new storeMod.LinkArchiveStore(path.join(dir, 'link-archive.json'));
  store.record(archive.buildLinkEntry({ sourceUrl: 'https://shopee.vn/b', title: 'B' }));
  assert.equal(store.markDone('https://shopee.vn/b')?.status, 'đã làm video');
  assert.equal(store.markSynced('https://shopee.vn/b', 5)?.sheetRow, 5);
  assert.equal(store.pending().length, 0);
  assert.equal(store.markDone('https://shopee.vn/khong-co'), null);
});

// ---- Google Sheets API với fetch giả ----

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    for (const route of routes) {
      if (route.match(url, init)) {
        const body = typeof route.body === 'function' ? route.body(url, init) : route.body;
        return {
          ok: route.status < 400,
          status: route.status,
          json: async () => body,
          text: async () => JSON.stringify(body)
        };
      }
    }
    throw new Error(`no route for ${url}`);
  };
  fn.calls = calls;
  return fn;
}

test('googleSheetsApi.findSpreadsheet: tìm thấy theo tên, không thấy thì null', async () => {
  const found = fakeFetch([
    { match: (u) => u.includes('/drive/v3/files?q='), status: 200, body: { files: [{ id: 'sheet-1', webViewLink: 'https://docs.google.com/spreadsheets/d/sheet-1' }] } }
  ]);
  const hit = await apiMod.findSpreadsheet(found, 'token-x');
  assert.equal(hit.id, 'sheet-1');
  assert.ok(found.calls[0].url.includes(encodeURIComponent("name = 'Nexus — Kho link làm nhanh'")));
  assert.equal(found.calls[0].init.headers.Authorization, 'Bearer token-x');

  const missing = fakeFetch([
    { match: (u) => u.includes('/drive/v3/files?q='), status: 200, body: { files: [] } }
  ]);
  assert.equal(await apiMod.findSpreadsheet(missing, 'token-x'), null);
});

test('googleSheetsApi.createSpreadsheet: tạo đúng mimeType bảng tính', async () => {
  const fetchFn = fakeFetch([
    { match: (u, i) => u.endsWith('/drive/v3/files') && i.method === 'POST', status: 200, body: { id: 'sheet-2', webViewLink: 'https://docs.google.com/spreadsheets/d/sheet-2' } }
  ]);
  const created = await apiMod.createSpreadsheet(fetchFn, 'token-x');
  assert.equal(created.id, 'sheet-2');
  const body = JSON.parse(fetchFn.calls[0].init.body);
  assert.equal(body.mimeType, 'application/vnd.google-apps.spreadsheet');
  assert.equal(body.name, 'Nexus — Kho link làm nhanh');
});

test('googleSheetsApi.appendLinkRow: trùng link thì không append, trả về dòng cũ', async () => {
  const fetchFn = fakeFetch([
    {
      match: (u) => u.includes('/values/') && u.includes('B2%3AB2000'),
      status: 200,
      body: { values: [['https://shopee.vn/a'], ['https://shopee.vn/b']] }
    },
    { match: () => true, status: 200, body: { updates: { updatedRange: 'Kho link!A4:I4' } } }
  ]);
  const entry = archive.buildLinkEntry({ sourceUrl: 'https://shopee.vn/b', title: 'B' });
  const row = await apiMod.appendLinkRow(fetchFn, 'token-x', 'sheet-1', entry);
  assert.equal(row, 3); // link b đã ở dòng 3
  assert.equal(fetchFn.calls.filter((c) => c.init.method === 'POST').length, 0); // không gọi append
});

test('googleSheetsApi.appendLinkRow: link mới thì append đúng 9 cột', async () => {
  const fetchFn = fakeFetch([
    { match: (u) => u.includes('B2%3AB2000'), status: 200, body: { values: [['https://shopee.vn/a']] } },
    { match: (u) => u.includes(':append'), status: 200, body: { updates: { updatedRange: 'Kho link!A3:I3' } } }
  ]);
  const entry = archive.buildLinkEntry({
    sourceUrl: 'https://shopee.vn/c', title: 'C', price: '50.000đ', priceValue: 50000, commission: '20%', projectName: 'Dự án 2'
  });
  const row = await apiMod.appendLinkRow(fetchFn, 'token-x', 'sheet-1', entry);
  assert.equal(row, 3);
  const appendCall = fetchFn.calls.find((c) => c.init.method === 'POST');
  const payload = JSON.parse(appendCall.init.body);
  assert.equal(payload.values[0].length, 9);
  assert.equal(payload.values[0][1], 'https://shopee.vn/c');
  assert.equal(payload.values[0][6], '10000'); // 20% của 50.000đ
});

test('googleSheetsApi: lỗi 401/403 báo rõ bằng tiếng Việt, gợi ý nối lại', async () => {
  const fetchFn = fakeFetch([
    { match: () => true, status: 401, body: { error: { message: 'Invalid Credentials' } } }
  ]);
  await assert.rejects(
    () => apiMod.findSpreadsheet(fetchFn, 'token-het-han'),
    (err) => /ngắt kết nối rồi nối lại/i.test(err.message)
  );
});

test('googleSheetsApi.updateLinkStatus: ghi đúng ô I của dòng', async () => {
  const fetchFn = fakeFetch([
    { match: (u) => u.includes('/values/') && u.includes('I7'), status: 200, body: {} }
  ]);
  await apiMod.updateLinkStatus(fetchFn, 'token-x', 'sheet-1', 7, 'đã làm video');
  const call = fetchFn.calls[0];
  assert.equal(call.init.method, 'PUT');
  assert.deepEqual(JSON.parse(call.init.body).values, [['đã làm video']]);
});
