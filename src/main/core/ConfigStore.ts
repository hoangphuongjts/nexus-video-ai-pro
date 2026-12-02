import fs from 'fs';
import path from 'path';

const CURRENT_SCHEMA_VERSION = 2;

export class ConfigStore {
  private filePath: string;
  private data: Record<string, any>;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'config.json');
    this.data = this._load();
    this._migrate();
  }

  private _load(): Record<string, any> {
    const bakPath = `${this.filePath}.bak`;
    try {
      if (fs.existsSync(this.filePath)) {
        return JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      }
    } catch {
      // Corrupted primary config.json: attempt recovery from backup
      try {
        if (fs.existsSync(bakPath)) {
          const recovered = JSON.parse(fs.readFileSync(bakPath, 'utf8'));
          fs.copyFileSync(bakPath, this.filePath);
          return recovered;
        }
      } catch {
        // Backup also corrupted
      }
    }
    return { schemaVersion: CURRENT_SCHEMA_VERSION };
  }

  private _migrate(): void {
    const ver = Number(this.data.schemaVersion || 1);
    if (ver < 2) {
      if (!this.data.perf) {
        this.data.perf = { maxLanes: 2, videoResolution: '1080x1920', fps: 30 };
      }
      this.data.schemaVersion = 2;
      this._save();
    }
  }

  private _save(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    if (fs.existsSync(this.filePath)) {
      try {
        fs.copyFileSync(this.filePath, `${this.filePath}.bak`);
      } catch {
        // Best-effort backup
      }
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  get<T = any>(key: string): T | undefined {
    return this.data[key] as T | undefined;
  }

  readSavedProject(projectId: string): unknown {
    const snapshot = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
    const projects = snapshot?.['projects:list'];
    return Array.isArray(projects) ? projects.find((project) => project?.id === projectId) : undefined;
  }

  set(key: string, value: any): boolean {
    const prev = this.data[key];
    const hadKey = Object.prototype.hasOwnProperty.call(this.data, key);
    this.data[key] = value;
    try {
      this._save();
      return true;
    } catch {
      if (hadKey) this.data[key] = prev;
      else delete this.data[key];
      return false;
    }
  }

  remove(key: string): boolean {
    const prev = this.data[key];
    const hadKey = Object.prototype.hasOwnProperty.call(this.data, key);
    delete this.data[key];
    try {
      this._save();
      return true;
    } catch {
      if (hadKey) this.data[key] = prev;
      return false;
    }
  }
}
