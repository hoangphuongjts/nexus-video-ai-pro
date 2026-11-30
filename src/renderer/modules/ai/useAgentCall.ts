import { useEffect, useRef, useState } from 'react';

type AgentVoiceApi = {
  agentTranscribe: (audio: ArrayBuffer) => Promise<{ ok: boolean; text?: string; error?: string }>;
  ttsSynthesize: (request: { provider: 'windows'; text: string }) => Promise<{ ok: boolean; dataUrl?: string; mediaUrl?: string; error?: string }>;
  ttsVoicesDetailed?: () => Promise<{ ok: boolean; voices?: Array<{ id?: string; name?: string; culture?: string }> }>;
};

export function useAgentCall(
  api: AgentVoiceApi,
  send: (text: string) => Promise<string>,
  report: (state: string) => void
) {
  const [active, setActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const current = useRef<{ stop: () => void; toggle: () => boolean } | null>(null);
  const handlers = useRef({ send, report });
  handlers.current = { send, report };

  useEffect(() => () => { current.current?.stop(); }, []);

  async function start() {
    if (current.current) return;
    let stopped = false;
    let mutedNow = false;
    let stream: MediaStream | undefined;
    let audioContext: AudioContext | undefined;
    let frame = 0;
    let playback: HTMLAudioElement | undefined;
    let recorder: MediaRecorder | undefined;
    let finishPlayback: (() => void) | undefined;

    const stop = () => {
      stopped = true;
      if (frame) cancelAnimationFrame(frame);
      if (recorder?.state === 'recording') recorder.stop();
      stream?.getTracks().forEach((track) => track.stop());
      playback?.pause();
      finishPlayback?.();
      if (audioContext && audioContext.state !== 'closed') void audioContext.close().catch(() => {});
      current.current = null;
    };

    current.current = {
      stop,
      toggle() {
        mutedNow = !mutedNow;
        stream?.getAudioTracks().forEach((track) => { track.enabled = !mutedNow; });
        if (mutedNow && recorder?.state === 'recording') recorder.stop();
        handlers.current.report(mutedNow ? 'Mic đã tắt' : 'Đang nghe');
        return mutedNow;
      }
    };
    setActive(true);
    setMuted(false);
    handlers.current.report('Đang mở mic. Âm thanh mỗi lượt sẽ được gửi tới OpenAI để chép lời.');
    try {
      if (!navigator.mediaDevices || !MediaRecorder.isTypeSupported('audio/webm')) {
        throw new Error('Electron chưa hỗ trợ ghi âm WebM trong phiên này.');
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (stopped) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.getAudioTracks().forEach((track) => { track.enabled = !mutedNow; });
      audioContext = new AudioContext();
      await audioContext.resume();
      if (stopped) return;
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      audioContext.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      let speechStarted = 0;
      let lastSpeech = 0;
      let processing = false;

      const listen = () => {
        if (stopped) return;
        if (!mutedNow && !processing) {
          analyser.getFloatTimeDomainData(samples);
          const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
          const now = performance.now();
          if (rms > 0.018) {
            lastSpeech = now;
            if (!recorder || recorder.state === 'inactive') {
              speechStarted = now;
              const parts: Blob[] = [];
              const next = new MediaRecorder(stream!, { mimeType: 'audio/webm' });
              recorder = next;
              next.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
              next.onstop = async () => {
                if (stopped || mutedNow || lastSpeech - speechStarted < 220) {
                  processing = false;
                  return;
                }
                processing = true;
                handlers.current.report('Đang xử lý');
                try {
                  const result = await api.agentTranscribe(await new Blob(parts, { type: 'audio/webm' }).arrayBuffer());
                  if (stopped) return;
                  if (!result.ok) throw new Error(result.error);
                  if (!result.text) {
                    handlers.current.report('Đang nghe');
                    return;
                  }
                  const reply = await handlers.current.send(result.text);
                  if (stopped || !reply) return;
                  const voice = await api.ttsSynthesize({ provider: 'windows', text: reply.slice(0, 3000) });
                  if (stopped) return;
                  if (!voice.ok || !(voice.dataUrl || voice.mediaUrl)) throw new Error(voice.error || 'Không phát được giọng trả lời.');
                  handlers.current.report('Agent đang nói');
                  playback = new Audio(voice.dataUrl || voice.mediaUrl);
                  await new Promise<void>((resolve, reject) => {
                    finishPlayback = resolve;
                    playback!.onended = () => resolve();
                    playback!.onerror = () => reject(new Error('Không phát được âm thanh Agent.'));
                    playback!.play().catch(reject);
                  });
                } catch (error) {
                  if (!stopped) handlers.current.report(error instanceof Error ? error.message : 'Lỗi gọi thoại.');
                  return;
                } finally {
                  processing = false;
                }
                if (!stopped) handlers.current.report(mutedNow ? 'Mic đã tắt' : 'Đang nghe');
              };
              next.start();
            }
          }
          if (recorder?.state === 'recording' && (now - lastSpeech > 1250 || now - speechStarted >= 25_000)) {
            processing = lastSpeech - speechStarted >= 220;
            recorder.stop();
          }
        }
        frame = requestAnimationFrame(listen);
      };

      handlers.current.report(mutedNow ? 'Mic đã tắt' : 'Đang nghe');
      listen();
    } catch (error) {
      if (stopped) return;
      stop();
      setActive(false);
      handlers.current.report(error instanceof Error ? error.message : 'Không mở được mic.');
    }
  }

  return {
    active, muted, start,
    stop: () => {
      current.current?.stop();
      setActive(false);
      handlers.current.report('Đã kết thúc cuộc gọi.');
    },
    toggleMute: () => setMuted(current.current?.toggle() ?? false)
  };
}
