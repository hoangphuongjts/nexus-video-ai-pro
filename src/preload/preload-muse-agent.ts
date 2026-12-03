// Preload cho cửa sổ Muse agent (việc chữ) — RIÊNG với preload-muse.ts
// của lane làm video (ảnh/clip). Chỉ làm việc chữ: điền câu hỏi, bấm Gửi,
// đọc câu trả lời bằng chữ.
//
// Cách đọc câu trả lời (không dựa vào class/selector riêng của Muse vì
// giao diện web bên thứ ba có thể đổi):
//   - Trước khi gửi: chụp nhanh toàn bộ văn bản trang (baseline).
//   - Sau khi gửi: thăm dò mỗi giây, lấy phần văn bản mới xuất hiện sau
//     tiền tố chung với baseline (câu trả lời), bỏ phần câu hỏi được
//     hiển thị lại và các dòng giao diện (nút Dừng, thời gian…).
//   - Coi là xong khi phần mới không đổi trong 4 lần thăm dò liên tiếp
//     (4 giây) và không còn dấu hiệu đang trả lời (nút Dừng/Stop).
// Nếu không tự bấm Gửi được thì báo manual_required để main mở cửa sổ cho
// người dùng bấm Gửi tay, rồi vẫn chờ câu trả lời về.
// Giới hạn đã biết (CHƯA xác minh trên phiên Muse thật): nếu trang đổi
// cấu trúc khiến không đối chiếu được văn bản, câu hỏi sẽ chờ tới hết
// timeout ở main và báo lỗi rõ ràng thay vì bịa kết quả.

import { ipcRenderer } from 'electron';

interface ActiveWatch {
  requestId: string;
  prompt: string;
  baseline: string;
  lastTail: string;
  stablePolls: number;
  overflowPolls: number;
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

function commonPrefixLen(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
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

function findSendButton(composer: HTMLElement): HTMLButtonElement | undefined {
  const form = composer.closest('form');
  let scope = form || composer.parentElement;
  for (let level = 0; scope && scope !== document.body && level < 4; level++, scope = scope.parentElement) {
    const candidates = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).filter((button) => {
      if (button.disabled || button.getAttribute('aria-disabled') === 'true' || !button.getClientRects().length) return false;
      const labels = [button.getAttribute('aria-label'), button.title, button.textContent].filter(Boolean);
      return labels.some((label) => /^(gửi(?: tin nhắn| yêu cầu)?|send(?: message| prompt)?|submit)$/i.test(label!.trim())) ||
        (Boolean(form) && button.form === form && button.getAttribute('type') === 'submit' && labels.every((label) => !label!.trim()));
    });
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1 || form) return;
  }
}

function isStreaming(): boolean {
  return Array.from(document.querySelectorAll('button')).some((b) => {
    const label = `${b.getAttribute('aria-label') || ''} ${(b.textContent || '').trim()}`;
    if (!/^(dừng|stop|cancel|hủy)/i.test(label.trim())) return false;
    return (b as HTMLElement).offsetParent !== null || b.getClientRects().length > 0;
  });
}

const CHROME_LINE_RE = /^(dừng|stop|đang (nhập|trả lời|tạo)|thinking|đã gửi|gửi|copy|sao chép|thích|không thích|regenerate|tạo lại|chia sẻ|share|muse|nexus ai studio)$/i;

// Bỏ phần câu hỏi được hiển thị lại và các dòng giao diện khỏi đuôi văn bản.
function cleanTail(tail: string, prompt: string): string {
  let text = tail.trim();
  const promptHead = prompt.trim().slice(0, 120);
  if (promptHead && text.startsWith(prompt.trim())) {
    text = text.slice(prompt.trim().length).trim();
  } else if (promptHead) {
    const idx = text.indexOf(promptHead);
    if (idx >= 0 && idx < 500) text = text.slice(idx + promptHead.length).trim();
  }
  const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
  while (lines.length > 0 && CHROME_LINE_RE.test(lines[0])) lines.shift();
  while (lines.length > 0 && CHROME_LINE_RE.test(lines[lines.length - 1])) lines.pop();
  return lines.join('\n').trim();
}

function extractFallbackTail(current: string, prompt: string): string {
  const promptHead = prompt.trim().slice(0, 120);
  if (promptHead) {
    const lastIdx = current.lastIndexOf(promptHead);
    if (lastIdx >= 0 && current.length - lastIdx <= 40000) {
      const cleaned = cleanTail(current.slice(lastIdx), prompt);
      if (cleaned) return cleaned;
    }
  }
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-message-author-role="assistant"], [data-testid*="assistant"], [class*="assistant"]'
    )
  ).filter((el) => !el.closest('form, nav, header, aside'));
  for (let i = nodes.length - 1; i >= 0; i--) {
    const raw = (nodes[i].innerText || '').replace(/\r/g, '');
    if (raw.length > 0 && raw.length <= 40000) {
      const cleaned = cleanTail(raw, prompt);
      if (cleaned.length >= 10) return cleaned;
    }
  }
  return '';
}

function stopWatch() {
  if (active?.timer) clearInterval(active.timer);
  active = null;
}

function startWatch(requestId: string, prompt: string, baseline: string, submitted: boolean) {
  stopWatch();
  const watch: ActiveWatch = {
    requestId, prompt, baseline, submitted, lastTail: '', stablePolls: 0, overflowPolls: 0, timer: null
  };
  active = watch;
  watch.timer = setInterval(() => {
    if (!active || active.requestId !== requestId) return;
    if (!watch.submitted) {
      const composer = findComposer();
      if (!composer || composerText(composer)) return;
      const promptHead = watch.prompt.trim().slice(0, 120);
      const current = bodyText();
      if (current === watch.baseline || !current.includes(promptHead)) return;
      watch.submitted = true;
      ipcRenderer.send('muse-agent:event', { requestId, type: 'prompt_sent' });
    }
    const current = bodyText();
    const cut = commonPrefixLen(watch.baseline, current);
    const tailRaw = current.slice(cut);
    let tail = '';
    if (tailRaw.length > 20000) {
      // DOM phía trên chat dịch chuyển (lịch sử/sidebar đổi): thử bóc phần trả lời
      // từ mốc câu hỏi cuối hoặc container assistant thay vì im lặng chờ hết 300s.
      tail = extractFallbackTail(current, watch.prompt);
      if (!tail || watch.baseline.includes(tail)) {
        watch.lastTail = '';
        watch.stablePolls = 0;
        watch.overflowPolls += 1;
        if (watch.overflowPolls >= 5 && !isStreaming()) {
          stopWatch();
          ipcRenderer.send('muse-agent:event', {
            requestId,
            type: 'error',
            error: 'Giao diện Muse thay đổi cấu trúc lớn nên không trích xuất được câu trả lời — chuyển sang nhà cung cấp dự phòng.'
          });
        }
        return;
      }
      watch.overflowPolls = 0;
    } else {
      watch.overflowPolls = 0;
      tail = cleanTail(tailRaw, watch.prompt);
    }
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
  const baseline = bodyText();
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
  const sendBtn = findSendButton(composer);
  if (sendBtn && composerText(composer) === prompt) {
    sendBtn.click();
    await sleep(800);
  }
  if (currentCommand !== requestId) return;
  const current = findComposer();
  const sent = !composerText(current || composer) && bodyText() !== baseline &&
    bodyText().includes(prompt.slice(0, 120));
  startWatch(requestId, prompt, baseline, sent);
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
