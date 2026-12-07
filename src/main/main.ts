import fs from 'fs';
import { randomUUID } from 'node:crypto';
import path from 'path';
import { pathToFileURL } from 'url';
import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol } from 'electron';
import { Container } from './core/Container';
import { EventBus } from './core/EventBus';
import { ModuleRegistry } from './core/ModuleRegistry';
import { ConfigStore } from './core/ConfigStore';
import { SecretStore } from './core/SecretStore';
import { LicenseService } from './core/LicenseService';
import * as SysUtils from './core/SysUtils';

import { ProxyModule } from './modules/proxy/ProxyModule';
import { FfmpegModule } from './modules/media/FfmpegModule';
import { recognizeLocalSpeech } from './modules/media/localSpeech';
import { TtsModule } from './modules/tts/TtsModule';
import { ElevenLabsProvider } from './modules/tts/providers/ElevenLabsProvider';
import { VieNeuProvider, CitVoiceProvider } from './modules/tts/providers/HttpTtsProviders';
import { WindowsSapiProvider } from './modules/tts/providers/WindowsSapiProvider';
import { ShopScraperModule } from './modules/scraper/ShopScraperModule';
import { MuseLaneModule } from './modules/automation/MuseLaneModule';
import { MuseAgentModule } from './modules/automation/MuseAgentModule';
import { AutoVideoModule } from './modules/autovideo/AutoVideoModule';
import { AutoPublishModule } from './modules/publisher/AutoPublishModule';
import { AiHubModule } from './modules/ai/AiHubModule';
import { AppUpdateModule } from './modules/update/AppUpdateModule';
import { GoogleDriveModule } from './modules/google/GoogleDriveModule';

let mainWindow: BrowserWindow | null = null;
const container = new Container();
const bus = new EventBus();
const registry = new ModuleRegistry();

if (process.platform === 'win32') {
  const appId = app.isPackaged ? 'vn.nexus.videoaipro' : 'vn.nexus.videoaipro.dev';
  app.setAppUserModelId(appId);

  if (!app.isPackaged) {
    const appPath = app.getAppPath();
    const iconPath = path.join(appPath, 'resources', 'icon.ico');
    app.on('browser-window-created', (_event, window) => {
      window.setIcon(iconPath);
      window.setAppDetails({
        appId,
        appIconPath: iconPath,
        relaunchCommand: `"${process.execPath}" "${appPath}"`,
        relaunchDisplayName: app.getName()
      });
    });
  }
}

if (!app.isPackaged && process.env.NEXUS_CDP_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.NEXUS_CDP_PORT);
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'nexus-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1100,
    minHeight: 720,
    title: 'Nexus Video AI Pro — Studio Sản xuất & Xuất bản Video AI',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#090d16',
      symbolColor: '#cbd5e1',
      height: 36
    },
    // On Windows, the installed app uses the executable's icon.
    icon: process.platform === 'linux' ? path.join(app.getAppPath(), 'resources', 'icon.png') : undefined,
    backgroundColor: '#05070e',
    webPreferences: {
      preload: path.join(__dirname, 'preload', 'preload-app.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  Menu.setApplicationMenu(null);
  mainWindow.setMenuBarVisibility(false);

  const devUrl = process.env.VITE_DEV_SERVER_URL || (!app.isPackaged ? 'http://localhost:5173' : null);
  if (devUrl && process.env.NODE_ENV !== 'production') {
    mainWindow.loadURL(devUrl).catch(() => {
      mainWindow?.loadFile(path.join(__dirname, '..', 'dist-renderer', 'index.html'));
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist-renderer', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerCoreIpc(
  store: ConfigStore,
  secrets: SecretStore,
  mediaStore: SysUtils.MediaStore,
  license: LicenseService,
  logger: SysUtils.Logger,
  muse: MuseLaneModule
) {
  secrets.registerIpc(ipcMain);
  ipcMain.handle('app:menuAction', (event, action: string) => {
    const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
    if (!win || win.isDestroyed()) return false;
    const wc = win.webContents;
    switch (action) {
      case 'undo': wc.undo(); return true;
      case 'redo': wc.redo(); return true;
      case 'cut': wc.cut(); return true;
      case 'copy': wc.copy(); return true;
      case 'paste': wc.paste(); return true;
      case 'selectAll': wc.selectAll(); return true;
      case 'reload': wc.reload(); return true;
      case 'forceReload': wc.reloadIgnoringCache(); return true;
      case 'toggleDevTools': wc.toggleDevTools(); return true;
      case 'toggleFullScreen': win.setFullScreen(!win.isFullScreen()); return true;
      case 'minimize': win.minimize(); return true;
      case 'toggleMaximize': if (win.isMaximized()) win.unmaximize(); else win.maximize(); return true;
      case 'close': win.close(); return true;
      default: return false;
    }
  });
  ipcMain.handle('media:save', (_e, projectId: string, kind: string, fileName: string, data: any) =>
    mediaStore.saveMedia(projectId, kind, fileName, data)
  );
  ipcMain.handle('media:resolve', (_e, mediaId: string) => mediaStore.resolveMedia(mediaId));
  ipcMain.handle('media:readImage', async (_e, mediaId: string) => {
    if (typeof mediaId !== 'string' || !/^[\w-]+\/[\w.-]+\.(png|jpe?g|webp|gif|avif)$/i.test(mediaId)) return '';
    try {
      const media = mediaStore.resolveMedia(mediaId);
      if (!media.exists || (await fs.promises.stat(media.path)).size > 12 * 1024 * 1024) return '';
      const extension = path.extname(media.path).slice(1).toLowerCase();
      const mime = extension === 'jpg' ? 'jpeg' : extension;
      return `data:image/${mime};base64,${(await fs.promises.readFile(media.path)).toString('base64')}`;
    } catch {
      return '';
    }
  });
  ipcMain.handle('store:get', (_e, key: string) => store.get(key));
  ipcMain.handle('projects:reload', (_e, id: string) => {
    if (typeof id !== 'string' || !id) return { ok: false, error: 'Thiếu mã dự án.' };
    try {
      const project = store.readSavedProject(id);
      return project ? { ok: true, project } : { ok: false, error: 'Không tìm thấy dự án đã lưu.' };
    } catch {
      return { ok: false, error: 'Không đọc được dữ liệu dự án đã lưu.' };
    }
  });
  ipcMain.handle('store:set', (_e, key: string, val: unknown) => {
    const previous = key === 'projects:list' ? store.get(key) : undefined;
    const saved = store.set(key, val);
    if (saved && key === 'projects:list') muse.reconcileRemovedTargets(previous, val);
    return saved;
  });
  ipcMain.handle('store:remove', (_e, key: string) => store.remove(key));

  ipcMain.handle('sys:machineTraits', () => SysUtils.getMachineTraits());
  ipcMain.handle('sys:info', () => SysUtils.getSysInfo());
  ipcMain.handle('sys:openBrowserLogin', (_event, url: unknown) => SysUtils.openBrowserLogin(url));
  ipcMain.handle('fs:pickFolder', (_e, def?: string) => SysUtils.pickFolder(def));
  ipcMain.handle('fs:defaultFolder', () => SysUtils.getDefaultOutputFolder());
  ipcMain.handle('fs:saveToFolder', (_e, folder: string, name: string, data: any, isBase64?: boolean) =>
    SysUtils.saveToFolder(folder, name, data, isBase64)
  );
  ipcMain.handle('fs:openPath', (_e, target: string) => SysUtils.openPathInExplorer(target));
  ipcMain.handle('fs:fileExists', (_e, target: string) => SysUtils.fileExists(target));
  ipcMain.handle('font:system', () => SysUtils.getSystemFont());
  ipcMain.handle('sys:notify', (_e, title: string, body: string) => SysUtils.showNotification(title, body));

  ipcMain.handle('perf:get', () => store.get('perf') || { maxLanes: 2, videoResolution: '1080x1920', fps: 30 });
  ipcMain.handle('perf:set', (_e, cfg: unknown) => store.set('perf', cfg));

  ipcMain.handle('license:status', () => license.getStatus());
  ipcMain.handle('license:activate', (_e, token: string) => license.activate(token));
  ipcMain.handle('license:deactivate', () => license.deactivate());

  ipcMain.on('log:append', (_e, line: string) => logger.append(line));
  ipcMain.handle('log:saveReport', (_e, data: unknown) => logger.saveReport(data));
  ipcMain.handle('core:modules', () => registry.list());
}

const userData = app.getPath('userData');
const store = new ConfigStore(userData);
if (store.get('perf')?.disableHardwareAcceleration === true) app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  const secrets = new SecretStore(userData, store);
  const mediaStore = new SysUtils.MediaStore(userData);
  const logger = new SysUtils.Logger(userData);
  const license = new LicenseService(store, SysUtils.getMachineTraits);

  container
    .register('bus', bus)
    .register('store', store)
    .register('secrets', secrets)
    .register('mediaStore', mediaStore)
    .register('logger', logger)
    .register('license', license);

  bus.on<{ channel: string; payload: unknown }>('renderer:send', ({ channel, payload }) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  });

  registry
    .use(new ProxyModule())
    .use(new FfmpegModule())
    .use(
      new TtsModule([
        new VieNeuProvider(),
        new ElevenLabsProvider(),
        new CitVoiceProvider(),
        new WindowsSapiProvider()
      ])
    )
    .use(new ShopScraperModule())
    .use(new MuseLaneModule())
    .use(new MuseAgentModule())
    .use(new AutoVideoModule())
    .use(new AutoPublishModule())
    .use(new AiHubModule())
    .use(new AppUpdateModule())
    .use(new GoogleDriveModule());

  await registry.initAll(container);
  const ffmpegMod = container.resolve<FfmpegModule>('ffmpegModule');
  ipcMain.handle('media:saveSceneCopy', async (event, request: { mediaId?: string; workName?: string; index?: number }) => {
    try {
      const { mediaId, workName, index } = request || {};
      const media = typeof mediaId === 'string' && /^[\w-]+\/[\w.-]+\.(?:png|jpe?g|webp|avif|gif|mp4|mov|webm|mkv|m4v)$/i.test(mediaId)
        ? mediaStore.resolveMedia(mediaId) : undefined;
      const work = typeof workName === 'string' && /^[\w.-]+\.mp4$/i.test(workName)
        ? ffmpegMod.resolveSafe(workName) : '';
      const source = media?.exists ? media.path : work;
      if (!source) return { ok: false, error: 'Không tìm thấy tệp của cảnh.' };
      const root = await fs.promises.realpath(media?.exists ? mediaStore.getMediaDir() : ffmpegMod.workDir);
      const actual = await fs.promises.realpath(source);
      const relative = path.relative(root, actual);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
        return { ok: false, error: 'Tệp của cảnh không hợp lệ.' };
      }
      const extension = path.extname(source).slice(1).toLowerCase();
      const name = Number.isSafeInteger(index) && Number(index) > 0 ? `Canh-${index}` : 'Canh';
      const owner = BrowserWindow.fromWebContents(event.sender);
      const options = { defaultPath: `${name}.${extension}`, filters: [{ name: 'Tệp cảnh', extensions: [extension] }] };
      const chosen = await (owner ? dialog.showSaveDialog(owner, options) : dialog.showSaveDialog(options));
      if (chosen.canceled || !chosen.filePath) return { ok: false, canceled: true };
      await fs.promises.copyFile(actual, chosen.filePath);
      return { ok: true, path: chosen.filePath };
    } catch {
      return { ok: false, error: 'Không lưu được bản sao tệp của cảnh.' };
    }
  });
  protocol.handle('nexus-media', (request) => {
    try {
      const u = new URL(request.url);
      const rawKey = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
      if (u.hostname === 'media') {
        const res = mediaStore.resolveMedia(rawKey);
        const mediaRoot = path.resolve(mediaStore.getMediaDir());
        if (!res.exists || !path.resolve(res.path).startsWith(mediaRoot)) {
          return new Response('Not Found', { status: 404 });
        }
        return net.fetch(pathToFileURL(res.path).href, { headers: request.headers });
      }
      if (u.hostname === 'work') {
        const safePath = ffmpegMod.resolveSafe(rawKey);
        const workRoot = path.resolve(ffmpegMod.workDir);
        if (!fs.existsSync(safePath) || !path.resolve(safePath).startsWith(workRoot)) {
          return new Response('Not Found', { status: 404 });
        }
        return net.fetch(pathToFileURL(safePath).href, { headers: request.headers });
      }
      return new Response('Forbidden', { status: 403 });
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
  });
  registerCoreIpc(store, secrets, mediaStore, license, logger, container.resolve<MuseLaneModule>('museModule'));
  ipcMain.handle('media:pickSample', async (event, projectId: string) => {
    if (typeof projectId !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(projectId)) {
      return { ok: false, error: 'Mã dự án không hợp lệ.' };
    }
    const parent = BrowserWindow.fromWebContents(event.sender);
    if (!parent) return { ok: false, error: 'Không mở được hộp chọn video.' };
    try {
      const picked = await dialog.showOpenDialog(parent, {
        title: 'Chọn video mẫu',
        properties: ['openFile'],
        filters: [{ name: 'Video mẫu', extensions: ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'] }]
      });
      if (picked.canceled || !picked.filePaths[0]) return { ok: false, canceled: true };
      const source = picked.filePaths[0];
      const name = path.basename(source);
      const stat = await fs.promises.stat(source);
      if (!stat.isFile() || !/\.(mp4|webm|mov|m4v|mkv|avi)$/i.test(name) || stat.size === 0 || stat.size > 40 * 1024 * 1024) {
        return { ok: false, error: 'Chọn video hợp lệ, dung lượng tối đa 40 MB.' };
      }
      const saved = mediaStore.saveMedia(projectId, 'sample', name, await fs.promises.readFile(source));
      return saved.ok ? { ok: true, name, mediaId: saved.mediaId } : { ok: false, error: 'Không lưu được video mẫu.' };
    } catch {
      return { ok: false, error: 'Không đọc được video mẫu. Hãy chọn lại tệp.' };
    }
  });
  const resolveProjectSample = (projectId: string, mediaId: string) => {
    if (typeof projectId !== 'string' || !projectId || typeof mediaId !== 'string') {
      return { ok: false, error: 'Thiếu mã dự án hoặc tệp video mẫu.' };
    }
    const [folder, name, extra] = mediaId.split('/');
    if (extra !== undefined || folder !== projectId.replace(/[^a-zA-Z0-9_-]/g, '_') ||
      !/^sample-[A-Za-z0-9_.-]+\.(mp4|webm|mov|m4v|mkv|avi)$/i.test(name || '')) {
      return { ok: false, error: 'Tệp video mẫu không hợp lệ hoặc thuộc dự án khác.' };
    }
    const media = mediaStore.resolveMedia(mediaId);
    return media.exists ? { ok: true as const, path: media.path }
      : { ok: false as const, error: 'Tệp video mẫu đã mất. Hãy nạp lại video.' };
  };
  ipcMain.handle('media:inspectSample', (_e, projectId: string, mediaId: string) => {
    const source = resolveProjectSample(projectId, mediaId);
    return source.path ? ffmpegMod.inspectSampleVideo(source.path) : source;
  });
  ipcMain.handle('media:transcribeSample', async (_e, projectId: string, mediaId: string, language?: string) => {
    const source = resolveProjectSample(projectId, mediaId);
    if (!source.path) return source;
    if (language && language !== 'vi' && language !== 'en') return { ok: false, error: 'Ngôn ngữ nhận dạng không hợp lệ.' };
    const probe = await ffmpegMod.probeDuration(source.path, true);
    if (!probe.ok || !probe.hasVideo || !probe.hasAudio) {
      return { ok: false, error: 'Video mẫu không có luồng âm thanh đọc được.' };
    }
    const scannedSec = Math.min(probe.durationSec || 120, 120);
    const workName = 'clone-audio-' + randomUUID() + '.wav';
    try {
      const extracted = await ffmpegMod.run([
        '-nostdin', '-protocol_whitelist', 'file', '-i', source.path, '-t', String(scannedSec),
        '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '@work/' + workName
      ]);
      if (!extracted.ok) return { ok: false, error: 'Không tách được âm thanh video mẫu.' };
      const localOnly = !Boolean(store.get('whisper.allowDownload'));
      const transcript = await recognizeLocalSpeech(ffmpegMod.resolveSafe(workName), { model: 'small', language, localOnly });
      return { ok: true, transcript: { ...transcript, scannedSec } };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Không nhận dạng được lời thoại.';
      return {
        ok: false,
        error: msg.includes('Chưa có mô hình Whisper nhỏ')
          ? 'Chưa có mô hình Whisper "small" trong bộ nhớ đệm của máy. Hãy kiểm tra môi trường Python/faster-whisper ở tab AutoVideo hoặc tải mô hình trước.'
          : msg
      };
    } finally {
      ffmpegMod.remove(workName);
    }
  });
  registry.registerAllIpc(ipcMain, container);

  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', async () => {
  await registry.disposeAll();
  if (process.platform !== 'darwin') app.quit();
});
