import { app, shell, type IpcMain } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import { UPDATE_RELEASES_URL, checkForUpdate } from '../../../shared/appUpdate';

// Tự kiểm tra cập nhật — mức tối thiểu khả thi (xem src/shared/appUpdate.ts):
// chỉ hỏi GitHub Releases rồi báo + dẫn link tải. Không tự tải, không tự
// cài, không tự khởi động lại app — vì bộ cài NSIS hiện tại chưa có kênh
// tự cập nhật (chưa nối electron-updater). Người dùng tự quyết có lên
// bản mới hay không.
export class AppUpdateModule implements AppModule {
  id = 'appUpdateModule';
  version = '1.0.0';

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('update:check', () => checkForUpdate(fetch, app.getVersion()));
    ipcMain.handle('update:openDownload', (_e, url: string) => {
      if (typeof url !== 'string' || !url.startsWith(`${UPDATE_RELEASES_URL}/`)) {
        return { ok: false, error: 'Link tải không hợp lệ.' };
      }
      void shell.openExternal(url);
      return { ok: true };
    });
  }
}
