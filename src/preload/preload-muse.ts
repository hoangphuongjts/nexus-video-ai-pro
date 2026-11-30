import { ipcRenderer } from 'electron';

const BRIDGE_KEY = '__nexus_muse_bridge__';
const seenVideos = new Set<string>();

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

window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data) return;
  if (event.data[BRIDGE_KEY] === 'muse_event') {
    ipcRenderer.send('muse:webviewEvent', event.data.ev);
  }
});

ipcRenderer.on('muse:command', (_event, req) => {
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
      ipcRenderer.send('muse:webviewEvent', { type: 'prompt_filled', slotId: req.slotId });
    }
  }
  window.postMessage({ [BRIDGE_KEY]: 'muse_command', req }, location.origin || '*');
});
