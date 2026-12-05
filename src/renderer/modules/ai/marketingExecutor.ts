// Bộ thực thi phòng Marketing — nối từng việc với chức năng thật của Nexus.
//
// RANH GIỚI KIẾN TRÚC (đính chính 30/11/2026, cập nhật 2/12/2026): Muse làm
// video và agent Marketing là HAI HỆ RIÊNG, không dùng chung tài khoản,
// phiên hay đường chạy.
// - Lớp agent (nghiên cứu, brief, copy, kịch bản, bản nháp kênh, báo cáo,
//   trả lời Trưởng phòng): chạy SONG SONG hai nhà cung cấp (quyết định của
//   anh 2/12/2026) — (1) tài khoản Muse RIÊNG cho agent
//   (api.museAgent.chat, MuseAgentModule, ưu tiên mặc định), (2) khóa
//   OpenAI qua api.agentChat (dự phòng tự động). Kết quả trả về trực tiếp,
//   không qua lane Muse. Việc chữ không bao giờ đi qua lane video.
// - Cầu nối video (tạo ảnh, tạo clip): vẫn qua hàng đợi/lane Muse đa tài
//   khoản hiện có (queueMuseScenes), bàn giao CHỈ qua job trong hàng đợi —
//   jobId/runId, kết quả về đúng cảnh/dự án nhờ đối chiếu nghiêm ngặt.
//   Lane video KHÔNG chạy việc agent, tài khoản Muse làm video KHÔNG dùng
//   để đăng nhập hay chạy agent; tài khoản agent cũng KHÔNG được lane video
//   dùng (MuseLaneModule tự bỏ qua khi điều phối).
// - Ghép và xuất MP4 dùng Step4 Studio. Đăng bài chỉ qua api.publish.runNow
//   khi người dùng xác nhận.
//
// Trạng thái Hoàn tất chỉ ghi khi chức năng tương ứng thực sự trả kết quả.

import {
  buildCampaignPlan,
  completeTask,
  failTask,
  roleById,
  setTaskWaitingApproval,
  type CampaignPlanInput,
  type MarketingRoomState,
  type MarketingTask
} from '../../../shared/marketingRoom';
import { dialogueReviewInstruction, hasSceneVideo } from '../../../shared/projectState';
import type { CharacterRef, ProjectData } from '../../core/AppContext';
import { queueMuseScenes } from '../workflow/museSceneJobs';

// Phòng Marketing là MỘT phòng chung cho mọi dự án: 10 agent dùng chung,
// việc nào cũng mang mã dự án. Nhờ vậy agent rảnh ở dự án A nhận được việc
// phù hợp từ dự án B (ca 2), thay vì mỗi dự án một phòng riêng.
export interface MarketingCtx {
  api: any;
  characters: CharacterRef[];
  /** Mô hình của nhà cung cấp AI đã cấu hình cho tab AI Agent. */
  model: string;
  updateProjectById: (id: string, updater: (p: ProjectData) => ProjectData) => void;
  setPendingAiAction: (a: any) => void;
  confirmAiAction: () => void;
  addLog: (msg: string, level?: 'info' | 'warning' | 'error') => void;
  appendChat: (projectId: string, msg: { role: 'user' | 'assistant'; text: string }) => void;
  /** Phòng chung hiện tại (đọc từ state của AppContext). */
  getRoom: () => MarketingRoomState;
  /** Cập nhật phòng chung (ghi state + lưu xuống đĩa). */
  updateRoom: (updater: (r: MarketingRoomState) => MarketingRoomState) => void;
  getProjectById: (id: string) => ProjectData | undefined;
}

function findTask(room: MarketingRoomState, taskId: string): MarketingTask | undefined {
  return room.tasks.find((t) => t.id === taskId);
}

/** Tài khoản Muse làm video sẵn sàng = đang bật và không ở trạng thái bị
 * chặn gửi. Tài khoản đã chỉ định cho agent KHÔNG tính vào đây (hai loại
 * tài khoản tách riêng). */
export async function checkMuseReady(api: any): Promise<{ ready: boolean; reason?: string }> {
  try {
    const state = await api?.museAccounts?.getState?.();
    const accounts: any[] = Array.isArray(state?.accounts) ? state.accounts : [];
    const agentState = await api?.museAgent?.getState?.().catch(() => undefined);
    const agentId = agentState?.designatedAccountId;
    const blocked = new Set(['paused', 'quota', 'need_login', 'error']);
    const usable = accounts.filter((a) => a?.id !== agentId && a?.enabled && !blocked.has(String(a?.status || '')));
    if (usable.length > 0) return { ready: true };
    if (accounts.filter((a) => a?.id !== agentId).length === 0) {
      return { ready: false, reason: 'Chưa có tài khoản Muse làm video nào trong app — mở ngăn Muse và thêm tài khoản.' };
    }
    return { ready: false, reason: 'Tài khoản Muse làm video chưa sẵn sàng (đang tạm dừng, hết lượt, cần đăng nhập hoặc lỗi) — kiểm tra trong ngăn Muse.' };
  } catch (err: any) {
    return { ready: false, reason: `Không đọc được trạng thái tài khoản Muse: ${err?.message || 'lỗi không rõ'}` };
  }
}

export function projectContextText(project: ProjectData, characters: CharacterRef[]): string {
  const cast = (project.castCharacterIds || [])
    .map((id) => characters.find((c) => c.id === id)?.name)
    .filter(Boolean);
  const lines = [
    `Dự án: ${project.name}`,
    `Sản phẩm: ${project.product?.title || '(chưa đặt tên)'}${project.product?.price ? ` — ${project.product.price}` : ''}`,
    project.product?.description ? `Mô tả sản phẩm: ${project.product.description}` : '',
    `Tỉ lệ: ${project.scriptCfg?.aspectRatio || '9:16'} · Ngôn ngữ thoại: ${project.scriptCfg?.language || 'Tiếng Việt'} · Số cảnh: ${project.scriptCfg?.sceneCount || project.scenes?.length || 0}`,
    cast.length ? `Nhân vật: ${cast.join(', ')}` : '',
    project.scenes?.length
      ? `Cảnh hiện có: ${project.scenes.map((s) => `#${s.index} ${s.imageApproved ? '[ảnh đã duyệt]' : s.imageUrl ? '[có ảnh, chưa duyệt]' : '[chưa có ảnh]'}${hasSceneVideo(s) ? ' [có clip]' : ''}`).join('; ')}`
      : 'Chưa có cảnh nào.'
  ];
  return lines.filter(Boolean).join('\n');
}

async function masterSkillContent(api: any): Promise<string> {
  try {
    const skills: any[] = await api?.ai?.skillsList?.();
    const master = Array.isArray(skills) ? skills.find((s) => s.id === 'video_production_master' && s.enabled) : undefined;
    return typeof master?.content === 'string' ? master.content.slice(0, 8000) : '';
  } catch {
    return '';
  }
}

/** Nhà cung cấp AI của tab AI Agent đã cấu hình khóa chưa (chỉ kiểm tra
 * có/không, không đọc giá trị khóa). Tính hợp lệ của khóa chỉ chứng minh
 * được khi gọi thật — lỗi 401 sẽ báo rõ ở lần gọi đó. */
export async function checkAgentProvider(api: any): Promise<{ ready: boolean; reason?: string }> {
  try {
    const has = await api?.secret?.has?.('ai.openai.apiKey');
    if (has) return { ready: true };
    return { ready: false, reason: 'Chưa cấu hình khóa OpenAI trong tab AI Agent — mở mục Kết nối OpenAI để nhập khóa, rồi giao lại việc.' };
  } catch (err: any) {
    return { ready: false, reason: `Không kiểm tra được cấu hình nhà cung cấp AI: ${err?.message || 'lỗi không rõ'}` };
  }
}

/** Ưu tiên nhà cung cấp chữ của agent (người dùng chọn trong tab AI Agent,
 * lưu ở ConfigStore 'agent:providerPreference'): 'auto' = thử tài khoản
 * Muse cho agent trước, tự động chuyển sang OpenAI khi Muse không dùng
 * được; 'muse' = chỉ Muse agent; 'openai' = chỉ OpenAI. */
export type AgentProviderPreference = 'auto' | 'muse' | 'openai';

export async function getProviderPreference(api: any): Promise<AgentProviderPreference> {
  try {
    const saved = await api?.store?.get?.('agent:providerPreference');
    if (saved === 'muse' || saved === 'openai' || saved === 'auto') return saved;
  } catch { /* mặc định auto */ }
  return 'auto';
}

/** Tài khoản Muse RIÊNG cho agent đã chọn và sẵn sàng chưa. */
export async function checkAgentMuse(api: any): Promise<{ ready: boolean; reason?: string; accountName?: string; lastCheckedAt?: string }> {
  try {
    const state = await api?.museAgent?.getState?.();
    if (!state) {
      return { ready: false, reason: 'Phiên bản app chưa có đường Muse cho agent — cập nhật app rồi giao lại việc.' };
    }
    if (state.ready) return { ready: true, accountName: state.account?.name, lastCheckedAt: state.lastCheckedAt };
    return { ready: false, reason: state.reason || 'Tài khoản Muse cho agent chưa sẵn sàng.', accountName: state.account?.name, lastCheckedAt: state.lastCheckedAt };
  } catch (err: any) {
    return { ready: false, reason: `Không kiểm tra được tài khoản Muse cho agent: ${err?.message || 'lỗi không rõ'}` };
  }
}

/** Lời nhắc gửi cho agent của tab AI Agent (không qua lane Muse). */
export function buildAgentTextPrompt(task: MarketingTask, projectContext: string): string {
  const role = roleById(task.roleId);
  const header = [
    `Bạn là ${role?.name || task.roleId} trong phòng Marketing của Nexus Video AI Pro.`,
    `Nhiệm vụ: ${task.title}`,
    task.detail,
    `Tiêu chí hoàn thành: ${task.criteria}`,
    projectContext ? `Dữ liệu dự án:\n${projectContext}` : ''
  ].filter(Boolean).join('\n');
  const format = task.kind === 'plan'
    ? '\nTrả lời bằng ĐÚNG MỘT đối tượng JSON, không thêm chữ ngoài JSON: {"campaignTitle": "...", "goal": "...", "videos": [{"projectId": "...", "projectName": "...", "title": "...", "sceneCount": 6, "aspectRatio": "9:16"}], "channels": ["TikTok"], "useMasterSkill": false} — chỉ dùng projectId có trong dữ liệu dự án gửi kèm.'
    : '\nTrả lời bằng tiếng Việt, đầy đủ nội dung bàn giao của nhiệm vụ này.';
  return `${header}${format}`;
}

/** Chạy một việc chữ bằng một trong hai nhà cung cấp song song (quyết định
 * 2/12/2026): tài khoản Muse riêng cho agent trước (mặc định), tự động
 * chuyển sang OpenAI khi Muse agent chưa đăng nhập, đang bận, lỗi hoặc
 * timeout. Người dùng chọn ưu tiên trong tab AI Agent (Tự động / Chỉ Muse
 * agent / Chỉ OpenAI). Kết quả trả về trực tiếp rồi áp dụng ngay — không
 * qua lane Muse, không có jobId. Cả hai nhà cung cấp đều thiếu/lỗi thì trả
 * về dạng `missing` để việc quay lại Sẵn sàng kèm lý do thật và được giao
 * lại sau 60 giây, thay vì đánh lỗi vội. */
export async function runAgentTextTask(
  ctx: MarketingCtx,
  project: ProjectData,
  task: MarketingTask
): Promise<{ ok: boolean; error?: string; missing?: string }> {
  const isScript = task.kind === 'script';
  let prompt = buildAgentTextPrompt(task, projectContextText(project, ctx.characters));
  if (isScript) {
    const instructions = project.scriptCfg?.hasDialogue === false
      ? 'Dự án không có thoại. Mọi cảnh phải trả dialogue rỗng và dialogueLines là mảng rỗng.'
      : dialogueReviewInstruction(project.scriptCfg || {});
    if (instructions) prompt += `\n\n${instructions}`;
    const castIds = project.castCharacterIds || [];
    prompt += castIds.length ? `\nMã nhân vật được dùng: ${JSON.stringify(castIds)}.`
      : '\nChưa có nhân vật trong thư viện được chọn. Dùng characterIds rỗng và bỏ speakerId.';
  }
  if (task.kind === 'analytics') {
    const metrics = await metricsContext(ctx.api);
    prompt += `\n\nSố liệu hiện có:\n${metrics}\nNếu thiếu dữ liệu, báo cáo phải ghi rõ nguồn hoặc chỉ số còn thiếu, không bịa số.`;
  }
  if (task.useMasterSkill && !isScript) {
    // Việc kịch bản: agentChat (role script) đã tự kèm skill đang bật.
    const skill = await masterSkillContent(ctx.api);
    if (skill) prompt += `\n\nSkill video_production_master (áp dụng khi viết):\n${skill}`;
  }

  const preference = await getProviderPreference(ctx.api);
  const failures: string[] = [];
  // 1. Tài khoản Muse cho agent (trừ khi người dùng chọn chỉ OpenAI).
  if (preference !== 'openai') {
    const muse = await checkAgentMuse(ctx.api);
    if (muse.ready) {
      setTaskRunning(ctx, task.id, { waitReason: 'Đang chờ tài khoản Muse cho agent trả lời…' });
      try {
        const res = await ctx.api.museAgent.chat(prompt, task.kind === 'manager-reply' ? { timeoutMs: 90_000 } : undefined);
        if (res?.ok) {
          const content = String(res.text || '').trim();
          if (content) return applyAgentChatText(ctx, project, task, content, 'muse-agent');
          failures.push('Tài khoản Muse cho agent trả về nội dung trống.');
        } else {
          failures.push(res?.error || 'Tài khoản Muse cho agent không trả kết quả.');
        }
      } catch (err: any) {
        failures.push(err?.message || 'Không gọi được tài khoản Muse cho agent.');
      }
      // Chọn "chỉ Muse agent": không chuyển sang OpenAI, giữ lý do thật.
      if (preference === 'muse') {
        return { ok: false, missing: failures.join(' ') };
      }
      // Tự động: chuyển sang OpenAI, ghi rõ lý do chuyển trong log.
      ctx.addLog(`[Phòng Marketing] Muse agent không phục vụ được ("${task.title}"): ${failures[failures.length - 1]} — chuyển sang OpenAI.`);
    } else {
      failures.push(muse.reason || 'Tài khoản Muse cho agent chưa sẵn sàng.');
      if (preference === 'muse') {
        return { ok: false, missing: failures.join(' ') };
      }
    }
  }
  // 2. OpenAI qua agentChat (dự phòng tự động, hoặc nhà cung cấp duy nhất
  // khi người dùng chọn chỉ OpenAI). Tới được đây nghĩa là preference là
  // 'auto' (Muse agent vừa lỗi/chưa sẵn sàng) hoặc 'openai' — trường hợp
  // 'muse' đã trả về ở trên nên không cần kiểm tra lại.
  {
    const provider = await checkAgentProvider(ctx.api);
    if (!provider.ready) {
      failures.push(provider.reason || 'Chưa cấu hình khóa OpenAI.');
      return { ok: false, missing: failures.join(' ') };
    }
    setTaskRunning(ctx, task.id, { waitReason: 'Đang chờ OpenAI trả lời…' });
    try {
      const res = await ctx.api.agentChat({
        model: (ctx.model || 'gpt-4.1-mini').trim(),
        role: isScript ? 'script' : 'coordinator',
        messages: [{ role: 'user', text: prompt }]
      });
      if (!res?.ok) {
        failures.push(res?.error || 'OpenAI không trả kết quả.');
        return { ok: false, missing: failures.join(' ') };
      }
      const content = String(res.text || '').trim();
      if (!content) {
        failures.push('OpenAI trả về nội dung trống.');
        return { ok: false, missing: failures.join(' ') };
      }
      return applyAgentChatText(ctx, project, task, content, 'agent');
    } catch (err: any) {
      failures.push(err?.message || 'Không gọi được OpenAI.');
      return { ok: false, missing: failures.join(' ') };
    }
  }
  return { ok: false, missing: failures.join(' ') || 'Chưa có nhà cung cấp chữ cho agent.' };
}

function setTaskRunning(ctx: MarketingCtx, taskId: string, patch: Partial<MarketingTask>): void {
  ctx.updateRoom((room) => ({
    ...room,
    tasks: room.tasks.map((t) => (t.id === taskId ? { ...t, ...patch, status: 'running' as const, updatedAt: new Date().toISOString() } : t))
  }));
}

/** Thực thi một việc theo đúng loại của nó. */
export async function executeMarketingTask(
  ctx: MarketingCtx,
  project: ProjectData,
  task: MarketingTask
): Promise<{ ok: boolean; error?: string; missing?: string }> {
  const room = ctx.getRoom();

  if (task.kind === 'image' || task.kind === 'video') {
    const ready = await checkMuseReady(ctx.api);
    if (!ready.ready) return { ok: false, missing: ready.reason };
    const scenes = (task.sceneIds?.length ? project.scenes.filter((s) => task.sceneIds!.includes(s.id)) : project.scenes);
    const targets = task.kind === 'image'
      ? scenes.filter((s) => !s.imageUrl && !s.imageMediaId)
      : scenes.filter((s) => s.imageApproved && (s.imageUrl || s.imageMediaId) && !hasSceneVideo(s));
    if (targets.length === 0) {
      return { ok: false, error: task.kind === 'image' ? 'Không còn cảnh nào cần tạo ảnh.' : 'Chưa có cảnh nào đủ điều kiện tạo clip (cần ảnh đã duyệt).' };
    }
    try {
      const { count, jobIds } = await queueMuseScenes(ctx.api, project, ctx.characters, targets, task.kind, ctx.updateProjectById);
      if (!count) return { ok: false, error: 'Các cảnh đã có tác vụ đang xử lý.' };
      setTaskRunning(ctx, task.id, {
        jobId: jobIds[0], jobIds, sceneIds: targets.map((s) => s.id),
        waitReason: undefined
      });
      ctx.addLog(`[Phòng Marketing] Đã xếp hàng ${count} tác vụ Muse cho "${task.title}".`);
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Không xếp được hàng đợi Muse.' };
    }
  }

  if (task.kind === 'merge') {
    // Ghép phim chạy trong khung Step4 của giao diện (người dùng bấm Ghép &
    // xuất). Ở đây chỉ đánh dấu việc bắt đầu chạy để agent khỏi nhận việc khác.
    setTaskRunning(ctx, task.id, { waitReason: 'Mở khung Ghép phim trong tab để ghép và xuất MP4.' });
    return { ok: true };
  }

  if (task.kind === 'publish-draft') {
    const draftTask = room.tasks.find((t) => task.dependsOn.includes(t.id) && t.kind === 'channel-draft');
    const draftText = draftTask?.output?.text || task.detail;
    const platform = platformFromTitle(task.title);
    try {
      const res = await ctx.api.publish?.add?.({
        title: task.title.replace(/^Lưu bản nháp vào hàng đợi đăng \([^)]*\):\s*/, '').slice(0, 200) || project.name,
        description: draftText.slice(0, 2000),
        hashtags: extractHashtags(draftText),
        videoPath: '',
        platform,
        scheduledAt: ''
      });
      if (!res?.ok || !res?.item?.id) return { ok: false, error: res?.error || 'Không lưu được bản nháp vào hàng đợi đăng.' };
      ctx.updateRoom((r) => completeTask(r, task.id, {
        type: 'publish', text: `Bản nháp kênh ${platform} đã lưu vào hàng đợi đăng (chưa hẹn giờ — chỉ đăng khi anh xác nhận).`, publishId: res.item.id, source: 'system', at: new Date().toISOString()
      }, 'Đã lưu bản nháp vào hàng đợi đăng'));
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Không lưu được bản nháp.' };
    }
  }

  if (task.kind === 'publish-run') {
    // Không tự chạy: chỉ component gọi sau khi người dùng bấm xác nhận.
    return { ok: false, error: 'Việc đăng cần người dùng bấm xác nhận trong giao diện.' };
  }

  // Các việc chữ: plan, manager-reply, research, brief, copy, script,
  // creative-review, campaign-track, channel-draft, analytics — đều chạy
  // bằng một trong hai nhà cung cấp song song (tài khoản Muse cho agent
  // trước, OpenAI dự phòng). Kết quả về trực tiếp và áp dụng ngay trong
  // runAgentTextTask; không qua lane Muse, không có jobId.
  return runAgentTextTask(ctx, project, task);
}

/** Đăng thật một việc publish-run — chỉ gọi sau khi người dùng xác nhận. */
export async function runPublishTask(
  ctx: MarketingCtx,
  project: ProjectData,
  task: MarketingTask
): Promise<{ ok: boolean; error?: string }> {
  const room = ctx.getRoom();
  const draftTask = room.tasks.find((t) => task.dependsOn.includes(t.id) && t.kind === 'publish-draft');
  const publishId = draftTask?.output?.publishId || task.output?.publishId;
  if (!publishId) return { ok: false, error: 'Chưa có bản nháp trong hàng đợi đăng để đăng.' };
  try {
    const res = await ctx.api.publish?.runNow?.(publishId);
    if (!res?.ok) return { ok: false, error: res?.error || 'Không đăng được — kiểm tra tài khoản nền tảng đã nối.' };
    ctx.updateRoom((r) => completeTask(r, task.id, {
      type: 'publish', text: `Đã đăng (chế độ: ${res.mode || 'đăng trực tiếp'}).`, publishId, source: 'system', at: new Date().toISOString()
    }, 'Đã đăng theo xác nhận của người dùng'));
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Không đăng được.' };
  }
}

export function platformFromTitle(title: string): 'facebook' | 'tiktok' | 'youtube' {
  const t = title.toLowerCase();
  if (t.includes('tiktok')) return 'tiktok';
  if (t.includes('youtube')) return 'youtube';
  return 'facebook';
}

export function extractHashtags(text: string): string {
  const found = text.match(/#[\p{L}\p{N}_]+/gu) || [];
  return Array.from(new Set(found)).slice(0, 10).join(' ');
}

/** Bối cảnh số liệu cho việc phân tích: số liệu thật nếu có, thiếu thì ghi rõ. */
/** Thêm các việc của kế hoạch vào phòng chung (việc nào cũng mang mã dự án). */
export function distributePlanTasks(ctx: MarketingCtx, tasks: MarketingTask[]): { added: number } {
  if (tasks.length === 0) return { added: 0 };
  ctx.updateRoom((r) => ({ ...r, tasks: [...r.tasks, ...tasks] }));
  return { added: tasks.length };
}

export async function metricsContext(api: any): Promise<string> {
  try {
    const items: any[] = await api?.publish?.list?.();
    if (!Array.isArray(items) || items.length === 0) {
      return 'Chưa có dữ liệu chiến dịch nào trong hàng đợi đăng (chưa có bài đăng, chưa có số liệu lượt xem/tương tác).';
    }
    const lines = items.slice(0, 10).map((it) => {
      const m = it.metrics || {};
      return `- ${it.title || it.id} (${it.platform}, ${it.status}): ${m.views ?? '?'} lượt xem, ${m.likes ?? '?'} thích, ${m.comments ?? '?'} bình luận`;
    });
    return `Số liệu từ hàng đợi đăng:\n${lines.join('\n')}`;
  } catch {
    return 'Không đọc được số liệu từ hàng đợi đăng.';
  }
}

// ---------------------------------------------------------------------------
// Áp dụng kết quả chữ do một trong hai nhà cung cấp trả về trực tiếp
// (tài khoản Muse cho agent hoặc OpenAI qua api.agentChat). Việc phải đang
// chạy; nguồn ghi rõ 'muse-agent' hoặc 'agent'.
// ---------------------------------------------------------------------------

export function applyAgentChatText(
  ctx: MarketingCtx,
  project: ProjectData,
  task: MarketingTask,
  rawContent: string,
  /** Nhà cung cấp đã trả kết quả chữ — ghi đúng nguồn vào output. */
  via: 'muse-agent' | 'agent' = 'agent'
): { ok: boolean; error?: string } {
  const room = ctx.getRoom();
  const live = room.tasks.find((t) => t.id === task.id);
  if (!live) return { ok: false, error: `Không tìm thấy việc ${task.id}.` };
  if (live.status !== 'running') return { ok: false, error: `Việc "${task.title}" không còn đang chạy.` };
  const content = (rawContent || '').trim();
  if (!content) return { ok: false, error: 'Kết quả chữ trống.' };
  const viaLabel = via === 'muse-agent' ? 'tài khoản Muse cho agent' : 'OpenAI';

  if (task.kind === 'script') {
    // Kịch bản: agentChat (role script) trả đúng đối tượng JSON create_scenes
    // → đưa vào luồng duyệt có sẵn (pendingAiAction), việc chuyển sang Chờ duyệt.
    const parsed = parseJsonLoose(content);
    if (parsed && parsed.action === 'create_scenes') {
      ctx.setPendingAiAction({ ...parsed, targetProjectId: project.id, lockedProjectId: project.id, marketingTaskId: task.id });
      ctx.updateRoom((r) =>
        setTaskWaitingApproval(r, task.id, `Kịch bản đã về từ ${viaLabel} — chờ anh duyệt trong bảng Tiến độ.`));
      ctx.appendChat(project.id, { role: 'assistant', text: `Kịch bản cho "${task.title}" đã về từ ${viaLabel}. Mời anh duyệt trong bảng Tiến độ.` });
      return { ok: true };
    }
    ctx.updateRoom((r) =>
      setTaskWaitingApproval(r, task.id, 'Kịch bản trả về không đúng định dạng create_scenes — đã lưu nguyên văn, anh xem lại hoặc yêu cầu viết lại.'));
    ctx.updateRoom((r) => {
      const t = findTask(r, task.id);
      if (t) t.output = { type: 'text', text: content, source: via, at: new Date().toISOString() };
      return r;
    });
    return { ok: true };
  }

  if (task.kind === 'plan') {
    const parsed = parseManagerPlan(content);
    if (parsed) {
      const built = buildCampaignPlan(parsed);
      distributePlanTasks(ctx, built.tasks.filter((t) => t.kind !== 'plan'));
      ctx.updateRoom((r) => completeTask(r, task.id, { type: 'report', text: built.summary, source: via, at: new Date().toISOString() }, `Trưởng phòng đã lập kế hoạch qua ${viaLabel}`));
      ctx.appendChat(project.id, { role: 'assistant', text: `Trưởng phòng đã lập kế hoạch qua ${viaLabel}:\n${built.summary}` });
      return { ok: true };
    }
    ctx.updateRoom((r) => completeTask(r, task.id, {
      type: 'report', text: content, source: via, at: new Date().toISOString()
    }, 'Kế hoạch trả về không đúng định dạng JSON — đã lưu nguyên văn.'));
    ctx.appendChat(project.id, { role: 'assistant', text: 'Trưởng phòng đã trả kế hoạch nhưng không đúng định dạng JSON — em đã lưu nguyên văn trong việc, anh xem lại nhé.' });
    return { ok: true };
  }

  if (task.kind === 'manager-reply') {
    ctx.appendChat(project.id, { role: 'assistant', text: content });
    ctx.updateRoom((r) => completeTask(r, task.id, {
      type: 'text', text: content, source: via, at: new Date().toISOString()
    }, 'Trưởng phòng đã trả lời'));
    return { ok: true };
  }

  ctx.updateRoom((r) => completeTask(r, task.id, {
    type: task.kind === 'analytics' ? 'report' : 'text', text: content, source: via, at: new Date().toISOString()
  }, `Đã nhận kết quả từ ${viaLabel}`));
  return { ok: true };
}

/** Phân tích JSON khoan dung: JSON trần, hoặc JSON trong fenced block. */
export function parseJsonLoose(content: string): any | null {
  const text = (content || '').trim();
  if (!text) return null;
  try { return JSON.parse(text); } catch { /* thử fenced */ }
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (!fenced) return null;
  try { return JSON.parse(fenced[1]); } catch { return null; }
}

/** Kế hoạch JSON do Trưởng phòng (qua agent) trả về. */
export function parseManagerPlan(content: string): CampaignPlanInput | null {
  const parsed = parseJsonLoose(content);
  if (!parsed || !Array.isArray(parsed.videos) || parsed.videos.length === 0) return null;
  const videos = parsed.videos
    .filter((v: any) => v && typeof v.projectId === 'string' && v.projectId)
    .map((v: any) => ({
      projectId: String(v.projectId),
      projectName: String(v.projectName || v.projectId),
      title: String(v.title || v.projectName || 'Video'),
      sceneCount: typeof v.sceneCount === 'number' && v.sceneCount > 0 ? Math.min(20, Math.floor(v.sceneCount)) : 6,
      aspectRatio: v.aspectRatio === '16:9' ? '16:9' as const : '9:16' as const
    }));
  if (videos.length === 0) return null;
  return {
    campaignTitle: String(parsed.campaignTitle || parsed.goal || 'Chiến dịch mới'),
    goal: String(parsed.goal || ''),
    videos,
    channels: Array.isArray(parsed.channels) ? parsed.channels.map((c: any) => String(c)) : [],
    useMasterSkill: parsed.useMasterSkill === true
  };
}

// ---------------------------------------------------------------------------
// Nạp kết quả chữ bằng tay (dán kết quả đã có) — ghi rõ nguồn 'manual',
// không giả là kết quả tự chạy. Dùng khi agent trả về không đúng định dạng,
// hoặc khi muốn nạp kịch bản đã có sẵn.
// ---------------------------------------------------------------------------

export function applyManualText(
  ctx: MarketingCtx,
  project: ProjectData,
  task: MarketingTask,
  text: string
): { ok: boolean; error?: string } {
  const content = (text || '').trim();
  if (!content) return { ok: false, error: 'Chưa nhập nội dung.' };
  if (task.kind === 'script') {
    try {
      const parsed = JSON.parse(content);
      if (parsed && parsed.action === 'create_scenes') {
        ctx.setPendingAiAction({ ...parsed, targetProjectId: project.id, lockedProjectId: project.id, marketingTaskId: task.id });
        ctx.updateRoom((r) =>
          setTaskWaitingApproval(r, task.id, 'Kịch bản nạp tay — chờ anh duyệt trong bảng Tiến độ.'));
        return { ok: true };
      }
    } catch {
      // Không phải JSON — lưu nguyên văn.
    }
  }
  ctx.updateRoom((r) => completeTask(r, task.id, {
    type: task.kind === 'analytics' ? 'report' : 'text', text: content, source: 'manual', at: new Date().toISOString()
  }, 'Nạp kết quả bằng tay'));
  return { ok: true };
}

/** Đối chiếu trạng thái job video (ảnh/clip qua lane Muse) với việc trong
 * phòng chung (chạy toàn cục). Chỉ áp dụng cho việc media — việc chữ của
 * agent không có jobId nên không đi qua đây. */
export function applyMuseJobStatusToRooms(room: MarketingRoomState, st: any): MarketingRoomState {
  if (!st?.jobId) return room;
  const task = room.tasks.find((t) => t.jobId === st.jobId || t.jobIds?.includes(st.jobId));
  if (!task || task.status !== 'running') return room;
  if (st.status === 'running' && st.runId && task.runId !== st.runId) {
    // Việc media giữ nguyên lý do chờ của nó (trạng thái quickJob của cảnh);
    // ở đây chỉ ghi runId mới để đối chiếu kết quả về đúng lần chạy.
    return { ...room, tasks: room.tasks.map((t) => (t.id === task.id ? { ...t, runId: st.runId } : t)) };
  }
  if (st.status === 'failed' || st.status === 'canceled') {
    if (task.jobId === st.jobId) {
      return failTask(room, task.id, st.error || (st.status === 'canceled' ? 'Job đã bị hủy.' : 'Job Muse lỗi.'));
    }
    // Tác vụ con lỗi: ghi chú, việc chính vẫn chạy tiếp.
    return {
      ...room,
      tasks: room.tasks.map((t) => (t.id === task.id
        ? { ...t, history: [...t.history, { at: new Date().toISOString(), note: `Một tác vụ con lỗi: ${st.error || st.status}` }] }
        : t))
    };
  }
  return room;
}

/** Xác nhận kịch bản đã duyệt: đánh dấu việc script Hoàn tất. */
export function markScriptTaskDoneAfterConfirm(
  ctx: MarketingCtx,
  project: ProjectData,
  marketingTaskId?: string
): void {
  if (!marketingTaskId) return;
  const room = ctx.getRoom();
  const task = findTask(room, marketingTaskId);
  if (!task || task.status !== 'waiting_approval') return;
  ctx.updateRoom((r) => completeTask(r, task.id, {
    type: 'scenes', text: `Kịch bản đã duyệt — ${project.scenes.length} cảnh vào Studio.`, source: 'system', at: new Date().toISOString()
  }, 'Kịch bản đã duyệt và áp dụng vào dự án'));
}
