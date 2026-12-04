const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');

let mod;
test.before(async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-shopscrape-test-'));
  const outFile = path.join(tmpDir, 'shopScrape.cjs');
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/shared/shopScrape.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: outFile
  });
  mod = require(outFile);
});

test('normalizePriceValue: giá Việt chuẩn', () => {
  assert.equal(mod.normalizePriceValue('189.000đ'), 189000);
  assert.equal(mod.normalizePriceValue('1.840.000đ'), 1840000);
  assert.equal(mod.normalizePriceValue('₫189.000'), 189000);
  assert.equal(mod.normalizePriceValue('12,500 VND'), 12500);
  assert.equal(mod.normalizePriceValue('500đ'), 500);
  assert.equal(mod.normalizePriceValue('169\u202f000 ₫'), 169000);
  assert.equal(mod.normalizePriceValue('169000.00 VND'), 169000);
  assert.equal(mod.normalizePriceValue('169.000,00đ'), 169000);
  assert.equal(mod.normalizePriceValue('Giá: 359.000đ × 12% = 43.080đ'), 359000);
});

test('normalizePriceValue: không nhầm % hoa hồng hay số thường thành giá', () => {
  assert.equal(mod.normalizePriceValue('12%'), null);
  assert.equal(mod.normalizePriceValue(''), null);
  assert.equal(mod.normalizePriceValue('Miễn phí vận chuyển'), null);
  assert.equal(mod.normalizePriceValue('0đ'), null);
  assert.equal(mod.normalizePriceValue('29đã bán'), null);
});

test('formatPriceVnd: ngàn cách bằng dấu chấm + đ', () => {
  assert.equal(mod.formatPriceVnd(189000), '189.000đ');
  assert.equal(mod.formatPriceVnd(22680), '22.680đ');
  assert.equal(mod.formatPriceVnd(1840000), '1.840.000đ');
});

test('pickPriceFromCandidates: lấy ứng viên tin cậy đầu tiên đọc được', () => {
  assert.deepEqual(mod.pickPriceFromCandidates(['', 'không phải giá', '189.000đ', '1.840.000đ']), {
    display: '189.000đ',
    value: 189000
  });
  assert.equal(mod.pickPriceFromCandidates(['', null, undefined]), null);
  assert.equal(mod.pickPriceFromCandidates([]), null);
});

test('pickPriceFromCandidates: giữ giá theo khoảng của sản phẩm', () => {
  const expected = { display: '169.000đ – 239.000đ', value: 169000 };
  assert.deepEqual(mod.pickPriceFromCandidates(['₫169.000 - ₫239.000']), expected);
  assert.deepEqual(mod.pickPriceFromCandidates(['169.000–239.000 đ']), expected);
  assert.deepEqual(mod.pickPriceFromCandidates(['169\u00a0000 đến 239\u00a0000 VND']), expected);
  assert.deepEqual(mod.pickPriceFromCandidates(['VND 169000.00 — 239000.00']), expected);
  assert.equal(mod.pickPriceFromCandidates(['169.000-239.000', '₫239.000 - ₫169.000', '0đ–239.000đ']), null);
  assert.deepEqual(mod.pickPriceFromCandidates(['169.000đ–169.000đ']), { display: '169.000đ', value: 169000 });
});

test('isProductPageUrl: chỉ nhận trang sản phẩm', () => {
  assert.equal(mod.isProductPageUrl('https://shopee.vn/Quần-dài-nữ-i.123456.789012345'), true);
  assert.equal(mod.isProductPageUrl('https://shopee.vn/product/123456/789012345'), true);
  assert.equal(mod.isProductPageUrl('https://affiliate.shopee.vn/offer/product_offer/51121796462'), true);
  assert.equal(mod.isProductPageUrl('https://www.tiktok.com/view/product/1729234567890123456'), true);
  assert.equal(mod.isProductPageUrl('https://vt.tiktok.com/ZS123abc/'), true);
  assert.equal(mod.isProductPageUrl('https://shopee.vn/search?keyword=quần'), false);
  assert.equal(mod.isProductPageUrl('https://shopee.vn/shop/123456'), false);
  assert.equal(mod.isProductPageUrl('https://shopee.vn/buyer/login'), false);
  assert.equal(mod.isProductPageUrl('https://www.google.com/search?q=quần'), false);
  assert.equal(mod.isProductPageUrl('không phải url'), false);
});

test('isAffiliateShopeeUrl', () => {
  assert.equal(mod.isAffiliateShopeeUrl('https://affiliate.shopee.vn/offer/product_offer/51121796462'), true);
  assert.equal(mod.isAffiliateShopeeUrl('https://shopee.vn/Quần-i.1.2'), false);
});

test('rankImageUrls: bỏ ảnh rác, khử trùng, giữ thứ tự', () => {
  assert.deepEqual(
    mod.rankImageUrls([
      'https://cf.shopee.vn/file/abc.jpg',
      'https://cf.shopee.vn/file/avatar123.png',
      'https://cf.shopee.vn/file/abc.jpg',
      'https://img/banner-promo.jpg',
      '',
      'https://cf.shopee.vn/file/def.jpg'
    ]),
    ['https://cf.shopee.vn/file/abc.jpg', 'https://cf.shopee.vn/file/def.jpg']
  );
});
