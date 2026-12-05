// Đối chiếu ảnh Muse với đúng lần chạy bằng "dấu vân tay" nội dung prompt.
//
// Vấn đề: Muse (web bên thứ ba) không gắn mã yêu cầu/kết quả nào cho ảnh tạo
// ra trong DOM — không có tín hiệu định danh đáng tin cậy từ phía Muse.
// Vì vậy KHÔNG được gán ảnh theo kích thước, thời điểm xuất hiện, lane đang
// bận hay tab đang mở (những thứ đó chỉ là suy đoán, ảnh muộn của job A sẽ
// gán nhầm sang job B).
//
// Tín hiệu duy nhất dùng được: NỘI DUNG prompt. Preload đã điền prompt của
// lần chạy vào ô chat; khi người dùng gửi, prompt đó thành tin nhắn của người
// dùng trong đoạn hội thoại, và ảnh kết quả nằm trong lượt trả lời ngay sau
// tin nhắn đó. Nếu trong các phần tử cha của ảnh có đúng một lần chạy mà
// đoạn prompt đặc trưng của nó xuất hiện, ảnh thuộc lần chạy đó.
//
// Quy tắc an toàn:
// - Chỉ gán khi DUY NHẤT một lần chạy khớp. Khớp nhiều lần hoặc không khớp
//   đều trả null -> ảnh vào khay "Ảnh chờ gán", người dùng gán tay.
// - Dấu vân tay lấy ở giữa prompt (thường là visualPrompt của cảnh), tránh
//   đầu prompt (commonStyle dùng chung mọi cảnh) và tránh chỉ dùng đuôi
//   (anchor nhân vật dùng chung). Prompt quá ngắn thì dùng toàn bộ.
// - Đây là suy luận theo nội dung, CHƯA xác minh trên phiên Muse thật
//   (cấu trúc DOM của Muse có thể khác) — khi không khớp được thì ảnh vào
//   khay chờ, không bao giờ tự gán mò. Main kiểm tra lại lần nữa (run còn
//   đang chạy, đúng lane, chưa hủy/hoàn tất) trước khi áp ảnh vào cảnh.

export interface PromptRunRecord {
  jobId: string;
  runId: string;
  prompt: string;
  correlationTag?: string;
}

// Tối thiểu cần có của một phần tử DOM để đối chiếu (đủ cho cả phần tử thật
// trong preload lẫn phần tử giả trong test).
export interface TextNodeLike {
  textContent: string | null;
  parentElement: TextNodeLike | null;
  previousElementSibling?: TextNodeLike | null;
  tagName?: string;
  querySelector?: (selector: string) => unknown;
}

export function normalizePromptText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BOILERPLATE_MARKER_RE =
  /TẠO NGAY một ảnh duy nhất|FACE-LOCK seed:|Dùng ảnh tham chiếu đã đính kèm|Dùng tệp đính kèm boi-canh|LƯU Ý QUAN TRỌNG:\s*lần gửi trước Muse/i;

const BOILERPLATE_LINE_RE =
  /^(?:TẠO NGAY một ảnh duy nhất.*|Nhân vật\s+["“]?.*?["”]?\s+đã KHÓA CỨNG\s*\(FACE-LOCK seed:[^)]*\).*|Dùng ảnh tham chiếu đã đính kèm.*|Dùng tệp đính kèm boi-canh.*|LƯU Ý QUAN TRỌNG:\s*lần gửi trước Muse.*)$/i;

// Bóc phần boilerplate dùng chung của queueMuseScenes / watchdog để phần vân tay
// nằm gọn vào nội dung mô tả riêng từng cảnh; chỉ áp dụng khi prompt thực sự
// chứa marker của pipeline Muse (giữ nguyên hành vi với prompt thông thường).
function stripMuseBoilerplate(prompt: string): string {
  if (!BOILERPLATE_MARKER_RE.test(prompt)) return prompt;
  const kept = prompt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !BOILERPLATE_LINE_RE.test(line))
    .join(' ');
  return normalizePromptText(kept).length >= 40 ? kept : prompt;
}

// Đoạn đặc trưng (dấu vân tay) của một prompt. Prompt ngắn thì dùng toàn bộ.
export function promptFingerprint(prompt: string): string {
  const text = normalizePromptText(stripMuseBoilerplate(prompt));
  if (text.length <= 160) return text;
  const start = Math.floor(text.length * 0.35);
  return text.slice(start, start + 160);
}

// Tìm lần chạy mà ảnh thuộc về: đi từ ảnh lên các phần tử cha (tối đa
// maxDepth tầng), tầng nào có đúng một dấu vân tay xuất hiện thì trả lần chạy
// đó. Không khớp hoặc khớp mơ hồ (nhiều lần chạy) đều trả null.
export function matchRunForImage(
  img: TextNodeLike,
  runs: PromptRunRecord[],
  maxDepth = 8
): PromptRunRecord | null {
  const prints = runs
    .map((run) => ({ run, print: run.correlationTag ? normalizePromptText(run.correlationTag) : promptFingerprint(run.prompt) }))
    .filter(({ run, print }) => print.length >= (run.correlationTag ? 32 : 40));
  if (prints.length === 0) return null;
  const hasComposer = (node: TextNodeLike) =>
    typeof node.querySelector === 'function' && Boolean(node.querySelector('form, [contenteditable="true"], textarea'));

  let el: TextNodeLike | null = img;
  for (let depth = 0; depth < maxDepth && el; depth++) {
    const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
    if (tag === 'BODY' || tag === 'HTML' || tag === 'MAIN') break;
    // Không leo qua phần tử cha chung bao bọc ô soạn / biểu mẫu (nơi chứa cả
    // prompt chưa gửi lẫn ảnh giao diện).
    if (depth > 0 && hasComposer(el)) {
      break;
    }
    const text = normalizePromptText(el.textContent || '');
    if (text.length > 0) {
      const matched = prints.filter((entry) => text.includes(entry.print));
      if (matched.length === 1) return matched[0].run;
      if (matched.length > 1) return null; // Mơ hồ: nhiều lần chạy khớp cùng một tầng.
    }
    // Trong giao diện chat của Muse, lượt trả lời (<video>/<img>) thường là phần tử
    // anh em đứng ngay sau bong bóng tin nhắn đã gửi của người dùng. Kiểm tra tối đa
    // 2 phần tử anh em liền trước (bỏ qua mọi phần tử chứa ô soạn) để đối chiếu.
    if (depth > 0) {
      let prev = el.previousElementSibling || null;
      for (let step = 0; step < 2 && prev; step++) {
        if (!hasComposer(prev)) {
          const prevText = normalizePromptText(prev.textContent || '');
          if (prevText.length > 0) {
            const matched = prints.filter((entry) => prevText.includes(entry.print));
            if (matched.length === 1) return matched[0].run;
            if (matched.length > 1) return null;
          }
        }
        prev = prev.previousElementSibling || null;
      }
    }
    el = el.parentElement;
  }
  return null;
}
