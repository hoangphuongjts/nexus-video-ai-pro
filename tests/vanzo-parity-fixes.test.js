const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const esbuild = require('esbuild');
const ffmpegStatic = require('ffmpeg-static');

const ROOT = path.join(__dirname, '..');

function toArrayBuffer(text) {
  const b = Buffer.from(text);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

function compileTsToTemp(entryRelPath, outName) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-vanzo-test-'));
  const outFile = path.join(tmpDir, `${outName}.cjs`);
  esbuild.buildSync({
    entryPoints: [path.join(ROOT, entryRelPath)],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: outFile,
    external: ['electron', 'ffmpeg-static']
  });
  return { outFile, tmpDir };
}

async function withStubbedElectron(electronStub, fn) {
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return electronStub;
    if (request === 'ffmpeg-static') return ffmpegStatic;
    return origLoad.apply(this, arguments);
  };
  try {
    return await fn();
  } finally {
    Module._load = origLoad;
  }
}

async function withMockFetch(mockFetch, fn) {
  const origFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = origFetch;
  }
}

function readSrc(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function fnBody(src, fnStart, fnEnd) {
  const start = src.indexOf(fnStart);
  assert.notEqual(start, -1, `Không tìm thấy ${fnStart}`);
  const end = fnEnd ? src.indexOf(fnEnd, start) : src.length;
  assert.notEqual(end, -1, `Không tìm thấy ${fnEnd}`);
  return src.slice(start, end);
}

function makeContainer(entries) {
  const reg = new Map(entries);
  return {
    resolve: (k) => {
      if (!reg.has(k)) throw new Error(`Missing service: ${k}`);
      return reg.get(k);
    },
    register: (k, v) => {
      reg.set(k, v);
      return reg;
    }
  };
}

// ============================================================================
// 1. Backend DI & TTS (TtsModule, HttpTtsProviders, WindowsSapiProvider)
// ============================================================================

test('1.1 TtsModule resolves "secrets" (as registered in main.ts) and fallback "secretStore" for ElevenLabs status & CIT apiKey', async () => {
  const mainSrc = readSrc('src/main/main.ts');
  assert.ok(mainSrc.includes(".register('secrets', secrets)"), 'main.ts must register SecretStore under "secrets"');

  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/tts/TtsModule.ts', 'TtsModule');
  try {
    const { TtsModule } = require(outFile);
    const workDir = path.join(tmpDir, 'work');
    fs.mkdirSync(workDir, { recursive: true });

    const makeSecretStore = (elKey, citKey) => ({
      getSecret: (k) => (k === 'tts.elevenlabs.apiKey' ? elKey : k === 'tts.cit.apiKey' ? citKey : '')
    });

    await withMockFetch(
      async () => ({ ok: true, status: 200, json: async () => ({ status: 'ok' }) }),
      async () => {
        // Case A: registered under 'secrets' (main.ts convention)
        let capturedCitReq = null;
        let capturedElReq = null;
        const tts1 = new TtsModule([
          {
            id: 'cit',
            label: 'CIT',
            synthesize: async (req) => {
              capturedCitReq = req;
              return { ok: true, fileName: 'cit.wav', path: path.join(workDir, 'cit.wav') };
            }
          },
          {
            id: 'elevenlabs',
            label: 'EL',
            synthesize: async (req) => {
              capturedElReq = req;
              return { ok: true, fileName: 'el.mp3', path: path.join(workDir, 'el.mp3') };
            }
          }
        ]);
        tts1.init(makeContainer([
          ['ffmpegModule', { workDir }],
          ['secrets', makeSecretStore('el-key-primary', 'cit-key-primary')],
          ['store', { get: () => undefined }]
        ]));

        const st1 = await tts1.getStatus();
        assert.equal(st1.elevenlabs.configured, true);
        assert.equal(st1.cit.ready, true);

        await tts1.synthesize({ provider: 'cit', text: 'Xin chào' });
        assert.equal(capturedCitReq.apiKey, 'cit-key-primary');
        await tts1.synthesize({ provider: 'elevenlabs', text: 'Hello' });
        assert.equal(capturedElReq.apiKey, 'el-key-primary');

        // Case B: fallback to 'secretStore' when 'secrets' is absent or invalid
        let capturedFallbackCitReq = null;
        const tts2 = new TtsModule([
          {
            id: 'cit',
            label: 'CIT',
            synthesize: async (req) => {
              capturedFallbackCitReq = req;
              return { ok: true, fileName: 'cit2.wav', path: path.join(workDir, 'cit2.wav') };
            }
          }
        ]);
        tts2.init(makeContainer([
          ['ffmpegModule', { workDir }],
          ['secrets', {}], // invalid candidate without getSecret
          ['secretStore', makeSecretStore('el-key-fallback', 'cit-key-fallback')],
          ['store', { get: () => undefined }]
        ]));

        const st2 = await tts2.getStatus();
        assert.equal(st2.elevenlabs.configured, true);
        await tts2.synthesize({ provider: 'cit', text: 'Xin chào' });
        assert.equal(capturedFallbackCitReq.apiKey, 'cit-key-fallback');
      }
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('1.2 HttpTtsProviders rejects empty 0-byte audio response cleanly instead of returning ok: true', async () => {
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/tts/providers/HttpTtsProviders.ts', 'HttpTtsProviders');
  try {
    const { VieNeuProvider, CitVoiceProvider } = require(outFile);
    const workDir = path.join(tmpDir, 'work');
    fs.mkdirSync(workDir, { recursive: true });
    const cit = new CitVoiceProvider();
    const vieneu = new VieNeuProvider();

    // Case A: binary 0-byte audio/wav response
    await withMockFetch(
      async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'audio/wav' }),
        arrayBuffer: async () => new ArrayBuffer(0)
      }),
      async () => {
        const res = await cit.synthesize({ text: 'Hello', voiceId: 'af_heart', language: 'en', fileName: 'empty-bin' }, workDir);
        assert.equal(res.ok, false);
        assert.match(res.error, /rỗng/i);
        assert.equal(fs.existsSync(path.join(workDir, 'empty-bin.wav')), false);
      }
    );

    // Case B: JSON response with empty base64 payload
    await withMockFetch(
      async () => ({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ audio_base64: 'data:audio/wav;base64,' })
      }),
      async () => {
        const res = await vieneu.synthesize({ text: 'Xin chào', voiceId: 'Trúc Ly', fileName: 'empty-json' }, workDir);
        assert.equal(res.ok, false);
        assert.match(res.error, /rỗng/i);
        assert.equal(fs.existsSync(path.join(workDir, 'empty-json.wav')), false);
      }
    );

    // Case C: Valid binary WAV writes file and CIT forwards language while VieNeu omits it
    const bodies = [];
    await withMockFetch(
      async (_url, init) => {
        bodies.push(JSON.parse(init.body));
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'audio/wav' }),
          arrayBuffer: async () => toArrayBuffer('RIFF0000WAVE')
        };
      },
      async () => {
        const r1 = await cit.synthesize({ text: 'Hello', voiceId: 'af_heart', language: 'en', fileName: 'valid-cit' }, workDir);
        const r2 = await vieneu.synthesize({ text: 'Xin chào', voiceId: 'Trúc Ly', language: 'vi', fileName: 'valid-vi' }, workDir);
        assert.equal(r1.ok, true);
        assert.equal(r2.ok, true);
        assert.equal(bodies[0].language, 'en');
        assert.equal('language' in bodies[1], false);
      }
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('1.3 TtsModule Kokoro 400 retry preserves accurate fallback language handling and skips retry on network errors', async () => {
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/tts/TtsModule.ts', 'TtsModule');
  try {
    const { TtsModule } = require(outFile);
    const workDir = path.join(tmpDir, 'work');
    fs.mkdirSync(workDir, { recursive: true });

    // Case A: Kokoro fails 400 -> fallback to Vietnamese offline preset 'Trúc Ly' sets language='vi'
    const callsA = [];
    const ttsA = new TtsModule([
      {
        id: 'cit',
        label: 'CIT',
        synthesize: async (req) => {
          callsA.push({ voiceId: req.voiceId, language: req.language });
          if (callsA.length === 1) {
            return { ok: false, error: 'CIT Voice Studio lỗi (400): Voice not found' };
          }
          return { ok: true, provider: 'cit', fileName: `${req.fileName}.wav`, path: path.join(workDir, `${req.fileName}.wav`) };
        }
      }
    ]);
    ttsA.init(makeContainer([['ffmpegModule', { workDir }], ['store', { get: () => undefined }]]));

    const resA = await ttsA.synthesize({
      provider: 'cit',
      text: 'Hello world',
      voiceId: 'af_heart',
      language: 'en',
      fallbackVoiceId: 'Trúc Ly',
      fileName: 'kokoro-fallback-vi'
    });
    assert.equal(resA.ok, true);
    assert.equal(callsA.length, 2);
    assert.deepEqual(callsA[0], { voiceId: 'af_heart', language: 'en' });
    assert.deepEqual(callsA[1], { voiceId: 'Trúc Ly', language: 'vi' });
    assert.match(resA.note, /Trúc Ly/);
    assert.equal(resA.mediaUrl, 'nexus-media://work/kokoro-fallback-vi.wav');

    // Case B: Kokoro fails 400 -> fallback to another Kokoro voice 'af_heart' sets language='en'
    const callsB = [];
    const ttsB = new TtsModule([
      {
        id: 'cit',
        label: 'CIT',
        synthesize: async (req) => {
          callsB.push({ voiceId: req.voiceId, language: req.language });
          if (callsB.length === 1) {
            return { ok: false, error: 'CIT lỗi (400): invalid voice_id' };
          }
          return { ok: true, provider: 'cit', fileName: `${req.fileName}.wav` };
        }
      }
    ]);
    ttsB.init(makeContainer([['ffmpegModule', { workDir }], ['store', { get: () => undefined }]]));

    const resB = await ttsB.synthesize({
      provider: 'cit',
      text: '你好',
      voiceId: 'zf_xiaoxiao',
      language: 'zh',
      fallbackVoiceId: 'af_heart',
      fileName: 'kokoro-fallback-en'
    });
    assert.equal(resB.ok, true);
    assert.deepEqual(callsB[1], { voiceId: 'af_heart', language: 'en' });
    assert.match(resB.note, /giọng dự phòng af_heart/);

    // Case C: Non-400 network error does NOT retry
    let callsC = 0;
    const ttsC = new TtsModule([
      {
        id: 'cit',
        label: 'CIT',
        synthesize: async () => {
          callsC += 1;
          return { ok: false, error: 'Không kết nối được CIT Voice Studio (http://127.0.0.1:8001)' };
        }
      }
    ]);
    ttsC.init(makeContainer([['ffmpegModule', { workDir }], ['store', { get: () => undefined }]]));

    const resC = await ttsC.synthesize({
      provider: 'cit',
      text: 'Hello',
      voiceId: 'af_heart',
      language: 'en',
      fallbackVoiceId: 'Trúc Ly'
    });
    assert.equal(resC.ok, false);
    assert.equal(callsC, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('1.4 WindowsSapiProvider uses UTF-8 temp file, clamps rate, and rejects 0-byte WAV output', () => {
  const sapiSrc = readSrc('src/main/modules/tts/providers/WindowsSapiProvider.ts');
  assert.ok(sapiSrc.includes('System.IO.File]::ReadAllText'), 'Must read UTF-8 text from temp file');
  assert.ok(sapiSrc.includes('SetOutputToWaveFile'), 'Must write WAV output directly');
  assert.ok(sapiSrc.includes('buf.length === 0'), 'Must reject 0-byte SAPI WAV file');
  assert.ok(sapiSrc.includes('Math.max(-10, Math.min(10'), 'Must clamp SAPI rate to [-10, 10]');
});

// ============================================================================
// 2. FFmpeg & localSpeech (ffmpegPipeline.ts, localSpeech.ts, FfmpegModule.ts, AutoVideoModule.ts)
// ============================================================================

test('2.1 buildAtempoChain outputs atempo=1.25 and chains atempo cleanly for 0.25 and 4.0', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/shared/ffmpegPipeline.ts', 'ffmpegPipeline');
  try {
    const { buildVoicePreparationArgs, buildMergeFfmpegArgs } = require(outFile);
    const getAf = (args) => {
      const idx = args.indexOf('-af');
      return idx >= 0 ? args[idx + 1] : null;
    };

    assert.equal(getAf(buildVoicePreparationArgs('in.wav', 'out.wav', 1.25, false)), 'atempo=1.25');
    assert.equal(getAf(buildVoicePreparationArgs('in.wav', 'out.wav', 0.25, false)), 'atempo=0.5,atempo=0.50');
    assert.equal(getAf(buildVoicePreparationArgs('in.wav', 'out.wav', 4.0, false)), 'atempo=2.0,atempo=2.00');
    assert.equal(getAf(buildVoicePreparationArgs('in.wav', 'out.wav', 1, false)), null);

    // Extreme values clamp safely into [0.25, 4.0]
    assert.equal(getAf(buildVoicePreparationArgs('in.wav', 'out.wav', 0.1, false)), 'atempo=0.5,atempo=0.50');
    assert.equal(getAf(buildVoicePreparationArgs('in.wav', 'out.wav', 8.0, false)), 'atempo=2.0,atempo=2.00');

    const { args } = buildMergeFfmpegArgs({
      clips: [{ workName: 'c1.mp4', durationSec: 2, hasAudio: true }],
      aspectRatio: '9:16',
      playbackSpeed: 1.25,
      outputWorkName: 'out.mp4'
    });
    const fc = args[args.indexOf('-filter_complex') + 1];
    assert.ok(fc.includes('atempo=1.25'), 'buildMergeFfmpegArgs must include atempo=1.25 for audio clips');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2.2 localSpeech getPythonCandidates, isWindowsStorePythonStub, and parseLastTranscriptJson contract', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/media/localSpeech.ts', 'localSpeech');
  const origNexusPython = process.env.NEXUS_PYTHON;
  try {
    const { getPythonCandidates, isWindowsStorePythonStub } = require(outFile);

    delete process.env.NEXUS_PYTHON;
    assert.deepEqual(getPythonCandidates(), ['python', 'py', 'python3']);

    process.env.NEXUS_PYTHON = 'C:\\Python311\\python.exe';
    assert.deepEqual(getPythonCandidates(), ['C:\\Python311\\python.exe', 'python', 'py', 'python3']);

    process.env.NEXUS_PYTHON = 'python';
    assert.deepEqual(getPythonCandidates(), ['python', 'py', 'python3']);

    assert.equal(isWindowsStorePythonStub({ code: 9009 }), true);
    assert.equal(isWindowsStorePythonStub(null, '', 'Python was not found; run without arguments to install from the Microsoft Store'), true);
    assert.equal(isWindowsStorePythonStub(null, '', 'C:\\Users\\user\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe'), true);
    assert.equal(isWindowsStorePythonStub(null, 'Python 3.11.8', ''), false);

    const localSpeechSrc = readSrc('src/main/modules/media/localSpeech.ts');
    const parseBody = fnBody(localSpeechSrc, 'function parseLastTranscriptJson', 'export async function recognizeLocalSpeech');
    assert.ok(parseBody.includes('for (let i = lines.length - 1; i >= 0; i--)'), 'Must scan stdout lines from bottom up');
    assert.ok(parseBody.includes("if (!lines[i].startsWith('{')) continue"), 'Must ignore non-JSON log lines');
    assert.ok(parseBody.includes('segment.endSec > segment.startSec'), 'Must filter invalid segments with endSec <= startSec');
  } finally {
    if (origNexusPython === undefined) delete process.env.NEXUS_PYTHON;
    else process.env.NEXUS_PYTHON = origNexusPython;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2.3 FfmpegModule resolveSafe/write/read/remove and AutoVideoModule empty videoPath guard & configurable language', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-av-test-'));
  const electronStub = {
    app: { getPath: () => tmpRoot },
    dialog: {},
    BrowserWindow: class {}
  };

  const { outFile: ffFile, tmpDir: ffTmp } = compileTsToTemp('src/main/modules/media/FfmpegModule.ts', 'FfmpegModule');
  const { outFile: avFile, tmpDir: avTmp } = compileTsToTemp('src/main/modules/autovideo/AutoVideoModule.ts', 'AutoVideoModule');

  try {
    await withStubbedElectron(electronStub, async () => {
      const { FfmpegModule } = require(ffFile);
      const { AutoVideoModule } = require(avFile);

      const ff = new FfmpegModule();
      ff.init(makeContainer([
        ['bus', { emit: () => {} }],
        ['mediaStore', {}]
      ]));

      assert.equal(path.dirname(ff.resolveSafe('../escape.mp4')), ff.workDir);
      assert.throws(() => ff.resolveSafe(''), /Tên file không hợp lệ/);
      ff.write('sample.txt', Buffer.from('abc'));
      assert.equal(Buffer.from(ff.read('sample.txt').base64, 'base64').toString('utf8'), 'abc');
      ff.remove('sample.txt');
      assert.throws(() => ff.read('sample.txt'), /Không tìm thấy file/);
      const missingProbe = await ff.probeDuration('@work/does-not-exist.mp4');
      assert.equal(missingProbe.ok, false);

      const jobs = [
        {
          id: 'job-article',
          sourceType: 'article_url',
          sourceUrl: 'https://example.com/post',
          platform: 'article',
          title: 'Article',
          author: 'Author',
          videoPath: '',
          copyrightStatus: 'owned',
          copyrightNote: '',
          transcript: [],
          createdAt: new Date().toISOString()
        },
        {
          id: 'job-pending-copy',
          sourceType: 'local_video',
          sourceUrl: 'C:\\missing.mp4',
          platform: 'local',
          title: 'Pending',
          author: 'Author',
          videoPath: path.join(tmpRoot, 'missing.mp4'),
          copyrightStatus: 'pending',
          copyrightNote: '',
          transcript: [],
          createdAt: new Date().toISOString()
        }
      ];
      const backing = { 'autovideo:jobs': jobs };
      const av = new AutoVideoModule();
      av.init(makeContainer([
        ['store', { get: (k) => backing[k], set: (k, v) => { backing[k] = v; } }],
        ['ffmpegModule', ff]
      ]));

      const emptyVideoTranscribe = await av.transcribeWhisper('job-article', 'small', 'en');
      assert.equal(emptyVideoTranscribe.ok, false);
      assert.match(emptyVideoTranscribe.error, /không có tệp video nguồn hợp lệ/i);

      const emptyVideoDraft = await av.renderDraft({ jobId: 'job-article', mode: 'sub' });
      assert.equal(emptyVideoDraft.ok, false);
      assert.match(emptyVideoDraft.error, /không có tệp video nguồn hợp lệ/i);

      const invalidLang = await av.transcribeWhisper('job-article', 'small', 'invalid-lang');
      assert.equal(invalidLang.ok, false);
      assert.match(invalidLang.error, /Ngôn ngữ nhận dạng không hợp lệ/i);

      const blockedCopy = await av.transcribeWhisper('job-pending-copy', 'small', 'vi');
      assert.equal(blockedCopy.ok, false);
      assert.match(blockedCopy.error, /CỔNG BẢN QUYỀN/i);

      // Verify configurable language parameter (no hardcoded 'zh')
      const avSrc = readSrc('src/main/modules/autovideo/AutoVideoModule.ts');
      const transBody = fnBody(avSrc, 'async transcribeWhisper(', 'saveTranscript(');
      assert.ok(transBody.includes('language?: string'), 'transcribeWhisper must accept optional language');
      assert.ok(transBody.includes("rawLang && rawLang !== 'auto' ? rawLang.toLowerCase() : undefined"), 'Must normalize language and support auto');
      assert.ok(transBody.includes('recognizeLocalSpeech(audioPath, { model: modelSize, language: targetLanguage'), 'Must pass targetLanguage instead of hardcoded zh');
      assert.ok(!transBody.includes("language: 'zh'"), 'Must not hardcode language: zh');
    });
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(ffTmp, { recursive: true, force: true });
    fs.rmSync(avTmp, { recursive: true, force: true });
  }
});

// ============================================================================
// 3. Kokoro & Dialogue Voice (kokoroVoices.ts, studioDialogueVoice.ts, voiceNameMap.ts)
// ============================================================================

test('3.1 DIALOGUE_LANGUAGE_TO_CODE covers all 7 Kokoro languages and detectDialogueLanguageCode detects fr/es/vi/empty safely', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/shared/kokoroVoices.ts', 'kokoroVoices');
  try {
    const {
      DIALOGUE_LANGUAGE_TO_CODE,
      KOKORO_VOICE_BY_LANGUAGE,
      detectDialogueLanguageCode
    } = require(outFile);

    const required7 = ['en', 'es', 'fr', 'hi', 'ja', 'pt', 'zh'];
    const mappedCodes = new Set(Object.values(DIALOGUE_LANGUAGE_TO_CODE).filter(Boolean));
    for (const code of required7) {
      assert.ok(mappedCodes.has(code), `DIALOGUE_LANGUAGE_TO_CODE missing ${code}`);
      assert.ok(KOKORO_VOICE_BY_LANGUAGE[code], `KOKORO_VOICE_BY_LANGUAGE missing ${code}`);
    }

    assert.equal(detectDialogueLanguageCode('Bonjour, ça va très bien aujourd’hui !'), 'fr');
    assert.equal(detectDialogueLanguageCode('Cœur et sœur à Paris'), 'fr');
    assert.equal(detectDialogueLanguageCode('¡Hola! ¿Cómo estás hoy, niño?'), 'es');
    assert.equal(detectDialogueLanguageCode('Xin chào mọi người, sản phẩm này cực kỳ tiện lợi.'), 'vi');
    assert.equal(detectDialogueLanguageCode(''), 'vi');
    assert.equal(detectDialogueLanguageCode('   '), 'vi');
    assert.equal(detectDialogueLanguageCode('12345 !!! ???'), 'vi');
    assert.equal(detectDialogueLanguageCode(null), 'vi');
    assert.equal(detectDialogueLanguageCode(undefined), 'vi');
    assert.equal(detectDialogueLanguageCode('Hello everyone, check out this amazing review!'), 'en');
    assert.equal(detectDialogueLanguageCode('こんにちは、サンプル音声です。'), 'ja');
    assert.equal(detectDialogueLanguageCode('你好，这是示例声音。'), 'zh');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3.2 resolveStudioDialogueSafe warns without throwing on Kokoro+Vi mismatch, Vi voice+En language, and drops offline preset on ElevenLabs/Windows', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/renderer/modules/workflow/studioDialogueVoice.ts', 'studioDialogueVoice');
  try {
    const { resolveStudioDialogue, resolveStudioDialogueSafe, getStudioSceneDialogue } = require(outFile);

    const baseScript = {
      ttsProvider: 'cit',
      language: 'Tiếng Việt',
      voiceName: 'Nữ Hà Nội (Bạn bè)',
      voiceId: 'Trúc Ly',
      speed: 'Vừa'
    };

    // 1. Kokoro voice + Tiếng Việt -> resolveStudioDialogue throws, resolveStudioDialogueSafe warns cleanly
    const kokoroSpeaker = {
      id: 'char-1',
      name: 'Emma',
      voice: 'Heart',
      voiceBinding: { provider: 'cit', voiceId: 'af_heart', name: 'Heart' }
    };
    assert.throws(
      () => resolveStudioDialogue(baseScript, {}, [], kokoroSpeaker, 'Xin chào'),
      /chỉ đọc tiếng Anh/
    );
    const safeVi = resolveStudioDialogueSafe(baseScript, {}, [], kokoroSpeaker, 'Xin chào');
    assert.equal(safeVi.provider, 'cit');
    assert.equal(safeVi.voiceId, 'Trúc Ly');
    assert.equal(safeVi.languageCode, 'vi');
    assert.equal(safeVi.fallbackVoiceId, null);
    assert.match(safeVi.warning, /Đã tạm dùng giọng Việt Trúc Ly/);

    // 2. Kokoro voice + other foreign language mismatch (af_heart + ja) -> warns instead of throwing
    const safeForeign = resolveStudioDialogueSafe(
      { ...baseScript, language: '日本語' },
      {},
      [],
      kokoroSpeaker,
      'こんにちは'
    );
    assert.equal(safeForeign.voiceId, 'af_heart');
    assert.equal(safeForeign.languageCode, 'en');
    assert.equal(safeForeign.fallbackVoiceId, 'Trúc Ly');
    assert.match(safeForeign.warning, /chỉ đọc tiếng Anh/);

    // 3. Vietnamese offline voice + English language -> warns about wrong pronunciation
    const viSpeaker = {
      id: 'char-2',
      name: 'Lan',
      voice: 'Trúc Ly',
      voiceBinding: { provider: 'cit', voiceId: 'Trúc Ly', name: 'Trúc Ly' }
    };
    const safeViOnEn = resolveStudioDialogueSafe(
      { ...baseScript, language: 'English' },
      {},
      [],
      viSpeaker,
      'Hello everyone'
    );
    assert.equal(safeViOnEn.voiceId, 'Trúc Ly');
    assert.match(safeViOnEn.warning, /giọng tiếng Việt.*tiếng Anh/);

    // 4. Switching provider to 'elevenlabs' or 'windows' drops offline preset 'Trúc Ly'
    for (const targetProvider of ['elevenlabs', 'windows']) {
      const switched = resolveStudioDialogueSafe(
        { ...baseScript, ttsProvider: targetProvider, voiceId: 'Trúc Ly' },
        {},
        [],
        undefined,
        'Xin chào'
      );
      assert.equal(switched.provider, targetProvider);
      assert.equal(switched.voiceId, '', `Offline preset Trúc Ly must be dropped for ${targetProvider}`);
      assert.match(switched.warning, new RegExp(`chỉ dùng cho VieNeu/CIT.*${targetProvider}`));
    }

    // 5. getStudioSceneDialogue prefers dialogueLines, falls back to dialogue
    assert.deepEqual(
      getStudioSceneDialogue({ dialogue: 'Fallback', dialogueLines: [{ id: '1', text: '  ' }, { id: '2', text: 'Line 2' }] }),
      [{ id: '2', text: 'Line 2' }]
    );
    assert.deepEqual(
      getStudioSceneDialogue({ dialogue: 'Fallback', dialogueLines: [{ id: '1', text: '   ' }] }),
      [{ id: '', text: 'Fallback' }]
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3.3 VOICE_NAME_TO_PRESET aligns with VoiceLibraryModal and CharacterLibraryModal generated voice names', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/shared/voiceNameMap.ts', 'voiceNameMap');
  try {
    const {
      VOICE_NAME_TO_PRESET,
      VIENEU_TURBO_PRESET_NAMES,
      resolvePresetForVoiceName
    } = require(outFile);

    const voiceModalSrc = readSrc('src/renderer/components/VoiceLibraryModal.tsx');
    const charModalSrc = readSrc('src/renderer/components/CharacterLibraryModal.tsx');

    for (const [voiceName, preset] of Object.entries(VOICE_NAME_TO_PRESET)) {
      assert.ok(VIENEU_TURBO_PRESET_NAMES.includes(preset), `${preset} must exist in VIENEU_TURBO_PRESET_NAMES`);
      assert.ok(voiceModalSrc.includes(`name: '${voiceName}'`), `VoiceLibraryModal missing ${voiceName}`);
      assert.ok(voiceModalSrc.includes(`voiceId: '${preset}'`), `VoiceLibraryModal missing preset ${preset}`);
      assert.equal(resolvePresetForVoiceName(voiceName, 'cit'), preset);
      assert.equal(resolvePresetForVoiceName(voiceName, 'vieneu'), preset);
      assert.equal(resolvePresetForVoiceName(voiceName, 'elevenlabs'), null);
    }

    assert.ok(charModalSrc.includes('Object.keys(VOICE_NAME_TO_PRESET)'), 'CharacterLibraryModal must derive REGIONAL_VOICE_OPTIONS from VOICE_NAME_TO_PRESET');
    const genVoices = ['Nam Sài Gòn (Ấm áp)', 'Nam Hà Nội (Tâm sự)', 'Nữ Sài Gòn (Tự nhiên)', 'Nữ Hà Nội (Bạn bè)'];
    for (const v of genVoices) {
      assert.ok(charModalSrc.includes(`'${v}'`), `CharacterLibraryModal should reference ${v}`);
      assert.ok(Object.prototype.hasOwnProperty.call(VOICE_NAME_TO_PRESET, v), `Generated voice ${v} must exist in VOICE_NAME_TO_PRESET`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ============================================================================
// 4. Muse Attribution & Lane/Agent Safety
// ============================================================================

test('4.1 stripMuseBoilerplate / promptFingerprint distinguishes two scenes sharing identical FACE-LOCK + boi-canh boilerplate', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/shared/museImageAttribution.ts', 'museImageAttribution');
  try {
    const { promptFingerprint, matchRunForImage } = require(outFile);

    const sharedBoilerplateHeader = [
      'TẠO NGAY một ảnh duy nhất (không tạo nhiều ảnh ghép, không chia khung), tỷ lệ 9:16, không chữ trên ảnh.',
      'Nhân vật "Ngọc Anh" đã KHÓA CỨNG (FACE-LOCK seed:884422): giữ nguyên tuyệt đối gương mặt, kiểu tóc, màu da, trang phục từ ảnh tham chiếu.',
      'Dùng ảnh tham chiếu đã đính kèm cho đúng nhân vật và sản phẩm.'
    ].join('\n');
    const sharedBoilerplateFooter = [
      'Dùng tệp đính kèm boi-canh làm ảnh tham chiếu cho không gian và ánh sáng.',
      'LƯU Ý QUAN TRỌNG: lần gửi trước Muse không trả về ảnh. Lần này BẮT BUỘC chỉ tạo và trả về đúng một ảnh duy nhất theo mô tả.'
    ].join('\n');

    const promptA = `${sharedBoilerplateHeader}\nCảnh 1: Cô gái cầm chai serum vitamin C trong phòng tắm sáng, cận cảnh giọt tinh chất trên tay.\n${sharedBoilerplateFooter}`;
    const promptB = `${sharedBoilerplateHeader}\nCảnh 2: Cô gái ngồi quán cà phê ngoài trời giơ hộp kem chống nắng SPF50 dưới nắng sớm.\n${sharedBoilerplateFooter}`;

    const fpA = promptFingerprint(promptA);
    const fpB = promptFingerprint(promptB);
    assert.notEqual(fpA, fpB, 'Fingerprints of distinct scenes must not collide');
    assert.ok(fpA.includes('serum vitamin c'));
    assert.ok(fpB.includes('kem chống nắng spf50'));

    const runA = { jobId: 'job-a', runId: 'run-a', prompt: promptA };
    const runB = { jobId: 'job-b', runId: 'run-b', prompt: promptB };

    // Simulate separate chat turns under a shared conversation container
    const chatThread = { tagName: 'DIV', textContent: `${promptA}\n${promptB}`, parentElement: { tagName: 'BODY', textContent: '', parentElement: null } };
    const turnA = { tagName: 'DIV', textContent: promptA, parentElement: chatThread };
    const turnB = { tagName: 'DIV', textContent: promptB, parentElement: chatThread };
    const imgA = { tagName: 'IMG', textContent: '', parentElement: turnA };
    const imgB = { tagName: 'IMG', textContent: '', parentElement: turnB };

    assert.equal(matchRunForImage(imgA, [runA, runB])?.runId, 'run-a');
    assert.equal(matchRunForImage(imgB, [runA, runB])?.runId, 'run-b');

    // Ambiguous container containing both prompts returns null
    const imgAmbiguous = { tagName: 'IMG', textContent: '', parentElement: chatThread };
    assert.equal(matchRunForImage(imgAmbiguous, [runA, runB]), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4.2 MuseLaneModule dispose clears imageWatchTimers and prefetchRemoteImagesForJob fetches remote product & face images', async () => {
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseLaneModule');
  const electronStub = {
    BrowserWindow: class {},
    dialog: {},
    nativeImage: {},
    session: {}
  };

  try {
    await withStubbedElectron(electronStub, async () => {
      const { MuseLaneModule } = require(outFile);
      const muse = new MuseLaneModule();
      muse.imageWatchdogMs = 60_000;
      muse.init(makeContainer([
        ['proxyModule', {}],
        ['ffmpegModule', {}],
        ['bus', { emit: () => {} }],
        ['store', { get: () => undefined, set: () => true }]
      ]));

      let destroyed = false;
      muse.lanes.set('lane-1', {
        win: {
          isDestroyed: () => false,
          destroy: () => { destroyed = true; },
          webContents: { send: () => {} }
        },
        partition: 'persist:muse-lane-lane-1',
        slots: new Set()
      });

      const sent = muse.send('lane-1', {
        jobId: 'img-job-1',
        projectId: 'proj-1',
        kind: 'image',
        prompt: 'Tạo ảnh sản phẩm'
      });
      assert.equal(sent.ok, true);
      assert.equal(muse.imageWatchTimers.size, 1);

      muse.dispose();
      assert.equal(muse.imageWatchTimers.size, 0, 'dispose must clear all imageWatchTimers');
      assert.equal(destroyed, true);
      assert.equal(muse.lanes.size, 0);

      // prefetchRemoteImagesForJob converts remote HTTP(S) faceImages & lockedProductImages to data URLs
      await withMockFetch(
        async (url) => {
          if (String(url).endsWith('prod.png')) {
            return {
              ok: true,
              headers: new Headers({ 'content-type': 'image/png' }),
              arrayBuffer: async () => toArrayBuffer('PNG_BYTES')
            };
          }
          if (String(url).endsWith('face.jpg')) {
            return {
              ok: true,
              headers: new Headers({ 'content-type': 'image/jpeg; charset=utf-8' }),
              arrayBuffer: async () => toArrayBuffer('JPG_BYTES')
            };
          }
          return {
            ok: true,
            headers: new Headers({ 'content-type': 'text/html' }),
            arrayBuffer: async () => toArrayBuffer('<html>')
          };
        },
        async () => {
          const prefetched = await muse.prefetchRemoteImagesForJob({
            jobId: 'j-remote',
            projectId: 'p1',
            prompt: 'test',
            lockedProductImages: ['https://cdn.example.com/prod.png', 'https://cdn.example.com/not-image'],
            lockedCharacters: [{ id: 'c1', name: 'Linh', faceImages: ['https://cdn.example.com/face.jpg'] }]
          });

          assert.equal(prefetched.lockedProductImages[0], `data:image/png;base64,${Buffer.from('PNG_BYTES').toString('base64')}`);
          assert.equal(prefetched.lockedProductImages[1], 'https://cdn.example.com/not-image');
          assert.equal(prefetched.lockedCharacters[0].faceImages[0], `data:image/jpeg;base64,${Buffer.from('JPG_BYTES').toString('base64')}`);
        }
      );
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4.3 preload-muse.ts contract: tryCaptureVideo attribution, >=10KB seenImages gate, WeakSet scan, findFileInput skips disabled & prefers image', () => {
  const preloadMuseSrc = readSrc('src/preload/preload-muse.ts');

  const capVideo = fnBody(preloadMuseSrc, 'async function tryCaptureVideo', 'function detectImageMimeType');
  assert.ok(capVideo.includes('matchRunForImage(video, promptRuns)'), 'tryCaptureVideo must use matchRunForImage');
  assert.ok(capVideo.includes('jobId: matched.jobId, runId: matched.runId'), 'tryCaptureVideo must attach matched jobId/runId');

  const capImg = fnBody(preloadMuseSrc, 'async function tryCaptureImage', 'function startCaptureObserver');
  const sizeIdx = capImg.indexOf('if (buf.byteLength < 10000) return;');
  const seenIdx = capImg.indexOf('seenImages.add(src);', sizeIdx);
  assert.ok(sizeIdx !== -1 && seenIdx !== -1 && sizeIdx < seenIdx, 'seenImages.add must only run after >=10KB check');

  assert.ok(preloadMuseSrc.includes('const observedMedia = new WeakSet<Element>()'), 'Must track observed elements via WeakSet');
  const observerBody = fnBody(preloadMuseSrc, 'function startCaptureObserver', "window.addEventListener('DOMContentLoaded'");
  assert.ok(observerBody.includes('!observedMedia.has(') && observerBody.includes('observedMedia.add('), 'scan must deduplicate listeners with observedMedia WeakSet');

  const pickBody = fnBody(preloadMuseSrc, 'function pickEnabledFileInput', 'function findFileInput');
  assert.ok(pickBody.includes('!input.disabled'), 'pickEnabledFileInput must skip disabled file inputs');
  assert.ok(pickBody.includes('/image/i.test(input.accept'), 'pickEnabledFileInput must prefer image-accepting inputs');
  const findBody = fnBody(preloadMuseSrc, 'function findFileInput', 'function composerScope');
  assert.ok(findBody.includes('pickEnabledFileInput(form)') && findBody.includes('pickEnabledFileInput(composerScope(composer))'), 'findFileInput must use pickEnabledFileInput');
});

test('4.4 MuseAgentModule showForManualSend avoids loginWatch=true', async () => {
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseAgentModule.ts', 'MuseAgentModule');
  const electronStub = { BrowserWindow: class {}, session: {} };

  try {
    await withStubbedElectron(electronStub, async () => {
      const { MuseAgentModule } = require(outFile);
      const agentMod = new MuseAgentModule();
      agentMod.init(makeContainer([
        ['bus', { emit: () => {} }],
        ['store', { get: () => undefined, set: () => true }]
      ]));

      let shown = false;
      let focused = false;
      agentMod.win = {
        isDestroyed: () => false,
        show: () => { shown = true; },
        focus: () => { focused = true; }
      };
      agentMod.loginWatch = false;

      await agentMod.showForManualSend();
      assert.equal(shown, true);
      assert.equal(focused, true);
      assert.equal(agentMod.loginWatch, false, 'showForManualSend must not enable loginWatch');

      // Manual-required event path keeps loginWatch false
      agentMod.pending = { requestId: 'req-1', resolve: () => {} };
      agentMod.onPreloadEvent({ requestId: 'req-1', type: 'manual_required' });
      assert.equal(agentMod.loginWatch, false);
    });

    const preloadAgentSrc = readSrc('src/preload/preload-muse-agent.ts');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ============================================================================
// 5. Renderer End-to-End Parity Contracts
// ============================================================================

test('5.1 QuickModeTab contracts: syncQuickScenes & Ghép & Xuất MP4 button', () => {
  const quickSrc = readSrc('src/renderer/modules/workflow/QuickModeTab.tsx');
  const submitBody = fnBody(quickSrc, 'const submitJobs', 'const handleStartBatch');
  assert.ok(submitBody.includes('syncQuickScenes(project.scenes || [], entries)'), 'submitJobs must sync quick scenes');

  const syncBody = fnBody(quickSrc, 'function syncQuickScenes', 'const handleQuickVoiceChange');
  assert.ok(syncBody.includes('quickProductTitle: product.title'), 'syncQuickScenes must map quickProductTitle');
  assert.ok(syncBody.includes('imageApproved: true'), 'syncQuickScenes must mark quick scenes imageApproved');

  assert.ok(quickSrc.includes('canQuickMerge'), 'QuickModeTab must compute canQuickMerge');
  assert.ok(quickSrc.includes('handleOpenQuickMerge'), 'QuickModeTab must have handleOpenQuickMerge');
  assert.ok(quickSrc.includes('Ghép & Xuất MP4'), 'QuickModeTab must render Ghép & Xuất MP4 button');
  const openMergeBody = fnBody(quickSrc, 'const handleOpenQuickMerge', 'return (');
  assert.ok(openMergeBody.includes("studioView: 'merge'") && openMergeBody.includes("studioStep: 'step4'"), 'handleOpenQuickMerge must jump to Step 4 merge');
});

test('5.2 DetailStudioView contracts: Detail shop read, Rà kịch bản & thoại bằng AI, Clone AI script rewrite, and media fallback', () => {
  const studioSrc = readSrc('src/renderer/modules/workflow/DetailStudioView.tsx');

  const readDetailBody = fnBody(studioSrc, 'const handleReadDetailProduct', 'const toggleDetailProductImage');
  assert.ok(readDetailBody.includes('api?.shopRead?.(rawUrl)'), 'Detail shop read must invoke api.shopRead');
  assert.ok(readDetailBody.includes('res.product || res'), 'Detail shop read must unwrap res.product');
  assert.ok(readDetailBody.includes('lockedImages'), 'Detail shop read must populate lockedImages');
  assert.ok(studioSrc.includes('Mở Shop') && studioSrc.includes('api?.shopShow?.(true,'), 'Detail Mở Shop button must pass visible=true');

  assert.ok(studioSrc.includes('Rà kịch bản & thoại bằng AI'), 'DetailStudioView must expose Rà kịch bản & thoại bằng AI button');
  assert.ok(studioSrc.includes("handleSendIdeaToAi('review')"), 'Review button must call handleSendIdeaToAi("review")');
  const reviewBody = fnBody(studioSrc, 'const buildAiReviewPrompt', 'const handleSendIdeaToAi');
  assert.ok(reviewBody.includes('dialogueReviewInstruction({ ...scriptCfg, reviewDialogueNatural: true })'), 'Review prompt must enforce natural dialogue review');

  assert.ok(studioSrc.includes('Viết kịch bản theo mẫu (AI)'), 'Clone mode must expose AI script rewrite button');
  const rewriteBody = fnBody(studioSrc, 'const handleCloneRewriteScript', 'const handleUploadProduct');
  assert.ok(rewriteBody.includes('api?.ai?.generateScript?.('), 'Clone AI rewrite must call api.ai.generateScript');
  assert.ok(rewriteBody.includes('previewInStudio: true'), 'Clone AI rewrite must pass previewInStudio: true for AiHubModule JSON validation');
  assert.ok(rewriteBody.includes('scriptText: nextScriptText'), 'Clone AI rewrite must save formatted scriptText to cloneProducts entry');
  assert.ok(studioSrc.includes('sel.imageUrl || `nexus-media://media/${encodeURIComponent(sel.imageMediaId'), 'Right inspector preview must fallback to nexus-media://media');
});

test('5.3 Step4MergeExportTab contracts: voiceLibrary, mediaUrl, speed, temp file cleanup, and dialogueLines fallback', () => {
  const step4Src = readSrc('src/renderer/modules/workflow/Step4MergeExportTab.tsx');

  const testVoiceBody = fnBody(step4Src, 'const handleTestVoice', 'const saveMergeAsset');
  assert.ok(testVoiceBody.includes("api.store.get('voiceLibrary')"), 'handleTestVoice must load voiceLibrary');
  assert.ok(testVoiceBody.includes('resolveStudioDialogue(scriptCfg, ttsCfg, voiceLib'), 'handleTestVoice must pass voiceLib to resolveStudioDialogue');
  assert.ok(testVoiceBody.includes('speed: resolveTtsSpeed(scriptCfg.speed)'), 'handleTestVoice must pass speed');
  assert.ok(testVoiceBody.includes('res.mediaUrl || res.dataUrl'), 'handleTestVoice must support res.mediaUrl || res.dataUrl');

  const renderMergeBody = fnBody(step4Src, 'const renderMerge', 'const runMerge');
  assert.ok(renderMergeBody.includes("api.store.get('voiceLibrary')"), 'renderMerge must load voiceLibrary');
  assert.ok(renderMergeBody.includes('speed: resolveTtsSpeed(exportScript.speed)'), 'renderMerge must pass the export configuration speed to ttsSynthesize');
  assert.ok(renderMergeBody.includes('getStudioSceneDialogue('), 'renderMerge must resolve dialogueLines with dialogue fallback');
  assert.ok(renderMergeBody.includes('preparedFiles.map((file) => api.ffmpeg.remove(file))'), 'renderMerge must clean up preparedFiles in finally');
  assert.ok(step4Src.includes('api?.ffmpeg?.remove?.(testVoiceFileRef.current)'), 'Step4 must clean up testVoiceFileRef temp file');
});

test('5.4 AgentWorkspace & useAgentCall contracts: voice call reply, agent:model restore, and museAgent.cancel()', () => {
  const agentSrc = readSrc('src/renderer/modules/ai/AgentWorkspace.tsx');
  const callSrc = readSrc('src/renderer/modules/ai/useAgentCall.ts');

  assert.ok(callSrc.includes('handlers.current.send(result.text, turnAbort.signal)'), 'useAgentCall must send transcript and await reply');
  assert.ok(callSrc.includes('handlers.current.resolveTts?.(reply)'), 'useAgentCall must resolve TTS prefs from reply');
  assert.ok(callSrc.includes('new Audio(voice.dataUrl || voice.mediaUrl)'), 'useAgentCall must play synthesized reply audio');
  assert.ok(callSrc.includes('api.ffmpeg?.remove?.(tempFileName)'), 'useAgentCall must clean up temp voice file');

  assert.ok(agentSrc.includes("sendManager(text, 'reply', { signal, fromVoice: true })"), 'AgentWorkspace must wire voice call to sendManager');
  assert.ok(agentSrc.includes("api?.store?.get?.('agent:model')"), 'AgentWorkspace must restore agent:model on mount');
  assert.ok(agentSrc.includes("api.store.set('agent:model', nextModel)"), 'AgentWorkspace must persist agent:model');
  assert.ok(agentSrc.includes('api?.museAgent?.cancel?.()'), 'AgentWorkspace must call museAgent.cancel() on abort and cancel button');
});

test('5.5 CharacterLibraryModal, ProxySettingsTab & App TopBar contracts: isAnimalSpeaking, mood, TTS settings, HelpCircle quick guide', () => {
  const charSrc = readSrc('src/renderer/components/CharacterLibraryModal.tsx');
  assert.ok(charSrc.includes('isAnimalSpeaking'), 'CharacterLibraryModal must handle isAnimalSpeaking');
  assert.ok(charSrc.includes('draftChar.isAnimalSpeaking') && charSrc.includes('shown.isAnimalSpeaking'), 'Both draft & character editor must bind isAnimalSpeaking');
  assert.ok(charSrc.includes('CHARACTER_MOODS') && charSrc.includes('draftChar.mood') && charSrc.includes('shown.mood'), 'Both draft & character editor must bind mood');

  const proxySrc = readSrc('src/renderer/modules/settings/ProxySettingsTab.tsx');
  assert.ok(proxySrc.includes("'tts.elevenlabs.apiKey'") && proxySrc.includes("'tts.cit.apiKey'"), 'ProxySettingsTab must manage ElevenLabs & CIT keys via SecretStore');
  assert.ok(proxySrc.includes('CIT_DEFAULT_ENDPOINT') && proxySrc.includes('VIENEU_DEFAULT_ENDPOINT'), 'ProxySettingsTab must expose CIT & VieNeu default endpoints');
  assert.ok(proxySrc.includes('Khôi phục endpoint mặc định'), 'ProxySettingsTab must offer endpoint reset button');

  const appSrc = readSrc('src/renderer/App.tsx');
  assert.ok(appSrc.includes('HelpCircle'), 'App.tsx must import HelpCircle icon');
  assert.ok(appSrc.includes('onOpenQuickHelp') && appSrc.includes('<HelpCircle size={14} />'), 'TopBar must render HelpCircle quick guide button');
  assert.ok(appSrc.includes('QuickHelpModal') && appSrc.includes('TRỢ GIÚP NHANH — QUY TRÌNH NEXUS VIDEO AI PRO'), 'App.tsx must render QuickHelpModal');
});

test('clone production scopes stages and retries to each product and background', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/renderer/modules/workflow/cloneProductions.ts', 'clone-productions');
  const coordinator = compileTsToTemp('src/renderer/modules/workflow/studioAutoCreate.ts', 'clone-coordinator');
  try {
    const { buildCloneProductions } = require(outFile);
    const { nextStudioAutoStep, startStudioAutoRun } = require(coordinator.outFile);
    const source = {
      id: 'parent', scriptCfg: { cameraMode: 'POV', hasDialogue: true },
      castCharacterIds: ['char-1'], mergeCfg: {}, cloneBackgrounds: [
        { id: 'one', description: 'Studio' }, { id: 'two', description: 'Kitchen', mediaId: 'background' }
      ],
      cloneProducts: [{
        id: 'cup', title: 'Cup', price: '', images: ['cup-photo'], selectedImages: ['cup-photo'],
        scriptText: 'Cảnh 1 (hình): Show cup\nCảnh 1: "Look here"\nCảnh 2 (hình): Pour water'
      }]
    };
    const create = (id, name, mode) => ({ id, name, mode, product: {}, quickJobs: [] });
    const [first, second] = buildCloneProductions(source, create);
    assert.equal(first.scenes.length, 2);
    assert.equal(first.scenes[0].dialogue, 'Look here');
    assert.deepEqual(first.castCharacterIds, []);
    assert.deepEqual(first.product.lockedImages, ['cup-photo']);
    assert.equal(second.bgMediaId, 'background');
    assert.notEqual(first.scenes[0].id, second.scenes[0].id);
    const run = first.studioAutoRun;
    assert.equal(nextStudioAutoStep(first, run).kind, 'image');
    first.scenes[0].videoMediaId = 'saved-video';
    first.scenes[1].imageMediaId = 'scene-image';
    assert.equal(nextStudioAutoStep(first, run).type, 'approve-images');
    first.scenes[1].imageApproved = true;
    first.quickJobs = [{ id: 'failed', sceneId: first.scenes[1].id, kind: 'video', status: 'failed' }];
    assert.equal(nextStudioAutoStep(first, run).type, 'pause');
    const retry = { ...run, ...startStudioAutoRun('retry', first.quickJobs) };
    const step = nextStudioAutoStep(first, retry);
    assert.equal(step.kind, 'video');
    assert.deepEqual(step.scenes.map(({ id }) => id), [first.scenes[1].id]);
    first.scenes.pop();
    assert.equal(nextStudioAutoStep(first, retry).type, 'pause');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(coordinator.tmpDir, { recursive: true, force: true });
  }
});
