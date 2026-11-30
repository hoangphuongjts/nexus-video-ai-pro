import { ipcRenderer } from 'electron';

const seenVideos = new Set<string>();
const seenImages = new Set<string>();

// Lệnh Muse gần nhất: dùng để đối chiếu ảnh bắt được với đúng lần chạy.
// Cửa sổ lane giữ nguyên giữa các job nên DOM còn ảnh của job cũ — vì vậy khi
// lệnh mới tới, mọi ảnh đang có trong DOM được đánh dấu "đã thấy" mà KHÔNG gửi,
// chỉ ảnh xuất hiện SAU lệnh này mới được bắt kèm jobId/runId của lần chạy đó.
let currentJob: { jobId?: string; runId?: string } | null = null;

function markExistingImagesSeen() {
  document.querySelectorAll('img').forEach((img) => {
    const src = img.currentSrc || img.src;
    if (src) seenImages.add(src);
  });
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function tryCaptureVideo(video: HTMLVideoElement) {
  const src = video.currentSrc || video.src;
  if (!src || seenVideos.has(src)) return;
  if (video.readyState < 2 && video.videoWidth === 0) return;

  seenVideos.add(src);
  try {
    const res = await fetch(src);
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 10000) return; // Ignore tiny placeholders
    const base64 = arrayBufferToBase64(buf);
    ipcRenderer.send('muse:capturedVideo', {
      src,
      base64,
      width: video.videoWidth || 0,
      height: video.videoHeight || 0
    });
  } catch {
    seenVideos.delete(src);
  }
}

async function tryCaptureImage(img: HTMLImageElement) {
  const src = img.currentSrc || img.src;
  if (!src || seenImages.has(src)) return;
  // Chưa có lần chạy nào đang mở: không gửi. Ảnh không kèm jobId/runId sẽ bị
  // main từ chối ("Ảnh trả về thiếu mã hợp lệ"), nên gửi cũng chỉ tạo lỗi log.
  if (!currentJob?.jobId && !currentJob?.runId) return;
  // Bỏ qua ảnh nhỏ (avatar, icon, thumbnail giao diện). Ảnh kết quả của Muse
  // luôn lớn hơn ngưỡng này theo cả hai chiều.
  const w = img.naturalWidth || 0;
  const h = img.naturalHeight || 0;
  if ((w > 0 && w < 200) || (h > 0 && h < 200)) {
    seenImages.add(src);
    return;
  }

  seenImages.add(src);
  try {
    const res = await fetch(src);
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 10000) return; // Ignore tiny placeholders
    const contentType = res.headers.get('content-type') || '';
    const mimeType = contentType.includes('jpeg') || contentType.includes('jpg')
      ? 'image/jpeg'
      : contentType.includes('webp')
        ? 'image/webp'
        : contentType.includes('png')
          ? 'image/png'
          : /\.(jpe?g)(\?|#|$)/i.test(src)
            ? 'image/jpeg'
            : /\.webp(\?|#|$)/i.test(src)
              ? 'image/webp'
              : 'image/png';
    const base64 = arrayBufferToBase64(buf);
    ipcRenderer.send('muse:capturedImage', {
      base64,
      mimeType,
      width: img.naturalWidth || 0,
      height: img.naturalHeight || 0,
      jobId: currentJob.jobId,
      runId: currentJob.runId
    });
  } catch {
    seenImages.delete(src);
  }
}

function startCaptureObserver() {
  const scan = () => {
    document.querySelectorAll('video').forEach((v) => {
      v.addEventListener('loadeddata', () => tryCaptureVideo(v), { once: true });
      tryCaptureVideo(v);
    });
    document.querySelectorAll('img').forEach((img) => {
      img.addEventListener('load', () => tryCaptureImage(img), { once: true });
      tryCaptureImage(img);
    });
  };
  scan();
  const observer = new MutationObserver(() => scan());
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  }
}

window.addEventListener('DOMContentLoaded', startCaptureObserver);

ipcRenderer.on('muse:command', (_event, req) => {
  // Ghi nhớ lần chạy hiện tại để đính kèm khi bắt ảnh. Đồng thời đánh dấu toàn
  // bộ ảnh đã có trong DOM là "đã thấy" (ảnh của các job trước còn trong lịch
  // sử chat) để không gán nhầm cho lần chạy này.
  if (req?.jobId || req?.runId) {
    currentJob = { jobId: req.jobId, runId: req.runId };
    markExistingImagesSeen();
  }
  let filled = false;
  if (req?.prompt) {
    const input = document.querySelector<HTMLTextAreaElement | HTMLElement>(
      'textarea:not([disabled]), [contenteditable="true"][role="textbox"]'
    );
    if (input) {
      if (input instanceof HTMLTextAreaElement) {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        setter ? setter.call(input, req.prompt) : (input.value = req.prompt);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        input.textContent = req.prompt;
        input.dispatchEvent(new InputEvent('input', { bubbles: true }));
      }
      filled = true;
    }
  }
  ipcRenderer.send('muse:webviewEvent', {
    type: filled ? 'prompt_filled' : 'manual_required', jobId: req?.jobId, runId: req?.runId
  });
});
