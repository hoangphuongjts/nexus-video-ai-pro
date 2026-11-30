# Nexus Video AI Pro (v1.0)

Ứng dụng desktop sản xuất, chuyển thể và xuất bản video AI đa luồng (Electron + TypeScript + React + FFmpeg + Ed25519 License).

## Hồ sơ bàn giao Nexus–Vanzo

Muse, Antigravity và Codex có thể đọc các tài liệu sau trước khi nhận việc:

- [Trang tổng hợp và 4 ảnh minh họa Nexus](docs/nexus-vanzo/README.md)
- [Báo cáo đối chiếu Nexus với Vanzo 1.4.29](docs/nexus-vanzo/doi-chieu-nexus-vanzo-1.4.29.md)
- [Báo cáo đánh giá Nexus 1.0.0](docs/nexus-vanzo/danh-gia-nexus-1.0.0.md)
- [Khảo sát và 28 ảnh giao diện Vanzo 1.4.29](docs/nexus-vanzo/khao-sat-vanzo-1.4.29.md#12-danh-mục-ảnh-chụp-kèm-theo)
- [Prompt chung AI Agent và dựng video](docs/nexus-vanzo/prompt-ai-agent-va-dung-video.md)
- [Hướng dẫn cho các Agent](AGENTS.md)


## Kiến trúc Modular
- `src/main/core/`: DI Container, EventBus, ModuleRegistry, ConfigStore (schema migration), Logger, LicenseService (Ed25519), SysUtils.
- `src/main/modules/`:
  - `proxy/`: Proxy cô lập theo từng session.
  - `scraper/`: Đọc sản phẩm Shopee/TikTok + tách nhạc nền TikTok.
  - `automation/`: Điều khiển đa luồng Muse AI / Google Flow (Veo) + Face-Lock & Product-Lock.
  - `tts/`: Strategy Pattern cho **ElevenLabs**, **VieNeu**, **CIT Voice Studio**, **Windows SAPI5**.
  - `media/`: FFmpeg pipeline (`9:16`, `16:9` YouTube, `-14 LUFS`, hardsub, audio mix).
  - `autovideo/`: **TOOL 1** (`yt-dlp`, Cổng bản quyền bắt buộc, `faster-whisper`, Việt hóa chuyển thể).
  - `publisher/`: **TOOL 2** (Kho chờ duyệt, Scheduler, Facebook Graph API, TikTok 1-chạm an toàn, Analytics).
- `src/renderer/`: Giao diện React TypeScript đăng ký module động qua `ModuleRegistry`.
- `scripts/`: `keygen.js` (Ed25519 License), `create-module.js` (tạo module mới), `build-main.js`.

## Lệnh phát triển
```bash
npm install
npm test        # Chạy unit test (node --test)
npm run typecheck
npm run build   # Build main + renderer
npm start       # Chạy ứng dụng Electron
npm run dist    # Đóng gói bộ cài Windows (.exe)
```
