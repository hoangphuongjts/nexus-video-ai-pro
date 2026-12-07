import { findMuseComposerSendButton as findComposerSendButton, museComposerSelector } from './museComposerSend';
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
  const rawSrc = video.currentSrc || video.src || video.querySelector('source')?.getAttribute('src') || '';
  if (!rawSrc) return;
  let src = rawSrc;
  try {
    src = new URL(rawSrc, window.location.href).href;
  } catch {}
  if (!src || seenVideos.has(src) || isUiOrComposerMedia(video)) return;

  seenVideos.add(src);
  try {
    const res = await fetch(src);
    const contentType = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!res.ok) { seenVideos.delete(src); return; }
    if (contentType && (contentType.startsWith('text/') || contentType === 'application/json' || contentType.startsWith('image/'))) {
      seenVideos.delete(src);
      return;
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 10000) {
      seenVideos.delete(src);
      return; // Ignore tiny placeholders
    }
    const base64 = arrayBufferToBase64(buf);
    // Đối chiếu video theo dấu vân tay prompt tương tự ảnh: chỉ gắn jobId/runId
    // khi khớp DUY NHẤT 1 lần chạy; mơ hồ hoặc không khớp thì để trống để main
    // đưa vào khay "Clip chờ gán", không gán mò.
    const matched = (video.currentSrc || video.src) === src ? matchRunForImage(video, promptRuns) : null;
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

function isUiOrComposerMedia(media: HTMLElement): boolean {
  return Boolean(
    media.closest('form, [contenteditable="true"], textarea, nav, header, footer, aside, [role="navigation"], [role="banner"], [role="complementary"]')
  );
}

async function tryCaptureImage(img: HTMLImageElement) {
  if (!promptRuns.length) return;
  const src = img.currentSrc || img.src;
  if (!src || seenImages.has(src) || inFlightImages.has(src)) return;
  if (isUiOrComposerMedia(img)) {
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
        v.addEventListener('loadedmetadata', () => void tryCaptureVideo(v), { once: true });
        v.addEventListener('loadeddata', () => void tryCaptureVideo(v), { once: true });
        v.addEventListener('canplay', () => void tryCaptureVideo(v), { once: true });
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

function isComposerUsable(editor: HTMLElement): boolean {
  if (!editor.isConnected || editor.closest('[aria-hidden="true"], [inert], [hidden]')) return false;
  if (editor.getClientRects().length > 0) return true;
  const style = getComputedStyle(editor);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

function querySelectorAllDeep<T extends Element = HTMLElement>(root: ParentNode, selector: string): T[] {
  const out = Array.from(root.querySelectorAll<T>(selector));
  const all = root.querySelectorAll('*');
  for (let i = 0; i < all.length; i++) {
    const sr = all[i].shadowRoot;
    if (sr) out.push(...querySelectorAllDeep<T>(sr, selector));
  }
  return out;
}

function findComposer(): HTMLElement | null {
  const editors = querySelectorAllDeep<HTMLElement>(document, museComposerSelector);
  const rectsVisible = editors.filter((editor) =>
    editor.getClientRects().length > 0 && !editor.closest('[aria-hidden="true"], [inert]')
  );
  const candidates = rectsVisible.length > 0 ? rectsVisible : editors.filter(isComposerUsable);
  return candidates.find((editor) => editor.matches?.('[role="textbox"]')) || candidates[0] || null;
}

async function waitForComposer(timeoutMs = 12000): Promise<HTMLElement | null> {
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
  return composer ? pickEnabledFileInput(composerScope(composer)) : null;
}

function composerScope(composer: HTMLElement | null): ParentNode {
  if (!composer) return document.body;
  const form = composer.closest('form');
  if (form) return form;
  let cur: HTMLElement | null = composer.parentElement;
  let best: HTMLElement = cur || composer;
  for (let depth = 0; depth < 4 && cur && cur !== document.body && cur.tagName !== 'MAIN'; depth++) {
    if (cur.querySelector('article, [data-testid*="message"]')) break;
    best = cur;
    if (cur.querySelector('img, button')) {
      // Tiếp tục leo tối đa 1 bậc nữa nếu vùng hiện tại chỉ chứa mỗi ô nhập
      if (cur.querySelector('img')) return cur;
    }
    cur = cur.parentElement;
  }
  return best;
}

function countComposerImages(composer: HTMLElement | null): number {
  const scope = composerScope(composer);
  const imgs = scope.querySelectorAll('img').length;
  const removeBtns = scope.querySelectorAll('button[aria-label*="remove" i], button[aria-label*="delete" i], button[aria-label*="xóa" i], [data-testid*="attachment"], [data-testid*="preview"]').length;
  return Math.max(imgs, removeBtns);
}

async function waitForComposerImageIncrease(composer: HTMLElement, before: number, timeoutMs = 1500): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (countComposerImages(composer) > before) return true;
    await sleep(250);
  }
  return countComposerImages(composer) > before;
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
  // Lưu ý: React/Muse thường xóa input.value (files.length -> 0) ngay sau khi đọc file vào state preview,
  // nên cần đếm cả thumbnail/preview tăng lên trong composerScope để tránh gửi trùng sang paste/drop.
  const fileInput = findFileInput(composer);
  if (fileInput) {
    const beforeInput = countComposerImages(composer);
    try {
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      const domIncreased = await waitForComposerImageIncrease(composer, beforeInput, 1400);
      const kept = fileInput.files ? fileInput.files.length : 0;
      if (kept > 0 || domIncreased) {
        return { attempted: inputs.length, attached: kept > 0 ? kept : files.length, method: 'input' };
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
    if (await waitForComposerImageIncrease(composer, beforePaste, 1400)) {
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
    if (await waitForComposerImageIncrease(composer, beforeDrop, 1400)) {
      return { attempted: inputs.length, attached: files.length, method: 'drop' };
    }
  } catch {
    // Hết cách.
  }
  return { attempted: inputs.length, attached: 0, reason: 'Không xác nhận được ảnh đã vào ô soạn (giao diện Muse có thể khác)' };
}

function composerText(input: HTMLElement): string {
  return ('value' in input ? String(input.value) : input.innerText || input.textContent || '').trim();
}

const receivedRuns = new Set<string>();
let currentCommand: string | undefined;

async function handleMuseCommand(req: any) {
  const jobId = typeof req?.jobId === 'string' ? req.jobId : '';
  const runId = typeof req?.runId === 'string' ? req.runId : '';
  const rawPrompt = typeof req?.prompt === 'string' ? req.prompt.trim() : '';
  if (!jobId || !runId || receivedRuns.has(runId) || !rawPrompt) return;
  receivedRuns.add(runId);
  if (receivedRuns.size > 128) receivedRuns.delete(receivedRuns.values().next().value!);
  currentCommand = runId;
  const report = (type: string, details: Record<string, unknown> = {}) =>
    ipcRenderer.send('muse:webviewEvent', { type, jobId, runId, ...details });
  const input = await waitForComposer(18000);
  if (currentCommand !== runId) return;
  if (!input || !isComposerUsable(input)) {
    const hatchLogin = document.documentElement?.getAttribute('data-hatch-initial-trace-policy') === 'hatch.login';
    const hasLoginBtn = Array.from(document.querySelectorAll('button, a[role="button"]')).some((el) =>
      /\b(?:log in|sign in|continue with (?:meta|facebook|google)|đăng nhập)\b/i.test((el.textContent || '').trim()) &&
      el.getClientRects().length > 0
    );
    const loginPage = /(^|\/)(login|sign-?in|auth|oidc\/logged-out)(\/|$)/i.test(location.pathname || '') ||
      location.hostname === 'accounts.google.com' ||
      location.hostname === 'auth.meta.com' ||
      hatchLogin ||
      hasLoginBtn ||
      Boolean(document.querySelector('input[type="password"]')) ||
      Array.from(document.querySelectorAll('h1, h2, [role="heading"]')).some((heading) =>
        /log in or create an account|đăng nhập hoặc tạo tài khoản/i.test(heading.textContent || '') &&
        heading.getClientRects().length > 0
      );
    const isBlank = (document.body?.innerText || '').trim().length === 0;
    const sample = Array.from(document.querySelectorAll('h1, h2, button, a[role="button"]'))
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(' | ')
      .slice(0, 90);
    const pageTag = `${location.origin}${location.pathname}${sample ? ` [${sample}]` : ''}`;
    report('manual_required', { needsLogin: loginPage, reason: loginPage
      ? `Phiên Muse cần đăng nhập lại trước khi thử lại (${pageTag}).`
      : isBlank
        ? `Trang Muse tải xong nhưng nội dung trống (nền trắng) tại ${location.origin}. Mở phiên Muse và bấm Tải lại / kiểm tra mạng.`
        : `Không thấy ô soạn sau khi chờ Muse tải (${pageTag}). Mở phiên Muse để kiểm tra trang đang hiển thị.` });
    return;
  }
  if (composerText(input) || countComposerImages(input)) {
    report('manual_required', { reason: 'Ô soạn Muse còn nội dung hoặc ảnh từ lượt trước.' });
    return;
  }

  const beforeReferences = countComposerImages(input);
  const attachments = Array.isArray(req.attachments) ? req.attachments : [];
  const attached = attachments.length ? await tryAttachReferences(attachments, input) : null;
  if (currentCommand !== runId) return;
  if (!input.isConnected || composerText(input)) {
    report('manual_required');
    return;
  }

  const correlationTag = 'nexus-' + crypto.randomUUID().replace(/-/g, '');
  const taggedPrompt = rawPrompt + '\n\nMã theo dõi nội bộ: ' + correlationTag + '. Không đưa mã này vào hình ảnh hoặc lời thoại.';
  const prompt = input.tagName === 'INPUT' ? taggedPrompt.replace(/[\r\n]+/g, ' ') : taggedPrompt;
  markExistingMediaSeen();
  promptRuns.push({ jobId, runId, prompt, correlationTag });
  if (promptRuns.length > 32) promptRuns.shift();

  if (input instanceof HTMLTextAreaElement || input.tagName === 'INPUT') {
    const field = input as HTMLTextAreaElement | HTMLInputElement;
    const prototype = input.tagName === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    setter ? setter.call(field, prompt) : (field.value = prompt);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    input.textContent = prompt;
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }
  report('prompt_filled');
  if (attached) {
    const attachmentDeadline = Date.now() + 2500;
    while (currentCommand === runId && input.isConnected && attached.attached === attachments.length &&
      countComposerImages(input) - beforeReferences < attachments.length && Date.now() < attachmentDeadline) await sleep(150);
    if (currentCommand !== runId || !input.isConnected) return;
    const confirmed = countComposerImages(input) - beforeReferences;
    const complete = attached.attached === attachments.length && confirmed >= attachments.length;
    report(complete ? 'attachments_attached' : 'attachments_failed', {
      count: Math.max(0, confirmed), attempted: attachments.length, method: attached.method,
      reason: attached.reason || 'Chưa thấy đủ ảnh tham chiếu trong ô soạn'
    });
    if (!complete) return;
  }

  if (req.allowAutoSubmit !== true || !/(^|\.)muse\.ai$/i.test(location.hostname)) {
    report('manual_required');
    return;
  }

  const expected = (text: string) => text.replace(/\s+/g, ' ').trim();
  const stillOwnDraft = () => currentCommand === runId && input.isConnected && expected(composerText(input)) === expected(prompt);
  const deadline = Date.now() + 4500;
  let button = findComposerSendButton(input);
  while (!button && stillOwnDraft() && Date.now() < deadline) {
    await sleep(150);
    button = findComposerSendButton(input);
  }
  if (!stillOwnDraft()) {
    report('manual_required', { reason: 'Nội dung ô soạn Muse đã thay đổi trước khi gửi.' });
    return;
  }
  if (!await ipcRenderer.invoke('muse:claimSubmission', jobId, runId)) return;
  if (!stillOwnDraft() || (button && findComposerSendButton(input) !== button)) {
    report('manual_required');
    return;
  }
  if (button) {
    button.click();
  } else {
    input.focus();
    const enterInit: KeyboardEventInit = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    input.dispatchEvent(new KeyboardEvent('keydown', enterInit));
    input.dispatchEvent(new KeyboardEvent('keypress', enterInit));
    input.dispatchEvent(new KeyboardEvent('keyup', enterInit));
  }
  const clickAt = Date.now();
  const confirmDeadline = clickAt + 7000;
  const sentIsVisible = () => {
    const cleared = !input.isConnected || !composerText(input);
    if (!cleared) return false;
    if ((document.body?.innerText || '').includes(correlationTag)) return true;
    return Date.now() - clickAt >= 2000;
  };
  while (currentCommand === runId && !sentIsVisible() && Date.now() < confirmDeadline) {
    await sleep(150);
  }
  if (currentCommand === runId) {
    if (sentIsVisible()) {
      report('prompt_submitted');
    } else if (!button) {
      report('manual_required', { reason: 'Không nhận diện được nút Gửi trong ô soạn Muse.' });
    } else {
      report('submit_unconfirmed');
    }
  }
}

ipcRenderer.on('muse:command', (_event, req) => {
  void handleMuseCommand(req).catch(() => {
    ipcRenderer.send('muse:webviewEvent', { type: 'manual_required', jobId: req?.jobId, runId: req?.runId });
  });
});
