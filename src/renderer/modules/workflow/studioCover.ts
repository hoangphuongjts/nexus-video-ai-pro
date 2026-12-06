export type StudioCoverStyle = 'product' | 'portrait' | 'simple';
export type StudioCoverLayout = 'auto' | 'focus' | 'contrast' | 'before-after' | 'cause-effect';

function drawCoverImage(ctx: CanvasRenderingContext2D, image: ImageBitmap, x: number, y: number, width: number, height: number) {
  if (width <= 0 || height <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  const scale = Math.max(width / image.width, height / image.height);
  const drawnWidth = image.width * scale;
  const drawnHeight = image.height * scale;
  ctx.drawImage(image, x + (width - drawnWidth) / 2, y + (height - drawnHeight) / 2, drawnWidth, drawnHeight);
  ctx.restore();
}

async function loadImage(url: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error();
    return await createImageBitmap(await response.blob());
  } catch {
    throw new Error('Không đọc được ảnh tham chiếu. Hãy nạp lại ảnh vào dự án.');
  }
}

function wrapCoverText(ctx: CanvasRenderingContext2D, text: string, width: number, maxLines: number) {
  const lines: string[] = [];
  let current = '';
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const next = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(next).width > width) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  if (lines.length > maxLines) lines[maxLines - 1] += '…';
  return lines.slice(0, maxLines);
}

export async function makeStudioCover(input: {
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:3' | '3:4';
  style: StudioCoverStyle;
  layout: StudioCoverLayout;
  headline: string;
  subtitle: string;
  images: string[];
  resolveImage: (url: string) => Promise<string>;
}): Promise<string> {
  const landscape = input.aspectRatio === '16:9';
  const canvas = document.createElement('canvas');
  canvas.width = landscape ? 1280 : 720;
  canvas.height = landscape ? 720 : 1280;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Không tạo được ảnh bìa.');
  const { width, height } = canvas;
  const padding = 48;
  const layout = input.layout === 'auto' ? 'focus' : input.layout;
  const needsSecondImage = layout === 'before-after' || layout === 'cause-effect' || layout === 'contrast';
  const imageCount = input.style === 'simple' ? 0 : needsSecondImage ? 2 : 1;
  if (input.images.length < imageCount) {
    throw new Error(imageCount === 2 ? 'Bố cục này cần hai ảnh khác nhau trong dự án.' : 'Hãy thêm ảnh đại diện cho kiểu bìa đã chọn.');
  }
  const results = await Promise.allSettled(input.images.slice(0, imageCount).map(async (url) =>
    loadImage(await input.resolveImage(url))));
  const images = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
  if (images.length !== imageCount) {
    images.forEach((image) => image.close());
    throw new Error('Không đọc được ảnh tham chiếu. Hãy nạp lại ảnh vào dự án.');
  }
  const textHeight = Math.round(height * (landscape ? 0.39 : 0.32));
  const pictureHeight = height - textHeight;
  ctx.fillStyle = '#101821';
  ctx.fillRect(0, 0, width, height);
  if (images.length === 1) drawCoverImage(ctx, images[0], 0, 0, width, pictureHeight);
  if (images.length === 2 && layout === 'contrast') {
    const half = Math.round(pictureHeight / 2);
    drawCoverImage(ctx, images[0], 0, 0, width, half - 4);
    drawCoverImage(ctx, images[1], 0, half + 4, width, pictureHeight - half - 4);
  } else if (images.length === 2) {
    const split = layout === 'cause-effect' ? Math.round(width * 0.38) : Math.round(width / 2);
    drawCoverImage(ctx, images[0], 0, 0, split - 4, pictureHeight);
    drawCoverImage(ctx, images[1], split + 4, 0, width - split - 4, pictureHeight);
  }
  images.forEach((image) => image.close());

  const textWidth = width - 2 * padding;
  const textTop = images.length ? pictureHeight + padding : Math.round(height * 0.36);
  const accent = input.style === 'portrait' ? '#ffbd9e' : '#8ee5d0';
  ctx.fillStyle = accent;
  ctx.fillRect(padding, textTop - 16, 80, 5);
  ctx.textBaseline = 'top';
  ctx.font = '700 58px Arial';
  const lines = wrapCoverText(ctx, input.headline, textWidth, 2);
  ctx.fillStyle = '#ffffff';
  lines.forEach((line, index) => ctx.fillText(line, padding, textTop + index * 65, textWidth));
  ctx.font = '400 34px Arial';
  ctx.fillStyle = accent;
  wrapCoverText(ctx, input.subtitle, textWidth, 2).forEach((line, index) =>
    ctx.fillText(line, padding, textTop + lines.length * 65 + 14 + index * 38, textWidth));
  return canvas.toDataURL('image/png');
}
