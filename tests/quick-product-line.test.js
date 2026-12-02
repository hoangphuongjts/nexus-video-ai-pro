const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');

let mod;
test.before(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-quickline-test-'));
  const outFile = path.join(tmpDir, 'quickProductLine.cjs');
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/shared/quickProductLine.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: outFile
  });
  mod = require(outFile);
});

test('dòng affiliate: tách URL, tên, giá, hoa hồng', () => {
  const r = mod.parseProductLine(
    '10. Quần dài nữ SOLADO Black Pants | 189.000đ × 12% = 22.680đ https://affiliate.shopee.vn/offer/product_offer/51121796462'
  );
  assert.equal(r.url, 'https://affiliate.shopee.vn/offer/product_offer/51121796462');
  assert.equal(r.title, 'Quần dài nữ SOLADO Black Pants');
  assert.equal(r.price, '189.000đ');
  assert.equal(r.commission, '12% = 22.680đ');
});

test('chỉ có link: URL giữ nguyên, tên/giá rỗng', () => {
  const r = mod.parseProductLine('https://shopee.vn/ao-thun-nam-i.123.456');
  assert.equal(r.url, 'https://shopee.vn/ao-thun-nam-i.123.456');
  assert.equal(r.title, '');
  assert.equal(r.price, '');
  assert.equal(r.commission, '');
});

test('dòng không có link: tên/giá tách được, URL rỗng', () => {
  const r = mod.parseProductLine('Áo thun nam | 150.000đ');
  assert.equal(r.url, '');
  assert.equal(r.title, 'Áo thun nam');
  assert.equal(r.price, '150.000đ');
});

test('link dính dấu phẩy cuối dòng: cắt dấu câu thừa', () => {
  const r = mod.parseProductLine('Xem thêm tại https://shopee.vn/a-b-c.12345678, nhé');
  assert.equal(r.url, 'https://shopee.vn/a-b-c.12345678');
});

test('giá không có dấu phân cách nghìn vẫn tách được', () => {
  const r = mod.parseProductLine('Ví da 50000đ https://shopee.vn/vi-da-i.1.2');
  assert.equal(r.price, '50000đ');
  assert.equal(r.title, 'Ví da');
});

test('tên có chữ "đ" (Quần đùi) không bị regex tiền ăn mất', () => {
  const r = mod.parseProductLine('Quần đùi nam | 99.000đ https://shopee.vn/quan-dui-i.1.2');
  assert.equal(r.title, 'Quần đùi nam');
  assert.equal(r.price, '99.000đ');
});

test('dòng không có dấu |: tên trước giá, bỏ phần sau ×', () => {
  const r = mod.parseProductLine('Áo khoác 250.000đ × 10% https://shopee.vn/ao-khoac-i.1.2');
  assert.equal(r.title, 'Áo khoác');
  assert.equal(r.price, '250.000đ');
  assert.equal(r.commission, '10%');
});

test('pickProductTitle: tên chung chung của trang affiliate thì dùng tên từ dòng dán', () => {
  assert.equal(mod.pickProductTitle('Shopee Affiliate Program | Shopee Vietnam', 'Quần dài nữ SOLADO'), 'Quần dài nữ SOLADO');
  assert.equal(mod.pickProductTitle('Áo thun nam', 'Tên khác'), 'Áo thun nam');
  assert.equal(mod.pickProductTitle('', 'Tên từ dòng'), 'Tên từ dòng');
  assert.equal(mod.pickProductTitle('', ''), 'Sản phẩm');
});
