import {
  Sliders,
  Mic,
  Clapperboard,
  Film,
  Sparkles,
  Send,
  Bot,
  BarChart3,
  Settings,
  Terminal,
  type LucideIcon
} from 'lucide-react';

import Step1SetupTab from '../modules/workflow/Step1SetupTab';
import Step2ScriptConfigTab from '../modules/workflow/Step2ScriptConfigTab';
import Step3ScenesTab from '../modules/workflow/Step3ScenesTab';
import Step4MergeExportTab from '../modules/workflow/Step4MergeExportTab';
import AutoVideoTab from '../modules/autovideo/AutoVideoTab';
import AutoPublishTab from '../modules/publisher/AutoPublishTab';
import AiHubTab from '../modules/ai/AiHubTab';
import ArchiveStatsTab from '../modules/archive/ArchiveStatsTab';
import ProxySettingsTab from '../modules/settings/ProxySettingsTab';
import LogsTab from '../modules/logs/LogsTab';

export interface UiModuleDef {
  id: string;
  label: string;
  group: 'workflow' | 'tools' | 'system';
  icon: LucideIcon;
  component: React.ComponentType;
}

export const UI_MODULES: UiModuleDef[] = [
  { id: 'step1', label: '1. Chế độ & Tư liệu', group: 'workflow', icon: Sliders, component: Step1SetupTab },
  { id: 'step2', label: '2. Kịch bản & Giọng đọc', group: 'workflow', icon: Mic, component: Step2ScriptConfigTab },
  { id: 'step3', label: '3. Lập & Duyệt cảnh', group: 'workflow', icon: Clapperboard, component: Step3ScenesTab },
  { id: 'step4', label: '4. Ghép phim & Xuất', group: 'workflow', icon: Film, component: Step4MergeExportTab },
  { id: 'autovideo', label: 'Tool 1: AutoVideo', group: 'tools', icon: Sparkles, component: AutoVideoTab },
  { id: 'publisher', label: 'Tool 2: Đăng bài', group: 'tools', icon: Send, component: AutoPublishTab },
  { id: 'aihub', label: 'AI Hub & Skills', group: 'tools', icon: Bot, component: AiHubTab },
  { id: 'archive', label: 'Video đã làm & Thống kê', group: 'system', icon: BarChart3, component: ArchiveStatsTab },
  { id: 'proxy', label: 'Tài khoản, Proxy & Key', group: 'system', icon: Settings, component: ProxySettingsTab },
  { id: 'logs', label: 'Báo lỗi & Nhật ký', group: 'system', icon: Terminal, component: LogsTab }
];
