// Kho link local — bản dự phòng trong app data (link-archive.json).
// Mọi link dán/đọc xong đều ghi local trước, kể cả khi Google Drive chưa
// nối — link không bao giờ mất vì chưa nối. Chỉ dùng fs/path, không import
// electron, để test được bằng node.
import fs from 'fs';
import path from 'path';
import { normalizeLinkKey, type LinkArchiveEntry } from '../../../shared/linkArchive';

export class LinkArchiveStore {
  constructor(private filePath: string) {}

  load(): LinkArchiveEntry[] {
    try {
      if (!fs.existsSync(this.filePath)) return [];
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return Array.isArray(raw) ? (raw as LinkArchiveEntry[]) : [];
    } catch {
      return [];
    }
  }

  save(entries: LinkArchiveEntry[]): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(entries, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  /** Ghi 1 link; trùng link gốc (theo khóa chuẩn hóa) thì cập nhật dữ liệu mới, không ghi trùng dòng. */
  record(entry: LinkArchiveEntry): LinkArchiveEntry {
    const entries = this.load();
    const key = normalizeLinkKey(entry.sourceUrl);
    const idx = entries.findIndex((e) => normalizeLinkKey(e.sourceUrl) === key);
    if (idx >= 0) {
      const prev = entries[idx];
      const merged: LinkArchiveEntry = {
        ...prev,
        ...entry,
        // Giữ nguyên ngày dán đầu tiên + trạng thái + trạng thái đồng bộ cũ.
        pastedAt: prev.pastedAt,
        status: prev.status,
        synced: prev.synced,
        sheetRow: prev.sheetRow ?? entry.sheetRow
      };
      entries[idx] = merged;
      this.save(entries);
      return merged;
    }
    entries.push(entry);
    this.save(entries);
    return entry;
  }

  markDone(sourceUrl: string, projectId?: string): LinkArchiveEntry | null {
    const entries = this.load();
    const key = normalizeLinkKey(sourceUrl);
    const hit = entries.find(
      (e) => normalizeLinkKey(e.sourceUrl) === key && (!projectId || !e.projectId || e.projectId === projectId)
    );
    if (!hit) return null;
    hit.status = 'đã làm video';
    this.save(entries);
    return hit;
  }

  markSynced(sourceUrl: string, sheetRow: number): LinkArchiveEntry | null {
    const entries = this.load();
    const key = normalizeLinkKey(sourceUrl);
    const hit = entries.find((e) => normalizeLinkKey(e.sourceUrl) === key);
    if (!hit) return null;
    hit.synced = true;
    hit.sheetRow = sheetRow;
    this.save(entries);
    return hit;
  }

  pending(): LinkArchiveEntry[] {
    return this.load().filter((e) => !e.synced);
  }
}
