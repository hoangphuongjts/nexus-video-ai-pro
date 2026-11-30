import React, { useEffect, useRef, useState } from 'react';
import { useApp, type ProjectData } from '../../core/AppContext';
import { validateCreateScenesPayload } from '../../../shared/projectState';
import { queueMuseScenes } from '../workflow/museSceneJobs';
import Step4MergeExportTab from '../workflow/Step4MergeExportTab';
import MuseJobActions from '../workflow/MuseJobActions';
import { useAgentCall } from './useAgentCall';

type Message = { role: 'user' | 'assistant'; text: string };
type Production = {
  id: string;
  brief: string;
  proposal?: unknown;
  baseline?: string;
  error?: string;
  sceneIds?: string[];
  output?: string;
};

export default function AgentWorkspace() {
  const { activeProject: project, characters, setActiveTab, updateProjectById, pendingAiAction, setPendingAiAction, confirmAiAction } = useApp();
  const api = (window as any).api;
  const [input, setInput] = useState('');
  const [model, setModel] = useState('gpt-4.1-mini');
  const [key, setKey] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [room, setRoom] = useState(true);
  const [merge, setMerge] = useState(false);
  const [includeProject, setIncludeProject] = useState(false);
  const live = useRef(true);
  const busyRef = useRef(false);
  useEffect(() => {
    live.current = true;
    api.store.get('agent:model').then((value: unknown) => {
      if (typeof value === 'string' && live.current) setModel(value);
    }).catch(() => {});
    return () => { live.current = false; };
  }, [api]);

  const messages: Message[] = project.agentMessages || [];
  const work: Production | undefined = project.agentWork;
  const scenes = (work?.sceneIds || []).map((id) => project.scenes.find((scene) => scene.id === id)).filter((scene) => scene !== undefined);
  const imageReady = scenes.length > 0 && scenes.every((scene) => scene.imageApproved && (scene.imageUrl || scene.imageMediaId));
  const clipsReady = scenes.length > 0 && scenes.every((scene) => scene.videoWorkName);
  const activeJobs = project.quickJobs.filter((job) => !job.sceneId || scenes.some((scene) => scene.id === job.sceneId))
    .filter((job) => ['queued', 'running', 'failed', 'interrupted'].includes(job.status));
  const phase = work?.output ? 5 : clipsReady ? 4 : imageReady ? 3 : scenes.length ? 2 : work?.proposal ? 1 : 0;

  function patchWork(id: string, apply: (job: Production) => Production) {
    updateProjectById(project.id, (current) => current.agentWork?.id === id
      ? { ...current, agentWork: apply(current.agentWork) } : current);
  }

  function append(message: Message) {
    updateProjectById(project.id, (current) => ({
      ...current, agentMessages: [...(current.agentMessages || []), message].slice(-100)
    }));
  }

  async function send(text: string, production = false) {
    const brief = text.trim();
    if (!brief || busyRef.current) return '';
    busyRef.current = true;
    setBusy(true);
    setNotice('');
    setInput('');
    const request: Message = { role: 'user', text: brief };
    append(request);
    const id = crypto.randomUUID();
    if (production) updateProjectById(project.id, (current) => ({
      ...current, agentWork: { id, brief, baseline: JSON.stringify(current.scenes) }
    }));
    const cfg = project.scriptCfg;
    const cast = characters.filter((character) => (project.castCharacterIds || []).includes(character.id))
      .map(({ id: characterId, name, appearance }) => ({ id: characterId, name, appearance }));
    const context = production
      ? JSON.stringify({
          product: project.product.title, description: project.product.description, idea: cfg.generalIdea,
          sceneCount: cfg.sceneCount, aspectRatio: cfg.aspectRatio, language: cfg.language, dialogue: cfg.hasDialogue,
          hook: cfg.hookType, style: cfg.visualStyle, cast
        })
      : includeProject ? JSON.stringify({
          name: project.name, product: project.product.title, scenes: project.scenes.map((scene) => ({
            index: scene.index, visualPrompt: scene.visualPrompt, dialogue: scene.dialogue,
            approved: scene.imageApproved, hasClip: !!scene.videoWorkName
          }))
        }) : '';
    try {
      const result = await api.agentChat({
        model, role: production ? 'script' : 'coordinator',
        messages: [...messages.slice(-14), { ...request, text: brief + (context ? '\nDữ liệu dự án: ' + context : '') }]
      });
      if (!result.ok) throw new Error(result.error);
      if (production) {
        const proposal = JSON.parse(result.text);
        const checked = validateCreateScenesPayload(proposal, {
          expectedAspectRatio: cfg.aspectRatio, hasDialogue: cfg.hasDialogue, validCharacterIds: cast.map((character) => character.id)
        });
        if (!checked.ok || checked.normalizedScenes?.length !== cfg.sceneCount) {
          throw new Error(checked.errors.join(' · ') || 'Số cảnh trả về khác cấu hình dự án.');
        }
        patchWork(id, (task) => ({ ...task, proposal }));
        append({ role: 'assistant', text: 'Kịch bản & Nội dung đã bàn giao ' + checked.normalizedScenes.length + ' cảnh. Mời anh duyệt tại bảng Tiến độ.' });
        return 'Đã có kịch bản. Mời anh duyệt tại bảng Tiến độ.';
      }
      append({ role: 'assistant', text: result.text });
      return result.text as string;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không nhận được phản hồi.';
      if (production) patchWork(id, (task) => ({ ...task, error: message }));
      if (live.current) setNotice(message);
      return '';
    } finally {
      busyRef.current = false;
      if (live.current) setBusy(false);
    }
  }

  const voice = useAgentCall(api, send, (state) => { if (live.current) setNotice(state); });

  async function queue(kind: 'image' | 'video') {
    try {
      const targets = scenes.filter((scene) => kind === 'image' ? !scene.imageUrl && !scene.imageMediaId : !scene.videoWorkName);
      const count = await queueMuseScenes(api, project, characters, targets, kind, updateProjectById);
      setNotice(count ? 'Đã xếp hàng ' + count + ' cảnh.' : 'Không còn cảnh đủ điều kiện để xếp hàng.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Không xếp được hàng.');
    }
  }

  const proposalScenes = (work?.proposal as { scenes?: Array<{ visualPrompt: string; dialogue: string }> } | undefined)?.scenes;
  return (
    <div className="agent-workspace">
      <aside className="agent-pane" aria-label="Tiến độ công việc">
        <div className="row agent-heading"><h2>Tiến độ</h2><button className="btn" onClick={() => setActiveTab('step1')}>Về Studio</button></div>
        <p>{project.name} · {phase}/5 bước</p>
        {work ? <>
          <p><strong>{work.brief}</strong></p>
          {work.error && <p role="alert">{work.error}</p>}
          <ol className="agent-steps">
            {['Kịch bản', 'Duyệt kịch bản', 'Duyệt ảnh', 'Nhận clip', 'Xuất MP4'].map((label, index) => (
              <li key={label}><span>{label}</span><strong>{phase > index ? 'Đã xong' : phase === index ? 'Đang chờ' : 'Chưa bắt đầu'}</strong></li>
            ))}
          </ol>
          {proposalScenes && !work.sceneIds && <>
            <details><summary>Xem kịch bản đề xuất</summary>{proposalScenes.map((scene, index) => <p key={index}>{index + 1}. {scene.visualPrompt}<br />{scene.dialogue}</p>)}</details>
            <button className="btn btn-ruby" onClick={() => {
              if (work.baseline !== undefined && work.baseline !== JSON.stringify(project.scenes)) {
                setNotice('Danh sách cảnh đã thay đổi sau khi giao việc. Hãy dùng cảnh hiện tại hoặc lập lại kịch bản.');
                return;
              }
              setPendingAiAction({ ...(work.proposal as object), targetProjectId: project.id, lockedProjectId: project.id, agentWorkId: work.id });
            }}>Duyệt kịch bản</button>
            {pendingAiAction?.agentWorkId === work.id && <div className="card agent-job">
              <p>Áp dụng kịch bản cho {project.name}. {project.scenes.length > 0 ? 'Thao tác sẽ thay các cảnh hiện có.' : ''}</p>
              <button className="btn btn-ruby" onClick={confirmAiAction}>Xác nhận áp dụng</button>
              <button className="btn" onClick={() => setPendingAiAction(null)}>Hủy duyệt</button>
            </div>}
            <button className="btn" disabled={!project.scenes.length} onClick={() =>
              patchWork(work.id, (job) => ({ ...job, sceneIds: project.scenes.map((scene) => scene.id) }))
            }>Dùng các cảnh hiện tại</button>
          </>}
          {!work.proposal && !work.sceneIds && <button className="btn" disabled={!project.scenes.length}
            onClick={() => patchWork(work.id, (job) => ({ ...job, sceneIds: project.scenes.map((scene) => scene.id) }))}>Dùng các cảnh hiện tại</button>}
          {scenes.length > 0 && <div className="row">
            <button className="btn" onClick={() => queue('image')}>Xếp hàng tạo ảnh</button>
            <button className="btn" disabled={!imageReady} onClick={() => queue('video')}>Xếp hàng tạo clip</button>
            <button className="btn" onClick={() => setActiveTab('step1')}>Mở cảnh để duyệt ảnh</button>
          </div>}
          {activeJobs.map((job) => <div className="card agent-job" key={job.id}>
            <strong>{job.title}</strong><div>{job.stepText}</div>
            <MuseJobActions job={job} imageMediaId={job.kind === 'video' ? scenes.find((scene) => scene.id === job.sceneId)?.imageMediaId : undefined} />
          </div>)}
          {clipsReady && <button className="btn" onClick={() => setMerge((value) => !value)}>{merge ? 'Đóng khung ghép' : 'Mở khung Ghép phim'}</button>}
          {merge && clipsReady && <Step4MergeExportTab sceneIds={work.sceneIds} onExport={(path) => patchWork(work.id, (job) => ({ ...job, output: path }))} />}
          {work.output && <button className="btn btn-ruby" onClick={() => api.openPath(work.output)}>Mở MP4</button>}
        </> : <p>Giao một việc trong Chat để theo dõi các bước dựng video.</p>}
      </aside>
      {room && <section className="agent-pane agent-room" aria-label="Phòng làm việc">
        <div className="row agent-heading"><h2>Phòng làm việc</h2><button className="btn" onClick={() => setRoom(false)}>Thu gọn</button></div>
        <article><strong>Điều phối</strong><p>{work ? 'Đang theo dõi bước ' + Math.min(phase + 1, 5) : 'Chờ giao việc'}</p></article>
        <span aria-hidden="true">↓</span>
        <article><strong>Kịch bản & Nội dung</strong><p>{busy && work && !work.proposal ? 'Đang lập kịch bản' : work?.proposal ? 'Đã bàn giao kịch bản' : 'Chờ yêu cầu'}</p></article>
        <span aria-hidden="true">↓</span>
        <article><strong>Sản xuất & Hậu kỳ</strong><p>{work?.output ? 'Đã bàn giao MP4' : activeJobs.length ? activeJobs[0].stepText : imageReady ? 'Sẵn sàng tạo clip' : 'Chờ kịch bản hoặc ảnh duyệt'}</p></article>
      </section>}
      <section className="agent-pane agent-chat" aria-label="Chat Agent">
        <div className="row agent-heading"><h2>Chat Điều phối</h2>{!room && <button className="btn" onClick={() => setRoom(true)}>Mở phòng làm việc</button>}</div>
        <details><summary>Kết nối OpenAI</summary>
          <label>Mô hình <input className="input" aria-label="Mô hình" value={model} onChange={(event) => setModel(event.target.value)} /></label>
          <input className="input" type="password" aria-label="Khóa OpenAI" placeholder="Khóa OpenAI" value={key} onChange={(event) => setKey(event.target.value)} />
          <button className="btn" onClick={async () => {
            const result = key.trim() ? await api.secret.set('ai.openai.apiKey', key.trim()) : { ok: true };
            if (!result.ok) return setNotice(result.error || 'Không lưu được khóa.');
            await api.store.set('agent:model', model.trim());
            setKey('');
            setNotice('Đã lưu cấu hình.');
          }}>Lưu cấu hình</button>
        </details>
        <div className="agent-messages" aria-live="polite">{messages.map((message, index) => (
          <div className={message.role === 'user' ? 'agent-message agent-user' : 'agent-message'} key={index}>
            <strong>{message.role === 'user' ? 'Anh' : 'Điều phối'}</strong><p>{message.text}</p>
          </div>
        ))}</div>
        <div className="agent-composer">
          <label><input type="checkbox" checked={includeProject} onChange={(event) => setIncludeProject(event.target.checked)} /> Gửi kèm nội dung dự án</label>
          <textarea className="textarea" aria-label="Nhập yêu cầu" placeholder="Nhập yêu cầu hoặc giao việc…" value={input} onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                if (!voice.active) void send(input);
              }
            }} />
          <div className="row">
            <button className="btn" disabled={busy || !input.trim() || voice.active} onClick={() => send(input)}>Gửi</button>
            <button className="btn btn-ruby" disabled={busy || !input.trim() || voice.active} onClick={() => send(input, true)}>Giao việc dựng video</button>
            {voice.active
              ? <><button className="btn" onClick={voice.toggleMute}>{voice.muted ? 'Bật mic' : 'Tắt mic'}</button><button className="btn btn-danger" onClick={voice.stop}>Kết thúc gọi</button></>
              : <button className="btn" disabled={busy} onClick={voice.start}>Bắt đầu gọi</button>}
          </div>
          {(notice || busy) && <p role="status">{notice || 'Đang xử lý…'}</p>}
        </div>
      </section>
    </div>
  );
}
