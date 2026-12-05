// Preload cho cửa sổ Muse agent (việc chữ) — RIÊNG với preload-muse.ts
// của lane làm video (ảnh/clip). Chỉ làm việc chữ: điền câu hỏi, bấm Gửi,
// đọc câu trả lời bằng chữ.
//
// Đọc câu trả lời sau câu hỏi mới trong vùng hội thoại Muse.

import { ipcRenderer } from 'electron';
import { findMuseComposerSendButton as findSendButton } from './museComposerSend';

interface ActiveWatch {
  requestId: string;
  promptPattern: RegExp;
  baselineMatches: number;
  baselineReplies: string[];
  lastTail: string;
  stablePolls: number;
  submitted: boolean;
  timer: ReturnType<typeof setInterval> | null;
}

let active: ActiveWatch | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function bodyText(): string {
  return (document.body?.innerText || '').replace(/\r/g, '');
}

function conversation() {
  const logs = Array.from(document.querySelectorAll<HTMLElement>('#hatch-chat-scroll, [role="log"]'));
  return logs.find((log) => log.id === 'hatch-chat-scroll') ?? logs[0];
}

function conversationText(): string {
  return conversation()?.innerText ?? bodyText();
}

const ASSISTANT_MESSAGES = '[data-message-author-role="assistant"], [data-role="assistant"], [aria-label^="Tin nhắn của Assistant" i], [aria-label^="Assistant message" i]';

function assistantReplies(): string[] {
  return Array.from((conversation() || document).querySelectorAll<HTMLElement>(ASSISTANT_MESSAGES))
    .filter((node) => !node.parentElement?.closest(ASSISTANT_MESSAGES))
    .map((node) => extractReply(node.innerText || '', 0))
    .filter(Boolean);
}

function makePromptPattern(prompt: string): RegExp {
  const escaped = prompt.split(/\s+/u).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(escaped.join('\\s+'), 'gu');
}

function newPromptEnd(text: string, pattern: RegExp, baselineMatches: number): number | undefined {
  const matches = Array.from(text.matchAll(pattern));
  if (matches.length <= baselineMatches) return;
  const match = matches[baselineMatches];
  return match.index + match[0].length;
}

function findComposer(): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>(
    'textarea:not([disabled]):not([readonly]), [contenteditable="true"]:not([aria-hidden="true"])'
  );
  return Array.from(candidates).find((element) => element.getClientRects().length > 0) || null;
}

function composerText(composer: HTMLElement): string {
  return (composer instanceof HTMLTextAreaElement ? composer.value : composer.innerText || composer.textContent || '').trim();
}

function isStreaming(): boolean {
  const log = conversation();
  const form = findComposer()?.closest('form');
  const buttons = [
    ...Array.from(log?.querySelectorAll('button') ?? []),
    ...Array.from(form?.querySelectorAll('button') ?? []),
    ...Array.from(document.querySelectorAll('button'))
  ];
  return buttons.some((button) => {
    const label = (button.getAttribute('aria-label') || button.title || button.textContent || '').trim();
    return button.getClientRects().length > 0 && (/^(dừng phản hồi|dừng tạo(?: câu trả lời)?|stop generating|stop response|cancel generation)$/iu.test(label) ||
      (/^(dừng|stop)$/iu.test(label) && Boolean(log?.contains(button) || form?.contains(button))));
  });
}

const CHROME_LINE_RE = /^(tin nhắn của assistant|assistant|dừng|stop|đang (nhập|trả lời|tạo)|thinking|đã gửi|gửi|copy|sao chép|thích|không thích|regenerate|tạo lại|chia sẻ|share|muse|nexus ai studio)$/iu;

function extractReply(text: string, promptEnd: number): string {
  const lines = text.slice(promptEnd).trim().split('\n');
  while (lines.length && (!lines[0].trim() || CHROME_LINE_RE.test(lines[0].trim()))) lines.shift();
  while (lines.length && (!lines.at(-1)?.trim() || CHROME_LINE_RE.test(lines.at(-1)!.trim()))) lines.pop();
  return lines.join('\n').trim();
}

function stopWatch() {
  if (active?.timer) clearInterval(active.timer);
  active = null;
}

function startWatch(requestId: string, promptPattern: RegExp, baselineMatches: number, baselineReplies: string[], submitted: boolean) {
  stopWatch();
  const watch: ActiveWatch = {
    requestId, promptPattern, baselineMatches, baselineReplies, submitted, lastTail: '', stablePolls: 0, timer: null
  };
  active = watch;
  watch.timer = setInterval(() => {
    if (active !== watch) return;
    const current = conversationText();
    const promptEnd = newPromptEnd(current, watch.promptPattern, watch.baselineMatches);
    const replies = assistantReplies();
    const latest = replies.at(-1);
    const newAssistant = latest && (replies.length > watch.baselineReplies.length ||
      (replies.length === watch.baselineReplies.length && latest !== watch.baselineReplies.at(-1)));
    if (!watch.submitted) {
      if (promptEnd === undefined && !newAssistant) return;
      const composer = findComposer();
      if (composer && composerText(composer)) return;
      watch.submitted = true;
      ipcRenderer.send('muse-agent:event', { requestId, type: 'prompt_sent' });
    }
    const tail = newAssistant ? latest : promptEnd === undefined ? '' : extractReply(current, promptEnd);
    if (!tail) {
      // Chưa có câu trả lời (hoặc chỉ có câu hỏi hiển thị lại): chờ tiếp.
      watch.lastTail = '';
      watch.stablePolls = 0;
      return;
    }
    if (tail === watch.lastTail) watch.stablePolls += 1;
    else {
      watch.lastTail = tail;
      watch.stablePolls = 0;
    }
    if (watch.stablePolls >= 4 && !isStreaming()) {
      const text = watch.lastTail.slice(0, 200000);
      stopWatch();
      ipcRenderer.send('muse-agent:event', { requestId, type: 'reply', text });
    }
  }, 1000);
}

let currentCommand = '';

async function handleAgentCommand(req: any) {
  const requestId = String(req?.requestId || '');
  const prompt = String(req?.prompt || '').trim();
  const report = (type: string, error?: string) =>
    ipcRenderer.send('muse-agent:event', { requestId, type, ...(error ? { error } : {}) });
  if (!requestId || !prompt) {
    report('error', 'Câu hỏi trống.');
    return;
  }
  stopWatch();
  currentCommand = requestId;
  const composer = findComposer();
  if (!composer || composerText(composer)) {
    report('error', 'Ô soạn Muse chưa sẵn sàng hoặc còn bản nháp. Mở cửa sổ agent kiểm tra trước khi thử lại.');
    return;
  }
  const promptPattern = makePromptPattern(prompt);
  const baselineMatches = Array.from(conversationText().matchAll(promptPattern)).length;
  const baselineReplies = assistantReplies();
  composer.focus();
  if (composer instanceof HTMLTextAreaElement) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    setter ? setter.call(composer, prompt) : (composer.value = prompt);
    composer.dispatchEvent(new Event('input', { bubbles: true }));
  } else if (!document.execCommand('insertText', false, prompt)) {
    composer.textContent = prompt;
    composer.dispatchEvent(new InputEvent('input', { bubbles: true, data: prompt, inputType: 'insertText' }));
  }
  await sleep(400);
  if (currentCommand !== requestId) return;
  let sendBtn = findSendButton(composer);
  for (let attempt = 0; !sendBtn && attempt < 12 && currentCommand === requestId && composerText(composer) === prompt; attempt++) {
    await sleep(200);
    sendBtn = findSendButton(composer);
  }
  if (currentCommand !== requestId) return;
  const clicked = Boolean(sendBtn && composerText(composer) === prompt);
  if (clicked && sendBtn) {
    sendBtn.click();
    await sleep(800);
  }
  if (currentCommand !== requestId) return;
  const current = findComposer();
  const submittedToMuse = newPromptEnd(conversationText(), promptPattern, baselineMatches) !== undefined;
  const sent = (submittedToMuse || clicked) && (!current || !composerText(current));
  startWatch(requestId, promptPattern, baselineMatches, baselineReplies, sent);
  report(sent ? 'prompt_sent' : 'manual_required');
}

ipcRenderer.on('muse-agent:cancel-watch', (_event, requestId: string) => {
  if (currentCommand !== requestId) return;
  currentCommand = '';
  stopWatch();
});

ipcRenderer.on('muse-agent:command', (_event, req) => {
  void handleAgentCommand(req);
});

// ---------------------------------------------------------------------------
// Canh đăng nhập để TỰ ẨN cửa sổ (chuẩn Vanzo, yêu cầu cứng 2/12/2026).
//
// - Thấy màn hình chính của Muse (ô soạn) thì báo 'login_ready' — kể cả
//   khi cửa sổ mở thẳng vào trang chính mà không qua trang đăng nhập
//   (đã đăng nhập từ trước); main tự ẩn cửa sổ, không để người dùng phải
//   đóng tay. Vào lại trang đăng nhập sau khi đã vào màn hình chính thì
//   báo 'session_lost' (phiên rớt); màn hình không nhận ra sau ~15 giây
//   thì báo 'login_unknown' để giao diện nhắc anh kiểm tra tay.
// - Thấy bước onboarding lần đầu (chọn tên Arlo / Pepper / Muse) thì tự
//   qua bằng `advanceOnboarding` (xem museAgentLogin.ts): chưa chọn tên
//   thì chọn tên mặc định 'Muse' rồi bấm Tiếp tục; ĐÃ chọn tên nhưng màn
//   hình vẫn kẹt (trường hợp anh gặp 2/12 13:55) thì KHÔNG chọn lại tên,
//   chỉ bấm Tiếp tục/Bỏ qua để đi tiếp. Không qua được thì báo
//   handled=false để giao diện nhắc anh chọn tay — cửa sổ ở lại cho tới
//   khi đăng nhập xong rồi vẫn tự ẩn.
// Giới hạn đã biết (CHƯA xác minh trên phiên Muse thật): DOM của trang
// đăng nhập/onboarding là của web bên thứ ba — nếu khác giả định, watcher
// không nhận ra và cửa sổ ở lại; giao diện sẽ báo rõ để anh xử lý tay,
// không kẹt lặng.
// ---------------------------------------------------------------------------

import { advanceOnboarding, detectLoginScreen, type LoginDom } from './museAgentLogin';

let loginSeen = false;
let loginReadySent = false;
let lastOnboardingAttemptAt = 0;
// Phiên đã vào màn hình chính rồi lại hiện trang đăng nhập = phiên rớt.
let wasReady = false;
let loginStreak = 0;
let sessionLostSent = false;
// Màn hình không nhận ra (vd: chọn tên kiểu mới, trang trung gian): báo rõ
// sau 10 lần thăm dò (~15 giây), không im lặng.
let unknownStreak = 0;
let unknownSent = false;

function buildLoginDom(): LoginDom {
  const dom: LoginDom = {
    href: location.href,
    bodyText: bodyText(),
    hasPasswordInput: Boolean(document.querySelector('input[type="password"]')),
    buttons: Array.from(document.querySelectorAll('button')).map((b) => ({
      label: (b.textContent || '').trim(),
      ariaLabel: b.getAttribute('aria-label') || '',
      disabled: (b as HTMLButtonElement).disabled,
      selected: b.getAttribute('aria-pressed') === 'true'
        || b.getAttribute('aria-checked') === 'true'
        || b.classList.contains('selected')
        || (b as HTMLElement).dataset.selected === 'true',
      click: () => b.click()
    })),
    hasComposer: Boolean(findComposer()),
    refresh: () => buildLoginDom()
  };
  return dom;
}

function watchLogin() {
  setInterval(() => {
    try {
      const dom = buildLoginDom();
      const screen = detectLoginScreen(dom);
      const onMuseOrigin = dom.href.startsWith('https://muse.ai');
      if (screen === 'login') {
        loginSeen = true;
        loginReadySent = false;
        unknownStreak = 0;
        unknownSent = false;
        if (wasReady) {
          loginStreak += 1;
          if (loginStreak >= 2 && !sessionLostSent) {
            sessionLostSent = true;
            ipcRenderer.send('muse-agent:event', { type: 'session_lost' });
          }
        }
        return;
      }
      if (screen === 'onboarding') {
        loginSeen = true;
        unknownStreak = 0;
        unknownSent = false;
        // Chỉ thử tự qua tối đa 1 lần/10 giây để không bấm liên tục.
        if (Date.now() - lastOnboardingAttemptAt > 10000) {
          lastOnboardingAttemptAt = Date.now();
          void advanceOnboarding(dom, sleep).then((res) => {
            ipcRenderer.send('muse-agent:event', {
              type: 'onboarding',
              handled: res.advanced,
              detail: res.advanced
                ? (res.pickedName
                  ? `Muse hiện bước chọn tên lần đầu — đã chọn tên mặc định '${res.pickedName}' để tiếp tục.`
                  : 'Muse hiện bước chọn tên lần đầu — tên đã chọn sẵn, đã bấm Tiếp tục để qua bước.')
                : `Muse hiện bước chọn tên lần đầu nhưng chưa qua được: ${res.reason || ''} Chọn tay trong cửa sổ agent.`
            });
          });
        }
        return;
      }
      if (screen === 'ready') {
        wasReady = true;
        loginStreak = 0;
        sessionLostSent = false;
        unknownStreak = 0;
        unknownSent = false;
        if (!loginReadySent) {
          // Vào được màn hình chính là phiên đang sống — kể cả khi cửa
          // sổ mở thẳng vào trang chính mà không qua trang đăng nhập
          // (đã đăng nhập từ trước): báo login_ready để main đánh dấu
          // sẵn sàng và tự ẩn cửa sổ nếu đang canh đăng nhập. Việc tự
          // ẩn vẫn do main quyết (chỉ khi loginWatch bật) nên không sợ
          // ẩn nhầm cửa sổ mở để xem.
          loginReadySent = true;
          loginSeen = false;
          ipcRenderer.send('muse-agent:event', { type: 'login_ready' });
        }
        return;
      }
      // Màn hình khác (không nhận ra): chỉ báo khi đang ở muse.ai.
      if (onMuseOrigin) {
        unknownStreak += 1;
        if (unknownStreak >= 10 && !unknownSent) {
          unknownSent = true;
          ipcRenderer.send('muse-agent:event', {
            type: 'login_unknown',
            detail: loginSeen
              ? 'Muse hiện màn hình không nhận ra sau khi đăng nhập — kiểm tra tay trong cửa sổ agent.'
              : 'Không nhận ra màn hình Muse trong cửa sổ agent — mở cửa sổ kiểm tra rồi đăng nhập tay.'
          });
        }
      }
    } catch {
      // Watcher không được làm hỏng luồng chính.
    }
  }, 1500);
}

watchLogin();
