import type { IpcMain } from 'electron';
import type { Container } from './Container';

export interface AppModule {
  id: string;
  version: string;
  init?(container: Container): void | Promise<void>;
  registerIpc?(ipcMain: IpcMain, container: Container): void;
  dispose?(): void | Promise<void>;
}

export class ModuleRegistry {
  private modules: AppModule[] = [];

  use(mod: AppModule): this {
    if (this.modules.some((m) => m.id === mod.id)) {
      throw new Error(`Duplicate module id: ${mod.id}`);
    }
    this.modules.push(mod);
    return this;
  }

  async initAll(container: Container): Promise<void> {
    for (const mod of this.modules) {
      await mod.init?.(container);
    }
  }

  registerAllIpc(ipcMain: IpcMain, container: Container): void {
    for (const mod of this.modules) {
      mod.registerIpc?.(ipcMain, container);
    }
  }

  async disposeAll(): Promise<void> {
    for (const mod of [...this.modules].reverse()) {
      await mod.dispose?.();
    }
  }

  list(): Array<{ id: string; version: string }> {
    return this.modules.map((m) => ({ id: m.id, version: m.version }));
  }
}
