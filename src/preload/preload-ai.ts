import { ipcRenderer } from 'electron';

const sentActions = new Set<string>();
let activeRequestId = '';

function markExistingCodeBlocksAsSeen() {
  const blocks = document.querySelectorAll('pre code, code');
  blocks.forEach((b) => {
    const raw = (b.textContent || '').trim();
    if (raw) sentActions.add(raw);
  });
}

function isInsideUserOrInput(el: Element): boolean {
  return Boolean(
    el.closest('#prompt-textarea, rich-textarea, [contenteditable="true"], [data-message-author-role="user"], .user-query, user-query')
  );
}

function fillInput(text: string): boolean {
  const el =
    document.querySelector<HTMLTextAreaElement>('#prompt-textarea') ||
    document.querySelector<HTMLElement>('rich-textarea [contenteditable="true"]') ||
    document.querySelector<HTMLTextAreaElement>('textarea:not([disabled])') ||
    document.querySelector<HTMLElement>('[contenteditable="true"][role="textbox"], [contenteditable="true"]');

  if (!el) return false;
  el.focus();

  if (el instanceof HTMLTextAreaElement) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    setter ? setter.call(el, text) : (el.value = text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    el.textContent = text;
    el.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }
  return true;
}

function scanForActionJson() {
  const blocks = document.querySelectorAll('pre code, code');
  blocks.forEach((b) => {
    if (isInsideUserOrInput(b)) return;
    const raw = (b.textContent || '').trim();
    if (!raw.startsWith('{') || !raw.endsWith('}') || !raw.includes('"action"')) return;
    if (sentActions.has(raw)) return;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.action === 'string') {
        sentActions.add(raw);
        ipcRenderer.send('ai:actionDetected', { ...parsed, requestId: activeRequestId || parsed.requestId });
      }
    } catch {
      // Ignore incomplete streaming JSON
    }
  });
}

window.addEventListener('DOMContentLoaded', () => {
  markExistingCodeBlocksAsSeen();
  const obs = new MutationObserver(() => scanForActionJson());
  if (document.body) {
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
});

ipcRenderer.on('ai:sendPrompt', (_event, payload: { prompt: string; requestId?: string; autoSubmit?: boolean }) => {
  activeRequestId = String(payload?.requestId || '');
  markExistingCodeBlocksAsSeen();
  const ok = fillInput(payload?.prompt || '');
  ipcRenderer.send('ai:promptStatus', { ok, requestId: activeRequestId });
});
