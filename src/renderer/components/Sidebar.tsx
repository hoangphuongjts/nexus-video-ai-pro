import React from 'react';
import { Cpu, Lock } from 'lucide-react';
import { UI_MODULES } from '../core/ModuleRegistry';
import { useApp } from '../core/AppContext';

export default function Sidebar() {
  const { activeTab, setActiveTab, canAccessTab, scenes, sysInfo } = useApp();

  const stepModules = UI_MODULES.filter((m) => m.group === 'workflow');
  const toolModules = UI_MODULES.filter((m) => m.group === 'tools');

  const doneScenes = scenes.filter((s) => s.status === 'video_done').length;

  const renderBtn = (mod: (typeof UI_MODULES)[number]) => {
    const Icon = mod.icon;
    const gate = canAccessTab(mod.id);
    return (
      <button
        key={mod.id}
        className={`nav-btn ${activeTab === mod.id ? 'active' : ''}`}
        disabled={!gate.allowed}
        title={!gate.allowed ? gate.reason : mod.label}
        style={!gate.allowed ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
        onClick={() => gate.allowed && setActiveTab(mod.id)}
      >
        <Icon size={16} />
        <span style={{ flex: 1 }}>{mod.label}</span>
        {!gate.allowed && <Lock size={13} />}
        {mod.id === 'step3' && scenes.length > 0 && (
          <span className="badge badge-indigo">{doneScenes}/{scenes.length}</span>
        )}
      </button>
    );
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-title">NEXUS VIDEO AI PRO</div>
        <div className="brand-sub">v1.0 • Quy trình Studio 4 Bước</div>
      </div>

      <div style={{ fontSize: 11, color: 'var(--muted)', padding: '2px 8px', textTransform: 'uppercase' }}>
        Tiến độ sản xuất
      </div>
      {stepModules.map(renderBtn)}

      <div style={{ fontSize: 11, color: 'var(--muted)', padding: '8px 8px 2px', textTransform: 'uppercase' }}>
        Công cụ mở rộng
      </div>
      {toolModules.map(renderBtn)}

      <div className="sidebar-footer">
        <div className="row" style={{ gap: 6, marginBottom: 4 }}>
          <Cpu size={14} />
          <strong>Hệ thống</strong>
        </div>
        {sysInfo ? (
          <>
            <div>CPU: {sysInfo.cpus} luồng • RAM: {sysInfo.totalMemGB} GB</div>
            <div>Phiên bản: v{sysInfo.appVersion}</div>
          </>
        ) : (
          <div>Đang tải thông số...</div>
        )}
      </div>
    </aside>
  );
}
