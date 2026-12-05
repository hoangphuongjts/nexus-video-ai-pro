const sendLabel = /^(?:gửi(?: tin nhắn| yêu cầu)?|send(?: message| prompt)?|submit)(?:\s*\([^)]*\))?$/i;

export function findMuseComposerSendButton(composer: HTMLElement): HTMLButtonElement | undefined {
  const form = composer.closest('form');
  let scope = form || composer.parentElement;
  for (let level = 0; scope && scope !== document.body && level < 7; level++, scope = scope.parentElement) {
    if (!form && (scope.tagName === 'MAIN' || scope.querySelector?.('article, [data-message-author-role]'))) return;
    const buttons = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).filter((button) =>
      !button.disabled && button.getAttribute('aria-disabled') !== 'true' && button.getClientRects().length
    );
    const named = buttons.filter((button) =>
      [button.getAttribute('aria-label'), button.title, button.textContent, button.getAttribute('data-tooltip'), button.getAttribute('data-tooltip-content'),
        button.querySelector?.('svg title')?.textContent].some((label) => label && sendLabel.test(label.trim())) ||
      /^(?:composer[-_]?)?(?:send|submit)(?:[-_](?:button|message|prompt))*$/i.test(button.getAttribute('data-testid') || '')
    );
    if (named.length) return named.length === 1 ? named[0] : undefined;
    const icon = buttons.filter((button) => button.querySelector?.(
      'svg.lucide-arrow-up, svg[data-icon="arrow-up"], svg[data-icon="send"], svg.lucide-send, svg:has(path[d="M12 19V5"]):has(path[d="m5 12 7-7 7 7"])'
    ));
    if (icon.length) return icon.length === 1 ? icon[0] : undefined;
    const submit = buttons.filter((button) => form && button.form === form && button.getAttribute('type') === 'submit' &&
      !button.getAttribute('aria-label')?.trim() && !button.title?.trim() && !button.textContent?.trim());
    if (submit.length) return submit.length === 1 ? submit[0] : undefined;
  }
}
export const museComposerSelector = [
  'textarea:not([disabled]):not([readonly])',
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]',
  '[contenteditable=""]',
  'input:is(:not([type]), [type="text"]):not([disabled]):not([readonly]):is([placeholder="Message" i], [aria-label="Message" i], [placeholder="Tin nhắn" i], [aria-label="Tin nhắn" i])'
].join(', ');
