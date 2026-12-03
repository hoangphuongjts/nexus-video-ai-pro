import { execFile } from 'node:child_process';

export interface SpeechSegment {
  startSec: number;
  endSec: number;
  text: string;
}

export interface LocalTranscript {
  language: string;
  segments: SpeechSegment[];
}

const whisperScript = `
import json, sys, wave
import numpy as np
from faster_whisper import WhisperModel
source, model_name, language, local_only = sys.argv[1:]
model = WhisperModel(model_name, device="cpu", compute_type="int8", local_files_only=local_only == "true")
with wave.open(source, "rb") as audio_file:
    if (audio_file.getframerate(), audio_file.getnchannels(), audio_file.getsampwidth()) != (16000, 1, 2):
        raise ValueError("Expected mono 16 kHz PCM WAV")
    audio = np.frombuffer(audio_file.readframes(audio_file.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
segments, info = model.transcribe(audio, language=language or None, vad_filter=True)
result = {"language": info.language, "segments": [
    {"startSec": s.start, "endSec": s.end, "text": s.text.strip()} for s in segments
]}
print(json.dumps(result, ensure_ascii=False))
`.trim();

export function getPythonCandidates(): string[] {
  const raw = [process.env.NEXUS_PYTHON?.trim(), 'python', 'py', 'python3'].filter(Boolean) as string[];
  return Array.from(new Set(raw));
}

export function isWindowsStorePythonStub(err: any, stdout = '', stderr = ''): boolean {
  if (err?.code === 9009) return true;
  const combined = `${stdout}\n${stderr}`;
  return /Microsoft Store|was not found;\s*run without arguments|WindowsApps\\python/i.test(combined);
}

export interface PythonExecResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  missingOrStub?: boolean;
  error?: any;
}

export function execPythonCandidate(
  cmd: string,
  args: string[],
  opts: { timeout: number; maxBuffer?: number; env?: NodeJS.ProcessEnv }
): Promise<PythonExecResult> {
  return new Promise((resolve) => {
    execFile(cmd, args, { ...opts, windowsHide: true }, (error, stdout, stderr) => {
      const out = String(stdout || '');
      const errOut = String(stderr || '');
      if (!error && !isWindowsStorePythonStub(null, out, errOut)) {
        resolve({ ok: true, stdout: out, stderr: errOut });
        return;
      }
      const missingOrStub = error?.code === 'ENOENT' || isWindowsStorePythonStub(error, out, errOut);
      resolve({ ok: false, missingOrStub, error, stdout: out, stderr: errOut });
    });
  });
}

export async function findWorkingPython(
  checkArgs: string[] = ['--version']
): Promise<{ ok: boolean; command?: string; version?: string; stubDetected?: boolean }> {
  let stubDetected = false;
  for (const cmd of getPythonCandidates()) {
    const res = await execPythonCandidate(cmd, checkArgs, { timeout: 6000 });
    if (res.ok) {
      const version = (res.stdout || res.stderr).trim().split(/\r?\n/)[0] || 'OK';
      return { ok: true, command: cmd, version, stubDetected };
    }
    if (res.missingOrStub && isWindowsStorePythonStub(res.error, res.stdout, res.stderr)) {
      stubDetected = true;
    }
  }
  return { ok: false, stubDetected };
}

function parseLastTranscriptJson(stdout: string): LocalTranscript | null {
  const lines = String(stdout || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].startsWith('{')) continue;
    try {
      const data = JSON.parse(lines[i]) as LocalTranscript;
      if (typeof data?.language === 'string' && Array.isArray(data?.segments)) {
        return {
          language: data.language,
          segments: data.segments.filter(
            (segment) =>
              Number.isFinite(segment?.startSec) &&
              Number.isFinite(segment?.endSec) &&
              segment.endSec > segment.startSec &&
              typeof segment.text === 'string' &&
              segment.text.trim().length > 0
          )
        };
      }
    } catch {
      // Thử dòng trước đó nếu có log phụ ở stdout
    }
  }
  return null;
}

export async function recognizeLocalSpeech(
  audioPath: string,
  { model, language, localOnly }: { model: string; language?: string; localOnly: boolean }
): Promise<LocalTranscript> {
  const args = ['-c', whisperScript, audioPath, model, language || '', String(localOnly)];
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8', ...(localOnly ? { HF_HUB_OFFLINE: '1' } : {}) };
  let sawStub = false;

  for (const cmd of getPythonCandidates()) {
    const res = await execPythonCandidate(cmd, args, {
      timeout: 240000,
      maxBuffer: 2 * 1024 * 1024,
      env
    });
    if (res.ok === false) {
      if (res.missingOrStub) {
        if (isWindowsStorePythonStub(res.error, res.stdout, res.stderr)) sawStub = true;
        continue;
      }
      if (res.stderr.includes("No module named 'faster_whisper'")) {
        throw new Error('Python chưa có gói faster-whisper.');
      }
      if (res.stderr.includes("No module named 'numpy'")) {
        throw new Error('Python chưa có gói numpy để xử lý âm thanh Whisper.');
      }
      if (localOnly && /LocalEntryNotFoundError|offline mode|Cannot find an appropriate cached snapshot/i.test(res.stderr)) {
        throw new Error('Chưa có mô hình Whisper nhỏ trong bộ nhớ đệm của máy.');
      }
      throw new Error(res.error?.killed ? 'Nhận dạng lời thoại vượt quá thời gian chờ.' : 'Không nhận dạng được lời thoại bằng Whisper.');
    }

    const parsed = parseLastTranscriptJson(res.stdout);
    if (!parsed) {
      throw new Error('Whisper trả về dữ liệu lời thoại không đọc được.');
    }
    return parsed;
  }

  throw new Error(
    sawStub
      ? 'Python trên Windows đang trỏ vào alias Microsoft Store. Hãy cài Python 3.10+ thật vào PATH hoặc cấu hình NEXUS_PYTHON.'
      : 'Không tìm thấy Python. Hãy thêm Python vào PATH hoặc cấu hình NEXUS_PYTHON.'
  );
}
