const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

const appSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/App.tsx'), 'utf8');
const workspaceSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/modules/workflow/ProductionWorkspace.tsx'), 'utf8');
const quickSrc = fs.readFileSync(
  path.join(ROOT, 'src/renderer/modules/workflow/QuickModeTab.tsx'),
  'utf8'
);
const scraperSrc = fs.readFileSync(
  path.join(ROOT, 'src/main/modules/scraper/ShopScraperModule.ts'),
  'utf8'
);

// Bỏ comment dạng // cả dòng và /* */ để kiểm tra nhãn hiển thị thật.
// (Ghi chú quyết định ở QuickModeTab.tsx:55 có nhắc "Vanzo khóa tối đa 10 link"
// trong comment — đó không phải nhãn UI, nên không được tính.)
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
}

function fnBody(src, fnStart, fnEnd) {
  const start = src.indexOf(fnStart);
  assert.notEqual(start, -1, `không tìm thấy ${fnStart}`);
  const end = fnEnd ? src.indexOf(fnEnd, start) : src.length;
  assert.notEqual(end, -1, `không tìm thấy ${fnEnd}`);
  return src.slice(start, end);
}

test('1. Tab Làm nhanh không còn mồ côi: dự án quick mở QuickModeTab thay vì Studio mặc định', () => {
  // Lỗi gốc (02/12/2026): QuickModeTab chỉ còn dòng import, không chỗ nào render,
  // còn renderBody() trả DetailStudioView cho mọi mode — test cũ vẫn xanh vì
  // không có test nào đi qua tuyến render này. Test này bắt đúng tuyến đó.
  assert.ok(
    appSrc.includes('return <ProductionWorkspace />') && workspaceSrc.includes("import QuickModeTab from './QuickModeTab'"),
    'App mở phân hệ sản xuất, phân hệ dùng QuickModeTab'
  );
  const renderBodyIdx = workspaceSrc.indexOf('const renderBody');
  assert.notEqual(renderBodyIdx, -1, 'Phân hệ sản xuất phải có renderBody()');
  const quickBranchIdx = workspaceSrc.indexOf("if (activeProject.mode === 'quick'", renderBodyIdx);
  assert.notEqual(quickBranchIdx, -1, "renderBody() phải có nhánh mode === 'quick'");
  const quickReturnIdx = workspaceSrc.indexOf('<QuickModeTab', quickBranchIdx);
  assert.notEqual(quickReturnIdx, -1, "nhánh quick phải trả về <QuickModeTab />");
  const detailReturnIdx = workspaceSrc.indexOf('return <DetailStudioView', renderBodyIdx);
  assert.notEqual(detailReturnIdx, -1, 'renderBody() vẫn giữ DetailStudioView cho mode khác');
  assert.ok(
    quickReturnIdx < detailReturnIdx,
    'QuickModeTab phải được trả về TRƯỚC fallback DetailStudioView (quick không được rơi vào Studio mặc định)'
  );
  // QuickModeTab chỉ mở Studio khi người dùng bấm "Mở Studio" — không phải mặc định.
  assert.ok(
    workspaceSrc.includes("activeProject.mode === 'quick' && !quickStudioOpen"),
    "nhánh quick chỉ sang Studio khi quickStudioOpen (bấm 'Mở Studio')"
  );
});

test('2. Nút Đọc link chuyển lượt nhiều link sang các phiên đọc song song', () => {
  assert.ok(quickSrc.includes('Đọc link'), 'QuickModeTab phải có nút "Đọc link"');
  assert.ok(
    quickSrc.includes('onClick={() => void handleReadLinks()}'),
    'nút "Đọc link" phải gọi handleReadLinks'
  );
  const body = fnBody(quickSrc, 'const handleReadLinks', 'const handleAddManual');
  assert.match(body, /api\.shopRead\(entry\.url, withUrl\.length > 1\)/, 'chỉ dùng phiên song song khi có nhiều link');
  assert.match(body, /Promise\.allSettled\(/, 'chờ các phiên kết thúc trước khi đóng lượt đọc');
  assert.ok(body.includes('parseProductLine'), 'handleReadLinks phải tách URL khỏi dòng đã dán');
});

test('3. Không giới hạn số link: handleReadLinks không cắt 10, không còn nhãn tối đa 10', () => {
  const body = fnBody(quickSrc, 'const handleReadLinks', 'const handleAddManual');
  assert.ok(!body.includes('slice(0, 10)'), 'handleReadLinks không được cắt .slice(0, 10)');
  assert.ok(!body.includes('slice(0,10)'), 'handleReadLinks không được cắt .slice(0,10)');
  assert.ok(!quickSrc.includes('slice(0, 10)'), 'QuickModeTab không được cắt 10 link ở bất cứ chỗ nào');
  const visible = stripComments(quickSrc);
  assert.ok(!visible.includes('tối đa 10'), 'QuickModeTab không được còn nhãn "tối đa 10" (quyết định 02/12/2026: bỏ giới hạn)');
});

test('4. Thẻ sản phẩm có Đọc lại, Xem và ô Mô tả đọc được', () => {
  assert.ok(quickSrc.includes('handleRereadProduct'), 'QuickModeTab phải có handleRereadProduct');
  assert.ok(
    quickSrc.includes('onClick={() => void handleRereadProduct(prod)}'),
    'nút "Đọc lại" phải gọi handleRereadProduct'
  );
  assert.ok(
    quickSrc.includes('api.shopShow(true, prod.url)'),
    'nút "Xem" phải mở link sản phẩm qua api.shopShow'
  );
  const rereadBody = fnBody(quickSrc, 'const handleRereadProduct', 'const handleUploadBg');
  assert.ok(rereadBody.includes('api.shopRead(prod.sourceUrl || prod.url, true, true)'), '"Đọc lại" phải đọc lại đúng link của sản phẩm');
  assert.ok(quickSrc.includes('value={prod.description}'), 'thẻ sản phẩm phải hiển thị mô tả đã đọc');
  const descriptionField = quickSrc.match(/<textarea\b[^>]*value=\{prod\.description\}[^>]*>/);
  assert.ok(descriptionField, 'mô tả sản phẩm có thể chỉnh sửa');
  assert.doesNotMatch(descriptionField[0], /\bmaxLength\b/, 'ô mô tả giữ nội dung dài');
});

test('Đọc lại nhiều link chạy song song, bỏ lượt bấm trùng và chỉ đóng phiên sau link cuối', async () => {
  const { runInNewContext } = require('node:vm');
  const { transformSync } = require('esbuild');
  const source = fnBody(quickSrc, 'const runLinkRetry', 'const handleReadLinks');
  const { code } = transformSync(source + '\nrunLinkRetry;', { loader: 'ts' });
  const active = new Set();
  let stages = {};
  let opened = 0;
  let closed = 0;
  const retry = runInNewContext(code, {
    retryLinkKey: (url) => url,
    linkReadBusy: { current: false },
    retryKeys: { current: active },
    retrySession: {},
    closingRetrySession: {},
    stopRequestedRef: {},
    setRetryStages: (update) => { stages = update(stages); },
    setReadErrors: () => assert.fail('Không chờ lỗi trong lượt đọc lại thử nghiệm'),
    api: {
      shopBeginRead: async () => { opened++; return { ok: true }; },
      shopEndRead: async () => { closed++; }
    }
  });
  const started = new Map();
  const read = (url) => retry(url, (stage) => new Promise((resolve) => {
    stage('images');
    started.set(url, resolve);
  }));
  const first = read('a');
  const second = read('b');
  await retry('a', () => assert.fail('Đã chạy trùng link'));
  await new Promise(setImmediate);
  assert.deepEqual([...started.keys()], ['a', 'b']);
  assert.equal(opened, 1);
  assert.equal(stages.a, 'images');
  assert.equal(stages.b, 'images');
  started.get('b')();
  await second;
  assert.equal(stages.b, undefined);
  assert.equal(stages.a, 'images');
  assert.equal(closed, 0);
  started.get('a')();
  await first;
  assert.equal(closed, 1);
  assert.equal(active.size, 0);
});

test('5. ShopScraperModule chờ link affiliate Shopee render xong mới đọc', () => {
  const readBody = fnBody(scraperSrc, 'async readProduct(', 'async readMusic(');
  const waitBody = fnBody(scraperSrc, 'private async waitForProductReady', 'private async extractProduct');
  const extractBody = fnBody(scraperSrc, 'private async extractProduct', 'private isEmptyExtract');
  assert.ok(
    waitBody.includes('shopProductKey(state.url)'),
    'chỉ hoàn tất sớm sau khi đến URL sản phẩm thật'
  );
  assert.ok(
    waitBody.includes('state.hasDescription && state.images.length'),
    'chờ cả mô tả và ảnh sau chuyển hướng'
  );
  assert.ok(
    readBody.includes('waitForProductReady(win, 10000)'),
    'readProduct phải chờ tối đa 10s cho JS của trang affiliate chuyển hướng/render xong'
  );
  assert.ok(
    readBody.includes('isEmptyExtract(result)'),
    'readProduct thử lại 1 lần khi trang chưa render xong dữ liệu'
  );
  assert.ok(
    extractBody.includes('url: href'),
    'extractProduct phải trả về URL thật sau chuyển hướng (location.href), không phải URL affiliate gốc'
  );
});

test('6. Nút lập kịch bản lưu bản nháp và tách khỏi nút tạo clip', () => {
  assert.match(quickSrc, /const videoProducts = selectedVideoProducts\.length \? selectedVideoProducts : validProducts/);
  assert.match(quickSrc, /quickDraft \? handleApplyQuickDraft\(\) : void handleDraftBatch\(true, videoProducts\)/);
  assert.match(quickSrc, /handleStartBatch\(selectedVideoProducts\)[\s\S]*?Tạo clip trực tiếp cho sản phẩm đã chọn/);
  assert.match(quickSrc, /selectedVideoProducts = validProducts\.filter\(/);
  const direct = fnBody(quickSrc, 'const handleStartBatch', 'const startQuickDraftVideo');
  assert.match(direct, /await submitJobs\(entries, true\)/);
  assert.doesNotMatch(direct, /handleDraftBatch\(/);
  const draft = fnBody(quickSrc, 'const handleDraftBatch', 'const handleApplyQuickDraft');
  assert.match(draft, /quickScriptDraft: draft/);
  assert.match(draft, /startVideo = false/);
  assert.match(draft, /runId && inputsUnchanged && scenesUnchanged\s*\? startQuickDraftVideo\(project, draft, runId, existingScenes.length > 0\)/);
});
