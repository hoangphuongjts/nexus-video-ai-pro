// Phòng Marketing 10 agent — logic thuần túy (không phụ thuộc Electron/React).
//
// Nguyên tắc: mọi việc của agent đều chạy thật qua chức năng Nexus đã có
// (hàng đợi/lane Muse đa tài khoản, Studio, ghép/xuất MP4, hàng đợi đăng).
// Không có agent nào "giả vờ chạy": trạng thái Hoàn tất chỉ được ghi khi
// chức năng tương ứng thực sự trả kết quả (ảnh/clip về đúng cảnh, JSON chữ
// đối chiếu đúng jobId/runId, file MP4 đã xuất, bản nháp đã lưu vào hàng
// đợi đăng). Vai trò nào chưa nối được chức năng thật thì ghi rõ trong
// bảng năng lực (xem detectCapabilities) kèm lý do.
//
// Số vai trò Marketing và số tài khoản/lượt chạy Muse là hai cấu hình độc
// lập: điều phối ở đây chỉ gán việc cho đúng vai trò; giới hạn tổng và
// theo tài khoản vẫn do hàng đợi Muse (MuseLaneModule) giữ.

export type MarketingGroup = 'lead' | 'strategy' | 'creative' | 'channel';

export interface MarketingRole {
  id: string;
  group: MarketingGroup;
  name: string;
  short: string;
  description: string;
  /** Khóa năng lực cần để chạy việc thật (xem MARKETING_CAPABILITIES). */
  capabilityKey: string;
}

export const MARKETING_ROLES: MarketingRole[] = [
  { id: 'manager', group: 'lead', name: 'Trưởng phòng Marketing', short: 'Trưởng phòng', description: 'Nhận yêu cầu, xác định mục tiêu, chia việc, phân công ban đầu, giải quyết điểm nghẽn, hỏi khi cần dữ liệu hoặc phê duyệt, tổng hợp kết quả.', capabilityKey: 'agent-provider' },
  { id: 'research', group: 'strategy', name: 'Nghiên cứu thị trường', short: 'Nghiên cứu', description: 'Phân tích sản phẩm, khách hàng và đối thủ từ dữ liệu được giao hoặc nguồn đã kết nối. Bàn giao phát hiện kèm nguồn.', capabilityKey: 'agent-provider' },
  { id: 'brand', group: 'strategy', name: 'Chiến lược thương hiệu', short: 'Thương hiệu', description: 'Xác định đối tượng, định vị, thông điệp và kênh. Bàn giao brief sáng tạo.', capabilityKey: 'agent-provider' },
  { id: 'campaign', group: 'strategy', name: 'Quản lý chiến dịch', short: 'Chiến dịch', description: 'Lập lịch, xác định các mốc duyệt, theo dõi việc phụ thuộc và báo Trưởng phòng khi có vướng mắc.', capabilityKey: 'agent-provider' },
  { id: 'creative', group: 'creative', name: 'Giám đốc sáng tạo', short: 'Sáng tạo', description: 'Phát triển ý tưởng từ brief, duyệt hướng hình ảnh và kiểm tra kịch bản, ảnh, clip, giọng đọc và MP4 trước khi bàn giao.', capabilityKey: 'agent-provider' },
  { id: 'copy', group: 'creative', name: 'Biên tập & Copywriter', short: 'Copywriter', description: 'Viết hook, CTA, tiêu đề, caption, kịch bản, phân cảnh và lời thoại. Dùng video_production_master khi được chọn.', capabilityKey: 'agent-provider' },
  { id: 'design', group: 'creative', name: 'Thiết kế hình ảnh', short: 'Thiết kế', description: 'Chuẩn bị ảnh tham chiếu, ảnh cảnh và thumbnail. Gọi luồng tạo ảnh trong Studio qua Muse, nhận kết quả về đúng cảnh.', capabilityKey: 'muse-image' },
  { id: 'video', group: 'creative', name: 'Sản xuất video', short: 'Sản xuất', description: 'Cho cảnh có ảnh đã duyệt vào hàng đợi tạo clip. Nhận clip đúng cảnh, ghép lời thoại, giọng, phụ đề và âm thanh rồi xuất MP4.', capabilityKey: 'muse-video' },
  { id: 'channel', group: 'channel', name: 'Quản lý kênh & Cộng đồng', short: 'Kênh', description: 'Chuẩn bị bản nháp bài đăng, lịch nội dung và bản nháp phản hồi theo từng kênh. Đăng thật chỉ qua xác nhận của người dùng.', capabilityKey: 'publish-queue' },
  { id: 'analytics', group: 'channel', name: 'Phân tích hiệu quả', short: 'Phân tích', description: 'Đặt KPI, tổng hợp số liệu từ nguồn đã kết nối và đề xuất việc tiếp theo. Chưa có dữ liệu thì ghi rõ nguồn hoặc chỉ số còn thiếu.', capabilityKey: 'agent-provider' }
];

export const MARKETING_GROUPS: Array<{ id: MarketingGroup; name: string }> = [
  { id: 'lead', name: 'Trưởng phòng' },
  { id: 'strategy', name: 'Chiến lược & Chiến dịch' },
  { id: 'creative', name: 'Sáng tạo & Sản xuất' },
  { id: 'channel', name: 'Kênh & Hiệu quả' }
];

export function roleById(roleId: string): MarketingRole | undefined {
  return MARKETING_ROLES.find((r) => r.id === roleId);
}

export type MarketingTaskStatus =
  | 'ready' // Sẵn sàng
  | 'running' // Đang chạy
  | 'waiting_dep' // Chờ phụ thuộc
  | 'waiting_approval' // Chờ duyệt
  | 'done' // Hoàn tất
  | 'failed'; // Gặp lỗi

export const MARKETING_TASK_STATUS_LABEL: Record<MarketingTaskStatus, string> = {
  ready: 'Sẵn sàng',
  running: 'Đang chạy',
  waiting_dep: 'Chờ phụ thuộc',
  waiting_approval: 'Chờ duyệt',
  done: 'Hoàn tất',
  failed: 'Gặp lỗi'
};

/** Loại việc — quyết định đường thực thi thật (xem marketingExecutor). */
export type MarketingTaskKind =
  | 'plan' // Trưởng phòng lập kế hoạch (việc chữ qua Muse)
  | 'manager-reply' // Trưởng phòng trả lời trong chat (việc chữ qua Muse)
  | 'research' // Phân tích thị trường (việc chữ qua Muse)
  | 'brief' // Brief sáng tạo (việc chữ qua Muse)
  | 'copy' // Hook/CTA/caption (việc chữ qua Muse)
  | 'creative-review' // Giám đốc sáng tạo duyệt kịch bản (việc chữ qua Muse)
  | 'campaign-track' // Quản lý chiến dịch lập lịch + theo dõi triển khai (việc chữ qua Muse)
  | 'script' // Kịch bản create_scenes (việc chữ qua Muse, duyệt qua pendingAiAction)
  | 'image' // Tạo ảnh cảnh (hàng đợi Muse, kind 'image')
  | 'video' // Tạo clip cảnh (hàng đợi Muse, kind 'video')
  | 'merge' // Ghép phim + xuất MP4 (Step4 Studio, FFmpeg thật)
  | 'channel-draft' // Bản nháp bài đăng (việc chữ qua Muse)
  | 'publish-draft' // Lưu bản nháp vào hàng đợi đăng (api.publish.add)
  | 'publish-run' // Đăng thật — chỉ khi người dùng xác nhận (api.publish.runNow)
  | 'analytics'; // Báo cáo KPI (việc chữ qua Muse, ghi rõ nguồn còn thiếu)

export type MarketingOutputSource = 'muse' | 'muse-agent' | 'agent' | 'manual' | 'system';

export interface MarketingTaskOutput {
  type: 'text' | 'scenes' | 'image' | 'clip' | 'mp4' | 'publish' | 'report';
  text?: string;
  url?: string;
  path?: string;
  jobId?: string;
  runId?: string;
  publishId?: string;
  source: MarketingOutputSource;
  at: string;
}

export interface MarketingTaskHistoryEntry {
  at: string;
  note: string;
}

export interface MarketingTask {
  id: string;
  projectId: string;
  projectName: string;
  roleId: string;
  kind: MarketingTaskKind;
  title: string;
  detail: string;
  priority: number; // 1 = cao nhất
  dependsOn: string[];
  criteria: string;
  status: MarketingTaskStatus;
  sceneIds?: string[];
  jobId?: string;
  runId?: string;
  /** Các job Muse còn lại của cùng một việc (vd: ảnh nhiều cảnh). */
  jobIds?: string[];
  output?: MarketingTaskOutput;
  waitReason?: string;
  /** Tạm hoãn giao lại tới thời điểm này (vd: thiếu tài khoản Muse). */
  blockedUntil?: string;
  source: MarketingOutputSource;
  useMasterSkill?: boolean;
  createdAt: string;
  updatedAt: string;
  history: MarketingTaskHistoryEntry[];
}

export interface MarketingHandoff {
  id: string;
  fromRoleId: string;
  toRoleId: string;
  projectId: string;
  taskId: string;
  title: string;
  content: string;
  outputSummary?: string;
  at: string;
}

export interface MarketingAgentState {
  roleId: string;
  accepting: boolean;
  currentTaskId?: string | null;
}

export interface MarketingRoomState {
  tasks: MarketingTask[];
  agents: MarketingAgentState[];
  handoffs: MarketingHandoff[];
  updatedAt: string;
}

/** Các loại việc chạy bằng chữ qua nhà cung cấp của tab AI Agent (không
 * qua lane video) — dùng để mở lại khi phiên agent vừa xác minh sống. */
export const MARKETING_TEXT_KINDS: MarketingTaskKind[] = [
  'plan', 'manager-reply', 'research', 'brief', 'copy', 'script',
  'creative-review', 'campaign-track', 'channel-draft', 'analytics'
];

/** Mở lại các việc chữ đang Sẵn sàng nhưng bị hoãn (blockedUntil) — gọi
 * khi một nhà cung cấp chữ vừa sẵn sàng trở lại (đăng nhập agent xong,
 * kiểm tra phiên đạt). Việc media và việc đang chạy không bị chạm tới. */
export function unblockReadyTextTasks(room: MarketingRoomState): MarketingRoomState {
  let changed = false;
  const tasks = room.tasks.map((t) => {
    if (t.status !== 'ready' || !t.blockedUntil || !MARKETING_TEXT_KINDS.includes(t.kind)) return t;
    changed = true;
    return {
      ...t,
      blockedUntil: undefined,
      waitReason: undefined,
      history: [...t.history, { at: stamp(), note: 'Nhà cung cấp chữ đã sẵn sàng trở lại — mở lại để giao ngay' }]
    };
  });
  if (!changed) return room;
  return { ...room, tasks, updatedAt: stamp() };
}

export function createEmptyRoom(): MarketingRoomState {
  return {
    tasks: [],
    agents: MARKETING_ROLES.map((r) => ({ roleId: r.id, accepting: true, currentTaskId: null })),
    handoffs: [],
    updatedAt: new Date().toISOString()
  };
}

export function normalizeRoom(raw: unknown): MarketingRoomState {
  const base = createEmptyRoom();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<MarketingRoomState>;
  const tasks = Array.isArray(r.tasks) ? (r.tasks as MarketingTask[]) : [];
  const agents = base.agents.map((def) => {
    const saved = Array.isArray(r.handoffs) ? undefined : undefined;
    void saved;
    const found = Array.isArray((r as any).agents)
      ? ((r as any).agents as MarketingAgentState[]).find((a) => a.roleId === def.roleId)
      : undefined;
    return found ? { roleId: def.roleId, accepting: found.accepting !== false, currentTaskId: found.currentTaskId ?? null } : def;
  });
  return {
    tasks,
    agents,
    handoffs: Array.isArray(r.handoffs) ? (r.handoffs as MarketingHandoff[]) : [],
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : base.updatedAt
  };
}

function stamp(): string {
  return new Date().toISOString();
}

function touch(task: MarketingTask, note?: string): MarketingTask {
  return {
    ...task,
    updatedAt: stamp(),
    history: note ? [...task.history, { at: stamp(), note }] : task.history
  };
}

// ---------------------------------------------------------------------------
// Lập kế hoạch chiến dịch (mẫu nội bộ, xác định — dùng khi Trưởng phòng
// chưa có phiên Muse, hoặc làm khung để Muse điền). Nguồn ghi rõ 'system'.
// ---------------------------------------------------------------------------

export interface CampaignVideoInput {
  projectId: string;
  projectName: string;
  title: string;
  sceneCount: number;
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:3' | '3:4';
}

export interface CampaignPlanInput {
  campaignTitle: string;
  goal: string;
  videos: CampaignVideoInput[];
  channels: string[];
  useMasterSkill: boolean;
}

let planCounter = 0;

export function buildCampaignPlan(input: CampaignPlanInput): { tasks: MarketingTask[]; summary: string } {
  const now = stamp();
  const tasks: MarketingTask[] = [];
  const mk = (
    roleId: string,
    kind: MarketingTaskKind,
    title: string,
    detail: string,
    priority: number,
    dependsOn: string[],
    criteria: string,
    projectId: string,
    projectName: string,
    sceneIds?: string[]
  ): MarketingTask => {
    planCounter += 1;
    return {
      id: `mkt-${Date.now()}-${planCounter}`,
      projectId,
      projectName,
      roleId,
      kind,
      title,
      detail,
      priority,
      dependsOn,
      criteria,
      status: dependsOn.length > 0 ? 'waiting_dep' : 'ready',
      sceneIds,
      source: 'system',
      createdAt: now,
      updatedAt: now,
      history: [{ at: now, note: 'Tạo từ kế hoạch chiến dịch' }]
    };
  };

  const firstProject = input.videos[0];
  const planTask = mk(
    'manager', 'plan',
    `Kế hoạch: ${input.campaignTitle}`,
    `Mục tiêu: ${input.goal}. Chiến dịch gồm ${input.videos.length} video: ${input.videos.map((v) => `${v.title} (${v.projectName})`).join('; ')}. Kênh: ${input.channels.join(', ') || 'chưa chọn'}.`,
    1, [], 'Kế hoạch liệt kê đủ việc theo từng vai trò, có phụ thuộc và tiêu chí hoàn thành.',
    firstProject?.projectId || '', firstProject?.projectName || ''
  );
  // Việc lập kế hoạch mẫu đã xong ngay khi tạo (nguồn nội bộ, không qua Muse).
  planTask.status = 'done';
  tasks.push(planTask);

  const copyTaskIds: string[] = [];
  for (const video of input.videos) {
    const research = mk('research', 'research', `Nghiên cứu: ${video.title}`,
      `Phân tích sản phẩm, khách hàng và đối thủ cho video "${video.title}" từ dữ liệu dự án ${video.projectName}${input.goal ? `, mục tiêu chung: ${input.goal}` : ''}. Bàn giao phát hiện kèm nguồn.`,
      1, [], 'Có ít nhất 3 phát hiện kèm nguồn dữ liệu.', video.projectId, video.projectName);
    const brief = mk('brand', 'brief', `Brief: ${video.title}`,
      `Từ kết quả nghiên cứu, xác định đối tượng, định vị, thông điệp và kênh cho video "${video.title}". Bàn giao brief sáng tạo.`,
      1, [research.id], 'Brief có đối tượng, định vị, thông điệp và kênh rõ ràng.', video.projectId, video.projectName);
    const script = mk('copy', 'script', `Kịch bản: ${video.title}`,
      `Viết kịch bản ${video.sceneCount} cảnh, tỉ lệ ${video.aspectRatio}, cho video "${video.title}" theo brief. ${input.useMasterSkill ? 'Dùng skill video_production_master.' : ''} Trả đúng JSON create_scenes qua Muse.`,
      1, [brief.id], 'Kịch bản đủ số cảnh, đúng tỉ lệ, có lời thoại theo từng nhân vật.', video.projectId, video.projectName);
    script.useMasterSkill = input.useMasterSkill;
    const review = mk('creative', 'creative-review', `Duyệt sáng tạo: ${video.title}`,
      `Giám đốc sáng tạo duyệt kịch bản của video "${video.title}": kiểm tra ý tưởng, nhịp, tính nhất quán nhân vật và khả thi sản xuất, nêu rõ điểm giữ / điểm sửa.`,
      1, [script.id], 'Có nhận xét duyệt rõ ràng: điểm giữ, điểm sửa, quyết định cho phép làm ảnh.', video.projectId, video.projectName);
    const design = mk('design', 'image', `Ảnh cảnh: ${video.title}`,
      `Tạo ảnh cho ${video.sceneCount} cảnh của video "${video.title}" qua hàng đợi Muse, nhận ảnh về đúng cảnh, chờ duyệt.`,
      2, [script.id, review.id], 'Đủ ảnh cho mọi cảnh, ảnh đã về đúng cảnh và chờ duyệt.', video.projectId, video.projectName);
    const videoTask = mk('video', 'video', `Clip: ${video.title}`,
      `Cho cảnh có ảnh đã duyệt của video "${video.title}" vào hàng đợi tạo clip qua Muse, nhận clip đúng cảnh.`,
      2, [design.id], 'Đủ clip cho mọi cảnh đã duyệt, clip về đúng cảnh.', video.projectId, video.projectName);
    const merge = mk('video', 'merge', `Ghép & xuất MP4: ${video.title}`,
      `Ghép clip, lời thoại, giọng, phụ đề và âm thanh của video "${video.title}" rồi xuất MP4 đúng tỉ lệ ${video.aspectRatio}.`,
      2, [videoTask.id], 'Có file MP4 đã xuất, đúng tỉ lệ và thứ tự cảnh.', video.projectId, video.projectName);
    tasks.push(research, brief, script, review, design, videoTask, merge);
    copyTaskIds.push(script.id);
  }

  // Quản lý chiến dịch: không phụ thuộc vào việc lập kế hoạch (việc plan
  // không được phân phối khi kế hoạch đến từ Muse), để không treo.
  const track = mk('campaign', 'campaign-track', `Điều phối triển khai: ${input.campaignTitle}`,
    `Lập lịch triển khai chiến dịch "${input.campaignTitle}" (${input.videos.length} video, kênh: ${input.channels.join(', ') || 'chưa chọn'}) và theo dõi tiến độ từng video, báo cáo điểm tắc nghẽn.`,
    2, [], 'Có lịch triển khai theo từng video/kênh và báo cáo tiến độ.', firstProject?.projectId || '', firstProject?.projectName || '');

  const draft = mk('channel', 'channel-draft', `Bản nháp bài đăng: ${input.campaignTitle}`,
    `Soạn bản nháp bài đăng, caption và lịch nội dung cho kênh ${input.channels.join(', ') || 'chưa chọn'} từ kịch bản các video.`,
    3, [...copyTaskIds], 'Có bản nháp cho từng kênh, ghi rõ nền tảng và lịch đăng.', firstProject?.projectId || '', firstProject?.projectName || '');
  const publishTasks: MarketingTask[] = [];
  const channels = input.channels.length > 0 ? input.channels : [];
  for (const channel of channels) {
    const publishDraft = mk('channel', 'publish-draft', `Lưu bản nháp vào hàng đợi đăng (${channel}): ${input.campaignTitle}`,
      `Lưu bản nháp đã duyệt cho kênh ${channel} vào hàng đợi đăng của Nexus (chưa đăng). Đăng thật chỉ khi người dùng xác nhận.`,
      3, [draft.id], `Bản nháp kênh ${channel} đã lưu trong hàng đợi đăng với đúng lịch.`, firstProject?.projectId || '', firstProject?.projectName || '');
    const publishRun = mk('channel', 'publish-run', `Đăng bài (${channel}): ${input.campaignTitle}`,
      `Đăng bài đã duyệt lên ${channel}. CHỈ chạy khi người dùng bấm xác nhận đăng trong giao diện.`,
      3, [publishDraft.id], 'Bài đã đăng hoặc người dùng đã xác nhận hoãn.', firstProject?.projectId || '', firstProject?.projectName || '');
    publishTasks.push(publishDraft, publishRun);
  }
  const analytics = mk('analytics', 'analytics', `Báo cáo hiệu quả: ${input.campaignTitle}`,
    'Đặt KPI và tổng hợp số liệu từ nguồn đã nối. Nếu chưa có dữ liệu chiến dịch, ghi rõ nguồn hoặc chỉ số còn thiếu thay vì bịa số.',
    3, [draft.id], 'Báo cáo có KPI và nguồn số liệu, hoặc ghi rõ chỉ số còn thiếu.', firstProject?.projectId || '', firstProject?.projectName || '');
  tasks.push(track, draft, ...publishTasks, analytics);
  planTask.output = { type: 'report', text: `Kế hoạch ${input.campaignTitle}: ${input.videos.length} video, ${tasks.length} đầu việc.`, source: 'system', at: now };

  const summary = `Kế hoạch "${input.campaignTitle}": ${tasks.length} đầu việc cho ${input.videos.length} video. Nghiên cứu → Brief → Kịch bản → Ảnh → Clip → Ghép MP4, sau đó bản nháp kênh, đăng (chờ xác nhận) và báo cáo hiệu quả.`;
  return { tasks, summary };
}

// ---------------------------------------------------------------------------
// Điều phối: gán việc Sẵn sàng cho agent rảnh, đúng vai trò, đang bật nhận
// việc. Giữ chỗ trong cùng một lượt duyệt đồng bộ nên hai lô thêm đồng thời
// cũng không thể nhận trùng một nhiệm vụ.
// ---------------------------------------------------------------------------

export interface AssignResult {
  room: MarketingRoomState;
  assigned: string[];
  changed: boolean;
}

export function assignReadyTasks(room: MarketingRoomState): AssignResult {
  const tasks = room.tasks.map((t) => ({ ...t }));
  const agents = room.agents.map((a) => ({ ...a }));
  const assigned: string[] = [];
  const byId = new Map(tasks.map((t) => [t.id, t]));

  // Tự mở bước tiếp theo: việc đang chờ phụ thuộc mà mọi phụ thuộc đã xong
  // thì chuyển sang Sẵn sàng — kể cả khi việc phụ thuộc hoàn tất ngoài luồng
  // (nạp thủ công, khôi phục sau khởi động lại), không chỉ qua completeTask.
  for (const task of tasks) {
    if (task.status !== 'waiting_dep') continue;
    const depsDone = task.dependsOn.every((depId) => byId.get(depId)?.status === 'done');
    if (!depsDone) continue;
    task.status = 'ready';
    task.waitReason = undefined;
    task.history = [...task.history, { at: stamp(), note: 'Phụ thuộc đã xong — mở bước tiếp theo' }];
  }

  const ordered = [...tasks]
    .filter((t) => t.status === 'ready')
    .filter((t) => !t.blockedUntil || Date.parse(t.blockedUntil) <= Date.now())
    .sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt));

  for (const task of ordered) {
    const depsDone = task.dependsOn.every((depId) => byId.get(depId)?.status === 'done');
    if (!depsDone) {
      task.status = 'waiting_dep';
      task.waitReason = 'Chờ việc phụ thuộc hoàn tất';
      continue;
    }
    const agent = agents.find((a) => a.roleId === task.roleId);
    if (!agent || !agent.accepting || agent.currentTaskId) continue;
    agent.currentTaskId = task.id;
    task.status = 'running';
    task.waitReason = undefined;
    task.history = [...task.history, { at: stamp(), note: `Đã giao cho ${roleById(task.roleId)?.name || task.roleId}` }];
    assigned.push(task.id);
  }

  if (assigned.length === 0 && !tasks.some((t, i) => t.status !== room.tasks[i]?.status)) {
    return { room, assigned, changed: false };
  }
  const next: MarketingRoomState = { ...room, tasks, agents, updatedAt: stamp() };
  return { room: next, assigned, changed: true };
}

export function completeTask(
  room: MarketingRoomState,
  taskId: string,
  output: MarketingTaskOutput,
  note?: string
): MarketingRoomState {
  const tasks = room.tasks.map((t) => ({ ...t }));
  const agents = room.agents.map((a) => ({ ...a }));
  const task = tasks.find((t) => t.id === taskId);
  if (!task || task.status === 'done') return room;
  task.status = 'done';
  task.output = output;
  task.waitReason = undefined;
  task.history = [...task.history, { at: stamp(), note: note || 'Hoàn tất' }];
  const agent = agents.find((a) => a.currentTaskId === taskId);
  if (agent) agent.currentTaskId = null;

  const handoffs = [...room.handoffs];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const next of tasks) {
    if (!next.dependsOn.includes(taskId)) continue;
    const depsDone = next.dependsOn.every((depId) => byId.get(depId)?.status === 'done');
    if (next.status === 'waiting_dep' && depsDone) {
      next.status = 'ready';
      next.waitReason = undefined;
      next.history = [...next.history, { at: stamp(), note: `Mở khóa nhờ "${task.title}" hoàn tất` }];
    }
    handoffs.push({
      id: `ho-${Date.now()}-${handoffs.length}`,
      fromRoleId: task.roleId,
      toRoleId: next.roleId,
      projectId: next.projectId,
      taskId: next.id,
      title: task.title,
      content: output.text ? output.text.slice(0, 500) : `Bàn giao từ "${task.title}"`,
      outputSummary: output.type === 'mp4' ? `MP4: ${output.path || ''}` : output.type === 'text' || output.type === 'report' ? (output.text || '').slice(0, 200) : undefined,
      at: stamp()
    });
  }
  return { ...room, tasks, agents, handoffs, updatedAt: stamp() };
}

export function failTask(room: MarketingRoomState, taskId: string, reason: string): MarketingRoomState {
  const tasks = room.tasks.map((t) => ({ ...t }));
  const agents = room.agents.map((a) => ({ ...a }));
  const task = tasks.find((t) => t.id === taskId);
  if (!task || task.status === 'done') return room;
  task.status = 'failed';
  task.waitReason = reason;
  task.history = [...task.history, { at: stamp(), note: `Gặp lỗi: ${reason}` }];
  const agent = agents.find((a) => a.currentTaskId === taskId);
  if (agent) agent.currentTaskId = null;
  return { ...room, tasks, agents, updatedAt: stamp() };
}

/** Trả việc để sửa: ghi rõ lý do, người nhận và tiêu chí cần đạt. */
export function returnTask(room: MarketingRoomState, taskId: string, reason: string, criteria: string): MarketingRoomState {
  const tasks = room.tasks.map((t) => ({ ...t }));
  const agents = room.agents.map((a) => ({ ...a }));
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return room;
  task.status = 'ready';
  task.waitReason = `Trả lại để sửa: ${reason}`;
  task.criteria = criteria || task.criteria;
  task.output = undefined;
  task.history = [...task.history, { at: stamp(), note: `Trả lại để sửa — ${reason}. Tiêu chí: ${criteria}` }];
  // Giải phóng agent để bộ điều phối giao lại việc (kể cả việc này) ở lượt sau.
  const agent = agents.find((a) => a.currentTaskId === taskId);
  if (agent) agent.currentTaskId = null;
  return { ...room, tasks, agents, updatedAt: stamp() };
}

export function setTaskWaitingApproval(room: MarketingRoomState, taskId: string, note: string): MarketingRoomState {
  const tasks = room.tasks.map((t) => ({ ...t }));
  const agents = room.agents.map((a) => ({ ...a }));
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return room;
  task.status = 'waiting_approval';
  task.waitReason = note;
  task.history = [...task.history, { at: stamp(), note }];
  // Việc chờ duyệt thì giải phóng agent để nhận việc phù hợp khác (ca 2:
  // ảnh A chờ duyệt, agent thiết kế rảnh nhận việc B) — việc chờ vẫn được
  // theo dõi, và khi duyệt xong completeTask sẽ mở khóa việc tiếp theo.
  const agent = agents.find((a) => a.currentTaskId === taskId);
  if (agent) agent.currentTaskId = null;
  return { ...room, tasks, agents, updatedAt: stamp() };
}

/**
 * Gộp nhiều phòng (vd: phòng riêng từng dự án của bản cũ) thành MỘT phòng
 * chung cho mọi dự án: việc gộp theo id (không trùng), bàn giao gộp theo
 * id, agent lấy từ phòng đầu tiên có đủ 10 vai trò.
 */
export function mergeRooms(rooms: MarketingRoomState[]): MarketingRoomState {
  const base = createEmptyRoom();
  const seenTasks = new Set<string>();
  const seenHandoffs = new Set<string>();
  const tasks: MarketingTask[] = [];
  const handoffs: MarketingHandoff[] = [];
  for (const room of rooms) {
    const norm = normalizeRoom(room);
    for (const t of norm.tasks) {
      if (seenTasks.has(t.id)) continue;
      seenTasks.add(t.id);
      tasks.push(t);
    }
    for (const h of norm.handoffs) {
      if (seenHandoffs.has(h.id)) continue;
      seenHandoffs.add(h.id);
      handoffs.push(h);
    }
  }
  const withAgents = rooms.map((r) => normalizeRoom(r)).find((r) => r.agents.length >= MARKETING_ROLES.length);
  const agents = withAgents ? withAgents.agents.map((a) => ({ ...a })) : base.agents;
  // Agent đang giữ việc đã gộp thì giữ nguyên; agent giữ việc không còn
  // trong phòng gộp thì giải phóng để khỏi kẹt.
  for (const a of agents) {
    if (a.currentTaskId && !seenTasks.has(a.currentTaskId)) a.currentTaskId = null;
  }
  return { tasks, agents, handoffs, updatedAt: stamp() };
}

export function setAgentAccepting(room: MarketingRoomState, roleId: string, accepting: boolean): MarketingRoomState {
  const agents = room.agents.map((a) => (a.roleId === roleId ? { ...a, accepting } : a));
  return { ...room, agents, updatedAt: stamp() };
}

export function agentStatus(room: MarketingRoomState, roleId: string): 'running' | 'idle' | 'waiting' | 'paused' {
  const agent = room.agents.find((a) => a.roleId === roleId);
  if (!agent) return 'paused';
  // Việc đang chạy tiếp tục được theo dõi kể cả khi agent đã tạm nghỉ nhận việc mới.
  if (agent.currentTaskId) return 'running';
  if (!agent.accepting) return 'paused';
  const hasWaiting = room.tasks.some((t) => t.roleId === roleId && (t.status === 'waiting_dep' || t.status === 'waiting_approval'));
  if (hasWaiting) return 'waiting';
  return 'idle';
}

export const AGENT_STATUS_LABEL: Record<'running' | 'idle' | 'waiting' | 'paused', string> = {
  running: 'Đang chạy',
  idle: 'Rảnh · có thể nhận việc',
  waiting: 'Đang chờ',
  paused: 'Tạm nghỉ · không nhận việc'
};

export function taskGroups(room: MarketingRoomState): Record<MarketingTaskStatus, MarketingTask[]> {
  const groups: Record<MarketingTaskStatus, MarketingTask[]> = {
    ready: [], running: [], waiting_dep: [], waiting_approval: [], done: [], failed: []
  };
  for (const t of room.tasks) groups[t.status].push(t);
  return groups;
}

// ---------------------------------------------------------------------------
// Đối chiếu sau khi mở lại app: việc Đang chạy phải đối chiếu với job hiện
// có trước khi tiếp tục để tránh gửi trùng. Agent tạm nghỉ không nhận việc
// mới, việc đã chạy tiếp tục được theo dõi.
// ---------------------------------------------------------------------------

export interface LiveJobRef {
  jobId: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'canceled' | 'interrupted';
}

export function reconcileRoomOnRestart(room: MarketingRoomState, liveJobs: LiveJobRef[]): MarketingRoomState {
  const byJob = new Map(liveJobs.map((j) => [j.jobId, j.status]));
  let changed = false;
  const tasks = room.tasks.map((t) => {
    if (t.status !== 'running' || !t.jobId) return t;
    const live = byJob.get(t.jobId);
    if (live === 'queued' || live === 'running') return t;
    changed = true;
    const reason = !live
      ? 'Mất liên kết job sau khi mở lại app — thử lại để gửi mới, không gửi trùng.'
      : live === 'done'
        ? 'Job Muse đã xong nhưng chưa nhận được kết quả — thử lại hoặc nạp tay.'
        : `Job đã ${live === 'failed' ? 'lỗi' : live === 'canceled' ? 'bị hủy' : 'gián đoạn'} khi app tắt — thử lại.`;
    return touch({ ...t, status: 'failed', waitReason: reason }, `Đối chiếu sau mở lại app: ${reason}`);
  });
  const agents = room.agents.map((a) => {
    if (!a.currentTaskId) return a;
    const task = tasks.find((t) => t.id === a.currentTaskId);
    if (task && task.status === 'running') return a;
    changed = true;
    return { ...a, currentTaskId: null };
  });
  if (!changed) return room;
  return { ...room, tasks, agents, updatedAt: stamp() };
}

// ---------------------------------------------------------------------------
// Bảng năng lực: vai trò nào nối được chức năng thật, vai trò nào còn thiếu.
//
// RANH GIỚI (đính chính 30/11/2026): việc chữ của agent chạy bằng hệ agent
// của tab AI Agent (nhà cung cấp AI đã cấu hình cho tab); lane Muse chỉ
// làm video (ảnh/clip). Hai bên không dùng chung tài khoản/phiên/đường chạy.
// ---------------------------------------------------------------------------
export interface CapabilityInput {
  /** Khóa OpenAI của tab AI Agent (nhà cung cấp dự phòng). */
  agentProviderReady: boolean;
  agentProviderReason?: string;
  /** Tài khoản Muse RIÊNG cho agent (nhà cung cấp ưu tiên mặc định). */
  agentMuseReady?: boolean;
  agentMuseReason?: string;
  museReady: boolean;
  museReason?: string;
  publishReady: boolean;
  publishReason?: string;
  hasMetrics: boolean;
  metricsReason?: string;
}

export interface CapabilityState {
  key: string;
  label: string;
  state: 'ok' | 'missing' | 'confirm';
  reason?: string;
  /** Ghi chú khi năng lực vẫn dùng được nhưng thiếu một nhánh (vd: chỉ còn
   * một trong hai nhà cung cấp chữ) — hiển thị mờ, không chặn việc. */
  note?: string;
}

export function detectCapabilities(input: CapabilityInput): CapabilityState[] {
  // Việc chữ của agent chạy SONG SONG hai nhà cung cấp (quyết định 2/12/2026):
  // tài khoản Muse riêng cho agent (ưu tiên) + khóa OpenAI (dự phòng).
  // Chỉ chặn khi CẢ HAI đều thiếu; thiếu một thì ghi chú rõ thiếu cái nào.
  const museReady = input.agentMuseReady === true;
  const providerReady = input.agentProviderReady === true;
  const agentTextOk = museReady || providerReady;
  const agentTextReason = !agentTextOk
    ? `Việc chữ của agent chưa có nhà cung cấp nào: ${input.agentMuseReason || 'chưa chọn tài khoản Muse cho agent'}; ${input.agentProviderReason || 'chưa cấu hình khóa OpenAI'}. Chọn một trong hai trong tab AI Agent.`
    : undefined;
  const agentTextNote = agentTextOk && (!museReady || !providerReady)
    ? (!museReady
      ? `Việc chữ đang chạy bằng khóa OpenAI (dự phòng). ${input.agentMuseReason || 'Tài khoản Muse cho agent chưa sẵn sàng.'}`
      : `Việc chữ đang chạy bằng tài khoản Muse cho agent. ${input.agentProviderReason || 'Khóa OpenAI chưa cấu hình (dự phòng).'}`)
    : undefined;
  return [
    { key: 'agent-provider', label: 'Việc chữ của agent (nghiên cứu, brief, copy, kịch bản) — tài khoản Muse cho agent hoặc khóa OpenAI', state: agentTextOk ? 'ok' : 'missing', reason: agentTextReason, note: agentTextNote },
    { key: 'muse-image', label: 'Tạo ảnh qua lane Muse (video)', state: input.museReady ? 'ok' : 'missing', reason: input.museReady ? undefined : (input.museReason || 'Chưa có tài khoản Muse sẵn sàng — mở ngăn Muse và đăng nhập tài khoản.') },
    { key: 'muse-video', label: 'Tạo clip qua lane Muse (video)', state: input.museReady ? 'ok' : 'missing', reason: input.museReady ? undefined : (input.museReason || 'Chưa có tài khoản Muse sẵn sàng — mở ngăn Muse và đăng nhập tài khoản.') },
    { key: 'studio-merge', label: 'Ghép phim & xuất MP4 (Studio + FFmpeg)', state: 'ok' },
    { key: 'publish-queue', label: 'Lưu bản nháp vào hàng đợi đăng', state: input.publishReady ? 'ok' : 'missing', reason: input.publishReady ? undefined : (input.publishReason || 'Chưa nối hàng đợi đăng.') },
    { key: 'publish-run', label: 'Đăng thật lên kênh', state: 'confirm', reason: 'Chỉ đăng khi người dùng bấm xác nhận trong giao diện; cần tài khoản nền tảng đã nối.' },
    { key: 'analytics-data', label: 'Số liệu chiến dịch (KPI)', state: input.hasMetrics ? 'ok' : 'missing', reason: input.hasMetrics ? undefined : (input.metricsReason || 'Chưa có dữ liệu chiến dịch — báo cáo sẽ ghi rõ chỉ số còn thiếu thay vì bịa số.') }
  ];
}

