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

export function recognizeLocalSpeech(
  audioPath: string,
  { model, language, localOnly }: { model: string; language?: string; localOnly: boolean }
): Promise<LocalTranscript> {
  return new Promise((resolve, reject) => {
    execFile(process.env.NEXUS_PYTHON || 'python', ['-c', whisperScript, audioPath, model, language || '', String(localOnly)], {
      timeout: 240000,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', ...(localOnly ? { HF_HUB_OFFLINE: '1' } : {}) }
    }, (error, stdout, stderr) => {
      if (error) {
        if (error.code === 'ENOENT') return reject(new Error('Không tìm thấy Python. Hãy thêm Python vào PATH hoặc cấu hình NEXUS_PYTHON.'));
        if (stderr.includes("No module named 'faster_whisper'")) return reject(new Error('Python chưa có gói faster-whisper.'));
        if (localOnly && /LocalEntryNotFoundError|offline mode|Cannot find an appropriate cached snapshot/i.test(stderr)) {
          return reject(new Error('Chưa có mô hình Whisper nhỏ trong bộ nhớ đệm của máy.'));
        }
        return reject(new Error(error.killed ? 'Nhận dạng lời thoại vượt quá thời gian chờ.' : 'Không nhận dạng được lời thoại bằng Whisper.'));
      }
      try {
        const data = JSON.parse(stdout.trim()) as LocalTranscript;
        if (typeof data.language !== 'string' || !Array.isArray(data.segments)) throw new Error();
        resolve({
          language: data.language,
          segments: data.segments.filter((segment) =>
            Number.isFinite(segment?.startSec) && Number.isFinite(segment?.endSec) && segment.endSec > segment.startSec &&
            typeof segment.text === 'string' && segment.text.trim().length > 0)
        });
      } catch {
        reject(new Error('Whisper trả về dữ liệu lời thoại không đọc được.'));
      }
    });
  });
}
