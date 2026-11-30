import { ipcRenderer } from 'electron';

const seenVideos = new Set<string>();
// Muse currently supplies no verified result-to-request identity for images in the DOM.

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

function startVideoObserver() {
  const scan = () => {
    document.querySelectorAll('video').forEach((v) => {
      v.addEventListener('loadeddata', () => tryCaptureVideo(v), { once: true });
      tryCaptureVideo(v);
    });
  };
  scan();
  const observer = new MutationObserver(() => scan());
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  }
}

window.addEventListener('DOMContentLoaded', startVideoObserver);

ipcRenderer.on('muse:command', (_event, req) => {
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
