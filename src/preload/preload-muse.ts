import { ipcRenderer } from 'electron';
import { matchRunForImage, type PromptRunRecord } from '../shared/museImageAttribution';

const seenVideos = new Set<string>();
const seenImages = new Set<string>();
const inFlightImages = new Set<string>();
const observedMedia = new WeakSet<Element>();

// Các lần chạy đã gửi lệnh trong lane này (mới nhất cuối cùng, giữ tối đa 10).
// Chỉ dùng để đối chiếu ảnh theo NỘI DUNG prompt (xem museImageAttribution) —
// KHÔNG dùng "lần chạy hiện tại" để gán ảnh theo thời điểm xuất hiện: ảnh muộn
// của job đã hủy sẽ gán nhầm sang job đang chạy nếu chỉ dựa vào thời gian.
const promptRuns: PromptRunRecord[] = [];

function markExistingMediaSeen() {
  document.querySelectorAll('img').forEach((img) => {
    const src = img.currentSrc || img.src;
    if (src && img.complete && (img.naturalWidth || 0) > 0) seenImages.add(src);
  });
  document.querySelectorAll('video').forEach((v) => {
    const src = v.currentSrc || v.src;
    if (src) seenVideos.add(src);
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
    if (buf.byteLength < 10000) {
      seenVideos.delete(src);
      return; // Ignore tiny placeholders
    }
    const base64 = arrayBufferToBase64(buf);
    // Đối chiếu video theo dấu vân tay prompt tương tự ảnh: chỉ gắn jobId/runId
    // khi khớp DUY NHẤT 1 lần chạy; mơ hồ hoặc không khớp thì để trống để main
    // đưa vào khay "Clip chờ gán", không gán mò.
    const matched = matchRunForImage(video, promptRuns);
    ipcRenderer.send('muse:capturedVideo', {
      src,
      base64,
      width: video.videoWidth || 0,
      height: video.videoHeight || 0,
      ...(matched ? { jobId: matched.jobId, runId: matched.runId } : {})
    });
  } catch {
    seenVideos.delete(src);
  }
}

function detectImageMimeType(src: string, contentType: string): string {
  if (contentType.includes('jpeg') || contentType.includes('jpg')) return 'image/jpeg';
  if (contentType.includes('webp')) return 'image/webp';
  if (contentType.includes('png')) return 'image/png';
  if (/\.(jpe?g)(\?|#|$)/i.test(src)) return 'image/jpeg';
  if (/\.webp(\?|#|$)/i.test(src)) return 'image/webp';
  return 'image/png';
}

function isUiOrComposerImage(img: HTMLImageElement): boolean {
  return Boolean(
    img.closest('form, [contenteditable="true"], textarea, nav, header, footer, aside, [role="navigation"], [role="banner"], [role="complementary"]')
  );
}

async function tryCaptureImage(img: HTMLImageElement) {
  const src = img.currentSrc || img.src;
  if (!src || seenImages.has(src) || inFlightImages.has(src)) return;
  if (isUiOrComposerImage(img)) {
    seenImages.add(src);
    return;
  }
  // Ảnh chưa tải xong thì đợi sự kiện load, không đánh dấu seenImages sớm.
  const w = img.naturalWidth || 0;
  const h = img.naturalHeight || 0;
  if (!img.complete || w === 0 || h === 0) return;
  // Lọc nhiễu giao diện (avatar, icon, thumbnail). Đây chỉ là bộ lọc nhiễu,
  // KHÔNG phải tín hiệu gán ảnh — quyết định gán chỉ dựa vào dấu vân tay prompt.
  if (w < 200 || h < 200) {
    seenImages.add(src);
    return;
  }

  inFlightImages.add(src);
  try {
    const res = await fetch(src);
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 10000) return; // Placeholder nhỏ — không thêm vào seenImages để không nuốt ảnh tải chậm
    const mimeType = detectImageMimeType(src, res.headers.get('content-type') || '');
    const base64 = arrayBufferToBase64(buf);
    seenImages.add(src);
    // Đối chiếu LẠI sau khi tải xong: trong lúc tải, job có thể đã hủy hoặc bị
    // thay bằng lần chạy mới. Chỉ đính kèm mã khi dấu vân tay prompt khớp ĐÚNG
    // MỘT lần chạy; không khớp hoặc khớp mơ hồ thì gửi KHÔNG kèm mã — main sẽ
    // đưa ảnh vào khay "Ảnh chờ gán" để người dùng gán tay, không tự gán mò.
    const matched = matchRunForImage(img, promptRuns);
    ipcRenderer.send('muse:capturedImage', {
      base64,
      mimeType,
      width: img.naturalWidth || 0,
      height: img.naturalHeight || 0,
      ...(matched ? { jobId: matched.jobId, runId: matched.runId } : {})
    });
  } catch {
    seenImages.delete(src);
  } finally {
    inFlightImages.delete(src);
  }
}

function startCaptureObserver() {
  const scan = () => {
    document.querySelectorAll('video').forEach((v) => {
      if (!observedMedia.has(v)) {
        observedMedia.add(v);
        v.addEventListener('loadeddata', () => tryCaptureVideo(v), { once: true });
      }
      void tryCaptureVideo(v);
    });
    document.querySelectorAll('img').forEach((img) => {
      if (!observedMedia.has(img)) {
        observedMedia.add(img);
        img.addEventListener('load', () => tryCaptureImage(img), { once: true });
      }
      void tryCaptureImage(img);
    });
  };
  scan();
  const observer = new MutationObserver(() => scan());
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  }
}

window.addEventListener('DOMContentLoaded', startCaptureObserver);

// ---------------------------------------------------------------------------
// Tự đính kèm ảnh tham chiếu vào ô soạn của Muse.
//
// Main đã resolve ảnh tham chiếu (faceImages, ảnh sản phẩm, ảnh đầu cảnh)
// thành base64 và đưa vào lệnh dưới dạng `attachments`. Preload tạo File từ
// base64 rồi thử 3 cách theo thứ tự, mỗi cách đều phải XÁC NHẬN được mới
// tính là thành công — không báo thành công mò:
//   1. input: gán trực tiếp vào <input type=file> gần ô soạn (đáng tin nhất —
//      đi qua đúng ô nhập tệp của app, handler change của app sẽ xử lý).
//      Xác nhận: input.files còn giữ đủ số tệp.
//   2. paste: gửi sự kiện paste tổng hợp (ClipboardEvent với clipboardData
//      là DataTransfer chứa các File) vào ô soạn. Xác nhận: số thumbnail
//      <img> trong vùng soạn tăng lên.
//   3. drop: gửi sự kiện drop tổng hợp (DragEvent với dataTransfer) vào ô
//      soạn. Xác nhận như cách paste.
// Nếu cả 3 cách đều không xác nhận được thì báo attachments_failed để người
// dùng đính kèm tay — KHÔNG tự nhận là đã đính kèm.
// Giới hạn đã biết (chưa xác minh trên phiên Muse thật): giao diện ô soạn
// của Muse có thể khác giả định (không có input file trong DOM, handler
// paste/drop đọc theo cách khác, hoặc app kiểm tra sự kiện thật) — khi đó
// cả 3 cách đều thất bại và luồng rơi về đính kèm tay như trước.
// ---------------------------------------------------------------------------

interface AttachInput {
  name: string;
  mimeType: string;
  base64: string;
}

function base64ToFile(att: AttachInput): File {
  const binary = atob(att.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], att.name, { type: att.mimeType });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findComposer(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    'textarea:not([disabled]):not([readonly]), [contenteditable="true"][role="textbox"], [contenteditable="true"]:not([aria-hidden="true"])'
  );
}

async function waitForComposer(timeoutMs = 3000): Promise<HTMLElement | null> {
  const deadline = Date.now() + timeoutMs;
  let composer = findComposer();
  while (!composer && Date.now() < deadline) {
    await sleep(200);
    composer = findComposer();
  }
  return composer;
}

function pickEnabledFileInput(root: ParentNode): HTMLInputElement | null {
  const inputs = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="file"]'))
    .filter((input) => !input.disabled);
  if (inputs.length === 0) return null;
  return inputs.find((input) => /image/i.test(input.accept || '')) || inputs[0];
}

function findFileInput(composer: HTMLElement | null): HTMLInputElement | null {
  const form = composer?.closest('form');
  if (form) {
    const inForm = pickEnabledFileInput(form);
    if (inForm) return inForm;
  }
  return pickEnabledFileInput(document);
}

function composerScope(composer: HTMLElement | null): ParentNode {
  if (!composer) return document.body;
  const form = composer.closest('form');
  if (form) return form;
  const p1 = composer.parentElement;
  if (p1 && p1 !== document.body && !p1.querySelector('article')) {
    const p2 = p1.parentElement;
    if (p2 && p2 !== document.body && p2.tagName !== 'MAIN' && !p2.querySelector('article')) return p2;
    return p1;
  }
  return p1 || composer;
}

function countComposerImages(composer: HTMLElement | null): number {
  return composerScope(composer).querySelectorAll('img').length;
}

async function tryAttachReferences(
  inputs: AttachInput[],
  composerEl?: HTMLElement | null
): Promise<{ attempted: number; attached: number; method?: string; reason?: string }> {
  const files: File[] = [];
  for (const att of inputs) {
    try {
      files.push(base64ToFile(att));
    } catch {
      // Bỏ qua ảnh lỗi, vẫn thử các ảnh còn lại.
    }
  }
  if (files.length === 0) return { attempted: inputs.length, attached: 0, reason: 'Không đọc được ảnh tham chiếu' };
  const composer = composerEl || await waitForComposer();
  if (!composer) return { attempted: inputs.length, attached: 0, reason: 'Không tìm thấy ô soạn của Muse' };
  const dt = new DataTransfer();
  files.forEach((f) => dt.items.add(f));

  // Cách 1: gán vào <input type=file>.
  const fileInput = findFileInput(composer);
  if (fileInput) {
    try {
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(700);
      const kept = fileInput.files ? fileInput.files.length : 0;
      if (kept > 0) {
        return { attempted: inputs.length, attached: kept, method: 'input' };
      }
    } catch {
      // Thử cách khác.
    }
  }

  // Cách 2: paste tổng hợp vào ô soạn.
  const beforePaste = countComposerImages(composer);
  try {
    composer.focus();
    composer.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    await sleep(700);
    if (countComposerImages(composer) > beforePaste) {
      return { attempted: inputs.length, attached: files.length, method: 'paste' };
    }
  } catch {
    // Thử cách khác.
  }

  // Cách 3: dragenter -> dragover -> drop tổng hợp vào ô soạn.
  const beforeDrop = countComposerImages(composer);
  try {
    composer.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
    composer.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    composer.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    await sleep(700);
    if (countComposerImages(composer) > beforeDrop) {
      return { attempted: inputs.length, attached: files.length, method: 'drop' };
    }
  } catch {
    // Hết cách.
  }
  return { attempted: inputs.length, attached: 0, reason: 'Không xác nhận được ảnh đã vào ô soạn (giao diện Muse có thể khác)' };
}

async function handleMuseCommand(req: any) {
  // Ghi nhớ lần chạy + prompt để đối chiếu ảnh/video theo nội dung. Đồng thời
  // đánh dấu ảnh/video đã có trong DOM là "đã thấy" để không gán nhầm kết quả cũ.
  if ((req?.jobId || req?.runId) && typeof req?.prompt === 'string' && req.prompt.length > 0) {
    promptRuns.push({ jobId: req.jobId, runId: req.runId, prompt: req.prompt });
    if (promptRuns.length > 10) promptRuns.splice(0, promptRuns.length - 10);
    markExistingMediaSeen();
  }

  const input = await waitForComposer();

  // 1. Đính kèm ảnh tham chiếu (nếu có) trước khi điền prompt.
  let attachResult: { attempted: number; attached: number; method?: string; reason?: string } | null = null;
  if (Array.isArray(req?.attachments) && req.attachments.length > 0) {
    attachResult = await tryAttachReferences(req.attachments, input);
  }

  // 2. Điền prompt như cũ (người dùng vẫn bấm Gửi tay trong Muse).
  let filled = false;
  if (req?.prompt) {
    const targetInput = (input || findComposer()) as (HTMLTextAreaElement | HTMLElement | null);
    if (targetInput) {
      if (targetInput instanceof HTMLTextAreaElement) {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        setter ? setter.call(targetInput, req.prompt) : (targetInput.value = req.prompt);
        targetInput.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        targetInput.textContent = req.prompt;
        targetInput.dispatchEvent(new InputEvent('input', { bubbles: true }));
      }
      filled = true;
    }
  }
  ipcRenderer.send('muse:webviewEvent', {
    type: filled ? 'prompt_filled' : 'manual_required', jobId: req?.jobId, runId: req?.runId
  });

  // 3. Báo kết quả đính kèm (chỉ khi có ảnh cần đính kèm).
  if (attachResult && attachResult.attempted > 0) {
    ipcRenderer.send('muse:webviewEvent', {
      type: attachResult.attached > 0 ? 'attachments_attached' : 'attachments_failed',
      jobId: req?.jobId, runId: req?.runId,
      count: attachResult.attached, attempted: attachResult.attempted,
      method: attachResult.method, reason: attachResult.reason
    });
  }
}

ipcRenderer.on('muse:command', (_event, req) => {
  void handleMuseCommand(req);
});
