import { useState } from 'react';
import { useApp } from '../../core/AppContext';
import MuseAccountDrawer from '../../components/MuseAccountDrawer';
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
  const { activeProject, activeTab } = useApp();
  const [quickStudioProjects, setQuickStudioProjects] = useState<ReadonlySet<string>>(() => new Set());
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
    {renderBody()}
    {activeProject.mode === 'quick' && activeProject.autoExportQuick && (
      <Step4MergeExportTab key={projectId + '-auto-export'} automaticOnly />
    )}
  </>;
}
