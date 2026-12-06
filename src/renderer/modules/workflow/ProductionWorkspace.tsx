import MuseAccountDrawer from '../../components/MuseAccountDrawer';
import { useState } from 'react';
import { useApp } from '../../core/AppContext';
import CharacterLibraryModal from '../../components/CharacterLibraryModal';
import VoiceLibraryModal from '../../components/VoiceLibraryModal';
import AgentWorkspace from '../ai/AgentWorkspace';
import ArchiveStatsTab from '../archive/ArchiveStatsTab';
import LogsTab from '../logs/LogsTab';
import ProxySettingsTab from '../settings/ProxySettingsTab';
import DetailStudioView from './DetailStudioView';
import QuickModeTab from './QuickModeTab';
import Step4MergeExportTab from './Step4MergeExportTab';

const workspaceTabs = [
  ['step1', 'Dự án'],
  ['agent', 'AI Agent'],
  ['accounts', 'Tài khoản Muse'],
  ['archive', 'Video đã làm'],
  ['proxy', 'Cài đặt'],
  ['logs', 'Nhật ký']
] as const;

export default function ProductionWorkspace() {
  const { activeProject, activeTab, setActiveTab } = useApp();
  const [quickStudioProjects, setQuickStudioProjects] = useState<ReadonlySet<string>>(() => new Set());
  const [library, setLibrary] = useState<'characters' | 'voices'>();
  const projectId = activeProject.id;
  const quickStudioOpen = quickStudioProjects.has(projectId);
  const section = workspaceTabs.find(([id]) => id === activeTab)?.[0] ?? 'step1';

  const renderBody = () => {
    switch (section) {
      case 'agent': return <AgentWorkspace key={projectId} />;
      case 'accounts': return <div className="main-content"><MuseAccountDrawer /></div>;
      case 'archive': return <div className="main-content"><ArchiveStatsTab /></div>;
      case 'proxy': return <div className="main-content"><ProxySettingsTab /></div>;
      case 'logs': return <div className="main-content"><LogsTab /></div>;
    }
    if (activeProject.mode === 'quick' && !quickStudioOpen) {
      return <div className="main-content"><QuickModeTab key={projectId}
        onOpenStudio={() => setQuickStudioProjects((current) => new Set(current).add(projectId))} /></div>;
    }
    return <DetailStudioView key={projectId}
      onBackToQuick={activeProject.mode === 'quick' ? () => setQuickStudioProjects((current) => {
        const next = new Set(current);
        next.delete(projectId);
        return next;
      }) : undefined} />;
  };

  return <>
    <nav className={section === 'agent' ? 'production-nav production-nav-compact' : 'production-nav'} aria-label="Sản xuất video">
      {workspaceTabs.map(([id, label]) => (
        <button key={id} type="button" className={section === id ? 'btn btn-yellow' : 'btn'}
          aria-current={section === id ? 'page' : undefined} onClick={() => setActiveTab(id)}>
          {label}
        </button>
      ))}
      <span className="production-nav-tools">
        <button type="button" className="btn" onClick={() => setLibrary('characters')}>Nhân vật</button>
        <button type="button" className="btn" onClick={() => setLibrary('voices')}>Giọng đọc</button>
      </span>
    </nav>
    {renderBody()}
    {activeProject.mode === 'quick' && activeProject.autoExportQuick && (
      <Step4MergeExportTab key={projectId + '-auto-export'} automaticOnly />
    )}
    {library === 'characters' && <CharacterLibraryModal open onClose={() => setLibrary(undefined)} />}
    {library === 'voices' && <VoiceLibraryModal open onClose={() => setLibrary(undefined)} />}
  </>;
}
