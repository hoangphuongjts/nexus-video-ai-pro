# 🎬 Nexus Video AI Pro — AGENTS.md

> **Dành cho AI Agent (Antigravity / Gemini):** File này được đọc tự động mỗi khi mở dự án.
> Tuân thủ TOÀN BỘ quy ước bên dưới mà không cần người dùng nhắc lại.

---

## Tài liệu chung cho Muse, Antigravity và Codex

Bắt đầu ở [hồ sơ bàn giao Nexus–Vanzo](docs/nexus-vanzo/README.md). Trang này dẫn đến báo cáo đánh giá, bản đối chiếu Vanzo 1.4.29, ảnh minh họa và prompt AI Agent/dựng video. Dùng phần **Mốc hiện tại** để phân biệt kết quả đã kiểm thử với phát hiện lịch sử. Khi bàn giao, ghi commit, lệnh kiểm thử và các ca còn chờ tài khoản thật.

---


## 📋 Tổng quan dự án

| Mục | Thông tin |
|-----|-----------|
| **Tên** | Nexus Video AI Pro |
| **GitHub** | `https://github.com/hoangphuongjts/nexus-video-ai-pro` (Private) |
| **Chủ sở hữu** | `hoangphuongjts` |
| **Thư mục mặc định** | `D:\AI HUB\Nexus Video AI Pro\` |
| **Stack** | Electron 33 + TypeScript + React (Vite) + FFmpeg-static v5 |
| **Node** | Bundled với Electron 33 |
| **Ngôn ngữ giao diện** | 🇻🇳 Tiếng Việt toàn bộ |

---

## 🚀 Hướng dẫn chuyển máy (Onboarding máy mới)

### Bước 1 — Cài công cụ cần thiết

```powershell
# Cài Git (nếu chưa có)
winget install Git.Git

# Cài GitHub CLI
winget install GitHub.cli

# Cài Node.js LTS (nếu chưa có)
winget install OpenJS.NodeJS.LTS
```

### Bước 2 — Đăng nhập GitHub

```powershell
gh auth login
# Chọn: GitHub.com → Login with a web browser → làm theo hướng dẫn
```

### Bước 3 — Clone & cài dependencies

```powershell
mkdir "D:\AI HUB"
cd "D:\AI HUB"
gh repo clone hoangphuongjts/nexus-video-ai-pro "Nexus Video AI Pro"
cd "Nexus Video AI Pro"
npm install          # ~3-5 phút lần đầu
```

### Bước 4 — Chạy ứng dụng

```powershell
cd "D:\AI HUB\Nexus Video AI Pro"
npm start
```

### Bước 5 — Tiếp tục với Antigravity

Mở Antigravity IDE → mở conversation cũ **hoặc** tạo conversation mới trong thư mục repo. Antigravity sẽ tự đọc file `AGENTS.md` này và nhớ toàn bộ quy ước.

> 💡 **Mẹo:** Dùng lệnh `/compact` trong conversation cũ trước khi chuyển máy để tóm tắt ngữ cảnh, sau đó dùng link conversation để tiếp tục.

---

## 🏗️ Kiến trúc mã nguồn

```
src/
├── main/                    # Electron Main Process
│   ├── main.ts              # Entry point, protocol nexus-media://
│   ├── ConfigStore.ts       # electron-store: cấu hình người dùng
│   ├── SecretStore.ts       # Lưu API keys an toàn
│   ├── MediaStore.ts        # Quản lý file media local
│   ├── AiHubModule.ts       # AI Hub: requestId, lockedProjectId, cancelTask
│   ├── MuseLaneModule.ts    # Muse multi-account: MuseAccountProfile CRUD
│   ├── FfmpegModule.ts      # Export video: projectSubfolder, caption, cover
│   ├── TtsModule.ts         # Text-to-speech: VieNeu / ElevenLabs / CIT
│   ├── AutoPublishModule.ts # Tự động đăng lên mạng xã hội
│   ├── AutoVideoModule.ts   # Tự động tạo video hàng loạt
│   ├── ShopScraperModule.ts # Scrape thông tin sản phẩm shop
│   └── ProxyModule.ts       # Quản lý proxy cho Muse accounts
│
├── preload/                 # Electron Preload (bridge main ↔ renderer)
│   ├── preload-app.ts       # API chính: ffmpeg, muse, tts, config...
│   ├── preload-ai.ts        # AI Hub bridge: requestId tracking, code blocks
│   └── preload-muse.ts      # Muse session bridge
│
├── shared/                  # Shared giữa main và renderer
│   ├── projectState.ts      # Schema dự án, migration, validation, AI actions
│   └── ffmpegPipeline.ts    # Pipeline FFmpeg: voiceSegments, adelay, amix
│
└── renderer/                # React Frontend
    ├── App.tsx              # Root: TopBar + routing
    ├── AppContext.tsx       # Global state: projects, cast, dialogue, TTS
    ├── index.css            # Theme: #08090d / #0e1017 / #e11d48 ruby red
    ├── DetailStudioView.tsx # Studio hợp nhất (3 mode: detail/quick/clone)
    ├── Step4MergeExportTab.tsx # Ghép & export multi-speaker
    ├── MuseAccountDrawer.tsx   # Quản lý nhiều tài khoản Muse
    ├── CharacterLibraryModal.tsx # Thư viện nhân vật + cast management
    ├── VoiceLibraryModal.tsx    # Thư viện giọng + TTS preview
    └── BackgroundAndPresetModals.tsx # Background & preset chọn

resources/
├── icon.ico / icon.png      # Icon gương đỏ 3D — KHÔNG thay đổi
└── skills/
    └── video_production_master.md  # Skill AI sản xuất video — KHÔNG xóa

tests/
└── acceptance.test.js       # 21 test cases — phải pass 100%
```

---

## 🎨 Design System

| Token | Giá trị | Dùng cho |
|-------|---------|----------|
| `--bg-primary` | `#08090d` | Nền chính |
| `--bg-secondary` | `#0e1017` | Card, panel |
| `--accent` | `#e11d48` | Nút chính, highlight |
| `.btn-ruby` | CSS class | Nút hành động chính |
| Font | System UI / Inter | Toàn bộ UI |

**Quy tắc:** Toàn bộ text trong UI phải bằng **tiếng Việt**. Không dùng tiếng Anh trong nhãn nút, thông báo lỗi, placeholder.

---

## 🔑 Các khái niệm cốt lõi

### Schema dự án (`projectState.ts`)
```typescript
// Cast nhân vật — thay thế selectedChar1Id / selectedChar2Id cũ
castCharacterIds: string[]          // Dynamic list (migration tự động)

// Scene dialogue cho multi-speaker TTS
dialogueLines: SceneDialogueLine[]  // [{speakerId, text}]
durationSec: number                 // Thời lượng scene (giây)
```

### Multi-speaker Audio (`ffmpegPipeline.ts`)
```typescript
// Mỗi dòng thoại = 1 segment, có delay timing
voiceSegments: VoiceSegmentSpec[]   // [{filePath, startMs, speaker}]
// FFmpeg: adelay + amix để ghép đúng timing
```

### Muse Multi-Account (`MuseLaneModule.ts`)
```typescript
// Mỗi account có partition riêng trong Chromium
MuseAccountProfile { id, name, partition, proxyUrl, enabled }
// Giữ nguyên: persist:muse-lane-lane-1, persist:muse-lane-lane-2
```

### Protocol nội bộ
```
nexus-media://media/<mediaId>   → MediaStore file
nexus-media://work/<fileName>   → @work/ folder
```

---

## ✅ Quy trình làm việc bắt buộc

### Sau MỌI thay đổi code:

```powershell
cd "D:\AI HUB\Nexus Video AI Pro"

# 1. Kiểm tra TypeScript
npm run typecheck

# 2. Chạy 21 test cases (phải đạt 21/21)
npm test

# 3. Build
npm run build

# 4. Commit & push lên GitHub
$env:PATH = "C:\Program Files\Git\cmd;C:\Program Files\GitHub CLI;$env:PATH"
git add .
git commit -m "feat: mô tả ngắn gọn thay đổi"
git push origin main
```

> ⚠️ **KHÔNG** chạy `npm run dist`, `electron-builder`, hoặc tạo file `.exe` / `.zip` trừ khi người dùng yêu cầu đóng gói cụ thể.

### Cuối mỗi reply cập nhật, luôn để lại:

```powershell
cd "D:\AI HUB\Nexus Video AI Pro"
npm start
```

---

## 🐛 Lỗi thường gặp & cách xử lý

| Lỗi | Nguyên nhân | Fix |
|-----|-------------|-----|
| `git: command not found` | Git không có trong PATH | `$env:PATH = "C:\Program Files\Git\cmd;$env:PATH"` |
| `gh: command not found` | GitHub CLI không trong PATH | `$env:PATH = "C:\Program Files\GitHub CLI;$env:PATH"` |
| Electron thoát ngay | `ELECTRON_RUN_AS_NODE` bị set | `Remove-Item Env:ELECTRON_RUN_AS_NODE` trước khi chạy |
| VieNeu TTS lỗi | Server local chưa chạy | Khởi động `http://127.0.0.1:8000` trước khi dùng |
| `nexus-media://` không load | Protocol chưa đăng ký | Kiểm tra `main.ts` → `protocol.registerFileProtocol` |

---

## 📦 Git — Những gì KHÔNG commit

Xem `.gitignore`:
- `node_modules/` — cài lại bằng `npm install`
- `dist*/`, `dist-main/`, `dist-renderer/` — build lại bằng `npm run build`
- `dist-installer-*/`, `*.exe`, `*.zip`, `*.blockmap` — package artifacts
- `.keys/`, `*.log` — secrets & logs local
- `@work/` — file media tạm thời

---

## 🔧 TTS Providers

| Provider | Yêu cầu | Cấu hình |
|----------|---------|----------|
| **VieNeu** | Server local `127.0.0.1:8000` | Chạy server riêng |
| **ElevenLabs** | API key | Lưu trong `SecretStore` qua UI Settings |
| **CIT (Zalo AI)** | API key | Lưu trong `SecretStore` qua UI Settings |
| **Windows SAPI** | Built-in Windows | Không cần cấu hình |

---

## 📊 Trạng thái hiện tại

- **typecheck:** ✅ exit 0
- **tests:** ✅ 21/21 pass
- **build:** ✅ Vite 328KB JS
- **E2E:** ✅ Export 9:16 (`1080×1920`) + 16:9 (`1920×1080`) OK
- **GitHub:** ✅ `main` branch up to date

---

## 🗺️ Roadmap tính năng (theo thứ tự ưu tiên)

- [ ] `useProjectSubfolder` toggle checkbox trong Step 4 UI
- [ ] Multi-voice merge: test thực tế với VieNeu + ElevenLabs keys
- [ ] `ttsStatusMap` state initializer verify trong VoiceLibraryModal
- [ ] AutoPublish: đăng lên TikTok / Instagram / YouTube Shorts
- [ ] Batch export: xuất nhiều dự án cùng lúc

---

*AGENTS.md được tạo tự động và cập nhật sau mỗi thay đổi lớn.*
*Phiên bản cuối: 2026-11-30*
