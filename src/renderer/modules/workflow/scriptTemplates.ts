// The labels are also saved in existing project settings and presets.
const templates = {
  'Review sản phẩm': [
    'Mở bằng tình huống thực tế khiến người xem quan tâm đến sản phẩm',
    'Cho thấy cách dùng và cận cảnh một chi tiết có trong tư liệu',
    'Kết bằng nhận xét dựa trên cảnh đã thấy và lời mời phù hợp'
  ],
  'Review sản phẩm (có TVC)': [
    'Mở bằng trải nghiệm của người dùng trong một tình huống cụ thể',
    'Minh họa thao tác và chi tiết sản phẩm trong phần review',
    'Dành đoạn kết cho cảnh quảng cáo riêng, đặt sản phẩm làm chủ thể và giữ đúng hình dạng, nhãn theo ảnh'
  ],
  'Nấu ăn (công thức)': [
    'Mở bằng hình món hoàn thành và giới thiệu món',
    'Quay nguyên liệu, sơ chế và nấu theo đúng trình tự của công thức được cung cấp',
    'Bày món, cho thấy kết cấu và chốt bằng một gợi ý phục vụ'
  ],
  'Kể chuyện / Đạo lý': [
    'Đặt nhân vật vào một tình huống với mục tiêu rõ ràng',
    'Cho nhân vật gặp trở ngại rồi đưa ra lựa chọn qua hành động',
    'Cho thấy hệ quả và để bài học xuất hiện từ câu chuyện'
  ],
  'Làm phim': [
    'Giới thiệu không gian, nhân vật và mục tiêu bằng một hình ảnh rõ',
    'Phát triển hành động qua các góc máy có chủ đích, giữ liên tục về vị trí và đạo cụ',
    'Giải quyết tình huống bằng hình ảnh kết thúc câu chuyện'
  ],
  'Người dẫn + cảnh sản phẩm': [
    'Dùng người dẫn để nêu vấn đề và giới thiệu chủ đề',
    'Xen lời hoặc hình người dẫn với cảnh cận sản phẩm đang được sử dụng',
    'Trở lại người dẫn để tổng kết, kết bằng hình ảnh minh họa sản phẩm'
  ],
  'Drama gia đình': [
    'Mở bằng một bất đồng đời thường giữa các thành viên trong gia đình',
    'Đẩy tình huống bằng lựa chọn hoặc hiểu lầm, giữ động cơ từng nhân vật nhất quán',
    'Giải quyết mâu thuẫn bằng hành động của nhân vật và cho thấy thay đổi trong quan hệ'
  ],
  'Vấn đề → Giải pháp': [
    'Cho thấy vấn đề cụ thể bằng một hành động quen thuộc',
    'Thử giải pháp và minh họa từng bước có thể quay được',
    'Cho thấy kết quả quan sát được và nêu giới hạn nếu có'
  ],
  'Đập hộp': [
    'Mở bằng kiện hàng còn nguyên và giới thiệu lý do mở hộp',
    'Quay quá trình mở, lần lượt lấy các món có trong hộp và kiểm tra chi tiết',
    'Tóm tắt ấn tượng ban đầu, phân biệt với đánh giá sau khi dùng'
  ],
  'Trước & Sau': [
    'Ghi trạng thái ban đầu ở góc quay và ánh sáng rõ ràng',
    'Minh họa thao tác thay đổi theo trình tự',
    'Quay lại cùng góc và ánh sáng để đối chiếu kết quả có thể nhìn thấy'
  ]
} as const;

type TemplateName = keyof typeof templates;
export const SCRIPT_TEMPLATES = Object.keys(templates) as TemplateName[];

function getTemplate(name: string) {
  return Object.prototype.hasOwnProperty.call(templates, name) ? templates[name as TemplateName] : undefined;
}

export function scriptTemplateInstruction(name: string): string {
  const beats = getTemplate(name);
  return beats ? `Nhịp kịch bản: ${beats.join(' → ')}. Phân bổ các nhịp vào số cảnh đã yêu cầu. Nếu chỉ có một cảnh, gộp thành các nhịp trong cùng cảnh.` : '';
}

export function scriptTemplateScene(name: string, index: number, count: number) {
  const beats = getTemplate(name) ?? templates['Review sản phẩm'];
  if (count === 1) return beats.join('. ');
  if (count === 2) return index === 0 ? beats.slice(0, 2).join('. ') : beats[2];
  return beats[index === 0 ? 0 : index === count - 1 ? 2 : 1];
}
