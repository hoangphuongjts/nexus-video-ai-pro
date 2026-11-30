# Nexus Video AI Pro — Hướng dẫn dự án cho AI Agent

Đây là tài liệu ngữ cảnh và quy ước làm việc của dự án **Nexus Video AI Pro** (`hoangphuongjts/nexus-video-ai-pro`). Khi mở dự án này trên bất kỳ máy tính nào, hãy tuân thủ các quy ước dưới đây.

## 1. Kiến trúc & tính năng chính hiện tại
- **Ứng dụng Electron + TypeScript + React (Vite) + FFmpeg (`ffmpeg-static`)**:
  - `src/main/`: Main process (`main.ts`, `ConfigStore`, `SecretStore`, `MediaStore`, `AiHubModule`, `MuseLaneModule`, `FfmpegModule`, `TtsModule`, `AutoPublishModule`, `AutoVideoModule`, `ShopScraperModule`, `ProxyModule`).
  - `src/preload/`: `preload-app.ts`, `preload-ai.ts`, `preload-muse.ts`.
  - `src/shared/`: `projectState.ts` (schema dự án, migration 2 nhân vật cũ -> `castCharacterIds`, `validateCreateScenesPayload`, `applyAiActionToProjects`, `resolveStepNavigation`), `ffmpegPipeline.ts` (ghép đa giọng `voiceSegments` dùng `adelay` + `amix`, loudness `-14`/`-16` LUFS).
  - `src/renderer/`: Studio hợp nhất trong `DetailStudioView.tsx` cho cả 3 chế độ (`detail`, `quick`, `clone`), `Step4MergeExportTab.tsx`, `MuseAccountDrawer.tsx`, `CharacterLibraryModal.tsx`, `VoiceLibraryModal.tsx`, `BackgroundAndPresetModals.tsx`.
- **Giao thức media nội bộ `nexus-media://`**: Phục vụ trực tiếp `nexus-media://media/<mediaId>` và `nexus-media://work/<fileName>` với kiểm tra đường dẫn gốc (không nhồi Base64 nặng).
- **Nhận diện & ngôn ngữ**: Giao diện **tiếng Việt**, nền than (`#08090d` / `#0e1017`), điểm nhấn **đỏ ruby** (`#e11d48`), giữ icon gương đỏ 3D (`resources/icon.*`) và skill `resources/skills/video_production_master.md`.
- **Tài khoản Muse (`MuseLaneModule`)**: Hỗ trợ nhiều hồ sơ không giới hạn, giữ nguyên partition cũ `persist:muse-lane-lane-1` và `persist:muse-lane-lane-2`.
- **AI Hub (`AiHubModule` + `preload-ai.ts`)**: Dùng `requestId` + `lockedProjectId` để khóa dự án đích và chỉ nhận khối JSON hợp lệ mới hoàn tất từ AI.

## 2. Quy ước làm việc bắt buộc
1. **Kiểm tra sau mỗi thay đổi**: Chạy `npm run typecheck`, `npm test` (`tests/*.test.js`), và `npm run build` (bỏ qua `npm run dist`, `electron-builder`, `Setup.exe` trừ khi người dùng yêu cầu đóng gói).
2. **Đẩy code lên GitHub ngay sau khi sửa xong**: Commit với thông điệp rõ ràng và `git push origin main` lên `https://github.com/hoangphuongjts/nexus-video-ai-pro.git` (không commit `node_modules/`, `dist*`, `.keys/`, `*.exe`, `*.zip`).
3. **Luôn để lại lệnh chạy app ở cuối mỗi báo cáo cập nhật**:
   - `cd "D:\AI HUB\Nexus Video AI Pro"` (hoặc thư mục repo trên máy hiện tại) + `npm start` / `npm run dev`.
4. **Lưu ý khi chạy Electron từ terminal trong IDE/Electron**: Xóa biến môi trường `ELECTRON_RUN_AS_NODE` trước khi khởi chạy `electron.exe` nếu không Electron sẽ thoát ngay.
