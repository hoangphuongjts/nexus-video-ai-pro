const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

const appSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/App.tsx'), 'utf8');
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
    appSrc.includes("import QuickModeTab from './modules/workflow/QuickModeTab'"),
    'App.tsx phải import QuickModeTab'
  );
  const renderBodyIdx = appSrc.indexOf('const renderBody');
  assert.notEqual(renderBodyIdx, -1, 'App.tsx phải có renderBody()');
  const quickBranchIdx = appSrc.indexOf("if (activeProject.mode === 'quick'", renderBodyIdx);
  assert.notEqual(quickBranchIdx, -1, "renderBody() phải có nhánh mode === 'quick'");
  const quickReturnIdx = appSrc.indexOf('<QuickModeTab', quickBranchIdx);
  assert.notEqual(quickReturnIdx, -1, "nhánh quick phải trả về <QuickModeTab />");
  const detailReturnIdx = appSrc.indexOf('return <DetailStudioView', renderBodyIdx);
  assert.notEqual(detailReturnIdx, -1, 'renderBody() vẫn giữ DetailStudioView cho mode khác');
  assert.ok(
    quickReturnIdx < detailReturnIdx,
    'QuickModeTab phải được trả về TRƯỚC fallback DetailStudioView (quick không được rơi vào Studio mặc định)'
  );
  // QuickModeTab chỉ mở Studio khi người dùng bấm "Mở Studio" — không phải mặc định.
  assert.ok(
    appSrc.includes("activeProject.mode === 'quick' && !quickStudioOpen"),
    "nhánh quick chỉ sang Studio khi quickStudioOpen (bấm 'Mở Studio')"
  );
});

test('2. QuickModeTab có UI dán link: nút Đọc link gọi api.shopRead trong handleReadLinks', () => {
  assert.ok(quickSrc.includes('Đọc link'), 'QuickModeTab phải có nút "Đọc link"');
  assert.ok(
    quickSrc.includes('onClick={() => void handleReadLinks()}'),
    'nút "Đọc link" phải gọi handleReadLinks'
  );
  const body = fnBody(quickSrc, 'const handleReadLinks', 'const handleAddManual');
  assert.ok(body.includes('api.shopRead('), 'handleReadLinks phải gọi api.shopRead để đọc link');
  assert.ok(body.includes('parseProductLine'), 'handleReadLinks phải tách URL khỏi dòng đã dán');
});

test('3. Không giới hạn số link: handleReadLinks không cắt 10, không còn nhãn tối đa 10', () => {
  const body = fnBody(quickSrc, 'const handleReadLinks', 'const handleAddManual');
  assert.ok(!body.includes('slice(0, 10)'), 'handleReadLinks không được cắt .slice(0, 10)');
  assert.ok(!body.includes('slice(0,10)'), 'handleReadLinks không được cắt .slice(0,10)');
  assert.ok(!quickSrc.includes('slice(0, 10)'), 'QuickModeTab không được cắt 10 link ở bất cứ chỗ nào');
  const visible = stripComments(quickSrc);
  assert.ok(!visible.includes('tối đa 10'), 'QuickModeTab không được còn nhãn "tối đa 10" (quyết định 02/12/2026: bỏ giới hạn)');
  assert.ok(
    quickSrc.includes('Không giới hạn số link'),
    'ghi chú quyết định bỏ giới hạn phải còn trong code để đời sau không khóa lại 10 link'
  );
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
  assert.ok(rereadBody.includes('api.shopRead(prod.sourceUrl || prod.url)'), '"Đọc lại" phải đọc lại đúng link của sản phẩm');
  assert.ok(quickSrc.includes('Mô tả đọc được'), 'thẻ sản phẩm phải có ô "Mô tả đọc được"');
  assert.ok(quickSrc.includes('maxLength={1500}'), 'ô mô tả giới hạn 1500 ký tự như Vanzo');
});

test('5. ShopScraperModule chờ link affiliate Shopee render xong mới đọc', () => {
  // Việc chờ render đã tách khỏi readProduct thành waitForProductReady (vòng
  // v2): nhận diện affiliate + poll tín hiệu giá/gallery tới 10s, thử lại 1
  // lần khi rỗng; extractProduct trả về URL thật sau chuyển hướng.
  const readBody = fnBody(scraperSrc, 'async readProduct(', 'async readMusic(');
  const waitBody = fnBody(scraperSrc, 'private async waitForProductReady', 'private async extractProduct');
  const extractBody = fnBody(scraperSrc, 'private async extractProduct', 'private isEmptyExtract');
  assert.ok(
    waitBody.includes('isAffiliateShopeeUrl'),
    'waitForProductReady phải nhận diện link affiliate.shopee.vn'
  );
  assert.ok(
    waitBody.includes('hasPrice'),
    'waitForProductReady phải chờ cho tới khi trang affiliate hiện giá hoặc chuyển khỏi affiliate'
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
