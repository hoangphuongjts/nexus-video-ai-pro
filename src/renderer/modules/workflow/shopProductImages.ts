import { rankImageUrls } from '../../../shared/shopScrape';

type FetchImage = (url: string) => Promise<{ ok: boolean; dataUrl?: string }>;
type InspectImage = (url: string, compact?: boolean) => Promise<string | undefined>;

export function hasUsefulPhotoPixels(pixels: Uint8ClampedArray, sampleWidth?: number): boolean {
  let reference = -1;
  let visible = 0;
  let varied = false;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 32) continue;
    visible++;
    if (reference < 0) reference = i;
    else if ([0, 1, 2].some((channel) => Math.abs(pixels[i + channel] - pixels[reference + channel]) > 4)) varied = true;
  }
  // Ảnh chiếm rất ít diện tích thường là khung ưu đãi phủ lên ảnh thật.
  if (!varied || visible < (pixels.length / 4) * 0.2) return false;
  if (!sampleWidth) return true;

  // Khung khuyến mãi nền trắng có thể hoàn toàn đục. Bỏ mẫu có nền gần như
  // đồng nhất, chỉ còn vài pixel khác màu ở viền; ảnh nền trắng có vật thể ở giữa vẫn giữ.
  const height = pixels.length / 4 / sampleWidth;
  const center = (Math.floor(height / 2) * sampleWidth + Math.floor(sampleWidth / 2)) * 4;
  if (pixels[center + 3] < 240) return true;
  let detail = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const differs = pixels[i + 3] < 240 ||
      [0, 1, 2].some((channel) => Math.abs(pixels[i + channel] - pixels[center + channel]) > 12);
    if (!differs) continue;
    const x = (i / 4) % sampleWidth;
    const y = Math.floor(i / 4 / sampleWidth);
    if (x >= sampleWidth / 8 && x < sampleWidth * 7 / 8 && y >= height / 8 && y < height * 7 / 8) return true;
    detail++;
  }
  return detail >= pixels.length / 4 * 0.15;
}

function inspectImage(url: string, compact = false): Promise<string | undefined> {
  return new Promise((resolve) => {
    const image = new Image();
    const done = (result?: string) => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      resolve(result);
    };
    const timer = setTimeout(() => done(), 4500);
    image.onerror = () => done();
    image.onload = () => {
      if (image.naturalWidth < 80 || image.naturalHeight < 80) return done();
      try {
        const sample = document.createElement('canvas');
        sample.width = sample.height = 16;
        const context = sample.getContext('2d', { willReadFrequently: true });
        if (context) {
          context.drawImage(image, 0, 0, 16, 16);
          const pixels = context.getImageData(0, 0, 16, 16).data;
          if (!hasUsefulPhotoPixels(pixels, sample.width)) return done();
        }
      } catch { /* CDN không cho đọc pixel nhưng ảnh đã tải và giải mã được. */ }
      if (!compact) return done(url);
      try {
        const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.naturalWidth * scale);
        canvas.height = Math.round(image.naturalHeight * scale);
        const context = canvas.getContext('2d');
        if (!context) return done();
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        done(canvas.toDataURL('image/webp', 0.86));
      } catch {
        done();
      }
    };
    // Các khung ưu đãi Shopee dùng họ URL này. Nếu không đọc được ảnh bằng CORS,
    // loadShopProductImages thử lấy byte qua phiên trang sàn trước khi lưu.
    if (/^https?:\/\/[^/]+[.]img[.]susercontent[.]com\/file\/vn-11134258-/i.test(url)) image.crossOrigin = 'anonymous';
    image.src = url;
  });
}

export async function loadShopProductImages(
  urls: string[],
  fetchImage?: FetchImage,
  stopped = () => false,
  inspect: InspectImage = inspectImage
): Promise<string[]> {
  const candidates = rankImageUrls(urls).slice(0, 12);
  const usable: string[] = [];
  for (let i = 0; i < candidates.length && !stopped(); i += 4) {
    const results = await Promise.all(candidates.slice(i, i + 4).map(async (url) => {
      const direct = await inspect(url);
      if (direct || !fetchImage || stopped()) return direct;
      try {
        // Phân vùng trình duyệt trang sàn có thể mở được ảnh CDN chặn tải trực tiếp.
        const result = await fetchImage(url);
        return result?.ok && result.dataUrl && !stopped() ? inspect(result.dataUrl, true) : undefined;
      } catch {
        return undefined;
      }
    }));
    if (stopped()) return [];
    for (const result of results) if (result && !usable.includes(result)) usable.push(result);
  }
  return usable;
}
