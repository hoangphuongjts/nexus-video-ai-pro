import React, { useEffect, useState } from 'react';
import { Bot, Plus, Trash2, Upload, Send, Eye, EyeOff, Play, CheckSquare } from 'lucide-react';
import { useApp } from '../../core/AppContext';

export default function AiHubTab() {
  const { activeProject, product, pendingAiAction, setPendingAiAction, confirmAiAction, addLog } = useApp();
  const api = (window as any).api;

  const [skills, setSkills] = useState<any[]>([]);
  const [provider, setProvider] = useState<'chatgpt' | 'gemini' | 'muse'>('chatgpt');
  const [taskPrompt, setTaskPrompt] = useState('');
  const [includeSkills, setIncludeSkills] = useState(true);
  const [manualActionJson, setManualActionJson] = useState('');

  useEffect(() => {
    api?.ai?.skillsList().then((list: any) => Array.isArray(list) && setSkills(list));
  }, []);

  const saveSkills = async (next: any[]) => {
    setSkills(next);
    await api.ai.skillsSave(next);
  };

  const handleAddSkill = () => {
    const next = [
      {
        id: `skill-${Date.now()}`,
        name: `Skill mới ${skills.length + 1}`,
        description: 'Mô tả ngắn về nhiệm vụ của skill',
        content: 'Hướng dẫn chi tiết cho ChatGPT / Gemini / Muse...',
        enabled: true
      },
      ...skills
    ];
    saveSkills(next);
  };

  const handleImportMd = async () => {
    const res = await api.ai.skillsImportMd();
    if (res?.ok && res.skills) {
      setSkills(res.skills);
      addLog(`Đã nhập Skill từ file: ${res.skill.name}`);
    }
  };

  const handleSendTask = async () => {
    const contextPrefix = product.title
      ? `Sản phẩm hiện tại: "${product.title}" (${product.price || ''}). ${product.description || ''}\n`
      : '';
    const fullTask = `${contextPrefix}${taskPrompt}`.trim();
    if (!fullTask) return addLog('Hãy nhập nhiệm vụ muốn giao cho AI.', 'warning');

    await api.ai.sendTask({
      provider,
      prompt: fullTask,
      includeSkills,
      projectId: activeProject.id,
      jobId: `ai-${Date.now()}`
    });
    addLog(`[AI Hub] Đã gửi nhiệm vụ (${includeSkills ? 'kèm Skill đang bật' : 'không kèm Skill'}) tới ${provider.toUpperCase()} cho dự án ${activeProject.name}.`);
  };

  const executeActionPayload = (rawObj: any) => {
    try {
      const data = typeof rawObj === 'string' ? JSON.parse(rawObj) : rawObj;
      if (!data?.action) return addLog('JSON không có trường "action".', 'warning');
      setPendingAiAction({ ...data, lockedProjectId: activeProject.id, marketingTaskId: undefined, agentWorkId: undefined, provider: 'manual' });
      addLog(`[AI Control] Đã tạo bản xem trước cho lệnh "${data.action}". Vui lòng xác nhận để áp dụng.`);
    } catch (err: any) {
      addLog(`Lỗi parse JSON điều khiển app: ${err.message}`, 'error');
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Hub & Skills (ChatGPT • Gemini • Muse)</h1>
          <div className="page-sub">Đăng nhập tài khoản AI trực tiếp trong app, nạp Skill (.md) & cho phép AI điều khiển ngược lại app</div>
        </div>
      </div>

      {pendingAiAction && (
        <div className="card" style={{ borderColor: '#eab308', background: 'rgba(234, 179, 8, 0.08)' }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <strong style={{ color: '#eab308' }}>
              Xem trước thay đổi từ AI ({pendingAiAction.action}) — Dự án: {pendingAiAction.projectId || activeProject.id}
            </strong>
            <div className="row">
              <button className="btn btn-yellow" onClick={() => confirmAiAction()}>Xác nhận áp dụng</button>
              <button className="btn" onClick={() => setPendingAiAction(null)}>Hủy bỏ</button>
            </div>
          </div>
          <pre style={{ fontSize: 11.5, whiteSpace: 'pre-wrap', margin: 0, maxHeight: 160, overflow: 'auto' }}>
            {JSON.stringify(pendingAiAction, null, 2)}
          </pre>
        </div>
      )}

      {/* 3 AI Workspaces */}
      <div className="card">
        <div className="card-title"><Bot size={16} /> Kết nối & Đăng nhập tài khoản AI</div>
        <div className="grid-3">
          {([
            { id: 'chatgpt', name: 'ChatGPT', url: 'chatgpt.com' },
            { id: 'gemini', name: 'Gemini', url: 'gemini.google.com' },
            { id: 'muse', name: 'Muse AI', url: 'muse.ai' }
          ] as const).map((ai) => (
            <div key={ai.id} style={{ border: `1px solid ${provider === ai.id ? '#eab308' : 'var(--border)'}`, borderRadius: 10, padding: 12, background: 'var(--bg)' }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <strong>{ai.name}</strong>
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{ai.url}</span>
              </div>
              <div className="row">
                <button className="btn btn-yellow" onClick={() => { setProvider(ai.id); api.ai.open(ai.id); }}>
                  <Eye size={13} /> Mở / Đăng nhập
                </button>
                <button className="btn" onClick={() => api.ai.hide(ai.id)}><EyeOff size={13} /> Ẩn</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Giao nhiệm vụ kèm Skill */}
      <div className="card">
        <div className="card-title"><Send size={16} /> Giao tiếp & Giao nhiệm vụ cho {provider.toUpperCase()}</div>
        <textarea
          className="textarea"
          style={{ marginBottom: 10 }}
          placeholder="Nhập yêu cầu giao cho AI (VD: Dựa vào Skill đang bật, hãy viết 6 cảnh review sản phẩm và trả về JSON create_scenes để nạp vào app)..."
          value={taskPrompt}
          onChange={(e) => setTaskPrompt(e.target.value)}
        />
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <label className="row" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={includeSkills} onChange={(e) => setIncludeSkills(e.target.checked)} />
            <span>Tự động kẹp nội dung các Skill đang bật ({skills.filter((s) => s.enabled).length})</span>
          </label>
          <button className="btn btn-yellow" onClick={handleSendTask}>
            <Send size={14} /> Gửi sang {provider.toUpperCase()}
          </button>
        </div>
      </div>

      {/* Kho Skill (.md) */}
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
          <div className="card-title" style={{ margin: 0 }}><CheckSquare size={16} /> Thư viện Skill trong cấu hình ({skills.length})</div>
          <div className="row">
            <button className="btn" onClick={handleImportMd}><Upload size={14} /> Nhập file .md</button>
            <button className="btn btn-success" onClick={handleAddSkill}><Plus size={14} /> Thêm Skill</button>
          </div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
          ℹ Trạng thái bật/tắt Skill áp dụng <strong>toàn cục cho mọi dự án</strong>. Khi bấm "Gửi sang AI", app sẽ điền sẵn nội dung vào ô nhập trên cửa sổ AI để bạn kiểm tra và bấm gửi.
        </div>

        {skills.map((sk) => (
          <div key={sk.id} style={{ border: `1px solid ${sk.enabled ? 'var(--success)' : 'var(--border)'}`, borderRadius: 8, padding: 10, marginBottom: 8, background: 'var(--bg)' }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
              <div className="row" style={{ flex: 1 }}>
                <input
                  type="checkbox"
                  checked={sk.enabled}
                  onChange={(e) => saveSkills(skills.map((x) => x.id === sk.id ? { ...x, enabled: e.target.checked } : x))}
                />
                <input
                  className="input"
                  style={{ width: 260 }}
                  value={sk.name}
                  onChange={(e) => saveSkills(skills.map((x) => x.id === sk.id ? { ...x, name: e.target.value } : x))}
                />
              </div>
              <button className="btn btn-danger" onClick={() => saveSkills(skills.filter((x) => x.id !== sk.id))}><Trash2 size={13} /></button>
            </div>
            <textarea
              className="textarea"
              style={{ minHeight: 58 }}
              value={sk.content}
              onChange={(e) => saveSkills(skills.map((x) => x.id === sk.id ? { ...x, content: e.target.value } : x))}
            />
          </div>
        ))}
      </div>

      {/* Action Bridge (AI -> App) */}
      <div className="card">
        <div className="card-title"><Play size={16} /> Lệnh AI cho dự án hiện tại</div>
        <p className="muted">Nếu kết quả AI thiếu mã yêu cầu, hãy dán JSON vào dự án muốn áp dụng rồi xem trước.</p>
        <textarea
          className="textarea"
          style={{ marginBottom: 8, fontFamily: 'Consolas, monospace', fontSize: 12 }}
          placeholder='{"action":"create_scenes","aspectRatio":"9:16","scenes":[{"visualPrompt":"Cảnh 1...","dialogue":"Xin chào...","hasProduct":true}]}'
          value={manualActionJson}
          onChange={(e) => setManualActionJson(e.target.value)}
        />
        <button className="btn btn-primary" onClick={() => executeActionPayload(manualActionJson)}>
          <Play size={14} /> Thực thi lệnh vào App
        </button>
      </div>
    </div>
  );
}
