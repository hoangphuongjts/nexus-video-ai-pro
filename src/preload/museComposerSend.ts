const sendLabel = /^(?:gửi(?: tin nhắn| yêu cầu| ngay)?|send(?: (?:your |a )?(?:message|prompt))?|submit(?: (?:your |a )?(?:message|prompt))?|ask(?: muse)?|create|generate)(?:\s*\([^)]*\))?$/i;
const nonSendLabel = /\b(?:attach|upload|add|plus|mic|voice|record|audio|camera|image|photo|video|file|menu|model|settings|close|cancel|stop|clear|delete|remove|emoji|search|history|new chat|đính kèm|tải lên|ghi âm|ảnh|tệp|hủy|dừng|đóng|xóa)\b/i;

type ComposerScope = ParentNode & { tagName?: string; parentElement?: HTMLElement | null; host?: Element };

export function findMuseComposerSendButton(composer: HTMLElement): HTMLElement | undefined {
  const form = composer.closest('form');
  const root = composer.getRootNode?.() as ComposerScope | undefined;
  let scope: ComposerScope | null | undefined = form || composer.parentElement || (root?.host ? root : undefined);
  for (let level = 0; scope && scope !== document.body && level < 7; level++) {
    if (!form && (scope.tagName === 'MAIN' || scope.querySelector?.('article, [data-message-author-role]'))) return;
    const controls = new Set([
      ...Array.from(scope.querySelectorAll<HTMLButtonElement>('button')),
      ...Array.from(scope.querySelectorAll<HTMLButtonElement>('[role="button"], input[type="submit"]'))
    ]);
    const buttons = Array.from(controls).filter((button) =>
      !button.disabled && button.getAttribute('aria-disabled') !== 'true' &&
      !button.closest?.('[aria-hidden="true"], [hidden], [inert]') && button.getClientRects().length
    );
    const named = buttons.filter((button) =>
      [button.getAttribute('aria-label'), button.title, button.textContent, button.getAttribute('data-tooltip'), button.getAttribute('data-tooltip-content'),
        button.querySelector?.('svg title')?.textContent].some((label) => label && sendLabel.test(label.trim())) ||
      /^(?:chat[-_]|composer[-_])*(?:send|submit)(?:[-_](?:button|message|prompt|icon))*$/i.test(button.getAttribute('data-testid') || '')
    );
    if (named.length) return named.length === 1 ? named[0] : undefined;
    const icon = buttons.filter((button) => button.querySelector?.(
      'svg.lucide-arrow-up, svg[data-icon="arrow-up"], svg[data-icon="send"], svg.lucide-send, svg:has(path[d="M12 19V5"]):has(path[d="m5 12 7-7 7 7"])'
    ));
    if (icon.length) return icon.length === 1 ? icon[0] : undefined;
    const submit = buttons.filter((button) => form && button.form === form && button.getAttribute('type') === 'submit' &&
      ![button.getAttribute('aria-label'), button.title, button.textContent].some((l) => l && nonSendLabel.test(l.trim())));
    if (submit.length) return submit.length === 1 ? submit[0] : undefined;
    const svgCandidates = buttons.filter((button) => {
      if (!button.querySelector?.('svg')) return false;
      const labels = [
        button.getAttribute('aria-label'),
        button.title,
        button.textContent,
        button.getAttribute('data-tooltip'),
        button.getAttribute('data-tooltip-content'),
        button.getAttribute('data-testid')
      ].map((s) => (s || '').trim()).filter(Boolean);
      return !labels.some((l) => nonSendLabel.test(l));
    });
    if (svgCandidates.length === 1) return svgCandidates[0];
    const parentRoot = (scope as Element).getRootNode?.() as ComposerScope | undefined;
    scope = scope.parentElement || scope.host || (parentRoot?.host && parentRoot !== scope ? parentRoot : undefined);
  }
}
export const museComposerSelector = [
  'textarea:not([disabled]):not([readonly])',
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]',
  '[contenteditable=""]',
  'input:is(:not([type]), [type="text"]):not([disabled]):not([readonly]):is([placeholder="Message" i], [aria-label="Message" i], [placeholder="Tin nhắn" i], [aria-label="Tin nhắn" i])'
].join(', ');
