import { rankImageUrls } from '../../../shared/shopScrape';

type FetchImage = (url: string) => Promise<{ ok: boolean; dataUrl?: string }>;
type InspectImage = (url: string, compact?: boolean) => Promise<string | undefined>;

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
          // Bỏ ảnh trống một màu hoặc trong suốt cả khung nếu đọc được pixel.
          const varied = pixels.some((value, i) => Math.abs(value - pixels[i % 4]) > 4);
          if (!varied) return done();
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
