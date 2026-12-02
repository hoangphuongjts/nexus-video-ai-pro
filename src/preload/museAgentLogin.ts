// Logic thuần phát hiện màn hình đăng nhập/onboarding và qua bước chọn tên
// lần đầu của Muse — KHÔNG import electron, chạy được trong test với DOM giả.
//
// Bối cảnh (2/12/2026): tài khoản Muse cho agent đăng nhập xong có thể
// dừng ở bước onboarding chọn tên (Arlo / Pepper / Muse). Anh đã bấm chọn
// tên mà màn hình VẪN KHÔNG biến mất — bước chọn tên tự nó cũng kẹt.
// Vì vậy luồng qua bước này phải xử lý cả hai trạng thái:
//   (a) chưa chọn tên: tự chọn tên mặc định 'Muse' rồi bấm Tiếp tục;
//   (b) ĐÃ chọn tên nhưng màn hình vẫn kẹt: KHÔNG chọn lại tên (giữ lựa
//       chọn của người dùng), chỉ bấm Tiếp tục/Bỏ qua để đi tiếp.
// Nếu không tìm thấy nút Tiếp tục/Bỏ qua thì trả handled=false kèm lý do
// rõ ràng — giao diện báo để anh chọn tay, không kẹt lặng.

export interface LoginButton {
  label: string;
  ariaLabel: string;
  disabled: boolean;
  /** Nút đang được chọn (aria-pressed/aria-checked/class/data-selected). */
  selected: boolean;
  click(): void;
}

export interface LoginDom {
  href: string;
  bodyText: string;
  hasPasswordInput: boolean;
  buttons: LoginButton[];
  hasComposer: boolean;
  /** Đọc lại DOM sau khi bấm (nút Tiếp tục có thể vừa được bật lên). */
  refresh(): LoginDom;
}

export type LoginScreen = 'login' | 'onboarding' | 'ready' | 'other';

const NAME_RE = /^(Arlo|Pepper|Muse)$/i;
const ONBOARDING_TEXT_RE = /chọn tên|gọi là gì|tên của bạn|bạn tên là|tên bạn là|tên (hiển thị|gọi)|display name|your name|what should (we|i) call you|pick (a|your) name|choose (a|your) name|what.*name/i;
const LOGIN_URL_RE = /login|signin|auth|accounts\.google/i;
const LOGIN_BUTTON_RE = /(đăng nhập|sign in|log in|continue with|tiếp tục với|đăng nhập bằng|sign up|đăng ký)/i;
const SKIP_RE = /(bỏ qua|skip)/i;
const CONTINUE_WORD_RE = /(tiếp tục|continue|bắt đầu|get started|next|tiếp theo|xác nhận|confirm|done|xong|lưu|save|let'?s go|start|vào|enter)/i;
const ARROW_ONLY_RE = /^[→›»➜▶←↩]+$/;

function nameButtons(dom: LoginDom): LoginButton[] {
  return dom.buttons.filter((b) => NAME_RE.test(b.label) || NAME_RE.test(b.ariaLabel));
}

export function isOnboarding(dom: LoginDom): boolean {
  if (nameButtons(dom).length === 0) return false;
  return ONBOARDING_TEXT_RE.test(dom.bodyText);
}

export function detectLoginScreen(dom: LoginDom): LoginScreen {
  if (LOGIN_URL_RE.test(dom.href)) return 'login';
  if (dom.hasPasswordInput) return 'login';
  if (isOnboarding(dom)) return 'onboarding';
  if (dom.hasComposer) return 'ready';
  if (dom.buttons.some((b) => LOGIN_BUTTON_RE.test(b.label))) return 'login';
  return 'other';
}

function isContinueButton(b: LoginButton): boolean {
  if (b.disabled) return false;
  const label = (b.label || '').trim();
  const aria = (b.ariaLabel || '').trim();
  if (label.length <= 30 && CONTINUE_WORD_RE.test(label)) return true;
  if (aria.length <= 30 && CONTINUE_WORD_RE.test(aria)) return true;
  if (ARROW_ONLY_RE.test(label) || ARROW_ONLY_RE.test(aria)) return true;
  return false;
}

function findAdvanceButton(dom: LoginDom): LoginButton | undefined {
  const enabled = dom.buttons.filter((b) => !b.disabled);
  // Bỏ qua trước (nhẹ nhất), rồi Tiếp tục/Xác nhận.
  return enabled.find((b) => SKIP_RE.test(b.label) || SKIP_RE.test(b.ariaLabel))
    || enabled.find((b) => isContinueButton(b));
}

export interface AdvanceResult {
  advanced: boolean;
  /** Tên đã tự chọn (chỉ khi trước đó chưa có tên nào được chọn). */
  pickedName?: string;
  reason?: string;
}

/** Qua bước chọn tên lần đầu của Muse. `sleep` để chờ nút Tiếp tục bật
 * lên sau khi chọn tên (preload truyền sleep thật, test truyền sleep giả). */
export async function advanceOnboarding(
  dom: LoginDom,
  sleep: (ms: number) => Promise<void>
): Promise<AdvanceResult> {
  if (!isOnboarding(dom)) return { advanced: false, reason: 'Không thấy bước chọn tên.' };
  const names = nameButtons(dom);
  const already = names.find((b) => b.selected);
  let pickedName: string | undefined;
  let current = dom;
  if (!already) {
    const def = names.find((b) => b.label.toLowerCase() === 'muse')
      || names.find((b) => b.ariaLabel.toLowerCase() === 'muse')
      || names[0];
    if (!def || def.disabled) return { advanced: false, reason: 'Không bấm được nút chọn tên.' };
    def.click();
    pickedName = def.label || def.ariaLabel;
    await sleep(900);
    // Đọc lại DOM: nút Tiếp tục có thể vừa được bật lên sau khi chọn tên.
    current = dom.refresh();
    if (!isOnboarding(current)) return { advanced: true, pickedName };
  }
  const cont = findAdvanceButton(current);
  if (!cont) {
    return {
      advanced: false,
      pickedName,
      reason: already
        ? 'Tên đã chọn nhưng không tìm thấy nút Tiếp tục/Xác nhận/Bỏ qua để đi tiếp.'
        : 'Đã chọn tên nhưng không tìm thấy nút Tiếp tục/Xác nhận/Bỏ qua để đi tiếp.'
    };
  }
  cont.click();
  return { advanced: true, pickedName };
}
