import React from 'react';
import { X } from 'lucide-react';
import {
  ONBOARDING_STEPS,
  ONBOARDING_STORE_KEY,
  defaultOnboardingState,
  finishOnboarding,
  markStepDone,
  markStepSkipped,
  nextIncompleteStep,
  type OnboardingState,
  type OnboardingStepId,
  type VoiceServerStatus
} from '../../shared/onboarding';
import { UpdateCheckView } from './UpdateCheckView';

const VIDEO_STATUS_LABEL: Record<string, string> = {
  ready: 'Sẵn sàng',
  busy: 'Đang chạy',
  need_login: 'Cần đăng nhập',
  quota: 'Hết lượt',
  error: 'Lỗi',
  paused: 'Tạm ngưng',
  unchecked: 'Chưa kiểm tra'
};

// Wizard hướng dẫn lần đầu kiểu Vanzo (5 bước): hiện khi mở app lần đầu,
// cho phép bỏ qua từng bước, ghi nhớ đã hoàn thành để lần sau không hiện lại.
// Nối vào luồng có sẵn thay vì làm lại: kiểm tra server giọng qua
// api.voiceServers.check (TtsModule), đăng nhập Muse video qua
// api.museAccounts + api.museEnsure/museShow (MuseLaneModule), đăng nhập
// Muse cho agent qua api.museAgent.ensure (MuseAgentModule).
export default function OnboardingWizard({ open, onClose }: { open: boolean; onClose: () => void }) {
  const api = (window as any).api;
  const [loaded, setLoaded] = React.useState(false);
  const [obState, setObState] = React.useState<OnboardingState>(() => defaultOnboardingState());
  const [stepIdx, setStepIdx] = React.useState(0);
  const [notice, setNotice] = React.useState('');
  const [voiceStatus, setVoiceStatus] = React.useState<VoiceServerStatus[] | null>(null);
  const [voiceChecking, setVoiceChecking] = React.useState(false);
  const [videoAccounts, setVideoAccounts] = React.useState<any[]>([]);
  const [agentState, setAgentState] = React.useState<any>(null);
  const [busyId, setBusyId] = React.useState('');

  const saveState = React.useCallback(
    async (next: OnboardingState) => {
      setObState(next);
      try {
        await api?.store?.set?.(ONBOARDING_STORE_KEY, next);
      } catch {
        // Lưu trạng thái wizard thất bại thì lần sau wizard hiện lại — không chặn app.
      }
    },
    [api]
  );

  const refreshVoice = React.useCallback(async () => {
    setVoiceChecking(true);
    try {
      const res = await api?.voiceServers?.check?.();
      if (Array.isArray(res)) setVoiceStatus(res);
      else setNotice('Không kiểm tra được server giọng. Thử lại sau.');
    } catch {
      setNotice('Không kiểm tra được server giọng. Thử lại sau.');
    } finally {
      setVoiceChecking(false);
    }
  }, [api]);

  const refreshVideoAccounts = React.useCallback(async () => {
    try {
      const st = await api?.museAccounts?.getState?.();
      if (st && Array.isArray(st.accounts)) setVideoAccounts(st.accounts);
    } catch {
      // Giữ danh sách cũ, không chặn wizard.
    }
  }, [api]);

  const refreshAgent = React.useCallback(async () => {
    try {
      const st = await api?.museAgent?.getState?.();
      setAgentState(st || null);
    } catch {
      // Giữ trạng thái cũ, không chặn wizard.
    }
  }, [api]);

  React.useEffect(() => {
    if (!open) return;
    setNotice('');
    let cancelled = false;
    (async () => {
      try {
        const saved = await api?.store?.get?.(ONBOARDING_STORE_KEY);
        if (cancelled) return;
        const state: OnboardingState = saved && typeof saved === 'object'
          ? { ...defaultOnboardingState(), ...saved }
          : defaultOnboardingState();
        setObState(state);
        const next = nextIncompleteStep(state);
        setStepIdx(next ? ONBOARDING_STEPS.findIndex((s) => s.id === next) : 0);
      } catch {
        if (!cancelled) setObState(defaultOnboardingState());
      } finally {
        if (!cancelled) setLoaded(true);
      }
      await refreshVideoAccounts();
      await refreshAgent();
      await refreshVoice();
    })();
    return () => {
      cancelled = true;
    };
  }, [open, api, refreshVideoAccounts, refreshAgent, refreshVoice]);

  if (!open || !loaded) return null;

  const step = ONBOARDING_STEPS[stepIdx];
  const isLast = stepIdx === ONBOARDING_STEPS.length - 1;

  const goNext = async () => {
    const next = markStepDone(obState, step.id);
    if (isLast) {
      await saveState(finishOnboarding(next));
      onClose();
      return;
    }
    await saveState(next);
    setStepIdx(stepIdx + 1);
    setNotice('');
  };

  const skipStep = async () => {
    const next = markStepSkipped(obState, step.id);
    if (isLast) {
      await saveState(finishOnboarding(next));
      onClose();
      return;
    }
    await saveState(next);
    setStepIdx(stepIdx + 1);
    setNotice('');
  };

  const finishNow = async () => {
    await saveState(finishOnboarding(obState));
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={finishNow}>
      <div className="modal-card" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: '#facc15' }}>
            Bước {stepIdx + 1}/5 — {step.title}
          </div>
          <button className="btn" style={{ padding: 4 }} onClick={finishNow} title="Đóng hướng dẫn (lần sau vẫn hiện lại cho tới khi bấm Vào app)">
            <X size={15} />
          </button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>{step.subtitle}</div>

        <div className="row" style={{ gap: 4, marginBottom: 14 }}>
          {ONBOARDING_STEPS.map((s, i) => (
            <button
              key={s.id}
              className="btn"
              style={{
                padding: '3px 8px',
                fontSize: 11,
                borderColor: i === stepIdx ? '#e11d48' : undefined,
                color: obState.completedSteps.includes(s.id) ? '#4ade80' : obState.skippedSteps.includes(s.id) ? '#fbbf24' : undefined
              }}
              onClick={() => {
                setStepIdx(i);
                setNotice('');
              }}
              title={s.title}
            >
              {i + 1}. {s.short}
            </button>
          ))}
        </div>

        {step.id === 'gioi-thieu' && <StepIntro />}
        {step.id === 'giong-noi' && (
          <StepVoice
            status={voiceStatus}
            checking={voiceChecking}
            onRecheck={() => void refreshVoice()}
          />
        )}
        {step.id === 'muse-video' && (
          <StepVideoLogin
            accounts={videoAccounts}
            busyId={busyId}
            setBusyId={setBusyId}
            api={api}
            onRefresh={refreshVideoAccounts}
            setNotice={setNotice}
          />
        )}
        {step.id === 'muse-agent' && (
          <StepAgentLogin
            agentState={agentState}
            accounts={videoAccounts}
            busyId={busyId}
            setBusyId={setBusyId}
            api={api}
            onRefresh={async () => {
              await refreshAgent();
              await refreshVideoAccounts();
            }}
            setNotice={setNotice}
          />
        )}
        {step.id === 'hoan-tat' && <StepDone obState={obState} onRestart={() => setStepIdx(0)} />}

        {notice ? (
          <div style={{ fontSize: 13, color: '#fda4af', marginTop: 12 }}>{notice}</div>
        ) : null}

        <div className="row" style={{ justifyContent: 'space-between', marginTop: 16 }}>
          <button className="btn" disabled={stepIdx === 0} onClick={() => setStepIdx(stepIdx - 1)}>
            ← Quay lại
          </button>
          <div className="row" style={{ gap: 8 }}>
            {!isLast && (
              <button className="btn" onClick={() => void skipStep()}>
                Bỏ qua bước này
              </button>
            )}
            <button className="btn btn-ruby" onClick={() => void goNext()}>
              {isLast ? 'Vào app' : 'Tiếp theo →'}
            </button>
          </div>
        </div>
        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 10 }}>
          Bỏ qua bước nào cũng vào app được — mở lại hướng dẫn bằng nút “Hướng dẫn” trên thanh công cụ.
        </div>
      </div>
    </div>
  );
}

function StepIntro() {
  return (
    <div style={{ fontSize: 13, lineHeight: 1.7 }}>
      <p>
        Nexus Video AI Pro làm video bằng <strong>3 thứ phải có sẵn</strong> trước khi bấm tạo video đầu tiên:
      </p>
      <ol style={{ margin: '8px 0 8px 18px', padding: 0 }}>
        <li>
          <strong>Giọng nói:</strong> server VieNeu (miễn phí, cổng 8000) hoặc app CIT Voice Studio (miễn phí, cổng 8001).
          Trên Windows còn có giọng hệ thống SAPI, không cần mở gì thêm.
        </li>
        <li>
          <strong>Tài khoản Muse làm video:</strong> tạo ảnh và clip. Nên dùng tài khoản riêng cho video.
        </li>
        <li>
          <strong>Tài khoản Muse cho agent:</strong> tài khoản RIÊNG để agent viết chữ, lập kịch bản — tách khỏi
          tài khoản làm video.
        </li>
      </ol>
      <p style={{ color: 'var(--muted)' }}>
        5 bước sau kiểm tra nhanh từng thứ một. Bước nào chưa xong cứ bấm “Bỏ qua bước này”, làm sau vẫn được.
      </p>
    </div>
  );
}

function StepVoice({
  status,
  checking,
  onRecheck
}: {
  status: VoiceServerStatus[] | null;
  checking: boolean;
  onRecheck: () => void;
}) {
  const api = (window as any).api;
  const [elMasked, setElMasked] = React.useState('');
  const [elKeyInput, setElKeyInput] = React.useState('');
  const [elSaving, setElSaving] = React.useState(false);
  const [elNotice, setElNotice] = React.useState<{ ok: boolean; text: string } | null>(null);

  const refreshElKey = React.useCallback(async () => {
    try {
      const masked = await api?.secret?.getMasked?.('tts.elevenlabs.apiKey');
      setElMasked(typeof masked === 'string' ? masked : '');
    } catch {
      setElMasked('');
    }
  }, [api]);

  React.useEffect(() => {
    void refreshElKey();
  }, [refreshElKey]);

  const handleSaveElKey = async () => {
    const trimmed = elKeyInput.trim();
    if (!trimmed) {
      setElNotice({ ok: false, text: 'Vui lòng dán ElevenLabs API key trước khi lưu.' });
      return;
    }
    setElSaving(true);
    setElNotice(null);
    try {
      const res = await api?.secret?.set?.('tts.elevenlabs.apiKey', trimmed);
      if (res?.ok) {
        setElKeyInput('');
        await refreshElKey();
        setElNotice({ ok: true, text: 'Đã lưu ElevenLabs API key an toàn.' });
      } else {
        setElNotice({ ok: false, text: res?.error || 'Không lưu được ElevenLabs API key.' });
      }
    } catch (err: any) {
      setElNotice({ ok: false, text: err?.message || 'Lỗi lưu ElevenLabs API key.' });
    } finally {
      setElSaving(false);
    }
  };

  const handleClearElKey = async () => {
    setElSaving(true);
    setElNotice(null);
    try {
      const res = await api?.secret?.set?.('tts.elevenlabs.apiKey', '');
      if (res?.ok) {
        await refreshElKey();
        setElNotice({ ok: true, text: 'Đã xóa ElevenLabs API key.' });
      } else {
        setElNotice({ ok: false, text: res?.error || 'Không xóa được ElevenLabs API key.' });
      }
    } finally {
      setElSaving(false);
    }
  };

  return (
    <div style={{ fontSize: 13, lineHeight: 1.6 }}>
      <p style={{ color: 'var(--muted)' }}>
        App chỉ kiểm tra server có đang mở không — chưa kiểm tra giọng có đọc được không. Mở server rồi bấm “Kiểm
        tra lại”.
      </p>
      {checking && !status ? <div style={{ color: 'var(--muted)' }}>Đang kiểm tra…</div> : null}
      {(status || []).map((s) => (
        <div key={s.id} className="row" style={{ justifyContent: 'space-between', gap: 8, padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
          <div style={{ flex: 1 }}>
            <div>
              <strong>{s.label}</strong>{' '}
              <span style={{ color: 'var(--muted)', fontSize: 12 }}>{s.endpoint}</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{s.detail}</div>
          </div>
          <div className="row" style={{ gap: 6 }}>
            {s.id === 'cit' && !s.running && (
              <button
                type="button"
                className="btn"
                style={{ fontSize: 11.5, padding: '2px 8px' }}
                onClick={() => {
                  void api?.voiceServers?.ensureCit?.().then(() => {
                    setTimeout(() => onRecheck(), 2500);
                  });
                }}
              >
                Tự mở CIT
              </button>
            )}
            <span className={`badge ${s.running ? 'badge-green' : 'badge-red'}`}>
              {s.running ? 'Đang chạy' : 'Chưa mở'}
            </span>
          </div>
        </div>
      ))}
      <div style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
        <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
          <div style={{ flex: 1 }}>
            <div>
              <strong>ElevenLabs (dịch vụ cloud)</strong>{' '}
              <span style={{ color: 'var(--muted)', fontSize: 12 }}>https://api.elevenlabs.io</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              {elMasked
                ? `Đã lưu API key (${elMasked}) — chạy qua Internet, không cần mở cổng máy.`
                : 'Chưa có API key — dán khóa ElevenLabs bên dưới nếu muốn dùng giọng ElevenLabs.'}
            </div>
          </div>
          <span className={`badge ${elMasked ? 'badge-green' : 'badge-red'}`}>
            {elMasked ? 'Đã có key' : 'Chưa có key'}
          </span>
        </div>
        <div className="row" style={{ gap: 6, marginTop: 8 }}>
          <input
            type="password"
            className="input"
            style={{ flex: 1, fontSize: 12 }}
            value={elKeyInput}
            onChange={(e) => setElKeyInput(e.target.value)}
            placeholder={elMasked ? `Đã lưu (${elMasked}) — nhập key mới để thay` : 'Dán ElevenLabs API key (sk_...)'}
            disabled={elSaving}
          />
          <button className="btn" disabled={elSaving} onClick={() => void handleSaveElKey()}>
            {elSaving ? 'Đang lưu…' : 'Lưu key'}
          </button>
          {elMasked ? (
            <button className="btn" disabled={elSaving} onClick={() => void handleClearElKey()}>
              Xóa
            </button>
          ) : null}
        </div>
        {elNotice ? (
          <div style={{ fontSize: 12, marginTop: 4, color: elNotice.ok ? '#4ade80' : '#f87171' }}>
            {elNotice.text}
          </div>
        ) : null}
      </div>
      <div style={{ marginTop: 12 }}>
        <button className="btn" disabled={checking} onClick={() => { void refreshElKey(); onRecheck(); }}>
          {checking ? 'Đang kiểm tra…' : 'Kiểm tra lại'}
        </button>
      </div>
      <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>
        Chưa có server giọng vẫn vào app được — nhưng tới bước tạo giọng đọc thì video sẽ lỗi. CIT Voice Studio tải
        miễn phí từ repo Cuongyd196/cit-voice-studio.
      </p>
    </div>
  );
}

function StepVideoLogin({
  accounts,
  busyId,
  setBusyId,
  api,
  onRefresh,
  setNotice
}: {
  accounts: any[];
  busyId: string;
  setBusyId: (id: string) => void;
  api: any;
  onRefresh: () => Promise<void>;
  setNotice: (msg: string) => void;
}) {
  const openLogin = async (acc: any) => {
    setBusyId(`open-${acc.id}`);
    try {
      const ensured = await api?.museEnsure?.(acc.id);
      if (ensured && ensured.ok === false) {
        setNotice(ensured.error || 'Không mở được cửa sổ Muse.');
        return;
      }
      const shown = await api?.museShow?.(acc.id, true, true);
      if (shown && shown.ok === false) {
        setNotice('Không mở được cửa sổ đăng nhập. Thử lại sau.');
        return;
      }
      setNotice(`Đã mở cửa sổ đăng nhập cho ${acc.name}. Nexus sẽ tự ẩn cửa sổ khi xác minh phiên.`);
    } catch {
      setNotice('Không mở được cửa sổ đăng nhập. Thử lại sau.');
    } finally {
      setBusyId('');
      await onRefresh();
    }
  };

  const checkAccount = async (acc: any) => {
    setBusyId(`check-${acc.id}`);
    try {
      const res = await api?.museAccounts?.check?.(acc.id);
      if (res && res.ok === false && res.error) setNotice(res.error);
      else setNotice(`Đã kiểm tra ${acc.name}: ${VIDEO_STATUS_LABEL[res?.status || ''] || 'không rõ trạng thái'}.`);
    } catch {
      setNotice('Không kiểm tra được tài khoản. Thử lại sau.');
    } finally {
      setBusyId('');
      await onRefresh();
    }
  };

  const addAccount = async () => {
    setBusyId('add');
    try {
      const res = await api?.museAccounts?.add?.();
      if (res?.account) {
        setNotice(`Đã thêm ${res.account.name} — bấm “Mở cửa sổ đăng nhập” để đăng nhập.`);
        await onRefresh();
      } else {
        setNotice(res?.error || 'Không thêm được tài khoản.');
      }
    } catch {
      setNotice('Không thêm được tài khoản. Thử lại sau.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div style={{ fontSize: 13, lineHeight: 1.6 }}>
      <p style={{ color: 'var(--muted)' }}>
        Mỗi tài khoản Muse có phiên trình duyệt riêng. Tài khoản nào hết lượt thì app tự chuyển sang tài khoản khác.
      </p>
      {accounts.length === 0 ? (
        <div style={{ color: 'var(--muted)', marginBottom: 10 }}>Chưa có tài khoản Muse nào — bấm “Thêm tài khoản”.</div>
      ) : (
        accounts.filter((a: any) => !a.isAgentAccount).map((acc: any) => (
          <div key={acc.id} className="row" style={{ justifyContent: 'space-between', gap: 8, padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
            <div style={{ flex: 1 }}>
              <strong>{acc.name}</strong>{' '}
              <span className="badge">{VIDEO_STATUS_LABEL[acc.status] || acc.status}</span>
              {acc.isOpen ? <span style={{ fontSize: 12, color: '#4ade80' }}> • Đang mở</span> : null}
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn" disabled={busyId === `open-${acc.id}`} onClick={() => void openLogin(acc)}>
                Mở cửa sổ đăng nhập
              </button>
              <button className="btn" disabled={busyId === `check-${acc.id}`} onClick={() => void checkAccount(acc)}>
                Kiểm tra lại
              </button>
            </div>
          </div>
        ))
      )}
      <div style={{ marginTop: 12 }}>
        <button className="btn" disabled={busyId === 'add'} onClick={() => void addAccount()}>
          + Thêm tài khoản Muse
        </button>
      </div>
      <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>
        Tài khoản Muse cho agent không nằm ở đây — sang bước 4.
      </p>
    </div>
  );
}

function StepAgentLogin({
  agentState,
  accounts,
  busyId,
  setBusyId,
  api,
  onRefresh,
  setNotice
}: {
  agentState: any;
  accounts: any[];
  busyId: string;
  setBusyId: (id: string) => void;
  api: any;
  onRefresh: () => Promise<void>;
  setNotice: (msg: string) => void;
}) {
  const designatedId: string | undefined = agentState?.designatedAccountId;
  const ready = agentState?.ready === true;

  const pickAccount = async (id: string) => {
    setBusyId(`pick-${id}`);
    try {
      const res = id ? await api?.museAgent?.setAccount?.(id) : await api?.museAgent?.clearAccount?.();
      if (res && res.ok === false) setNotice(res.error || 'Không chỉ định được tài khoản cho agent.');
      else setNotice(id ? 'Đã chọn tài khoản Muse cho agent.' : 'Đã gỡ tài khoản Muse cho agent.');
    } catch {
      setNotice('Không đổi được tài khoản cho agent. Thử lại sau.');
    } finally {
      setBusyId('');
      await onRefresh();
    }
  };

  const addAgentAccount = async () => {
    setBusyId('add-agent');
    try {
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
      setNotice(`Đã thêm ${res.account.name} làm tài khoản Muse cho agent — đăng nhập trong cửa sổ vừa mở.`);
    } catch {
      setNotice('Không thêm được tài khoản cho agent. Thử lại sau.');
    } finally {
      setBusyId('');
      await onRefresh();
    }
  };

  const openLogin = async () => {
    setBusyId('open-agent');
    try {
      const res = await api?.museAgent?.ensure?.();
      if (res && res.ok === false) setNotice(res.error || 'Không mở được cửa sổ agent.');
      else setNotice('Đã mở cửa sổ Muse cho agent — đăng nhập xong thì quay lại đây bấm “Kiểm tra lại”. (Cửa sổ đăng nhập thường tự ẩn; nếu vẫn mở thì đóng tay.)');
    } catch {
      setNotice('Không mở được cửa sổ agent. Thử lại sau.');
    } finally {
      setBusyId('');
      await onRefresh();
    }
  };

  return (
    <div style={{ fontSize: 13, lineHeight: 1.6 }}>
      <p style={{ color: 'var(--muted)' }}>
        Việc chữ của agent (viết kịch bản, lập kế hoạch) chạy bằng tài khoản Muse RIÊNG, tách khỏi tài khoản làm
        video. Nên dùng tài khoản khác với tài khoản làm video. Chưa có tài khoản agent thì việc chữ vẫn chạy được
        bằng khóa OpenAI (nếu đã nhập trong tab AI Agent).
      </p>
      <div style={{ marginBottom: 10 }}>
        <span className={`badge ${ready ? 'badge-green' : 'badge-red'}`}>
          {ready ? 'Tài khoản agent sẵn sàng' : 'Tài khoản agent chưa sẵn sàng'}
        </span>
        {agentState?.reason ? (
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>{agentState.reason}</div>
        ) : null}
      </div>
      {accounts.map((acc: any) => (
        <div key={acc.id} className="row" style={{ justifyContent: 'space-between', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
          <div style={{ flex: 1 }}>
            <strong>{acc.name}</strong>{' '}
            <span className="badge">{VIDEO_STATUS_LABEL[acc.status] || acc.status}</span>
            {acc.isAgentAccount ? <span style={{ fontSize: 12, color: '#facc15' }}> • Tài khoản agent</span> : null}
          </div>
          <button
            className="btn"
            disabled={busyId === `pick-${acc.id}` || designatedId === acc.id}
            onClick={() => void pickAccount(acc.id)}
          >
            {designatedId === acc.id ? 'Đang dùng cho agent' : 'Chọn làm tài khoản agent'}
          </button>
        </div>
      ))}
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        <button className="btn" disabled={busyId === 'add-agent'} onClick={() => void addAgentAccount()}>
          + Thêm tài khoản agent mới
        </button>
        <button className="btn" disabled={!designatedId || busyId === 'open-agent'} onClick={() => void openLogin()}>
          Mở cửa sổ đăng nhập
        </button>
        <button className="btn" onClick={() => void onRefresh()}>
          Kiểm tra lại
        </button>
      </div>
    </div>
  );
}

function StepDone({ obState, onRestart }: { obState: OnboardingState; onRestart: () => void }) {
  const doneCount = obState.completedSteps.length;
  return (
    <div style={{ fontSize: 13, lineHeight: 1.6 }}>
      <p>
        Đã đi qua {doneCount}/5 bước{obState.skippedSteps.length > 0 ? `, bỏ qua ${obState.skippedSteps.length} bước` : ''}.
        Bấm “Vào app” để bắt đầu — hướng dẫn sẽ không tự hiện lại nữa.
      </p>
      <div style={{ marginBottom: 12 }}>
        {ONBOARDING_STEPS.map((s) => (
          <div key={s.id} style={{ padding: '3px 0' }}>
            {obState.completedSteps.includes(s.id as OnboardingStepId) ? (
              <span style={{ color: '#4ade80' }}>✓ {s.title}</span>
            ) : obState.skippedSteps.includes(s.id as OnboardingStepId) ? (
              <span style={{ color: '#fbbf24' }}>○ {s.title} (đã bỏ qua — làm sau)</span>
            ) : (
              <span style={{ color: 'var(--muted)' }}>○ {s.title}</span>
            )}
          </div>
        ))}
      </div>
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Kiểm tra bản mới</div>
        <UpdateCheckView autoCheck />
      </div>
      <div style={{ marginTop: 12 }}>
        <button className="btn" onClick={onRestart}>
          Xem lại từ đầu
        </button>
      </div>
    </div>
  );
}
