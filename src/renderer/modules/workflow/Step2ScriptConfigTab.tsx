import React, { useState } from 'react';
import { Sparkles, Mic, Sliders, ArrowRight, Bot } from 'lucide-react';
import { useApp, type SceneItem } from '../../core/AppContext';
import { dialogueReviewInstruction } from '../../../shared/projectState';
import {
  resolvePresetForVoiceName,
  unmappedVoiceReason,
  isOfflinePresetName,
  DEFAULT_VOICE_ID,
  DEFAULT_VOICE_NAME
} from '../../../shared/voiceNameMap';
import {
  KOKORO_VOICES,
  kokoroVoiceLabel,
  kokoroVoiceByVoiceName,
  resolveDialogueVoice
} from '../../../shared/kokoroVoices';

const TEMPLATES = [
  'Review sản phẩm',
  'Review sản phẩm (có TVC)',
  'Nấu ăn (công thức)',
  'Kể chuyện / Đạo lý',
  'Làm phim',
  'Người dẫn + cảnh sản phẩm',
  'Drama gia đình'
];

const VISUAL_STYLES = [
  'Vlog thực tế',
  'Điện ảnh',
  'Review sản phẩm',
  'Livestream bán hàng',
  'Hoài cổ 90s',
  'Hoạt hình 3D'
];

const MOODS = ['Tự nhiên, điềm đạm', 'Vui tươi, năng động', 'Chuyên gia, điềm tĩnh'];

const LANGUAGES = ['Tự nhận theo ý tưởng', 'Tiếng Việt', 'English', '中文', '한국어', 'ไทย', 'Bahasa Indonesia', 'Bahasa Melayu', 'Filipino', 'Español'];

const REGIONS = ['Miền Bắc (Hà Nội)', 'Miền Nam (Sài Gòn)', 'Miền Tây'];

const VOICES_BY_REGION: Record<string, string[]> = {
  'Miền Bắc (Hà Nội)': [
    'Nữ Hà Nội (Bạn bè)',
    'Nữ Hà Nội (Chuẩn)',
    'Nữ Hà Nội (Dịu dàng)',
    'Nam Hà Nội (Chuẩn)',
    'Nam Hà Nội (Tâm sự)',
    'Nam Hà Nội (Trẻ trung)',
    'Bé gái Hà Nội',
    'Bé trai Hà Nội'
  ],
  'Miền Nam (Sài Gòn)': ['Nữ Sài Gòn (Tự nhiên)', 'Nữ Sài Gòn (Chuyên nghiệp)', 'Nam Sài Gòn (Ấm áp)'],
  'Miền Tây': ['Nữ Miền Tây (Ngọt ngào)', 'Nam Miền Tây (Thân thiện)']
};

const HOOKS = [
  'Tự chọn (AI quyết định)',
  'Câu hỏi gây tò mò',
  'Nỗi đau/vấn đề',
  'Kết quả/ưu đãi bất ngờ',
  'Ngược đời/cảnh báo',
  'Kể chuyện'
];

const CTAS = ['Tự chọn (góc trái/ở dưới)', 'Xem ở góc trái', 'Xem ở dưới', 'Không kêu gọi'];

export default function Step2ScriptConfigTab() {
  const {
    activeProject,
    product,
    characters,
    castCharacterIds,
    bgMode,
    scriptCfg,
    setScriptCfg,
    setScenes,
    setActiveTab,
    addLog
  } = useApp();

  const api = (window as any).api;
  const [reviewAi, setReviewAi] = useState<'none' | 'chatgpt' | 'gemini' | 'muse'>('chatgpt');
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const update = (patch: Partial<typeof scriptCfg>) => setScriptCfg((prev) => ({ ...prev, ...patch }));

  // Chọn tên giọng vùng miền phải đổi thật voiceId (trước đây dropdown chỉ gán voiceName
  // nên giọng không đổi — lỗi lớn nhất trong báo cáo test giọng 30/11/2026 §2).
  const handleVoiceNameChange = (name: string) => {
    // Chọn tay giọng Kokoro: giọng Kokoro chỉ có ở CIT nên tự đổi Engine sang CIT
    // cùng lúc (không thì mã giọng Kokoro gửi sang VieNeu/ElevenLabs sẽ lỗi).
    const kokoro = kokoroVoiceByVoiceName(name);
    if (kokoro) {
      update({ voiceName: name, voiceId: kokoro.code, ttsProvider: 'cit' });
      return;
    }
    const preset = resolvePresetForVoiceName(name, scriptCfg.ttsProvider);
    update(preset ? { voiceName: name, voiceId: preset } : { voiceName: name });
  };

  // Đổi Engine thì tra lại preset cho tên giọng đang chọn; preset VieNeu/CIT mà đem
  // sang ElevenLabs/SAPI thì xóa voiceId để fallback toàn cục dùng, khỏi gửi nhầm.
  const handleProviderChange = (provider: typeof scriptCfg.ttsProvider) => {
    // Đang chọn giọng Kokoro mà đổi Engine khỏi CIT: mã Kokoro không tồn tại ở
    // Engine khác nên quay về giọng Việt mặc định thay vì giữ mã lỗi.
    if (kokoroVoiceByVoiceName(scriptCfg.voiceName) && provider !== 'cit') {
      update({ ttsProvider: provider, voiceName: DEFAULT_VOICE_NAME, voiceId: DEFAULT_VOICE_ID });
      return;
    }
    const preset = resolvePresetForVoiceName(scriptCfg.voiceName, provider);
    if (preset) {
      update({ ttsProvider: provider, voiceId: preset });
    } else if (isOfflinePresetName(scriptCfg.voiceId)) {
      update({ ttsProvider: provider, voiceId: '' });
    } else {
      update({ ttsProvider: provider });
    }
  };

  // Cảnh báo khi tên giọng đã chọn chưa có giọng thật ở Engine hiện tại (giọng trẻ em,
  // giọng Miền Tây) — để người dùng biết chứ không im lặng dùng giọng khác.
  const voicePreset = resolvePresetForVoiceName(scriptCfg.voiceName, scriptCfg.ttsProvider);
  const voiceWarning =
    (scriptCfg.ttsProvider === 'vieneu' || scriptCfg.ttsProvider === 'cit') && !voicePreset && !kokoroVoiceByVoiceName(scriptCfg.voiceName)
      ? `Giọng "${scriptCfg.voiceName}" ${unmappedVoiceReason(scriptCfg.voiceName) ?? 'chưa có giọng tương ứng'} ở Engine ${scriptCfg.ttsProvider === 'vieneu' ? 'VieNeu' : 'CIT Voice Studio'} — khi tạo thoại sẽ dùng giọng mặc định của dự án thay vì giọng này.`
      : '';

  // Giọng thoại sẽ dùng thật sau khi tự chọn theo ngôn ngữ (Kokoro): hiện ghi chú
  // khi sẽ tự đổi giọng, cảnh báo khi ngôn ngữ không khớp giọng đã chọn tay hoặc
  // chưa có giọng Kokoro — không im lặng đọc sai ngôn ngữ.
  const dialogueVoice = resolveDialogueVoice({
    language: scriptCfg.language,
    voiceName: scriptCfg.voiceName,
    voiceId: scriptCfg.voiceId,
    provider: scriptCfg.ttsProvider,
    sampleText: scriptCfg.generalIdea
  });

  const handleSendForAiReview = async () => {
    if (reviewAi === 'none') return;
    const cast = characters.filter((c) => castCharacterIds.includes(c.id));
    const reviewPrompt = [
      `Hãy đánh giá và tối ưu lại toàn bộ kịch bản, prompt từng cảnh, định dạng (${scriptCfg.aspectRatio}), thông tin nhân vật & bối cảnh dưới đây trước khi đưa sang AI tạo video:`,
      `- Sản phẩm: ${product.title || 'Chưa đặt tên'} (${product.price || ''}) | Ảnh SP đã khóa: ${product.lockedImages.length}`,
      `- Nhân vật: ${cast.length ? cast.map((c) => `${c.name} (${c.appearance}, Face-Lock seed:${c.seed}, ${c.faceImages?.length || 0} ảnh mặt)`).join(' + ') : 'POV không lộ mặt'}`,
      `- Bối cảnh: ${bgMode === 'reference' ? 'Ảnh bối cảnh tham chiếu cố định' : 'AI tự chọn'}`,
      `- Cấu hình: ${scriptCfg.template} | ${scriptCfg.cameraMode} | ${scriptCfg.visualStyle} | ${scriptCfg.mood} | ${scriptCfg.sceneCount} cảnh`,
      `- Ý tưởng chung: ${scriptCfg.generalIdea || '(Chưa nhập)'}`,
      scriptCfg.hasDialogue ? dialogueReviewInstruction(scriptCfg) : 'Dự án không có thoại. Trả dialogue rỗng và dialogueLines là mảng rỗng.',
      `\nHãy kiểm tra sự đồng nhất nhân vật/sản phẩm/bối cảnh, sửa lỗi xung đột khung hình và trả về JSON {"action":"create_scenes","aspectRatio":"${scriptCfg.aspectRatio}","scenes":[{"visualPrompt":"...","dialogue":"...","hasProduct":true}]} để nạp thẳng vào Bước 3.`
    ].join('\n');

    setReviewLoading(true);
    setReviewFeedback(null);
    try {
      const result = await api?.ai?.generateScript?.({ prompt: reviewPrompt, includeSkills: true, projectId: activeProject.id });
      if (!result?.ok) throw new Error(result?.error || 'Không rà được kịch bản trong tab.');
      const msg = result.via === 'muse-agent'
        ? '[Rà kịch bản] Đã rà kịch bản trong tab qua Muse agent — kiểm tra đề xuất để áp dụng.'
        : '[Rà kịch bản] Đã rà kịch bản trong tab qua OpenAI — kiểm tra đề xuất để áp dụng.';
      setReviewFeedback({ ok: true, message: msg });
      addLog(msg);
    } catch (err: any) {
      const msg = err?.message || 'Không rà được kịch bản qua AI trong tab.';
      setReviewFeedback({ ok: false, message: msg });
      addLog(`[Rà kịch bản] ${msg}`, 'error');
    } finally {
      setReviewLoading(false);
    }
  };

  const handleGenerateScript = () => {
    const cast = characters.filter((c) => castCharacterIds.includes(c.id));
    const charAnchor = cast.length > 0 && scriptCfg.cameraMode === 'Lộ mặt'
      ? cast.map((c) => `${c.name} (${c.appearance}${c.faceLocked ? `, FACE-LOCK seed:${c.seed}` : ''})`).join(' + ')
      : 'Góc nhìn POV tay người quay';

    const count = Math.max(1, Math.min(20, scriptCfg.sceneCount || 6));
    const generated: SceneItem[] = Array.from({ length: count }).map((_, i) => {
      const idx = i + 1;
      const isHook = idx === 1;
      const isCta = idx === count;
      const visualPrompt = [
        `[${scriptCfg.aspectRatio} | ${scriptCfg.visualStyle} | ${scriptCfg.mood}]`,
        `Cảnh ${idx}/${count}: ${charAnchor}.`,
        isHook
          ? `Mở đầu (${scriptCfg.hookType}): Thu hút sự chú ý vào ${product.title || 'sản phẩm'}.`
          : isCta
            ? `Kết thúc (${scriptCfg.ctaType}): Hiển thị rõ ${product.title || 'sản phẩm'} và kêu gọi hành động.`
            : `Trải nghiệm thực tế, cận cảnh chi tiết ${product.title || 'sản phẩm'}. ${scriptCfg.generalIdea || ''}`
      ].join(' ');

      const dialogue = !scriptCfg.hasDialogue
        ? ''
        : isHook
          ? `Mọi người ơi, ${product.title || 'sản phẩm này'} đang được săn đón cực mạnh vì chất lượng vượt mong đợi!`
          : isCta
            ? `Ưu đãi đang rất tốt${product.price ? ` chỉ ${product.price}` : ''}, bấm xem ngay nhé!`
            : `Điểm mình thích nhất ở ${product.title || 'sản phẩm'} là trải nghiệm thực tế cực kỳ tiện lợi và bền đẹp.`;

      return {
        id: `scene-${Date.now()}-${idx}`,
        index: idx,
        visualPrompt,
        dialogue,
        hasProduct: idx >= 2,
        muteOnMerge: false,
        imageApproved: false,
        status: 'pending'
      };
    });

    setScenes(generated);
    addLog(`Đã lập kịch bản ${count} cảnh (~${count * 10}s, ${scriptCfg.aspectRatio}).`);
    setActiveTab('step3');
  };

  const regionVoices = VOICES_BY_REGION[scriptCfg.region] || VOICES_BY_REGION['Miền Bắc (Hà Nội)'];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Bước 2: Kịch bản, Kiểu video & Giọng đọc</h1>
          <div className="page-sub">Tách biệt Mẫu kịch bản, Kiểu quay, Phong cách hình ảnh, Giọng vùng miền & Thông số kỹ thuật</div>
        </div>
        <button className="btn btn-primary" onClick={handleGenerateScript}>
          <Sparkles size={15} /> Lập kịch bản ({scriptCfg.sceneCount} cảnh) <ArrowRight size={15} />
        </button>
      </div>

      {/* 4. Kiểu kịch bản và kiểu video */}
      <div className="card">
        <div className="card-title"><Sliders size={16} /> Kiểu kịch bản & Hình ảnh</div>
        <div className="grid-3" style={{ marginBottom: 12 }}>
          <div>
            <label className="label">Mẫu kịch bản</label>
            <select className="select" value={scriptCfg.template} onChange={(e) => update({ template: e.target.value })}>
              {TEMPLATES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Kiểu quay / Sự hiện diện</label>
            <select className="select" value={scriptCfg.cameraMode} onChange={(e) => update({ cameraMode: e.target.value as any })}>
              <option value="Lộ mặt">Lộ mặt</option>
              <option value="POV">POV (Góc nhìn chủ thể)</option>
            </select>
          </div>
          <div>
            <label className="label">Phong cách hình ảnh</label>
            <select className="select" value={scriptCfg.visualStyle} onChange={(e) => update({ visualStyle: e.target.value })}>
              {VISUAL_STYLES.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </div>
        </div>

        <div className="grid-2" style={{ marginBottom: 10 }}>
          <div>
            <label className="label">Biểu cảm / Thần thái</label>
            <select className="select" value={scriptCfg.mood} onChange={(e) => update({ mood: e.target.value })}>
              {MOODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div className="row" style={{ alignItems: 'flex-end', paddingBottom: 6 }}>
            <label className="row" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={scriptCfg.animalSpeaking} onChange={(e) => update({ animalSpeaking: e.target.checked })} />
              <span>Nhân vật là động vật biết nói (nhép miệng như người)</span>
            </label>
          </div>
        </div>

        <label className="label">Ý tưởng chung (bối cảnh, góc máy, điểm cần tránh)</label>
        <textarea
          className="textarea"
          value={scriptCfg.generalIdea}
          onChange={(e) => update({ generalIdea: e.target.value })}
          placeholder="Ví dụ: Mở bằng toàn cảnh, cắt cận chi tiết sản phẩm, không hiện vật lạ..."
        />
      </div>

      {/* 5. Lời thoại và giọng đọc */}
      <div className="card">
        <div className="card-title"><Mic size={16} /> Lời thoại & Giọng đọc (VieNeu / ElevenLabs / CIT / Windows)</div>
        <div className="grid-3" style={{ marginBottom: 12 }}>
          <div>
            <label className="label">Chế độ thoại</label>
            <select className="select" value={scriptCfg.hasDialogue ? 'yes' : 'no'} onChange={(e) => update({ hasDialogue: e.target.value === 'yes' })}>
              <option value="yes">Có thoại</option>
              <option value="no">Không thoại (chỉ hình/nhạc)</option>
            </select>
          </div>
          <div>
            <label className="label">Ngôn ngữ</label>
            <select className="select" value={scriptCfg.language} onChange={(e) => update({ language: e.target.value })}>
              {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Vùng miền</label>
            <select className="select" value={scriptCfg.region} onChange={(e) => update({ region: e.target.value })}>
              {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
        </div>

        <div className="grid-3" style={{ marginBottom: 12 }}>
          <div>
            <label className="label">Giọng có sẵn</label>
            <select className="select" value={scriptCfg.voiceName} onChange={(e) => handleVoiceNameChange(e.target.value)}>
              {regionVoices.map((v) => <option key={v} value={v}>{v}</option>)}
              {KOKORO_VOICES.map((v) => (
                <option key={v.code} value={kokoroVoiceLabel(v)}>{kokoroVoiceLabel(v)} (CIT, miễn phí)</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Engine TTS</label>
            <select className="select" value={scriptCfg.ttsProvider} onChange={(e) => handleProviderChange(e.target.value as any)}>
              <option value="vieneu">VieNeu (VieNeu-TTS)</option>
              <option value="elevenlabs">ElevenLabs (v1.4.29)</option>
              <option value="cit">CIT Voice Studio</option>
              <option value="windows">Windows Offline (SAPI5)</option>
            </select>
          </div>
        </div>
        {voiceWarning && (
          <div style={{ fontSize: 12, color: 'var(--warning)', marginBottom: 12 }}>
            ⚠ {voiceWarning}
          </div>
        )}
        {dialogueVoice.note && (
          <div style={{ fontSize: 12, color: '#facc15', marginBottom: 12 }}>
            ℹ {dialogueVoice.note}
          </div>
        )}
        {dialogueVoice.warning && (
          <div style={{ fontSize: 12, color: 'var(--warning)', marginBottom: 12 }}>
            ⚠ {dialogueVoice.warning}
          </div>
        )}
        <button
          className="btn"
          style={{ width: '100%', justifyContent: 'space-between', marginBottom: showAdvanced ? 12 : 0 }}
          onClick={() => setShowAdvanced((v) => !v)}
        >
          <span>{showAdvanced ? '▾' : '▸'} NÂNG CAO • {scriptCfg.speed.toUpperCase()} • {scriptCfg.speechStyle.toUpperCase()} • AI REVIEW</span>
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{showAdvanced ? 'Thu gọn' : 'Mở rộng'}</span>
        </button>

        {showAdvanced && (
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <div className="grid-3" style={{ marginBottom: 10 }}>
              <div>
                <label className="label">Tốc độ nói</label>
                <select className="select" value={scriptCfg.speed} onChange={(e) => update({ speed: e.target.value as any })}>
                  <option value="Chậm rãi">Chậm rãi</option>
                  <option value="Vừa">Vừa</option>
                  <option value="Nhanh">Nhanh</option>
                </select>
              </div>
              <div>
                <label className="label">Kiểu mở đầu (Hook cảnh 1)</label>
                <select className="select" value={scriptCfg.hookType} onChange={(e) => update({ hookType: e.target.value })}>
                  {HOOKS.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Lời kêu gọi cuối video (CTA)</label>
                <select className="select" value={scriptCfg.ctaType} onChange={(e) => update({ ctaType: e.target.value })}>
                  {CTAS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>

            <div className="grid-2" style={{ marginBottom: 10 }}>
              <div>
                <label className="label">Cách nói</label>
                <select className="select" value={scriptCfg.speechStyle} onChange={(e) => update({ speechStyle: e.target.value as any })}>
                  <option value="Tự nhiên">Tự nhiên</option>
                  <option value="Lồng tiếng">Lồng tiếng</option>
                  <option value="Nguyên văn">Nguyên văn</option>
                </select>
              </div>
              <div className="row" style={{ alignItems: 'flex-end', paddingBottom: 6 }}>
                <label className="row" style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={scriptCfg.reviewDialogueNatural} onChange={(e) => update({ reviewDialogueNatural: e.target.checked })} />
                  <span>Yêu cầu AI rà lại lời thoại khi lập kịch bản</span>
                </label>
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <label className="label" style={{ color: '#facc15' }}>Đánh giá & tối ưu lại bởi AI trước khi tạo video (ChatGPT / Gemini / Muse)</label>
              <div className="row">
                <select className="select" style={{ width: 250 }} value={reviewAi} onChange={(e) => setReviewAi(e.target.value as any)}>
                  <option value="none">Bỏ qua (Dùng kịch bản mặc định)</option>
                  <option value="chatgpt">Qua ChatGPT (kèm Skill đang bật)</option>
                  <option value="gemini">Qua Gemini (kèm Skill đang bật)</option>
                  <option value="muse">Qua Muse AI (kèm Skill đang bật)</option>
                </select>
                <button className="btn btn-yellow" disabled={reviewAi === 'none' || reviewLoading} onClick={handleSendForAiReview}>
                  <Bot size={14} /> {reviewLoading ? 'Đang rà kịch bản...' : `Rà kịch bản bằng AI (${reviewAi === 'none' ? 'tắt' : reviewAi.toUpperCase()})`}
                </button>
              </div>
              {reviewFeedback && (
                <div style={{ fontSize: 12, color: reviewFeedback.ok ? '#4ade80' : '#fca5a5', marginTop: 6 }}>
                  {reviewFeedback.ok ? '● ' : '⚠ '}{reviewFeedback.message}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 6. Số cảnh và tỷ lệ khung hình */}
      <div className="card">
        <div className="card-title">Kỹ thuật (Số cảnh & Tỷ lệ khung hình)</div>
        <div className="grid-2">
          <div>
            <label className="label">Số cảnh (mỗi cảnh ~10s, gợi ý 32–38 từ/cảnh)</label>
            <input
              type="number"
              min={1}
              max={20}
              className="input"
              value={scriptCfg.sceneCount}
              onChange={(e) => update({ sceneCount: Number(e.target.value) || 6 })}
            />
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
              Thời lượng ước tính: ~{(scriptCfg.sceneCount || 6) * 10} giây
            </div>
          </div>
          <div>
            <label className="label">Tỷ lệ khung hình</label>
            <select className="select" value={scriptCfg.aspectRatio} onChange={(e) => update({ aspectRatio: e.target.value as any })}>
              <option value="9:16">9:16 Dọc (TikTok / Reels / Shorts)</option>
              <option value="16:9">16:9 Ngang (YouTube)</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
