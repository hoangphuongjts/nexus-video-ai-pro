import React from 'react';
import {
  Zap,
  Sliders,
  Copy,
  Plus,
  X,
  HelpCircle,
  Bug,
  BarChart3,
  Film,
  Users,
  Sparkles,
  Send,
  Bot,
  BookOpen,
  ChevronDown,
  LayoutGrid,
  Cloud,
  Check
} from 'lucide-react';
import { AppProvider, useApp } from './core/AppContext';
import { ONBOARDING_STORE_KEY, shouldShowOnboarding } from '../shared/onboarding';
import OnboardingWizard from './components/OnboardingWizard';
import UpdateCheckModal from './components/UpdateCheckModal';
import DriveLinkModal from './components/DriveLinkModal';
import QuickModeTab from './modules/workflow/QuickModeTab';
import CloneIdeaTab from './modules/workflow/CloneIdeaTab';
import DetailStudioView from './modules/workflow/DetailStudioView';
import AutoVideoTab from './modules/autovideo/AutoVideoTab';
import AutoPublishTab from './modules/publisher/AutoPublishTab';
import AiHubTab from './modules/ai/AiHubTab';
import AgentWorkspace from './modules/ai/AgentWorkspace';
import ArchiveStatsTab from './modules/archive/ArchiveStatsTab';
import ProxySettingsTab from './modules/settings/ProxySettingsTab';
import LogsTab from './modules/logs/LogsTab';
import MuseAccountDrawer from './components/MuseAccountDrawer';

function TopBar({ onOpenWizard, onOpenUpdate, onOpenQuickHelp, onOpenDrive }: { onOpenWizard: () => void; onOpenUpdate: () => void; onOpenQuickHelp: () => void; onOpenDrive: () => void }) {
  const {
    projects,
    activeProjectId,
    setActiveProjectId,
    closeProject,
    setShowNewProjectModal,
    setShowMuseAccountDrawer,
    activeTab,
    setActiveTab,
    saveStatus,
    saveErrorMsg,
    sysInfo
  } = useApp();
  const [toolsOpen, setToolsOpen] = React.useState(false);
  const toolsRef = React.useRef<HTMLDivElement>(null);
  const toolsTrigger = React.useRef<HTMLButtonElement>(null);
  const toolItems = [
    { id: 'autovideo', label: 'AutoVideo', icon: Sparkles, run: () => setActiveTab('autovideo') },
    { id: 'publisher', label: 'Đăng bài', icon: Send, run: () => setActiveTab('publisher') },
    { id: 'aihub', label: 'AI & Skills', icon: Bot, run: () => setActiveTab('aihub') },
    { id: 'agent', label: 'AI Agent', icon: Users, run: () => setActiveTab('agent') },
    { id: 'drive', label: 'Kho link Google Drive', icon: Cloud, run: onOpenDrive },
    { id: 'update', label: 'Cập nhật', icon: Sparkles, run: onOpenUpdate },
    { id: 'guide', label: 'Hướng dẫn', icon: BookOpen, run: onOpenWizard }
  ];
  const currentTool = toolItems.find((item) => item.id === activeTab);

  React.useEffect(() => {
    if (!toolsOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !toolsRef.current?.contains(event.target)) setToolsOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [toolsOpen]);

  const [museSummary, setMuseSummary] = React.useState({ ready: 2, total: 2, running: 0, conc: '2' });

  React.useEffect(() => {
    const api = (window as any).api;
    const updateSum = (st: any) => {
      if (!st) return;
      const list = Array.isArray(st.accounts) ? st.accounts : [];
      const ready = list.filter((a: any) => a.enabled && (a.status === 'ready' || a.status === 'busy')).length;
      setMuseSummary({
        ready,
        total: list.length || 2,
        running: Number(st.activeRunningCount) || 0,
        conc: st.globalConcurrency === null ? '∞' : String(Number(st.globalConcurrency) || 2)
      });
    };
    api?.museAccounts?.getState?.().then(updateSum).catch(() => {});
    const unsub = api?.museAccounts?.onChanged?.(updateSum);
    return () => { unsub?.(); };
  }, []);

  return (
    <header className="topbar" style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 8 }}>
      <div className="row" style={{ gap: 6, flexWrap: 'nowrap', overflowX: 'auto', minWidth: 0, flex: 1 }}>
        {projects.map((p) => {
          const isActive = p.id === activeProjectId && activeTab === 'step1';
          const pendingCount = p.pendingAiProposals?.length || 0;
          const doneCount = p.scenes.filter((s) => s.status === 'video_done').length;
          return (
            <div key={p.id} className={`proj-tab ${isActive ? 'active' : ''}`} style={{ paddingRight: projects.length > 1 ? 6 : 12, flexShrink: 0, whiteSpace: 'nowrap' }}>
              <span
                onClick={() => {
                  setActiveProjectId(p.id);
                  setActiveTab('step1');
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
                title={`${p.product.title || p.name} (${p.scriptCfg.aspectRatio})`}
              >
                <span className={`dot ${doneCount > 0 ? 'green' : ''}`} />
                {p.mode === 'quick' && <Zap size={12} color="#facc15" />}
                {p.mode === 'clone' && <Copy size={12} color="#f472b6" />}
                <span>{p.product.title ? p.product.title.slice(0, 18) : p.name}</span>
                <span style={{ fontSize: 10, color: '#93c5fd' }}>{p.scriptCfg.aspectRatio}</span>
                {pendingCount > 0 && <span className="badge badge-amber" title="Đề xuất AI chờ duyệt">AI {pendingCount}</span>}
                {p.scenes.length > 0 && (
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>{doneCount}/{p.scenes.length}</span>
                )}
              </span>
              {projects.length > 1 && (
                <button
                  onClick={(e) => { e.stopPropagation(); closeProject(p.id); }}
                  style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', padding: '0 2px', fontSize: 13 }}
                  title="Đóng dự án"
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
        <button className="btn-new-proj" style={{ flexShrink: 0, whiteSpace: 'nowrap' }} onClick={() => setShowNewProjectModal(true)}>
          <Plus size={14} /> Mới
        </button>
      </div>

      <div className="row" style={{ gap: 5, flexWrap: 'nowrap', flexShrink: 0 }}>
        <span
          className={`badge ${saveStatus === 'error' ? 'badge-red' : saveStatus === 'saving' ? 'badge-amber' : 'badge-green'}`}
          style={{ fontSize: 10.5 }}
          title={saveErrorMsg || 'Trạng thái lưu dự án'}
        >
          {saveStatus === 'error' ? 'Lỗi lưu' : saveStatus === 'saving' ? 'Đang lưu...' : 'Đã lưu'}
        </span>
        <div
          className="topbar-tools"
          ref={toolsRef}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setToolsOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && toolsOpen) {
              event.stopPropagation();
              setToolsOpen(false);
              toolsTrigger.current?.focus();
            }
          }}
        >
          <button
            type="button"
            ref={toolsTrigger}
            className={`btn topbar-tools-trigger ${currentTool ? 'btn-yellow' : ''}`}
            aria-expanded={toolsOpen}
            aria-controls="topbar-tools-panel"
            onClick={() => setToolsOpen((open) => !open)}
          >
            <LayoutGrid size={14} />
            {currentTool?.label || 'Công cụ'}
            <ChevronDown size={13} aria-hidden="true" />
          </button>
          {toolsOpen && (
            <div id="topbar-tools-panel" className="topbar-tools-panel" role="group" aria-label="Công cụ">
              {toolItems.map(({ id, label, icon: Icon, run }) => (
                <button
                  key={id}
                  type="button"
                  className="topbar-tool-item"
                  aria-current={id === activeTab ? 'page' : undefined}
                  onClick={() => {
                    setToolsOpen(false);
                    toolsTrigger.current?.focus();
                    run();
                  }}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{label}</span>
                  {id === activeTab && <Check size={14} aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
        </div>
        <span style={{ fontSize: 11, color: 'var(--muted)', margin: '0 4px' }}>v{sysInfo?.appVersion || '1.0.0'}</span>
        <button className="btn" style={{ padding: '4px 7px' }} title="Trợ giúp nhanh & Quy trình" onClick={onOpenQuickHelp}>
          <HelpCircle size={14} />
        </button>
        <button className={`btn ${activeTab === 'logs' ? 'btn-yellow' : ''}`} style={{ padding: '4px 7px' }} title="Báo lỗi & Nhật ký" onClick={() => setActiveTab('logs')}>
          <Bug size={14} />
        </button>
        <button className={`btn ${activeTab === 'archive' ? 'btn-yellow' : ''}`} style={{ padding: '4px 7px' }} title="Thống kê" onClick={() => setActiveTab('archive')}>
          <BarChart3 size={14} />
        </button>
        <button className="btn" style={{ padding: '4px 7px' }} title="Video đã làm" onClick={() => setActiveTab('archive')}>
          <Film size={14} />
        </button>
        <button
          className="btn"
          style={{ padding: '4px 9px', fontSize: 11.5, borderColor: 'rgba(225,29,72,0.55)', color: '#fda4af' }}
          title="Quản lý Tài khoản Muse & Phiên chạy"
          onClick={() => setShowMuseAccountDrawer(true)}
        >
          <Users size={13} /> <span>Muse {museSummary.ready}/{museSummary.total} • ▶{museSummary.running}/{museSummary.conc}</span>
        </button>
        <button className={`btn ${activeTab === 'proxy' ? 'btn-yellow' : ''}`} style={{ padding: '4px 7px', fontSize: 11.5 }} title="Cài đặt Proxy & Key" onClick={() => setActiveTab('proxy')}>
          <Sliders size={13} />
        </button>
      </div>
    </header>
  );
}

function NewProjectModal() {
  const { showNewProjectModal, setShowNewProjectModal, createNewProject } = useApp();
  if (!showNewProjectModal) return null;

  return (
    <div className="modal-backdrop" onClick={() => setShowNewProjectModal(false)}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ width: 24 }} />
          <div style={{ fontSize: 16, fontWeight: 800, color: '#facc15', letterSpacing: 0.6 }}>
            CHỌN CÁCH LÀM VIDEO
          </div>
          <button className="btn" style={{ padding: 4 }} onClick={() => setShowNewProjectModal(false)}>
            <X size={15} />
          </button>
        </div>

        <div className="grid-2" style={{ marginBottom: 14 }}>
          <div className="mode-card" style={{ borderColor: '#eab308', background: 'rgba(234,179,8,0.06)' }} onClick={() => createNewProject('quick')}>
            <div className="row" style={{ marginBottom: 8, color: '#facc15' }}><Zap size={17} /><strong>Làm nhanh</strong></div>
            <div style={{ fontSize: 13, lineHeight: 1.5, marginBottom: 8 }}>
              Dán link Shopee / TikTok Shop (không giới hạn số link). Tool tự đọc sản phẩm, viết kịch bản, tạo video, ghép phim, viết caption cho từng sản phẩm.
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>Hợp làm số lượng nhiều. Cần nhiều tài khoản Muse cho nhanh.</div>
          </div>

          <div className="mode-card" style={{ borderColor: '#3b82f6', background: 'rgba(59,130,246,0.06)' }} onClick={() => createNewProject('detail')}>
            <div className="row" style={{ marginBottom: 8, color: '#60a5fa' }}><Sliders size={17} /><strong>Chi tiết</strong></div>
            <div style={{ fontSize: 13, lineHeight: 1.5, marginBottom: 8 }}>
              Tự tải ảnh, nhập ý tưởng, duyệt kịch bản và ảnh từng cảnh trước khi tạo video.
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>Hợp làm từng video kỹ lưỡng.</div>
          </div>
        </div>

        <div className="mode-card" style={{ borderColor: '#ec4899', background: 'rgba(236,72,153,0.06)' }} onClick={() => createNewProject('clone')}>
          <div className="row" style={{ marginBottom: 8, color: '#f472b6' }}><Copy size={17} /><strong>Sao chép ý tưởng</strong></div>
          <div style={{ fontSize: 13, lineHeight: 1.5, marginBottom: 8 }}>
            Tải video mẫu, ảnh và thông tin sản phẩm mới. Muse xem video mẫu và viết kịch bản mới giống hệt cho sản phẩm của bạn, rồi làm tối đa 10 video song song.
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Hợp làm theo video đang hot.</div>
        </div>
      </div>
    </div>
  );
}

function QuickHelpModal({ open, onClose, onOpenWizard }: { open: boolean; onClose: () => void; onOpenWizard: () => void }) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#facc15' }}>
            TRỢ GIÚP NHANH — QUY TRÌNH NEXUS VIDEO AI PRO
          </div>
          <button className="btn" style={{ padding: 4 }} onClick={onClose} title="Đóng">
            <X size={15} />
          </button>
        </div>
        <div style={{ fontSize: 13, lineHeight: 1.65 }}>
          <p style={{ marginTop: 0 }}>
            <strong>3 chế độ làm video:</strong> bấm <strong>+ Mới</strong> để chọn <em>Làm nhanh</em> (nhiều link Shopee/TikTok), <em>Chi tiết</em> (4 bước trong Studio), hoặc <em>Sao chép ý tưởng</em> (theo video mẫu).
          </p>
          <p>
            <strong>Tách riêng 2 loại tài khoản Muse:</strong> tài khoản Muse làm video (quản lý ở nút <em>Muse x/y</em> trên thanh đầu) chỉ tạo ảnh/clip; tài khoản Muse cho agent (cấu hình ở tab <em>AI Agent → ⚙ Cài đặt</em>) chỉ chạy việc chữ &amp; lập kịch bản.
          </p>
          <p style={{ marginBottom: 14 }}>
            <strong>4 bước Studio:</strong> Bước 1 (Sản phẩm &amp; Tư liệu) → Bước 2 (Kịch bản &amp; Giọng đọc) → Bước 3 (Tạo &amp; Duyệt ảnh/clip từng cảnh) → Bước 4 (Ghép phim, phụ đề &amp; xuất MP4).
          </p>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn" onClick={onOpenWizard}>Mở lại Hướng dẫn 5 bước</button>
          <button className="btn btn-ruby" onClick={onClose}>Đã hiểu</button>
        </div>
      </div>
    </div>
  );
}

function ShellContent() {
  const { activeTab, activeProject } = useApp();
  const [showWizard, setShowWizard] = React.useState(false);
  const [showUpdateModal, setShowUpdateModal] = React.useState(false);
  const [showQuickHelp, setShowQuickHelp] = React.useState(false);
  const [showDrive, setShowDrive] = React.useState(false);
  // Dự án Làm nhanh mặc định mở tab đầy đủ (QuickModeTab); bấm "Mở Studio"
  // mới chuyển sang Studio (ghép/xuất, luồng bản nháp cũ). Đổi dự án thì về lại tab đầy đủ.
  const [quickStudioOpen, setQuickStudioOpen] = React.useState(false);
  const activeProjectId = activeProject.id;
  React.useEffect(() => {
    setQuickStudioOpen(false);
  }, [activeProjectId]);

  // Wizard lần đầu: hiện khi mở app nếu chưa từng bấm "Vào app" ở bước 5.
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const saved = await (window as any).api?.store?.get?.(ONBOARDING_STORE_KEY);
        if (!cancelled && shouldShowOnboarding(saved)) setShowWizard(true);
      } catch {
        // Không đọc được trạng thái thì hiện wizard cho chắc — người dùng vẫn bỏ qua được.
        if (!cancelled) setShowWizard(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const renderBody = () => {
    if (activeTab === 'autovideo') return <div className="main-content"><AutoVideoTab /></div>;
    if (activeTab === 'publisher') return <div className="main-content"><AutoPublishTab /></div>;
    if (activeTab === 'agent') return <AgentWorkspace key={activeProject.id} />;
    if (activeTab === 'aihub') return <div className="main-content"><AiHubTab /></div>;
    if (activeTab === 'archive') return <div className="main-content"><ArchiveStatsTab /></div>;
    if (activeTab === 'proxy') return <div className="main-content"><ProxySettingsTab /></div>;
    if (activeTab === 'logs') return <div className="main-content"><LogsTab /></div>;

    // Dự án Làm nhanh mở tab đầy đủ (dán link, đọc link, tạo video) thay cho
    // khung rút gọn trong Studio — đúng luồng Vanzo 1.4.29 (02/12/2026).
    if (activeProject.mode === 'quick' && !quickStudioOpen) {
      return <div className="main-content"><QuickModeTab onOpenStudio={() => setQuickStudioOpen(true)} /></div>;
    }

    // Unified Studio for all 3 modes (detail, quick, clone)
    return <DetailStudioView onBackToQuick={activeProject.mode === 'quick' ? () => setQuickStudioOpen(false) : undefined} />;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <TopBar onOpenWizard={() => setShowWizard(true)} onOpenUpdate={() => setShowUpdateModal(true)} onOpenQuickHelp={() => setShowQuickHelp(true)}
        onOpenDrive={() => setShowDrive(true)} />
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {renderBody()}
      </div>
      <NewProjectModal />
      <MuseAccountDrawer />
      <QuickHelpModal open={showQuickHelp} onClose={() => setShowQuickHelp(false)} onOpenWizard={() => { setShowQuickHelp(false); setShowWizard(true); }} />
      <OnboardingWizard open={showWizard} onClose={() => setShowWizard(false)} />
      <DriveLinkModal open={showDrive} onClose={() => setShowDrive(false)} />
      <UpdateCheckModal open={showUpdateModal} onClose={() => setShowUpdateModal(false)} />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <ShellContent />
    </AppProvider>
  );
}
