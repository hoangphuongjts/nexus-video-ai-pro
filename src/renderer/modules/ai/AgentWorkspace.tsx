// Phòng Marketing 10 agent — tab AI Agent (3 vùng: Tiến độ + Bảng trực |
// Phòng làm việc 2.5D | Chat Trưởng phòng).
//
// Khung chat CHỈ giữ hội thoại + ô nhập (dọn 2/12/2026 theo yêu cầu của
// anh — 2 mục thu gọn vẫn chiếm chỗ, làm rối khung chat):
// - Form "Giao chiến dịch mới" chuyển sang hộp thoại riêng, mở bằng nút
//   ở bảng Tiến độ bên trái; giao nhanh bằng ô nhập chat + nút
//   "Giao chiến dịch" ngay dưới ô nhập (đã có sẵn).
// - "Tài khoản Muse chạy agent" + "Kết nối OpenAI" chuyển sang hộp thoại
//   Cài đặt (nút ⚙ ở đầu khung chat); trong khung chat chỉ còn một chấm
//   trạng thái nhỏ (xanh = có nhà cung cấp chữ sẵn sàng, đỏ = chưa có).
//
// MỘT phòng chung cho mọi dự án: 10 agent dùng chung, việc nào cũng mang
// mã dự án. Nhờ vậy agent rảnh ở dự án A nhận được việc phù hợp từ dự án
// B. Mọi việc chạy thật qua chức năng Nexus đã có, theo ranh giới tách riêng
// (đính chính 30/11/2026, cập nhật 2/12/2026): việc chữ của agent chạy
// SONG SONG hai nhà cung cấp — tài khoản Muse RIÊNG cho agent (ưu tiên)
// và khóa OpenAI (dự phòng tự động); ảnh/clip qua queueMuseScenes tới lane
// Muse làm video; bàn giao giữa hai bên chỉ qua job trong hàng đợi
// (jobId/runId). Lane video không chạy việc agent, tài khoản Muse làm video
// không dùng để đăng nhập hay chạy agent. Ghép/xuất MP4 qua Step4 Studio,
// đăng bài chỉ khi người dùng xác nhận. Không tạo luồng đăng nhập riêng
// cho agent.

import { AI_BROWSER_LOGIN_LINKS } from '../../../shared/browserLogin';
import { applyTelexKey } from '../../../shared/vietnameseTelex';
import { hasSceneVideo } from '../../../shared/projectState';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useApp, type ProjectData } from '../../core/AppContext';
import {
  AGENT_STATUS_LABEL,
  MARKETING_GROUPS,
  MARKETING_ROLES,
  MARKETING_TASK_STATUS_LABEL,
  agentStatus,
  assignReadyTasks,
  buildCampaignPlan,
  completeTask,
  detectCapabilities,
  failTask,
  returnTask,
  roleById,
  setAgentAccepting,
  setTaskWaitingApproval,
  taskGroups,
  type CampaignPlanInput,
  type MarketingTask,
  unblockReadyTextTasks
} from '../../../shared/marketingRoom';
import {
  applyManualText,
  checkAgentMuse,
  checkAgentProvider,
  checkMuseReady,
  distributePlanTasks,
  executeMarketingTask,
  getProviderPreference,
  runPublishTask,
  type AgentProviderPreference,
  type MarketingCtx
} from './marketingExecutor';
import { useAgentCall } from './useAgentCall';
import Step4MergeExportTab from '../workflow/Step4MergeExportTab';
import MuseJobActions from '../workflow/MuseJobActions';
import { resolveStudioDialogue } from '../workflow/studioDialogueVoice';

type Message = { role: 'user' | 'assistant'; text: string };

const KIND_LABEL: Record<string, string> = {
  plan: 'Lập kế hoạch',
  'manager-reply': 'Trả lời',
  research: 'Nghiên cứu',
  brief: 'Brief',
  copy: 'Viết nội dung',
  'creative-review': 'Duyệt sáng tạo',
  'campaign-track': 'Điều phối chiến dịch',
  script: 'Kịch bản',
  image: 'Tạo ảnh',
  video: 'Tạo clip',
  merge: 'Ghép & xuất MP4',
  'channel-draft': 'Bản nháp kênh',
  'publish-draft': 'Lưu bản nháp đăng',
  'publish-run': 'Đăng bài',
  analytics: 'Báo cáo KPI'
};

// --- Thanh chia kéo được giữa 3 khung (lưu localStorage) ---
const LAYOUT_LEFT_KEY = 'nexus:agent-layout:leftWidth';
const LAYOUT_RIGHT_KEY = 'nexus:agent-layout:rightWidth';
const LAYOUT_WARN_KEY = 'nexus:agent-layout:warnOpen';
const LAYOUT_PROGRESS_KEY = 'nexus:agent-layout:showProgress';
const LAYOUT_ROOM_KEY = 'nexus:agent-layout:showRoom';
const LAYOUT_LEFT_DEFAULT = 272;
const LAYOUT_RIGHT_DEFAULT = 480;
const LAYOUT_LEFT_MIN = 260;
const LAYOUT_LEFT_MAX = 560;
const LAYOUT_RIGHT_MIN = 260;
const LAYOUT_RIGHT_MAX = 560;
const LAYOUT_ROOM_MIN = 420;

function clampNum(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}
function readStoredWidth(key: string, fallback: number) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw == null) return fallback;
    const v = Number(raw);
    return Number.isFinite(v) ? v : fallback;
  } catch { return fallback; }
}
function readStoredFlag(key: string, fallback: boolean) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw == null ? fallback : raw !== 'false';
  } catch { return fallback; }
}

function requestedVideoDiagnosis(text: string): string | undefined {
  if (!/\bkiểm tra\b/iu.test(text) || !/lỗi.*(?:dựng|tạo).*video/iu.test(text)) return undefined;
  return /dự án\s+(\d+)\b/iu.exec(text)?.[1];
}

export default function AgentWorkspace() {
  const {
    activeProject: project, projects, characters, navigateToStep, setActiveProjectId,
    updateProjectById, marketingRoom, updateMarketingRoom,
    marketingSelectedTaskId: selectedTaskId, setMarketingSelectedTaskId: setSelectedTaskId,
    marketingMergeTaskId: mergeTaskId, setMarketingMergeTaskId: setMergeTaskId,
    pendingAiAction, setPendingAiAction, confirmAiAction, discardMarketingAiAction, addLog
  } = useApp();
  const api = (window as any).api;

  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [roomOpen, setRoomOpen] = useState(() => readStoredFlag(LAYOUT_ROOM_KEY, false));
  const [progressOpen, setProgressOpen] = useState(() => readStoredFlag(LAYOUT_PROGRESS_KEY, false));
  const [zoom, setZoom] = useState(1);
  // --- Bố cục 3 khung: thanh chia kéo được, ghi nhớ kích thước ---
  // Rộng khung trái/phải lưu theo pixel trong localStorage để lần sau mở
  // lại vẫn giữ. Giới hạn: trái/phải 260–560px, khung giữa tối thiểu
  // 420px (đủ cho 2 cột thẻ agent không cắt chữ). Kéo chuột, phím mũi
  // tên khi focus vào thanh chia, bấm đúp để về mặc định.
  const [leftW, setLeftW] = useState(() => clampNum(readStoredWidth(LAYOUT_LEFT_KEY, LAYOUT_LEFT_DEFAULT), LAYOUT_LEFT_MIN, LAYOUT_LEFT_MAX));
  const [rightW, setRightW] = useState(() => clampNum(readStoredWidth(LAYOUT_RIGHT_KEY, LAYOUT_RIGHT_DEFAULT), LAYOUT_RIGHT_MIN, LAYOUT_RIGHT_MAX));
  const [warnOpen, setWarnOpen] = useState(() => readStoredFlag(LAYOUT_WARN_KEY, false));
  const workspaceRef = useRef<HTMLDivElement>(null);
  const leftWRef = useRef(leftW);
  leftWRef.current = leftW;
  const rightWRef = useRef(rightW);
  rightWRef.current = rightW;
  const roomOpenRef = useRef(roomOpen);
  roomOpenRef.current = roomOpen;

  // Tổng rộng còn lại cho 3 khung sau khi trừ padding (24), khoảng cách
  // giữa các khung con (12 mỗi khoảng) và thanh chia (8 mỗi thanh).
  function panesTotalWidth() {
    const el = workspaceRef.current;
    if (!el) return 1600;
    const kids = roomOpenRef.current ? 5 : 3;
    return el.clientWidth - 24 - (kids - 1) * 12 - (roomOpenRef.current ? 2 : 1) * 8;
  }
  function clampLeft(v: number, right: number) {
    const total = panesTotalWidth();
    const maxByRoom = roomOpenRef.current ? total - right - LAYOUT_ROOM_MIN : total - LAYOUT_RIGHT_MIN;
    return clampNum(v, LAYOUT_LEFT_MIN, Math.max(LAYOUT_LEFT_MIN, Math.min(LAYOUT_LEFT_MAX, maxByRoom)));
  }
  function clampRight(v: number, left: number) {
    const total = panesTotalWidth();
    const maxByRoom = total - left - LAYOUT_ROOM_MIN;
    return clampNum(v, LAYOUT_RIGHT_MIN, Math.max(LAYOUT_RIGHT_MIN, Math.min(LAYOUT_RIGHT_MAX, maxByRoom)));
  }
  function resetLayoutWidths() {
    setLeftW(LAYOUT_LEFT_DEFAULT);
    setRightW(LAYOUT_RIGHT_DEFAULT);
  }
  function startResize(target: 'left' | 'right', e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const startX = e.clientX;
    const startLeft = leftWRef.current;
    const startRight = rightWRef.current;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (target === 'left') setLeftW(clampLeft(startLeft + dx, startRight));
      else if (roomOpenRef.current) setRightW(clampRight(startRight - dx, startLeft));
      else setLeftW(clampLeft(startLeft + dx, startRight));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
  function onSplitterKey(target: 'left' | 'right', e: React.KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 50 : 10;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    if (target === 'left' || !roomOpenRef.current) setLeftW((v) => clampLeft(v + dir * step, rightWRef.current));
    else setRightW((v) => clampRight(v - dir * step, leftWRef.current));
  }
  // Ghi nhớ kích thước đã kéo; co lại khi cửa sổ hẹp đi hoặc phòng đóng/mở.
  useEffect(() => { try { window.localStorage.setItem(LAYOUT_LEFT_KEY, String(leftW)); } catch { /* bỏ qua */ } }, [leftW]);
  useEffect(() => { try { window.localStorage.setItem(LAYOUT_RIGHT_KEY, String(rightW)); } catch { /* bỏ qua */ } }, [rightW]);
  useEffect(() => {
    try {
      window.localStorage.setItem(LAYOUT_PROGRESS_KEY, String(progressOpen));
      window.localStorage.setItem(LAYOUT_ROOM_KEY, String(roomOpen));
    } catch { /* bỏ qua */ }
  }, [progressOpen, roomOpen]);
  useEffect(() => { try { window.localStorage.setItem(LAYOUT_WARN_KEY, warnOpen ? 'true' : 'false'); } catch { /* bỏ qua */ } }, [warnOpen]);
  useEffect(() => {
    const apply = () => {
      setLeftW((v) => clampLeft(v, rightWRef.current));
      if (roomOpenRef.current) setRightW((v) => clampRight(v, leftWRef.current));
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomOpen]);
  const [input, setInput] = useState('');
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const telexCaret = useRef<number>();
  const [telexEnabled, setTelexEnabled] = useState(() => {
    try { return localStorage.getItem('nexus:agentTelex') !== 'off'; } catch { return true; }
  });
  useLayoutEffect(() => {
    if (telexCaret.current === undefined) return;
    chatInputRef.current?.setSelectionRange(telexCaret.current, telexCaret.current);
    telexCaret.current = undefined;
  }, [input]);
  const [model, setModel] = useState('gpt-4.1-mini');
  const [key, setKey] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [manualText, setManualText] = useState('');
  const [browserLoginInput, setBrowserLoginInput] = useState('');
  const [browserLoginMessage, setBrowserLoginMessage] = useState('');
  const openBrowserLogin = async (url: string) => {
    try {
      const result = await api?.openBrowserLogin?.(url);
      setBrowserLoginMessage(result?.ok ? 'Hoàn tất đăng nhập trên trình duyệt.' :
        result?.error || 'Chưa mở được trang đăng nhập.');
    } catch {
      setBrowserLoginMessage('Không mở được trang đăng nhập.');
    }
  };
  const [returnReason, setReturnReason] = useState('');
  const [museReady, setMuseReady] = useState<{ ready: boolean; reason?: string }>({ ready: false });
  const [agentProvider, setAgentProvider] = useState<{ ready: boolean; reason?: string }>({ ready: false });
  const [agentMuse, setAgentMuse] = useState<{ ready: boolean; reason?: string; accountName?: string; designatedAccountId?: string; lastCheckedAt?: string; busy?: boolean }>({ ready: false });
  const [confirmClearDone, setConfirmClearDone] = useState(false);
  const [providerPref, setProviderPref] = useState<AgentProviderPreference>('auto');
  const [museAccounts, setMuseAccounts] = useState<Array<{ id: string; name: string; status: string; enabled: boolean; isAgentAccount?: boolean }>>([]);
  const [hasMetrics, setHasMetrics] = useState(false);
  // Hộp thoại mở từ ngoài khung chat (khung chat chỉ giữ hội thoại + ô nhập).
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [dispatchTick, setDispatchTick] = useState(0);
  const [lines, setLines] = useState<Array<{ id: string; x1: number; y1: number; x2: number; y2: number; label: string; taskId: string }>>([]);

  // Form giao chiến dịch
  const [campTitle, setCampTitle] = useState('');
  const [campGoal, setCampGoal] = useState('');
  const [campProjects, setCampProjects] = useState<Record<string, boolean>>({});
  const [campChannels, setCampChannels] = useState<Record<string, boolean>>({ TikTok: true });
  const [campUseSkill, setCampUseSkill] = useState(true);

  const executingRef = useRef(new Set<string>());
  const roomWrapRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef(marketingRoom);
  roomRef.current = marketingRoom;
  const agentMuseBusyRef = useRef(false);
  agentMuseBusyRef.current = Boolean(agentMuse.busy);
  const replyWaitersRef = useRef(new Map<string, { finish: (res: { ok: boolean; text?: string; error?: string }) => void }>());
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      for (const waiter of Array.from(replyWaitersRef.current.values())) {
        waiter.finish({ ok: false, error: 'Đã rời khỏi phòng làm việc.' });
      }
      replyWaitersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (replyWaitersRef.current.size === 0) return;
    const managerAgent = marketingRoom.agents.find((a) => a.roleId === 'manager');
    for (const [taskId, waiter] of Array.from(replyWaitersRef.current.entries())) {
      const t = marketingRoom.tasks.find((x) => x.id === taskId);
      if (!t) {
        waiter.finish({ ok: false, error: 'Yêu cầu đã bị xóa khỏi phòng.' });
        continue;
      }
      if (t.status === 'done') {
        waiter.finish({ ok: true, text: t.output?.text || '' });
        continue;
      }
      if (t.status === 'failed') {
        waiter.finish({ ok: false, error: t.waitReason || t.history?.[t.history.length - 1]?.note || 'Trưởng phòng không trả lời được.' });
        continue;
      }
      if (t.status === 'ready' && t.blockedUntil) {
        waiter.finish({ ok: false, error: t.waitReason || 'Chưa có nhà cung cấp chữ sẵn sàng.' });
        continue;
      }
      if (t.status === 'ready' && managerAgent && !managerAgent.accepting && !managerAgent.currentTaskId) {
        waiter.finish({ ok: false, error: 'Trưởng phòng đang tạm nghỉ — hãy bấm "Bật nhận việc" để trả lời.' });
      }
    }
  }, [marketingRoom]);

  function waitForReplyTask(taskId: string, signal?: AbortSignal, timeoutMs = 310_000): Promise<{ ok: boolean; text?: string; error?: string }> {
    if (signal?.aborted) return Promise.resolve({ ok: false, error: 'Đã ngắt cuộc gọi.' });
    return new Promise((resolve) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        replyWaitersRef.current.delete(taskId);
      };
      const finish = (res: { ok: boolean; text?: string; error?: string }) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(res);
      };
      const onAbort = () => finish({ ok: false, error: 'Đã ngắt cuộc gọi.' });
      const timer = setTimeout(() => finish({ ok: false, error: 'Hết thời gian chờ Trưởng phòng trả lời.' }), timeoutMs);
      signal?.addEventListener('abort', onAbort, { once: true });
      replyWaitersRef.current.set(taskId, { finish });
    });
  }

  const ctx: MarketingCtx = useMemo(() => ({
    api,
    characters,
    model,
    updateProjectById,
    setPendingAiAction,
    confirmAiAction,
    addLog,
    appendChat: (pid: string, msg: Message) =>
      updateProjectById(pid, (p) => ({ ...p, agentMessages: [...(p.agentMessages || []), msg].slice(-100) })),
    getRoom: () => roomRef.current,
    updateRoom: updateMarketingRoom,
    getProjectById: (id: string) => projects.find((p) => p.id === id)
  }), [api, characters, model, updateProjectById, setPendingAiAction, confirmAiAction, addLog, updateMarketingRoom, projects]);

  const activeRoom = marketingRoom;
  const allTasks: MarketingTask[] = activeRoom.tasks;
  const visibleTasks = projectFilter === 'all' ? allTasks : allTasks.filter((t) => t.projectId === projectFilter);
  const groups = useMemo(() => {
    const g = taskGroups({ tasks: visibleTasks, agents: [], handoffs: [], updatedAt: '' } as any);
    return g;
  }, [visibleTasks]);
  const selectedTask = allTasks.find((t) => t.id === selectedTaskId) || null;
  const selectedProject = selectedTask ? projects.find((p) => p.id === selectedTask.projectId) : null;
  const capabilities = detectCapabilities({
    agentProviderReady: agentProvider.ready,
    agentProviderReason: agentProvider.reason,
    agentMuseReady: agentMuse.ready,
    agentMuseReason: agentMuse.reason,
    museReady: museReady.ready,
    museReason: museReady.reason,
    publishReady: true,
    hasMetrics
  });

  // --- Điều phối chung: đối chiếu media → gán việc → chạy việc ---
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      let room = roomRef.current;
      if (room.tasks.length === 0) return;
      // 1. Đối chiếu tiến độ media TRƯỚC khi chạy việc: ảnh về đủ → Chờ
      // duyệt (giải phóng agent); clip về đủ → Hoàn tất (mở khóa việc ghép).
      // Làm trước để việc ảnh đã đủ ảnh không bị đánh lỗi "không còn cảnh".
      const derived = deriveMediaProgress(room, projects);
      if (derived !== room) {
        updateMarketingRoom(() => derived);
        room = derived;
      }
      // 2. Gán việc Sẵn sàng cho agent rảnh, đúng vai trò, đang bật nhận việc.
      const assigned = assignReadyTasks(room);
      if (assigned.changed) {
        updateMarketingRoom(() => assigned.room);
        room = assigned.room;
      }
      // 3. Chạy các việc vừa được giao (chưa có jobId).
      for (const task of room.tasks) {
        if (cancelled) return;
        if (task.status !== 'running') continue;
        if (task.kind === 'merge') {
          if (task.waitReason) continue;
        } else if (task.jobId || executingRef.current.has(task.id)) {
          continue;
        }
        const taskProject = projects.find((p) => p.id === task.projectId);
        if (!taskProject) continue;
        executingRef.current.add(task.id);
        try {
          const res = await executeMarketingTask(ctx, taskProject, task);
          if (!res.ok) {
            if (task.kind === 'manager-reply' && res.missing) {
              updateMarketingRoom((r) => failTask(r, task.id, res.missing!));
            } else if (res.missing) {
              // Thiếu năng lực: trả việc về Sẵn sàng, hoãn giao lại 60 giây,
              // giải phóng agent để nhận việc khác.
              updateMarketingRoom((r) => {
                const t = r.tasks.find((x) => x.id === task.id);
                if (!t || t.status !== 'running') return r;
                return {
                  ...r,
                  tasks: r.tasks.map((x) => (x.id === task.id
                    ? { ...x, status: 'ready' as const, waitReason: res.missing, blockedUntil: new Date(Date.now() + 60_000).toISOString(), jobId: undefined, runId: undefined }
                    : x)),
                  agents: r.agents.map((a) => (a.currentTaskId === task.id ? { ...a, currentTaskId: null } : a))
                };
              });
              if (live.current) setNotice(`${task.title}: ${res.missing}`);
            } else {
              updateMarketingRoom((r) => failTask(r, task.id, res.error || 'Không chạy được việc.'));
            }
          }
        } finally {
          executingRef.current.delete(task.id);
          void refreshCapabilities();
        }
      }
    };
    void run();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, marketingRoom, dispatchTick]);

  // --- Trạng thái năng lực: 2 nhà cung cấp chữ (Muse agent + OpenAI) + tài khoản Muse video + số liệu ---
  const refreshCapabilities = useCallback(async () => {
    const [a, m, am, rawAgentState, pref, accs] = await Promise.all([
      checkAgentProvider(api),
      checkMuseReady(api),
      checkAgentMuse(api),
      api?.museAgent?.getState?.().catch(() => undefined),
      getProviderPreference(api),
      api?.museAccounts?.getState?.().catch(() => undefined)
    ]);
    if (!live.current) return;
    setAgentProvider(a);
    setMuseReady(m);
    setAgentMuse({
      ...am,
      designatedAccountId: rawAgentState?.designatedAccountId || (am as any).designatedAccountId,
      busy: Boolean(rawAgentState?.busy)
    });
    setProviderPref(pref);
    setMuseAccounts(Array.isArray(accs?.accounts) ? accs.accounts : []);
    try {
      const items: any[] = await api?.publish?.list?.();
      if (live.current) {
        setHasMetrics(Array.isArray(items) && items.some((it) => it.metrics && (it.metrics.views > 0 || it.metrics.likes > 0 || it.metrics.comments > 0)));
      }
    } catch { /* bỏ qua */ }
  }, [api]);
  useEffect(() => {
    let stop = false;
    void api?.store?.get?.('agent:model').then((saved: unknown) => {
      if (!stop && typeof saved === 'string' && saved.trim()) {
        setModel(saved.trim());
      }
    }).catch(() => {});
    const refresh = async () => {
      if (stop) return;
      await refreshCapabilities();
    };
    void refresh();
    const unsub = api?.museAccounts?.onChanged?.(() => { void refresh(); });
    const unsubAgent = api?.museAgent?.onChanged?.(() => { void refresh(); });
    const unsubManual = api?.museAgent?.onManual?.(() => {
      if (!live.current) return;
      const runningTasks = roomRef.current.tasks.filter((t) => t.status === 'running' && executingRef.current.has(t.id));
      const activeTask = runningTasks.find((t) => (t.waitReason || '').includes('Muse')) || runningTasks[0];
      if (activeTask) {
        updateMarketingRoom((r) => ({
          ...r,
          tasks: r.tasks.map((t) => (t.id === activeTask.id && t.status === 'running'
            ? { ...t, waitReason: 'Muse agent không tự bấm Gửi — bấm Gửi trong cửa sổ agent vừa mở.' }
            : t))
        }));
        setNotice(`Cần bấm Gửi tay cho "${activeTask.title}" (dự án: ${activeTask.projectName}) trong cửa sổ Muse agent vừa mở — câu trả lời sẽ về khi Muse trả lời xong.`);
      } else {
        setNotice(`Muse agent không tự bấm Gửi được (đang xử lý yêu cầu ở dự án "${project.name}") — bấm Gửi trong cửa sổ agent vừa mở, câu trả lời sẽ về khi Muse trả lời xong.`);
      }
    });
    const unsubSent = api?.museAgent?.onSent?.(() => {
      if (live.current && [...replyWaitersRef.current.keys()].some((taskId) => executingRef.current.has(taskId))) {
        setNotice('Đã gửi sang Muse. Đang chờ phản hồi…');
      }
      void refreshCapabilities();
    });
    const unsubLoginReady = api?.museAgent?.onLoginReady?.(() => {
      if (live.current) setNotice('Đã đăng nhập tài khoản Muse cho agent — cửa sổ đã tự ẩn như Vanzo.');
      void refreshCapabilities();
      // Phiên agent vừa xác minh sống: mở lại các việc chữ đang bị hoãn
      // vì thiếu nhà cung cấp, rồi giao lại ngay thay vì đợi anh nhắn tiếp.
      updateMarketingRoom((r) => unblockReadyTextTasks(r));
      setDispatchTick((t) => t + 1);
    });
    const unsubOnboarding = api?.museAgent?.onOnboarding?.((p: any) => {
      if (!live.current) return;
      setNotice(p?.handled
        ? 'Muse hiện bước chọn tên lần đầu — đã tự chọn tên để tiếp tục; cửa sổ sẽ tự ẩn khi vào màn hình chính.'
        : 'Muse hiện bước chọn tên lần đầu nhưng chưa tự qua được — chọn một tên trong cửa sổ agent, cửa sổ sẽ tự ẩn sau khi đăng nhập xong.');
    });
    const unsubUnknown = api?.museAgent?.onUnknown?.(() => {
      if (live.current) setNotice('Muse hiện màn hình không nhận ra sau khi đăng nhập — mở cửa sổ agent kiểm tra tay, hoặc bấm "Kiểm tra phiên" trong Cài đặt.');
    });
    return () => { stop = true; unsub?.(); unsubAgent?.(); unsubManual?.(); unsubSent?.(); unsubLoginReady?.(); unsubOnboarding?.(); unsubUnknown?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  // --- Đường bàn giao trong phòng: đo vị trí bàn làm việc sau mỗi lần vẽ ---
  useLayoutEffect(() => {
    const wrap = roomWrapRef.current;
    if (!wrap || !roomOpen) return;
    const rect = wrap.getBoundingClientRect();
    const next: typeof lines = [];
    for (const h of activeRoom.handoffs.slice(-8)) {
      const from = wrap.querySelector(`[data-desk="${h.fromRoleId}"]`);
      const to = wrap.querySelector(`[data-desk="${h.toRoleId}"]`);
      if (!from || !to) continue;
      const fr = (from as HTMLElement).getBoundingClientRect();
      const tr = (to as HTMLElement).getBoundingClientRect();
      next.push({
        id: h.id,
        x1: fr.left - rect.left + fr.width / 2,
        y1: fr.top - rect.top + fr.height / 2,
        x2: tr.left - rect.left + tr.width / 2,
        y2: tr.top - rect.top + tr.height / 2,
        label: h.title,
        taskId: h.taskId
      });
    }
    setLines(next);
  }, [activeRoom.handoffs, roomOpen, zoom, activeRoom.tasks.length]);

  // --- Chat với Trưởng phòng ---
  const messages: Message[] = project.agentMessages || [];

  function appendChatLocal(text: string) {
    updateProjectById(project.id, (cur) => ({
      ...cur,
      agentMessages: [...(cur.agentMessages || []), { role: 'user' as const, text }].slice(-100)
    }));
  }

  function campaignInputFromForm(): CampaignPlanInput {
    const chosen = projects.filter((p) => campProjects[p.id]);
    const videos = (chosen.length ? chosen : [project]).map((p) => ({
      projectId: p.id,
      projectName: p.name,
      title: p.product?.title || p.name,
      sceneCount: p.scriptCfg?.sceneCount || 6,
      aspectRatio: (p.scriptCfg?.aspectRatio || '9:16') as '9:16' | '16:9'
    }));
    return {
      campaignTitle: campTitle.trim() || 'Chiến dịch mới',
      goal: campGoal.trim(),
      videos,
      channels: Object.keys(campChannels).filter((c) => campChannels[c]),
      useMasterSkill: campUseSkill
    };
  }

  async function sendManager(
    text: string,
    mode: 'reply' | 'plan',
    opts?: { signal?: AbortSignal; fromVoice?: boolean }
  ): Promise<string> {
    const brief = text.trim();
    if (!brief) return '';
    const diagnosis = mode === 'reply' ? requestedVideoDiagnosis(brief) : undefined;
    if (diagnosis) {
      const target = projects.find(({ name }) => name.trim().toLowerCase() === `dự án ${diagnosis}`);
      const failure = target?.quickJobs.find(({ status }) => status === 'failed' || status === 'interrupted');
      const reason = target?.studioAutoRun?.reason || failure?.error;
      const reply = target
        ? `${target.name} có ${target.scenes.filter(hasSceneVideo).length}/${target.scenes.length} cảnh đã có clip.${
          reason ? ` Vấn đề gần nhất: ${reason}` : ' Nexus chưa ghi nhận lỗi dựng video trong dự án này.'}`
        : `Em không tìm thấy Dự án ${diagnosis} trong danh sách dự án đang mở.`;
      if (!opts?.fromVoice) setInput('');
      if (!busy) setNotice('');
      updateProjectById(project.id, (current) => ({
        ...current,
        agentMessages: [...(current.agentMessages || []), { role: 'user' as const, text: brief },
          { role: 'assistant' as const, text: reply }].slice(-100)
      }));
      return reply;
    }
    if (busy) return '';
    setBusy(true);
    setNotice(mode === 'reply' ? 'Đang chuyển yêu cầu cho Trưởng phòng…' : '');
    if (!opts?.fromVoice) setInput('');
    appendChatLocal(brief);
    const now = new Date().toISOString();
    if (mode === 'plan') {
      const planInput = campaignInputFromForm();
      const task: MarketingTask = {
        id: `mkt-${Date.now()}-plan`,
        projectId: project.id,
        projectName: project.name,
        roleId: 'manager',
        kind: 'plan',
        title: `Lập kế hoạch: ${planInput.campaignTitle}`,
        detail: `Yêu cầu của anh: ${brief}\nKế hoạch: ${JSON.stringify(planInput)}`,
        priority: 1,
        dependsOn: [],
        criteria: 'Kế hoạch liệt kê đủ việc theo từng vai trò, có phụ thuộc và tiêu chí hoàn thành.',
        status: 'ready',
        source: 'system',
        createdAt: now,
        updatedAt: now,
        history: [{ at: now, note: 'Anh giao chiến dịch trong chat' }]
      };
      updateMarketingRoom((r) => ({ ...r, tasks: [...r.tasks, task] }));
      setNotice('Đã giao Trưởng phòng lập kế hoạch — việc sẽ chạy qua tài khoản Muse cho agent, dự phòng bằng OpenAI.');
      setBusy(false);
      return '';
    }
    const taskId = `mkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-reply`;
    const task: MarketingTask = {
      id: taskId,
      projectId: project.id,
      projectName: project.name,
      roleId: 'manager',
      kind: 'manager-reply',
      title: 'Trả lời trong chat',
      detail: brief,
      priority: 1,
      dependsOn: [],
      criteria: 'Trả lời đúng yêu cầu của anh bằng tiếng Việt.',
      status: 'ready',
      source: 'system',
      createdAt: now,
      updatedAt: now,
      history: [{ at: now, note: opts?.fromVoice ? 'Anh hỏi qua gọi thoại' : 'Anh nhắn trong chat' }]
    };
    const waiterPromise = waitForReplyTask(taskId, opts?.signal);
    updateMarketingRoom((r) => ({ ...r, tasks: [...r.tasks, task] }));
    try {
      const res = await waiterPromise;
      if (opts?.signal?.aborted) {
        if (agentMuseBusyRef.current && roomRef.current.agents.find((a) => a.roleId === 'manager')?.currentTaskId === taskId) {
          void api?.museAgent?.cancel?.();
        }
        return '';
      }
      if (!res.ok) {
        const errMsg = res.error || 'Trưởng phòng chưa trả lời được.';
        if (opts?.fromVoice) throw new Error(errMsg);
        if (live.current) setNotice(errMsg);
        return '';
      }
      const replyText = (res.text || '').trim();
      if (!replyText && opts?.fromVoice) {
        throw new Error('Trưởng phòng trả lời trống.');
      }
      if (live.current && !opts?.fromVoice) setNotice('');
      return replyText;
    } finally {
      if (live.current) setBusy(false);
    }
  }

  function planFromTemplate() {
    const planInput = campaignInputFromForm();
    const built = buildCampaignPlan(planInput);
    distributePlanTasks(ctx, built.tasks.filter((t) => t.kind !== 'plan'));
    updateProjectById(project.id, (cur) => ({
      ...cur,
      agentMessages: [...(cur.agentMessages || []), {
        role: 'assistant' as const,
        text: `Em đã lập kế hoạch theo mẫu nội bộ (chưa qua agent):\n${built.summary}\nAnh có thể giao lại cho Trưởng phòng khi một trong hai nhà cung cấp chữ sẵn sàng.`
      }].slice(-100)
    }));
    addLog(`[Phòng Marketing] Đã lập kế hoạch theo mẫu: ${built.summary}`);
  }

  const voice = useAgentCall(
    api,
    (text, signal) => sendManager(text, 'reply', { signal, fromVoice: true }),
    (state) => { if (live.current) setNotice(state); },
    async (replyText) => {
      const speed = numericTtsSpeed(project.scriptCfg?.speed);
      try {
        const ttsCfg = (await api?.store?.get?.('ttsCfg')) || {};
        const voiceLib = (await api?.store?.get?.('voiceLibrary')) || [];
        const resolved = resolveStudioDialogue(project.scriptCfg, ttsCfg, voiceLib, undefined, replyText);
        return {
          provider: resolved.provider || project.scriptCfg?.ttsProvider || 'windows',
          voiceId: resolved.voiceId,
          language: resolved.languageCode,
          fallbackVoiceId: resolved.fallbackVoiceId || undefined,
          endpoint: resolved.endpoint,
          speed
        };
      } catch {
        return {
          provider: project.scriptCfg?.ttsProvider || 'windows',
          speed
        };
      }
    }
  );

  // --- Tài khoản Muse chạy agent (tách riêng với tài khoản Muse làm video) ---
  async function addAgentAccount() {
    const res = await api?.museAccounts?.add?.('Tài khoản agent');
    if (!res?.ok || !res?.account?.id) {
      setNotice(res?.error || 'Không thêm được tài khoản.');
      return;
    }
    const set = await api?.museAgent?.setAccount?.(res.account.id);
    if (!set?.ok) {
      setNotice(set?.error || 'Không chỉ định được tài khoản cho agent.');
      return;
    }
    await api?.museAgent?.ensure?.();
    setNotice(`Đã thêm ${res.account.name} làm tài khoản Muse cho agent — đăng nhập trong cửa sổ vừa mở rồi giao lại việc.`);
    void refreshCapabilities();
  }

  async function openAgentLogin() {
    const res = await api?.museAgent?.ensure?.();
    if (!res?.ok) setNotice(res?.error || 'Không mở được cửa sổ agent.');
    void refreshCapabilities();
  }

  async function checkAgentSession() {
    const res = await api?.museAgent?.check?.();
    if (!res) {
      setNotice('Phiên bản app chưa có kiểm tra phiên cho agent — cập nhật app rồi thử lại.');
      return;
    }
    if (res.ok) {
      setNotice('Đã xác minh phiên Muse cho agent — sẵn sàng nhận việc chữ.');
      updateMarketingRoom((r) => unblockReadyTextTasks(r));
      setDispatchTick((t) => t + 1);
    } else {
      setNotice(res.error || 'Chưa xác minh được phiên Muse cho agent.');
    }
    void refreshCapabilities();
  }

  async function changeDesignation(id: string) {
    const res = id
      ? await api?.museAgent?.setAccount?.(id)
      : await api?.museAgent?.clearAccount?.();
    if (!res?.ok) {
      setNotice(res?.error || 'Không đổi được tài khoản cho agent.');
      return;
    }
    void refreshCapabilities();
  }

  async function changePref(v: AgentProviderPreference) {
    await api?.store?.set?.('agent:providerPreference', v);
    setProviderPref(v);
    setNotice(v === 'auto'
      ? 'Ưu tiên: tự động — thử Muse agent trước, OpenAI dự phòng.'
      : v === 'muse'
        ? 'Ưu tiên: chỉ dùng tài khoản Muse cho agent.'
        : 'Ưu tiên: chỉ dùng khóa OpenAI.');
  }

  async function cancelAgentMuse() {
    const res = await api?.museAgent?.cancel?.();
    if (live.current) {
      setNotice(res?.ok ? 'Đã hủy yêu cầu đang chạy trên Muse Agent.' : (res?.error || 'Không hủy được yêu cầu Muse Agent.'));
    }
    void refreshCapabilities();
  }

  const clearableTaskIds = useMemo(() => findClearableTaskIds(allTasks, projectFilter), [allTasks, projectFilter]);
  useEffect(() => {
    setConfirmClearDone(false);
  }, [projectFilter, clearableTaskIds.size]);

  function clearFinishedTasks() {
    if (clearableTaskIds.size === 0) {
      setConfirmClearDone(false);
      return;
    }
    const count = clearableTaskIds.size;
    updateMarketingRoom((r) => {
      const nextRemove = findClearableTaskIds(r.tasks, projectFilter);
      if (nextRemove.size === 0) return r;
      return {
        ...r,
        tasks: r.tasks.filter((t) => !nextRemove.has(t.id)),
        agents: r.agents.map((a) => (a.currentTaskId && nextRemove.has(a.currentTaskId) ? { ...a, currentTaskId: null } : a)),
        handoffs: r.handoffs.filter((h) => !nextRemove.has(h.taskId)),
        updatedAt: new Date().toISOString()
      };
    });
    if (selectedTaskId && clearableTaskIds.has(selectedTaskId)) setSelectedTaskId(null);
    if (mergeTaskId && clearableTaskIds.has(mergeTaskId)) setMergeTaskId(null);
    setConfirmClearDone(false);
    setNotice(`Đã dọn ${count} việc đã hoàn tất/lỗi khỏi bảng Tiến độ.`);
  }

  // --- Thao tác trên việc đã chọn ---
  function retryTask(task: MarketingTask) {
    updateMarketingRoom((r) => ({
      ...r,
      tasks: r.tasks.map((t) => (t.id === task.id
        ? { ...t, status: 'ready' as const, waitReason: undefined, blockedUntil: undefined, jobId: undefined, runId: undefined, jobIds: undefined, output: undefined, history: [...t.history, { at: new Date().toISOString(), note: 'Anh yêu cầu thử lại' }] }
        : t))
    }));
  }

  function approveAllImages(task: MarketingTask) {
    if (!selectedProject) return;
    const sceneIds = task.sceneIds?.length ? task.sceneIds : selectedProject.scenes.map((s) => s.id);
    updateProjectById(task.projectId, (p) => ({
      ...p,
      scenes: p.scenes.map((s) => (sceneIds.includes(s.id) && (s.imageUrl || s.imageMediaId) ? { ...s, imageApproved: true, status: 'image_done' as const } : s))
    }));
    updateMarketingRoom((r) => completeTask(r, task.id, {
      type: 'image', text: `Ảnh đã duyệt cho ${sceneIds.length} cảnh.`, source: 'system', at: new Date().toISOString()
    }, 'Anh đã duyệt ảnh'));
  }

  function openSceneInStudio(task: MarketingTask, step: 'step3' | 'step4') {
    const res = navigateToStep(step, task.projectId);
    if (!res.ok) setNotice(res.reason || 'Không mở được Studio.');
  }

  const handoffsForSelected = selectedTask
    ? activeRoom.handoffs.filter((h) => h.taskId === selectedTask.id)
    : [];
  const linkedJob = selectedTask && selectedProject
    ? selectedProject.quickJobs.find((j) => j.id === selectedTask.jobId || selectedTask.jobIds?.includes(j.id))
    : undefined;

  const missingCaps = capabilities.filter((c) => c.state === 'missing');

  // Chấm trạng thái nhỏ trong khung chat: chỉ báo nhanh nhà cung cấp chữ,
  // chi tiết nằm trong hộp thoại Cài đặt (nút ⚙ ở đầu khung chat).
  const providerDotReady = agentMuse.ready || agentProvider.ready;
  const providerDotLabel = agentMuse.ready
    ? 'Việc chữ sẵn sàng — tài khoản Muse cho agent đã đăng nhập.'
    : agentProvider.ready
      ? 'Việc chữ sẵn sàng qua OpenAI — tài khoản Muse cho agent chưa đăng nhập.'
      : 'Chưa có nhà cung cấp chữ nào sẵn sàng — bấm ⚙ Cài đặt để xem.';

  return (
    <div className="agent-workspace" ref={workspaceRef}>
      {/* ======================= TRÁI: Tiến độ + Bảng trực ======================= */}
      {progressOpen && <aside className="agent-pane mkt-left" aria-label="Tiến độ công việc" style={{ width: leftW, flex: '0 0 auto' }}>
        <div className="row agent-heading">
          <h2>Tiến độ</h2>
          <select className="input" style={{ width: 150 }} aria-label="Chọn dự án" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
            <option value="all">Tổng quan</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <button className="btn btn-ruby" style={{ width: '100%', marginTop: 8, justifyContent: 'center' }} onClick={() => setCampaignOpen(true)}>＋ Giao chiến dịch mới</button>
        {clearableTaskIds.size > 0 && !confirmClearDone && (
          <button className="btn" style={{ width: '100%', marginTop: 6, justifyContent: 'center' }} onClick={() => setConfirmClearDone(true)}>
            Dọn việc đã xong / lỗi ({clearableTaskIds.size})
          </button>
        )}
        {clearableTaskIds.size > 0 && confirmClearDone && (
          <div className="card" style={{ marginTop: 6, borderColor: '#f59e0b', background: 'rgba(245, 158, 11, 0.08)' }}>
            <p style={{ margin: '0 0 6px' }}>Xóa {clearableTaskIds.size} việc đã hoàn tất/lỗi{projectFilter === 'all' ? ' trong phòng chung' : ' của dự án đang chọn'}? Việc đang chạy hoặc còn phụ thuộc được giữ lại.</p>
            <div className="row">
              <button className="btn btn-danger" onClick={clearFinishedTasks}>Xác nhận dọn</button>
              <button className="btn" onClick={() => setConfirmClearDone(false)}>Hủy</button>
            </div>
          </div>
        )}

        {pendingAiAction && (
          <div className="card" style={{ borderColor: '#eab308', background: 'rgba(234, 179, 8, 0.08)' }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <strong style={{ color: '#eab308' }}>Xem trước thay đổi từ AI ({pendingAiAction.action}) — Dự án: {pendingAiAction.projectId || project.id}</strong>
              <div className="row">
                <button className="btn btn-yellow" onClick={() => confirmAiAction()}>Xác nhận áp dụng</button>
                <button className="btn" onClick={() => setPendingAiAction(null)}>Hủy bỏ</button>
              </div>
            </div>
            <pre style={{ fontSize: 11.5, whiteSpace: 'pre-wrap', margin: 0, maxHeight: 120, overflow: 'auto' }}>
              {JSON.stringify(pendingAiAction, null, 2)}
            </pre>
          </div>
        )}

        {missingCaps.length > 0 && (
          <div className="card" style={{ borderColor: '#f59e0b', background: 'rgba(245, 158, 11, 0.08)' }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Chức năng chưa nối được:</strong>
              <button className="btn" aria-expanded={warnOpen} onClick={() => setWarnOpen((v) => !v)}>{warnOpen ? 'Thu gọn' : 'Mở ra'}</button>
            </div>
            {warnOpen && (
              <>
                {missingCaps.map((c) => <p key={c.key} style={{ margin: '4px 0 0' }}>• {c.label} — {c.reason}</p>)}
                <p style={{ margin: '4px 0 0', color: 'var(--muted)' }}>Việc cần chức năng này sẽ ở lại Sẵn sàng kèm lý do, không giả vờ đã chạy.</p>
              </>
            )}
          </div>
        )}
        {capabilities.filter((c) => c.note).map((c) => (
          <p key={c.key} className="mkt-muted" style={{ margin: '4px 0 0' }}>{c.note}</p>
        ))}

        <div className="mkt-groups">
          {(Object.keys(groups) as Array<keyof typeof groups>).map((status) => (
            <details key={status} open={status === 'running' || status === 'waiting_approval'}>
              <summary>{MARKETING_TASK_STATUS_LABEL[status]} ({groups[status].length})</summary>
              {groups[status].map((t) => (
                <button
                  key={t.id}
                  className={`mkt-task-card ${selectedTaskId === t.id ? 'selected' : ''}`}
                  onClick={() => { setSelectedTaskId(t.id); setSelectedRoleId(t.roleId); }}
                >
                  <strong>{t.title}</strong>
                  <span>{t.projectName} · {roleById(t.roleId)?.short || t.roleId} · {KIND_LABEL[t.kind] || t.kind}</span>
                  {t.waitReason && <span className="mkt-wait">Lý do chờ: {t.waitReason}</span>}
                  {t.output && <span className="mkt-out">Kết quả: {t.output.type === 'mp4' ? `MP4 — ${t.output.path || ''}` : (t.output.text || '').slice(0, 80)}</span>}
                </button>
              ))}
              {groups[status].length === 0 && <p className="mkt-empty">Không có việc.</p>}
            </details>
          ))}
        </div>

        {/* Chi tiết việc đã chọn */}
        {selectedTask && (
          <div className="card mkt-detail">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>{selectedTask.title}</strong>
              <button className="btn" onClick={() => setSelectedTaskId(null)}>Đóng</button>
            </div>
            <p>{selectedTask.projectName} · {roleById(selectedTask.roleId)?.name} · {MARKETING_TASK_STATUS_LABEL[selectedTask.status]} · Ưu tiên {selectedTask.priority}</p>
            <p>{selectedTask.detail}</p>
            <p><strong>Tiêu chí hoàn thành:</strong> {selectedTask.criteria}</p>
            {selectedTask.jobId && <p><strong>Job video (lane Muse):</strong> {selectedTask.jobId}{selectedTask.runId ? ` · lần chạy ${selectedTask.runId}` : ''}</p>}
            {selectedTask.output?.text && <details open><summary>Kết quả bàn giao</summary><pre style={{ whiteSpace: 'pre-wrap' }}>{selectedTask.output.text}</pre></details>}
            {selectedTask.output?.path && <button className="btn" onClick={() => api.openPath(selectedTask.output!.path!)}>Mở MP4</button>}
            <details><summary>Lịch sử giao việc & bàn giao ({selectedTask.history.length})</summary>
              {selectedTask.history.map((h, i) => <p key={i}>{new Date(h.at).toLocaleTimeString('vi-VN')} — {h.note}</p>)}
              {handoffsForSelected.map((h) => <p key={h.id}>Bàn giao: {roleById(h.fromRoleId)?.short} → {roleById(h.toRoleId)?.short} — {h.content}</p>)}
            </details>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {(selectedTask.kind === 'image' || selectedTask.kind === 'video') && (
                <button className="btn" onClick={() => openSceneInStudio(selectedTask, 'step3')}>Mở cảnh trong Studio</button>
              )}
              {selectedTask.kind === 'image' && selectedTask.status === 'waiting_approval' && (
                <button className="btn btn-success" onClick={() => approveAllImages(selectedTask)}>Duyệt tất cả ảnh</button>
              )}
              {selectedTask.kind === 'merge' && (
                <button className="btn" onClick={() => {
                  // Mở khung Ghép phim NGAY trong tab này (không chuyển tab,
                  // nếu không khung sẽ bị gỡ). Chỉ đổi dự án đang chọn để
                  // khung ghép dùng đúng dự án của việc.
                  if (selectedTask.projectId !== project.id) setActiveProjectId(selectedTask.projectId);
                  setMergeTaskId(mergeTaskId === selectedTask.id ? null : selectedTask.id);
                }}>Mở khung Ghép phim</button>
              )}
              {selectedTask.kind === 'script' && selectedTask.status === 'waiting_approval' && (
                <>
                  <button className="btn btn-ruby"
                    disabled={!selectedProject?.pendingAiProposals?.some(({ command }) => command.marketingTaskId === selectedTask.id)}
                    onClick={() => confirmAiAction(selectedTask.id)}>Duyệt kịch bản</button>
                  <input className="input" style={{ width: 220 }} placeholder="Lý do trả lại để sửa…" value={returnReason} onChange={(e) => setReturnReason(e.target.value)} />
                  <button className="btn" disabled={!returnReason.trim()} onClick={() => {
                    discardMarketingAiAction(selectedTask.projectId, selectedTask.id);
                    updateMarketingRoom((r) => returnTask(r, selectedTask.id, returnReason.trim(), selectedTask.criteria));
                    setReturnReason('');
                  }}>Trả lại để sửa</button>
                </>
              )}
              {selectedTask.kind === 'publish-run' && selectedTask.status === 'ready' && (
                <button className="btn btn-ruby" onClick={async () => {
                  if (!selectedProject) return;
                  const res = await runPublishTask(ctx, selectedProject, selectedTask);
                  if (!res.ok) setNotice(res.error || 'Không đăng được.');
                }}>Xác nhận đăng bài</button>
              )}
              {selectedTask.status === 'failed' && (
                <button className="btn" onClick={() => retryTask(selectedTask)}>Thử lại</button>
              )}
              {['plan', 'manager-reply', 'research', 'brief', 'copy', 'script', 'creative-review', 'campaign-track', 'channel-draft', 'analytics'].includes(selectedTask.kind) && (
                <>
                  <textarea className="textarea" style={{ width: '100%', minHeight: 64 }} placeholder="Dán kết quả chữ (ghi rõ nguồn nạp tay)…" value={manualText} onChange={(e) => setManualText(e.target.value)} />
                  <button className="btn" disabled={!manualText.trim()} onClick={() => {
                    if (!selectedProject) return;
                    const res = applyManualText(ctx, selectedProject, selectedTask, manualText);
                    if (!res.ok) setNotice(res.error || 'Không nạp được.');
                    else setManualText('');
                  }}>Nạp kết quả chữ bằng tay</button>
                </>
              )}
            </div>
            {linkedJob && (
              <div className="card agent-job">
                <strong>{linkedJob.title}</strong><div>{linkedJob.stepText}</div>
                <MuseJobActions job={linkedJob} imageMediaId={undefined} />
              </div>
            )}
            {mergeTaskId === selectedTask.id && selectedTask.kind === 'merge' && selectedProject && (
              <Step4MergeExportTab
                sceneIds={selectedTask.sceneIds?.length ? selectedTask.sceneIds : undefined}
                onExport={(path) => {
                  updateMarketingRoom((r) => completeTask(r, selectedTask.id, {
                    type: 'mp4', path, source: 'system', at: new Date().toISOString()
                  }, 'Đã xuất MP4 từ Studio'));
                  setMergeTaskId(null);
                }}
              />
            )}
          </div>
        )}

        {/* Bảng trực 10 agent */}
        <h3 style={{ marginTop: 14 }}>Bảng trực — 10 agent</h3>
        {MARKETING_GROUPS.map((g) => (
          <div key={g.id}>
            <strong>{g.name}</strong>
            {MARKETING_ROLES.filter((r) => r.group === g.id).map((role) => {
              const status = agentStatus(activeRoom, role.id);
              const agent = activeRoom.agents.find((a) => a.roleId === role.id);
              const current = agent?.currentTaskId ? activeRoom.tasks.find((t) => t.id === agent.currentTaskId) : undefined;
              return (
                <div key={role.id} className={`mkt-roster-row ${selectedRoleId === role.id ? 'selected' : ''}`} onClick={() => setSelectedRoleId(role.id)}>
                  <div>
                    <strong>{role.name}</strong>
                    <div className="mkt-muted">{current ? `Đang làm: ${current.title}` : 'Chưa có việc đang làm'}</div>
                  </div>
                  <div className="row">
                    <span className={`mkt-chip mkt-${status}`}>{AGENT_STATUS_LABEL[status]}</span>
                    <button className="btn" onClick={(e) => {
                      e.stopPropagation();
                      updateMarketingRoom((r) => setAgentAccepting(r, role.id, !agent?.accepting));
                    }}>{agent?.accepting ? 'Tạm nghỉ' : 'Bật nhận việc'}</button>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </aside>}

      {/* Thanh chia trái–giữa: kéo để đổi rộng khung Tiến độ / Phòng Marketing */}
      {roomOpen && progressOpen && (
        <div className="agent-splitter agent-splitter-left" role="separator" aria-orientation="vertical"
          aria-label="Kéo để đổi rộng khung Tiến độ và Phòng Marketing" title="Kéo để đổi rộng — bấm đúp để về mặc định"
          tabIndex={0} onPointerDown={(e) => startResize('left', e)} onKeyDown={(e) => onSplitterKey('left', e)}
          onDoubleClick={resetLayoutWidths} />
      )}

      {/* ======================= GIỮA: Phòng làm việc 2.5D ======================= */}
      {roomOpen && (
        <section className="agent-pane agent-room mkt-room" aria-label="Phòng làm việc" style={{ flex: '1 1 auto', minWidth: LAYOUT_ROOM_MIN }}>
          <div className="row agent-heading">
            <h2>Phòng Marketing</h2>
            <div className="row">
              <button className="btn" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(2)))}>Thu nhỏ</button>
              <span>{Math.round(zoom * 100)}%</span>
              <button className="btn" onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(2)))}>Phóng to</button>
              <button className="btn" onClick={() => setRoomOpen(false)}>Thu gọn</button>
            </div>
          </div>
          <div className="mkt-room-scroll">
            <div ref={roomWrapRef} className="mkt-room-inner" style={{ zoom }}>
              <svg className="mkt-lines" aria-hidden="true">
                <defs>
                  <marker id="mkt-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                    <path d="M0,0 L8,4 L0,8 z" fill="#eab308" />
                  </marker>
                </defs>
                {lines.map((l) => (
                  <g key={l.id} onClick={() => setSelectedTaskId(l.taskId)} style={{ cursor: 'pointer' }}>
                    <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="transparent" strokeWidth={14} />
                    <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="#eab308" strokeWidth={2} markerEnd="url(#mkt-arrow)" strokeDasharray="6 3" />
                    <text x={(l.x1 + l.x2) / 2} y={(l.y1 + l.y2) / 2 - 6} className="mkt-line-label">{l.label.length > 28 ? l.label.slice(0, 28) + '…' : l.label}</text>
                  </g>
                ))}
              </svg>
              <div className="mkt-desk-row mkt-desk-lead">
                {MARKETING_ROLES.filter((r) => r.group === 'lead').map((role) => (
                  <DeskCard key={role.id} roleId={role.id} room={activeRoom} selected={selectedRoleId === role.id} onSelect={() => setSelectedRoleId(role.id)} />
                ))}
              </div>
              <div className="mkt-desk-groups">
                {MARKETING_GROUPS.filter((g) => g.id !== 'lead').map((g) => (
                  <div key={g.id} className="mkt-desk-cluster">
                    <strong>{g.name}</strong>
                    {MARKETING_ROLES.filter((r) => r.group === g.id).map((role) => (
                      <DeskCard key={role.id} roleId={role.id} room={activeRoom} selected={selectedRoleId === role.id} onSelect={() => setSelectedRoleId(role.id)} />
                    ))}
                  </div>
                ))}
              </div>
              <p className="mkt-muted">Đường nối là bàn giao thật giữa các agent (mới nhất {Math.min(activeRoom.handoffs.length, 8)}). Bấm vào agent, thẻ việc hoặc đường nối để xem chi tiết.</p>
            </div>
          </div>
        </section>
      )}

      {/* Thanh chia giữa–phải: kéo để đổi rộng khung Phòng Marketing / Chat
          Trưởng phòng (khi phòng đóng thì đổi rộng khung Tiến độ / Chat). */}
      {progressOpen && <div className="agent-splitter" role="separator" aria-orientation="vertical"
        aria-label={roomOpen ? 'Kéo để đổi rộng khung Phòng Marketing và Chat Trưởng phòng' : 'Kéo để đổi rộng khung Tiến độ và Chat Trưởng phòng'}
        title="Kéo để đổi rộng — bấm đúp để về mặc định"
        tabIndex={0} onPointerDown={(e) => startResize('right', e)} onKeyDown={(e) => onSplitterKey('right', e)}
        onDoubleClick={resetLayoutWidths} />}

      {/* ======================= PHẢI: Chat Trưởng phòng ======================= */}
      <section className="agent-pane agent-chat" aria-label="Chat Trưởng phòng"
        style={roomOpen && progressOpen ? { width: rightW, flex: '0 0 auto' } : { flex: '1 1 auto', minWidth: LAYOUT_RIGHT_MIN }}>
        <div className="row agent-heading">
          <h2>Chat Trưởng phòng</h2>
          <span role="status" aria-label={providerDotLabel} title={providerDotLabel} style={{ color: providerDotReady ? '#4ade80' : '#f87171', fontSize: 12, lineHeight: 1 }}>●</span>
          <button className="btn" aria-label="Cài đặt nhà cung cấp chữ" title="Cài đặt nhà cung cấp chữ (tài khoản Muse cho agent + khóa OpenAI)" onClick={() => setSettingsOpen(true)}>⚙ Cài đặt</button>
          <div className="row agent-view-actions">
            <button className="btn" aria-expanded={progressOpen} onClick={() => setProgressOpen((value) => !value)}>
              {progressOpen ? 'Ẩn tiến độ' : 'Tiến độ'}
            </button>
            <button className="btn agent-room-toggle" aria-expanded={roomOpen} onClick={() => setRoomOpen((value) => !value)}>
              {roomOpen ? 'Ẩn sơ đồ' : 'Sơ đồ phòng'}
            </button>
          </div>
        </div>
        <div className="agent-messages" aria-live="polite">{messages.map((message, index) => (
          <div className={message.role === 'user' ? 'agent-message agent-user' : 'agent-message'} key={index}>
            <strong>{message.role === 'user' ? 'Anh' : 'Trưởng phòng'}</strong><p>{message.text}</p>
          </div>
        ))}</div>
        <div className="agent-composer">
          <label className="row" style={{ marginBottom: 6, fontSize: 12 }}>
            <input type="checkbox" checked={telexEnabled} onChange={(event) => {
              const enabled = event.target.checked;
              setTelexEnabled(enabled);
              try { localStorage.setItem('nexus:agentTelex', enabled ? 'on' : 'off'); } catch { /* bỏ qua */ }
            }} />
            Telex của Nexus
            <span className="muted">Tắt nếu dùng bộ gõ tiếng Việt của máy.</span>
          </label>
          <textarea ref={chatInputRef} lang="vi" className="textarea" aria-label="Nhập yêu cầu" placeholder="Nhập yêu cầu bằng tiếng Việt… (VD: Làm chiến dịch 2 video cho 2 dự án)" value={input} onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              const field = event.currentTarget;
              if (telexEnabled && !event.ctrlKey && !event.altKey && !event.metaKey &&
                  /^[a-z]$/i.test(event.key) && field.selectionStart === field.selectionEnd) {
                const changed = applyTelexKey(field.value, field.selectionStart, event.key);
                if (changed) {
                  event.preventDefault();
                  telexCaret.current = changed.caret;
                  setInput(changed.value);
                  return;
                }
              }
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                if (!voice.active) void sendManager(input, 'reply');
              }
            }} />
          <div className="row">
            <button className="btn" disabled={(busy && !requestedVideoDiagnosis(input)) || !input.trim() || voice.active} onClick={() => sendManager(input, 'reply')}>Gửi</button>
            <button className="btn btn-ruby" disabled={busy || !input.trim() || voice.active} onClick={() => { void sendManager(input, 'plan'); }}>Giao chiến dịch</button>
            {voice.active
              ? <><button className="btn" onClick={voice.toggleMute}>{voice.muted ? 'Bật mic' : 'Tắt mic'}</button><button className="btn btn-danger" onClick={voice.stop}>Kết thúc gọi</button></>
              : <button className="btn" disabled={busy} onClick={voice.start}>Bắt đầu gọi</button>}
            {agentMuse.busy && (
              <button className="btn btn-danger" onClick={() => { void cancelAgentMuse(); }}>Hủy yêu cầu Muse</button>
            )}
          </div>
          {(notice || busy) && <p role="status">{notice || 'Đang xử lý…'}</p>}
        </div>
      </section>

      {/* Hộp thoại Cài đặt nhà cung cấp chữ — mở từ nút ⚙ ở đầu khung chat.
          Khung chat chỉ giữ hội thoại + ô nhập; mọi cài đặt nằm ở đây. */}
      {settingsOpen && (
        <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <div className="modal-card" role="dialog" aria-label="Cài đặt nhà cung cấp chữ" onClick={(e) => e.stopPropagation()} style={{ maxHeight: '88vh', overflow: 'auto' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>Cài đặt nhà cung cấp chữ</h2>
              <button className="btn" onClick={() => setSettingsOpen(false)}>Đóng</button>
            </div>
            <h3>Đăng nhập qua trình duyệt</h3>
            <div className="row">
              <button className="btn" onClick={() => void openBrowserLogin(AI_BROWSER_LOGIN_LINKS.google)}>Tài khoản Google</button>
              <button className="btn" onClick={() => void openBrowserLogin(AI_BROWSER_LOGIN_LINKS.gemini)}>Google Gemini</button>
              <button className="btn" onClick={() => void openBrowserLogin(AI_BROWSER_LOGIN_LINKS.openai)}>OpenAI / ChatGPT</button>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <input className="input" style={{ flex: 1 }} type="url" aria-label="Trang đăng nhập AI khác"
                placeholder="Địa chỉ HTTPS của AI khác" value={browserLoginInput}
                onChange={(event) => setBrowserLoginInput(event.target.value)} />
              <button className="btn" disabled={!browserLoginInput.trim()} onClick={() => void openBrowserLogin(browserLoginInput)}>Mở trang AI</button>
            </div>
            {browserLoginMessage && <p role="status">{browserLoginMessage}</p>}
            <p className="mkt-muted">Đăng nhập web mở phiên dùng trực tiếp trên trình duyệt. Chat Trưởng phòng dùng phiên Muse trong app hoặc khóa OpenAI đã kết nối bên dưới.</p>
            <h3>Tài khoản Muse chạy agent (việc chữ của agent)</h3>
            <p>{agentMuse.ready
              ? `Đang dùng: ${agentMuse.accountName || 'tài khoản Muse cho agent'} — sẵn sàng nhận việc chữ.`
              : (agentMuse.reason || 'Chưa chọn tài khoản Muse cho agent.')}</p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => { void addAgentAccount(); }}>Thêm tài khoản Muse cho agent</button>
              <button className="btn" disabled={!agentMuse.designatedAccountId} onClick={() => { void openAgentLogin(); }}>Mở cửa sổ đăng nhập</button>
            </div>
            <p>{agentMuse.lastCheckedAt ? `Kiểm tra phiên lần cuối: ${new Date(agentMuse.lastCheckedAt).toLocaleString('vi-VN')}.` : 'Chưa kiểm tra phiên lần nào — bấm "Kiểm tra phiên" để xác minh.'}</p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <button className="btn" disabled={!agentMuse.designatedAccountId} onClick={() => { void checkAgentSession(); }}>Kiểm tra phiên</button>
              {agentMuse.busy && (
                <button className="btn btn-danger" onClick={() => { void cancelAgentMuse(); }}>Hủy yêu cầu Muse</button>
              )}
            </div>
            <label>Đổi tài khoản cho agent
              <select className="input" aria-label="Tài khoản Muse cho agent" value={agentMuse.designatedAccountId || ''} onChange={(e) => { void changeDesignation(e.target.value); }}>
                <option value="">— Chưa chọn —</option>
                {museAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}{a.isAgentAccount ? ' (đang dùng cho agent)' : ''} — {a.status}{a.enabled ? '' : ' (tạm dừng)'}</option>
                ))}
              </select>
            </label>
            <div>
              <strong>Ưu tiên nhà cung cấp chữ:</strong>
              {([['auto', 'Tự động (Muse agent trước, OpenAI dự phòng)'], ['muse', 'Chỉ Muse agent'], ['openai', 'Chỉ OpenAI']] as const).map(([v, label]) => (
                <label key={v} className="row" style={{ cursor: 'pointer' }}>
                  <input type="radio" name="provider-pref" checked={providerPref === v} onChange={() => { void changePref(v); }} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="mkt-muted">Tài khoản này tách riêng với tài khoản Muse làm video — lane video không dùng nó để tạo ảnh/clip. Đăng nhập bằng tài khoản đã có trong app, không cần đường đăng nhập riêng.</p>
            <h3>Kết nối OpenAI (dự phòng song song cho việc chữ — không bắt buộc)</h3>
            <button className="btn" onClick={() => void openBrowserLogin(AI_BROWSER_LOGIN_LINKS.openaiKeys)}>Mở trang khóa OpenAI</button>
            <label>Mô hình <input className="input" aria-label="Mô hình" value={model} onChange={(event) => setModel(event.target.value)} /></label>
            <input className="input" type="password" aria-label="Khóa OpenAI" placeholder="Khóa OpenAI" value={key} onChange={(event) => setKey(event.target.value)} />
            <button className="btn" onClick={async () => {
              const result = key.trim() ? await api.secret.set('ai.openai.apiKey', key.trim()) : { ok: true };
              if (!result.ok) return setNotice(result.error || 'Không lưu được khóa.');
              const nextModel = model.trim() || 'gpt-4.1-mini';
              await api.store.set('agent:model', nextModel);
              setModel(nextModel);
              setKey('');
              setNotice('Đã lưu cấu hình.');
              void refreshCapabilities();
            }}>Lưu cấu hình</button>
            <p className="mkt-muted">Việc chữ của agent thử tài khoản Muse cho agent trước, tự động chuyển sang khóa này khi Muse không dùng được. Ảnh/clip vẫn qua lane Muse làm video (tài khoản Muse riêng, không dùng cho agent).</p>
          </div>
        </div>
      )}

      {/* Hộp thoại Giao chiến dịch mới — mở từ nút ở bảng Tiến độ bên trái.
          Giao nhanh hơn: gõ yêu cầu vào ô nhập trong khung chat rồi bấm
          "Giao chiến dịch" (không cần mở hộp thoại này). */}
      {campaignOpen && (
        <div className="modal-backdrop" onClick={() => setCampaignOpen(false)}>
          <div className="modal-card" role="dialog" aria-label="Giao chiến dịch mới" onClick={(e) => e.stopPropagation()} style={{ maxHeight: '88vh', overflow: 'auto' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>Giao chiến dịch mới</h2>
              <button className="btn" onClick={() => setCampaignOpen(false)}>Đóng</button>
            </div>
            <label>Tiêu đề chiến dịch <input className="input" value={campTitle} onChange={(e) => setCampTitle(e.target.value)} placeholder="VD: Ra mắt bộ nỉ PLN" /></label>
            <label>Mục tiêu <input className="input" value={campGoal} onChange={(e) => setCampGoal(e.target.value)} placeholder="VD: 2 video review, mỗi video 6 cảnh" /></label>
            <div>
              <strong>Video trong chiến dịch:</strong>
              {projects.map((p) => (
                <label key={p.id} className="row" style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={!!campProjects[p.id]} onChange={(e) => setCampProjects((prev) => ({ ...prev, [p.id]: e.target.checked }))} />
                  <span>{p.name} ({p.product?.title || 'chưa đặt tên sản phẩm'}) — {p.scriptCfg?.sceneCount || 6} cảnh, {p.scriptCfg?.aspectRatio || '9:16'}</span>
                </label>
              ))}
            </div>
            <div>
              <strong>Kênh:</strong>
              {['TikTok', 'Facebook', 'YouTube'].map((c) => (
                <label key={c} className="row" style={{ cursor: 'pointer', display: 'inline-flex', marginRight: 12 }}>
                  <input type="checkbox" checked={!!campChannels[c]} onChange={(e) => setCampChannels((prev) => ({ ...prev, [c]: e.target.checked }))} />
                  <span>{c}</span>
                </label>
              ))}
            </div>
            <label className="row" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={campUseSkill} onChange={(e) => setCampUseSkill(e.target.checked)} />
              <span>Dùng skill video_production_master khi viết kịch bản</span>
            </label>
            <div className="row">
              <button className="btn btn-ruby" disabled={busy} onClick={() => { void sendManager(`Giao chiến dịch "${campTitle.trim() || 'Chiến dịch mới'}" — mục tiêu: ${campGoal.trim() || '(chưa ghi)'}.`, 'plan'); setCampaignOpen(false); }}>Giao chiến dịch cho Trưởng phòng</button>
              <button className="btn" disabled={busy} onClick={() => { planFromTemplate(); setCampaignOpen(false); }}>Lập kế hoạch theo mẫu</button>
            </div>
            <p className="mkt-muted">“Lập kế hoạch theo mẫu” dùng mẫu nội bộ có sẵn (ghi rõ nguồn mẫu), không qua nhà cung cấp AI — dùng khi cả hai nhà cung cấp chữ đều chưa sẵn sàng.</p>
          </div>
        </div>
      )}
    </div>
  );
}

/** Đối chiếu tiến độ media của việc đang chạy với cảnh thật của dự án:
 * ảnh về đủ → Chờ duyệt (giải phóng agent); clip về đủ → Hoàn tất.
 * Trả về đúng room cũ khi không có gì đổi (để khỏi render thừa). */
function deriveMediaProgress(room: any, projects: ProjectData[]): any {
  let next = room;
  for (const t of room.tasks) {
    if (t.status !== 'running') continue;
    const taskProject = projects.find((p) => p.id === t.projectId);
    if (!taskProject) continue;
    const scenes = (t.sceneIds?.length ? taskProject.scenes.filter((s) => t.sceneIds!.includes(s.id)) : taskProject.scenes);
    if (t.kind === 'image' && scenes.length > 0 && scenes.every((s) => s.imageUrl || s.imageMediaId)) {
      next = setTaskWaitingApproval(next, t.id, `Ảnh đã về đủ ${scenes.length}/${scenes.length} cảnh — chờ duyệt.`);
    } else if (t.kind === 'video' && scenes.length > 0 && scenes.every(hasSceneVideo)) {
      next = completeTask(next, t.id, {
        type: 'clip', text: `Clip đã về đủ ${scenes.length}/${scenes.length} cảnh.`, source: 'muse', at: new Date().toISOString()
      }, 'Clip đã về đủ');
    }
  }
  return next;
}

function numericTtsSpeed(speed: unknown): number {
  if (typeof speed === 'number' && Number.isFinite(speed) && speed > 0) return speed;
  if (speed === 'Nhanh') return 1.25;
  if (speed === 'Chậm rãi') return 0.85;
  return 1;
}

/** Tìm các việc đã hoàn tất/lỗi có thể dọn an toàn (không xóa việc mà
 *  việc còn lại đang phụ thuộc qua `dependsOn`). */
function findClearableTaskIds(tasks: MarketingTask[], projectFilter: string): Set<string> {
  const remove = new Set<string>(
    tasks
      .filter((t) => (projectFilter === 'all' || t.projectId === projectFilter) && (t.status === 'done' || t.status === 'failed'))
      .map((t) => t.id)
  );
  if (remove.size === 0) return remove;
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of tasks) {
      if (remove.has(t.id)) continue;
      for (const depId of t.dependsOn || []) {
        if (remove.has(depId)) {
          remove.delete(depId);
          changed = true;
        }
      }
    }
  }
  return remove;
}

function DeskCard({ roleId, room, selected, onSelect }: { roleId: string; room: any; selected: boolean; onSelect: () => void }) {
  const role = roleById(roleId)!;
  const status = agentStatus(room, roleId);
  const agent = room.agents.find((a: any) => a.roleId === roleId);
  const current = agent?.currentTaskId ? room.tasks.find((t: any) => t.id === agent.currentTaskId) : undefined;
  return (
    <article data-desk={roleId} className={`mkt-desk ${selected ? 'selected' : ''}`} onClick={onSelect}>
      <strong>{role.short}</strong>
      <div className="mkt-muted">{role.name}</div>
      <span className={`mkt-chip mkt-${status}`}>{AGENT_STATUS_LABEL[status]}</span>
      <p>{current ? current.title : status === 'paused' ? 'Tạm nghỉ' : 'Chờ giao việc'}</p>
    </article>
  );
}
