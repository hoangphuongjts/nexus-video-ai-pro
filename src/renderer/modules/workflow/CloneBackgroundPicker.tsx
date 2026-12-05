import { useState } from 'react';
import { useApp, type CloneBackground } from '../../core/AppContext';

const backgroundLimit = 10;
const maxImageBytes = 3 * 1024 * 1024;

export default function CloneBackgroundPicker() {
  const { activeProject, updateProjectById, addLog } = useApp();
  const [description, setDescription] = useState('');
  const [uploading, setUploading] = useState(false);
  const backgrounds = activeProject.cloneBackgrounds ?? [];
  const atLimit = backgrounds.length >= backgroundLimit;
  const projectId = activeProject.id;

  const addBackgrounds = (entries: CloneBackground[]) => {
    updateProjectById(projectId, (project) => ({
      ...project,
      cloneBackgrounds: [...(project.cloneBackgrounds ?? []), ...entries].slice(0, backgroundLimit)
    }));
  };

  const addImages = async (files: File[]) => {
    const valid = files.filter((file) => file.type.startsWith('image/') && file.size > 0 && file.size <= maxImageBytes);
    if (valid.length !== files.length) addLog('Ảnh bối cảnh phải là tệp ảnh hợp lệ, tối đa 3 MB mỗi ảnh.', 'warning');
    if (!valid.length) return;
    const api = (window as any).api;
    setUploading(true);
    try {
      const entries: CloneBackground[] = [];
      for (const file of valid.slice(0, backgroundLimit - backgrounds.length)) {
        try {
          const data = new Uint8Array(await file.arrayBuffer());
          const saved = await api.media.save(projectId, 'background', file.name, data);
          if (!saved?.ok || !saved.mediaId) throw new Error(saved?.error);
          entries.push({ id: crypto.randomUUID(), description: file.name, mediaId: saved.mediaId });
        } catch {
          addLog('Không lưu được ảnh bối cảnh: ' + file.name, 'error');
        }
      }
      if (entries.length) addBackgrounds(entries);
    } finally {
      setUploading(false);
    }
  };

  return <fieldset className="card">
    <legend>Bối cảnh của lô ({backgrounds.length}/{backgroundLimit})</legend>
    <label className="label" htmlFor="clone-background-description">Bối cảnh bằng chữ</label>
    <div className="row">
      <input id="clone-background-description" className="input" value={description} maxLength={500}
        onChange={(event) => setDescription(event.target.value)} />
      <button type="button" className="btn" disabled={atLimit || uploading || !description.trim()} onClick={() => {
        addBackgrounds([{ id: crypto.randomUUID(), description: description.trim() }]);
        setDescription('');
      }}>Thêm</button>
    </div>
    <label className="label" htmlFor="clone-background-images">Thêm ảnh bối cảnh</label>
    <input id="clone-background-images" type="file" accept="image/*" multiple disabled={atLimit || uploading}
      onChange={(event) => {
        const files = Array.from(event.target.files ?? []);
        event.target.value = '';
        if (files.length) void addImages(files);
      }} />
    {uploading && <p role="status">Đang lưu ảnh bối cảnh…</p>}
    {backgrounds.length === 0 && <p>Dùng bối cảnh chung của dự án cho mỗi sản phẩm.</p>}
    {backgrounds.length > 0 && <ul>
      {backgrounds.map((item) => <li className="row" key={item.id}>
        <span>{item.description}</span>
        <button type="button" className="btn" aria-label={'Gỡ bối cảnh ' + item.description}
          onClick={() => updateProjectById(projectId, (project) => ({
            ...project, cloneBackgrounds: (project.cloneBackgrounds ?? []).filter(({ id }) => id !== item.id)
          }))}>Gỡ</button>
      </li>)}
    </ul>}
  </fieldset>;
}
