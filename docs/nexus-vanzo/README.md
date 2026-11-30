# Hồ sơ bàn giao Nexus Video AI Pro

Bộ tài liệu này là điểm vào chung cho Muse, Antigravity và Codex. Mốc mã nguồn dùng để đối chiếu là [fcd8891](https://github.com/hoangphuongjts/nexus-video-ai-pro/commit/fcd88918d807bff5d0f534dcf58e3c2d6438bca4).

| Tài liệu | Dùng khi |
| --- | --- |
| [Đối chiếu Nexus và Vanzo 1.4.29](doi-chieu-nexus-vanzo-1.4.29.md) | Tra khác biệt từng tính năng và luồng thao tác |
| [Báo cáo đánh giá Nexus 1.0.0](danh-gia-nexus-1.0.0.md) | Tra các phát hiện lịch sử, mốc kiểm thử và điều kiện nghiệm thu |
| [Khảo sát giao diện Vanzo 1.4.29](khao-sat-vanzo-1.4.29.md) · [28 ảnh chụp](khao-sat-vanzo-1.4.29.md#12-danh-mục-ảnh-chụp-kèm-theo) | Tra cách bố trí, nút bấm và quy trình tham chiếu |
| [Prompt AI Agent và module dựng video](prompt-ai-agent-va-dung-video.md) | Đọc mục tiêu, cầu nối cần kiểm thử và tiêu chí bàn giao |
| [Kiểm tra nút bấm Nexus so với Vanzo 1.4.29](kiem-tra-nut-bam-20261130.md) | Tra kết quả audit 66 nút bấm (30/11/2026), kèm 3 video thao tác Vanzo |
| [Sửa 3 lỗi P0 nút bấm](sua-loi-p0-20261130.md) | Tra từng lỗi P0 đã sửa, code mới ở file nào, và phần còn chờ nghiệm thu thật |

## Mốc hiện tại

- Tab AI Agent có ba vùng Tiến độ, Phòng làm việc và Chat. Có cầu nối OpenAI, lưu hội thoại theo dự án và chia sẻ chức năng xếp hàng Muse với Studio.
- Muse có cấu hình số việc toàn hệ thống và từng tài khoản. Trường hợp thử có 10 tác vụ cùng hồ sơ mô phỏng và kiểm tra kết quả sai luồng. Luồng đang có thể mở Muse, điền prompt và nạp tệp kết quả theo đúng mã tác vụ/lần chạy. Thao tác đính kèm và gửi trên Muse hiện còn làm thủ công.
- 30/11/2026 — kiểm tra 66 nút bấm của Nexus 1.0.0 so với Vanzo 1.4.29 (xem `kiem-tra-nut-bam-20261130.md`, kèm 3 video thao tác Vanzo) và sửa 3 lỗi P0: nút "LÀM MỚI" xóa cảnh → "Xóa cảnh" + hỏi xác nhận; CloneIdea "TẠO N VIDEO" đi qua hàng đợi `museEnqueueBatch` với jobId, job hiện trong khay tác vụ; preload bắt ảnh Muse tự động kèm jobId/runId (xem `sua-loi-p0-20261130.md`). Typecheck + build pass; test 20/21 trên Linux (1 lỗi FFmpeg/drawtext có từ trước, không do đợt sửa). Ảnh tự về đúng cảnh vẫn cần nghiệm thu bằng phiên Muse thật trên máy Windows.
- Đã chạy TypeScript, 21 test, build và kiểm tra mở tab Agent trong Electron. Phiên Muse thật, gọi thoại bằng mic/loa và ca từ Chat đến MP4 có hai giọng thật còn cần xác minh.
- Khi nhận việc, đối chiếu prompt và báo cáo với mã của nhánh đang dùng. Ghi commit và tình trạng từng ca. Video thử, bộ cài và nhật ký lưu cục bộ chỉ được nhắc làm tham chiếu lịch sử.

## Phân công và bàn giao

1. Mở repo, đọc [AGENTS.md](../../AGENTS.md) và trang này trước khi sửa.
2. Tạo nhánh riêng từ mốc chung. Mỗi Agent phụ trách một phạm vi. Ví dụ Muse kiểm tra cầu nối tài khoản và ảnh/clip, Antigravity sửa giao diện và Codex tích hợp các thay đổi. Thống nhất trước nếu hai nhánh chạm cùng handler.
3. Khi bàn giao, ghi nhánh/commit, tệp đã sửa, lệnh test, những gì đã thử trên dịch vụ thật và các bước cần xác thực. Có thể tìm trực tiếp theo từ khóa trong thư mục này bằng git grep. Bỏ qua đóng gói bộ cài trong vòng dev.

## Ảnh minh họa

Ảnh dưới đây lấy từ ca khảo sát Electron dev trước mốc AI Agent. Chúng minh họa bố cục Studio và thư viện, với hồ sơ và video mẫu.

### Studio hợp nhất

![Studio Nexus với dàn nhân vật, cảnh, clip mẫu và thanh bước](images/nexus_studio_1380.png)

### Quản lý Muse

![Ngăn quản lý nhiều hồ sơ Muse thử nghiệm](images/nexus_muse_drawer.png)

### Thư viện nhân vật

![Thư viện nhân vật và hồ sơ tham chiếu](images/nexus_char_lib.png)

### Thư viện giọng

![Thư viện giọng với bộ lọc và nút nghe thử](images/nexus_voice_lib.png)
