const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

const quickSrc = fs.readFileSync(
  path.join(ROOT, 'src/renderer/modules/workflow/QuickModeTab.tsx'),
  'utf8'
);
const studioSrc = fs.readFileSync(
  path.join(ROOT, 'src/renderer/modules/workflow/DetailStudioView.tsx'),
  'utf8'
);
const scraperSrc = fs.readFileSync(
  path.join(ROOT, 'src/main/modules/scraper/ShopScraperModule.ts'),
  'utf8'
);
const shopScrapeSrc = fs.readFileSync(
  path.join(ROOT, 'src/shared/shopScrape.ts'),
  'utf8'
);
const preloadSrc = fs.readFileSync(
  path.join(ROOT, 'src/preload/preload-app.ts'),
  'utf8'
);
const appContextSrc = fs.readFileSync(
  path.join(ROOT, 'src/renderer/core/AppContext.tsx'),
  'utf8'
);
const laneSrc = fs.readFileSync(
  path.join(ROOT, 'src/main/modules/automation/MuseLaneModule.ts'),
  'utf8'
);
const driveSrc = fs.readFileSync(
  path.join(ROOT, 'src/main/modules/google/GoogleDriveModule.ts'),
  'utf8'
);
const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main/main.ts'), 'utf8');

function fnBody(src, fnStart, fnEnd) {
  const start = src.indexOf(fnStart);
  assert.notEqual(start, -1, `không tìm thấy ${fnStart}`);
  const end = fnEnd ? src.indexOf(fnEnd, start) : src.length;
  assert.notEqual(end, -1, `không tìm thấy ${fnEnd}`);
  return src.slice(start, end);
}

// ---- P0-2: nút Dừng đọc link dừng thật cả lượt ----

test('P0-2: vòng lặp đọc link kiểm tra cờ dừng sau mỗi link', () => {
  const body = fnBody(quickSrc, 'const handleReadLinks', 'const handleRereadProduct');
  assert.ok(body.includes('if (stopRequestedRef.current)'), 'vòng lặp phải kiểm tra stopRequestedRef');
  assert.ok(body.includes('shop:beginRead') || body.includes('shopBeginRead'), 'lượt đọc mới phải reset cờ ở main');
  assert.ok(body.includes('shopEndRead'), 'kết thúc lượt phải gọi shopEndRead (finally)');
});

test('P0-2: readProduct không reset aborted = false đầu mỗi lần gọi', () => {
  const body = fnBody(scraperSrc, 'async readProduct(url: string)', 'async readMusic(url: string)');
  // Cờ chỉ reset khi đọc lẻ (không trong lượt); trong lượt hàng loạt, cờ dừng
  // do nút "Dừng đọc link" đặt phải sống qua mọi link.
  assert.ok(body.includes('if (!this.batchActive) this.aborted = false'), 'reset cờ chỉ khi đọc lẻ');
  assert.ok(!/^\s*this\.aborted = false;/m.test(body), 'không có reset cờ vô điều kiện trong readProduct');
  assert.ok(scraperSrc.includes('beginBatch()'), 'cờ chỉ reset khi beginBatch (lượt mới)');
});

// ---- P0-3: bản nháp Studio dùng dữ liệu thật, không đưa URL vào thoại ----

test('P0-3: handleQuickGenerateDraft tra quickProducts và không đưa URL vào thoại', () => {
  const body = fnBody(studioSrc, 'const handleQuickGenerateDraft', 'const handleQuickEnqueueAll');
  assert.ok(body.includes('quickProducts'), 'nháp phải đọc quickProducts');
  assert.ok(body.includes('parseProductLine'), 'nháp phải tách tên sạch từ dòng dán');
  assert.ok(body.includes('cleanTitle'), 'nháp phải dùng tên sạch làm tiêu đề');
  assert.ok(body.includes('Hôm nay mình giới thiệu ${cleanTitle}'), 'thoại phải dùng tên sạch, không phải dòng dán nguyên văn');
  assert.ok(!body.includes('`Hôm nay mình giới thiệu ${prod}.`'), 'không còn thoại đọc nguyên văn dòng dán');
  assert.ok(body.includes("window.confirm('Thay toàn bộ cảnh hiện tại bằng bản nháp Làm nhanh?')"), 'giữ confirm trước khi xóa cảnh cũ');
});

// ---- P1-1: giá đọc đúng ----

test('P1-1: ưu tiên selector giá, chuẩn hóa số, JSON-LD trước meta/selector/regex', () => {
  assert.ok(shopScrapeSrc.includes('normalizePriceValue'), 'có hàm chuẩn hóa giá');
  assert.ok(shopScrapeSrc.includes('pickPriceFromCandidates'), 'có hàm chọn giá theo thứ tự ưu tiên');
  const extract = fnBody(scraperSrc, 'private async extractProduct', 'private isEmptyExtract');
  assert.ok(extract.includes('"application/ld+json"'), 'ưu tiên JSON-LD');
  const read = fnBody(scraperSrc, 'async readProduct(url: string)', 'async readMusic(url: string)');
  assert.ok(read.includes('pickPriceFromCandidates(result.priceCandidates)'), 'readProduct chọn giá từ danh sách ứng viên');
});

// ---- P1-2: chờ render xong ----

test('P1-2: chờ render xong — tín hiệu giá + gallery, timeout 10s, thử lại 1 lần khi rỗng', () => {
  // waitForProductReady poll tín hiệu giá trong innerText + số ảnh (gallery),
  // đường "đã render" chỉ tính sau tối thiểu 2s để SPA hydrate xong.
  const wait = fnBody(scraperSrc, 'private async waitForProductReady', 'private async extractProduct');
  assert.ok(wait.includes('hasPrice'), 'chờ tín hiệu giá');
  assert.ok(wait.includes('imgs >= 3'), 'chờ ảnh gallery');
  assert.ok(wait.includes('>= 2000'), 'đường đã render tối thiểu 2s');
  const read = fnBody(scraperSrc, 'async readProduct(url: string)', 'async readMusic(url: string)');
  assert.ok(read.includes('waitForProductReady(win, 10000)'), 'timeout chờ tối đa 10s');
  assert.ok(read.includes('isEmptyExtract(result)'), 'thử lại 1 lần khi dữ liệu rỗng');
});

// ---- P1-3: lỗi link hiện ngay trên tab ----

test('P1-3: lỗi đọc link hiện inline trên tab, không chỉ nằm trong Logs', () => {
  assert.ok(quickSrc.includes('readErrors'), 'tab có state readErrors');
  assert.ok(quickSrc.includes('Ẩn thông báo'), 'có nút ẩn thông báo lỗi');
  assert.ok(/setReadErrors\(\(prev\) => \[\.\.\.prev/.test(quickSrc), 'lỗi được tích lũy hiển thị');
});

// ---- P1-4: mô tả vào prompt đủ 1500 ký tự ----

test('P1-4: mô tả vào payload/prompt đủ 1500 ký tự, không còn slice 500', () => {
  assert.ok(quickSrc.includes('slice(0, 1500)'), 'mô tả lấy đủ 1500 ký tự');
  assert.ok(!quickSrc.includes('description.slice(0, 500)'), 'không còn giới hạn 500 ký tự trong code (chỉ còn nhắc trong comment)');
});

// ---- P1-5: mẫu + số cảnh nối vào payload ----

test('P1-5: template + sceneCount trong payload quick', () => {
  assert.ok(quickSrc.includes('template: scriptCfg.template'), 'payload mang template');
  assert.ok(quickSrc.includes('sceneCount: scriptCfg.sceneCount'), 'payload mang sceneCount');
  assert.ok(laneSrc.includes('template?: string'), 'BatchJobInput có template');
  assert.ok(laneSrc.includes('sceneCount?: number'), 'BatchJobInput có sceneCount');
});

// ---- P1-6: an toàn link affiliate ----

test('P1-6: lưu sourceUrl + priceValue, trang lỗi/404 không tạo sản phẩm', () => {
  assert.ok(quickSrc.includes('sourceUrl: entry.url'), 'ghi link gốc đã dán');
  assert.ok(appContextSrc.includes('sourceUrl?'), 'QuickProduct có sourceUrl');
  assert.ok(appContextSrc.includes('priceValue?'), 'QuickProduct có priceValue');
  const body = fnBody(quickSrc, 'const handleReadLinks', 'const handleRereadProduct');
  assert.ok(body.includes("errorKind === 'error-page'"), 'trang lỗi không tạo sản phẩm');
  assert.ok(body.includes("errorKind === 'not-product'"), 'link không phải trang sản phẩm không tạo sản phẩm');
  assert.ok(shopScrapeSrc.includes('isProductPageUrl'), 'có kiểm tra URL trang sản phẩm');
  assert.ok(shopScrapeSrc.includes('isAffiliateShopeeUrl'), 'có nhận diện link affiliate Shopee');
});

// ---- P1-7: captcha ----

test('P1-7: phát hiện cả trang đăng nhập/chặn xem giá, tự đọc lại sau xác minh tay', () => {
  // Phát hiện verify nằm trong extractProduct (verifyKind: captcha/login/blocked).
  const extract = fnBody(scraperSrc, 'private async extractProduct', 'private isEmptyExtract');
  assert.ok(extract.includes("'login'"), 'phát hiện trang đăng nhập');
  assert.ok(extract.includes("'captcha'"), 'phát hiện captcha/verify');
  assert.ok(extract.includes('truy cập bất thường'), 'phát hiện trang chặn xem giá');
  assert.ok(scraperSrc.includes('waitForManualVerify'), 'có chờ xác minh tay');
  assert.ok(/120000|120_000/.test(scraperSrc), 'chờ xác minh tay tối đa 120s');
});

// ---- P1-8: ảnh ----

test('P1-8: ảnh ưu tiên gallery chính, lọc kích thước, tránh banner', () => {
  assert.ok(shopScrapeSrc.includes('rankImageUrls'), 'có chấm điểm ảnh');
  const extract = fnBody(scraperSrc, 'private async extractProduct', 'private isEmptyExtract');
  assert.ok(extract.includes('img.closest(gallerySelector)'), 'ưu tiên vùng gallery chính');
});

// ---- P2 ----

test('P2-1: Mở trang sản mở sản phẩm đang chọn, mặc định sản phẩm mới nhất có URL', () => {
  assert.ok(quickSrc.includes('selectedProductId'), 'tab nhớ sản phẩm đang chọn');
  assert.ok(quickSrc.includes("setSelectedProductId(prod.id)"), 'bấm thẻ sản phẩm để chọn');
});

test('P2-2: prompt không chứa "Giá: ." khi giá rỗng', () => {
  const body = fnBody(quickSrc, 'const buildQueueEntry', 'const submitJobs');
  // Giá chỉ đưa vào prompt khi có giá thật (toán tử ba ngôi), kèm ghi chú chống hồi quy.
  assert.ok(body.includes('product.price ? `Giá:'), 'giá chỉ đưa vào prompt khi có giá thật');
  assert.ok(body.includes('Giá: .'), 'ghi chú trong code nhắc đúng lỗi cũ cần tránh');
});

test('P2-3: tải ảnh bối cảnh giữ lại mô tả cũ', () => {
  const setBgLine = appContextSrc.split('\n').find((l) => l.includes('const setBgImage'));
  assert.ok(setBgLine, 'tìm thấy setBgImage');
  assert.ok(!setBgLine.includes('bgDescription'), 'setBgImage không xóa mô tả bối cảnh cũ');
  assert.ok(setBgLine.includes("bgMediaId: ''"), 'vẫn xóa ảnh cũ như trước');
});

test('P2-4: danh sách việc hiện cả job quick cũ còn trỏ tới sản phẩm', () => {
  assert.ok(quickSrc.includes('job.variantIndex !== undefined'), 'filter job hiện cả job cũ');
});

test('P2-8: sửa dòng sản phẩm đổi tên entry khớp để ảnh không mồ côi', () => {
  assert.ok(studioSrc.includes('handleQuickProductLinesChange'), 'có handler đổi tên khi sửa dòng');
  const body = fnBody(studioSrc, 'const handleQuickProductLinesChange', 'const handleRemoveQuickTitle');
  assert.ok(body.includes('parseProductLine'), 'đổi tên theo tên đã tách');
});

test('P2-9: nút kiểm tra ảnh chờ duyệt chuyển tới chỗ duyệt thật', () => {
  const body = fnBody(studioSrc, 'const handleQuickEnqueueAll', 'const handleGenerateAllImages');
  assert.ok(body.includes("studioView: 'scenes'"), 'chuyển tới danh sách cảnh để duyệt');
});

// ---- Nghe thử giọng (21:37) ----

test('Nghe thử giọng: nút trong khung LỜI THOẠI & KỸ THUẬT, đọc đúng giọng + provider đang chọn', () => {
  assert.ok(studioSrc.includes('Nghe thử giọng'), 'có nút Nghe thử giọng');
  assert.ok(studioSrc.includes('handlePreviewProjectVoice'), 'có handler nghe thử');
  const body = fnBody(studioSrc, 'const handlePreviewProjectVoice', 'const handleQuickGenerateDraft');
  assert.ok(body.includes('resolveStudioDialogue'), 'resolve giọng qua đường chung của Studio');
  assert.ok(body.includes('ttsSynthesize'), 'đọc thử qua đúng đường TTS của provider');
  assert.ok(body.includes('Xin chào mọi người, hôm nay mình giới thiệu sản phẩm mới cực kỳ tiện lợi.'), 'có câu mẫu mặc định');
  assert.ok(body.includes('CIT Voice Studio'), 'CIT chưa chạy thì báo rõ mở app CIT');
  assert.ok(studioSrc.includes('<audio controls autoPlay'), 'phát bằng thẻ audio');
  assert.ok(studioSrc.includes('Volume2'), 'có icon loa');
});

// ---- Xóa link / Ctrl+A (21:43 + 21:47) ----

test('Xóa link: nút × từng sản phẩm ở tab đầy đủ + Studio, nút Xóa tất cả riêng cho ô dán và cho sản phẩm', () => {
  assert.ok(quickSrc.includes('removeProduct(prod.id)'), 'nút × tab đầy đủ xóa sản phẩm');
  assert.ok(quickSrc.includes('Xóa tất cả sản phẩm'), 'có nút xóa tất cả sản phẩm');
  assert.ok(quickSrc.includes("setLinksText('')"), 'có nút xóa toàn bộ link đã dán trong ô');
  assert.ok(studioSrc.includes('handleRemoveQuickTitle'), 'khung Studio có nút × từng dòng sản phẩm');
  const body = fnBody(quickSrc, 'const removeProduct', 'const handleUploadProdImg');
  assert.ok(body.includes("j.status === 'queued'"), 'xóa sản phẩm kéo theo việc đang chờ của nó');
});

test('Ctrl+A: ô dán link chọn toàn bộ text (xử lý trực tiếp tại ô)', () => {
  assert.ok(quickSrc.includes("e.currentTarget.select()"), 'Ctrl+A gọi select() trên ô dán link');
  assert.ok(studioSrc.includes("e.currentTarget.select()"), 'khung Studio cũng nhận Ctrl+A');
  const body = fnBody(quickSrc, '1. DÁN LINK SẢN PHẨM', '2. KIỂM TRA SẢN PHẨM');
  assert.ok(body.includes("e.key.toLowerCase() === 'a'"), 'bắt phím A với Ctrl/Cmd');
});

// ---- Kho link Google Drive (21:43) ----

test('Kho link Drive: module đã đăng ký, preload đủ kênh, tab ghi link sau mỗi lần đọc', () => {
  assert.ok(mainSrc.includes('GoogleDriveModule'), 'main.ts đăng ký GoogleDriveModule');
  assert.ok(driveSrc.includes("ipcMain.handle('drive:recordLink'"), 'có IPC ghi link');
  assert.ok(driveSrc.includes("ipcMain.handle('drive:status'"), 'có IPC trạng thái');
  assert.ok(preloadSrc.includes('driveRecordLink'), 'preload có driveRecordLink');
  assert.ok(preloadSrc.includes('driveStatus'), 'preload có driveStatus');
  assert.ok(quickSrc.includes('driveRecordLink'), 'tab ghi link sau mỗi lần đọc');
  const mergeSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/modules/workflow/Step4MergeExportTab.tsx'), 'utf8');
  assert.ok(!quickSrc.includes('driveMarkDone'), 'xếp hàng chưa được tính là xuất video');
  assert.match(mergeSrc, /if \(!exportRes\?\.ok\) throw[\s\S]*api\.driveMarkDone/, 'chỉ đánh dấu sau khi ghi MP4 thành công');
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/App.tsx'), 'utf8');
  const driveModalSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/components/DriveLinkModal.tsx'), 'utf8');
  assert.match(appSrc, /label: 'Kho link Google Drive'.*run: onOpenDrive/, 'Công cụ mở Kho link');
  assert.ok(driveModalSrc.includes('Đăng nhập Google'), 'có đường đăng nhập web');
  assert.ok(driveModalSrc.includes("api.secret.set('google.clientId'"), 'Client ID lưu qua SecretStore');
  assert.ok(!quickSrc.includes('google.clientId'), 'Làm nhanh không còn ô cấu hình Drive');
  assert.ok(!driveSrc.includes('apps.googleusercontent.com'), 'không hardcode Client ID lạ trong code');
});
