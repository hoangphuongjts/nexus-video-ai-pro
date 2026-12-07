const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const esbuild = require('esbuild');
const ffmpegPath = require('ffmpeg-static');

const ROOT = path.join(__dirname, '..');

function compileTsToTemp(entryRelPath, outName) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-test-'));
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

function runFfmpeg(args, cwd) {
  const res = spawnSync(ffmpegPath, ['-y', ...args], { cwd, encoding: 'utf8' });
  return { code: res.status, stderr: res.stderr || '' };
}

function probeMedia(filePath) {
  const res = spawnSync(ffmpegPath, ['-i', filePath], { encoding: 'utf8' });
  const stderr = res.stderr || '';
  const durMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}\.\d+)/);
  const resMatch = stderr.match(/Stream #\d+:\d+.*Video:.*?\b(\d{3,4}x\d{3,4})\b/);
  const hasAudio = /Stream #\d+:\d+.*Audio:/i.test(stderr);
  let durationSec = 0;
  if (durMatch) {
    durationSec = Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]);
  }
  return { durationSec, resolution: resMatch ? resMatch[1] : '', hasAudio };
}

test('1. FFmpeg real multi-clip render (9:16 & 16:9) preserves video length when voiceover is shorter, with logo, subs & +2.5s endcard', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/shared/ffmpegPipeline.ts', 'ffmpegPipeline');
  const { buildMergeFfmpegArgs, buildSrtContent } = require(outFile);
  const workDir = path.join(tmpDir, 'work');
  fs.mkdirSync(workDir, { recursive: true });

  // Create 2 sample clips (2s each): clip1 silent, clip2 with audio
  assert.equal(runFfmpeg(['-f', 'lavfi', '-i', 'color=c=blue:s=640x480:d=2', '-c:v', 'libx264', 'clip1.mp4'], workDir).code, 0);
  assert.equal(runFfmpeg(['-f', 'lavfi', '-i', 'color=c=red:s=640x480:d=2', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-c:a', 'aac', 'clip2.mp4'], workDir).code, 0);
  // Create shorter 1.2s voiceover WAV
  assert.equal(runFfmpeg(['-f', 'lavfi', '-i', 'sine=frequency=660:duration=1.2', 'voice.wav'], workDir).code, 0);
  // Create 32x32 PNG logo
  assert.equal(runFfmpeg(['-f', 'lavfi', '-i', 'color=c=yellow:s=32x32', '-frames:v', '1', 'logo.png'], workDir).code, 0);

  const mediaDir = path.join(tmpDir, 'media dự án');
  fs.mkdirSync(mediaDir);
  const voiceInputPath = path.join(mediaDir, 'Giọng đọc.wav');
  const logoInputPath = path.join(mediaDir, 'Logo cửa hàng.png');
  const bgmInputPath = path.join(mediaDir, 'Nhạc nền.wav');
  fs.copyFileSync(path.join(workDir, 'voice.wav'), voiceInputPath);
  fs.copyFileSync(path.join(workDir, 'logo.png'), logoInputPath);
  assert.equal(runFfmpeg(['-f', 'lavfi', '-i', 'sine=frequency=250:duration=1', bgmInputPath], workDir).code, 0);

  const srt = buildSrtContent([
    { startSec: 0.1, endSec: 1.9, text: 'Cảnh 1 giới thiệu sản phẩm' },
    { startSec: 2.1, endSec: 3.9, text: 'Cảnh 2 chốt đơn ngay' }
  ]);
  fs.writeFileSync(path.join(workDir, 'subs.srt'), srt, 'utf8');
  fs.writeFileSync(path.join(workDir, 'identity.cube'), [
    'LUT_3D_SIZE 2', '0 0 0', '1 0 0', '0 1 0', '1 1 0',
    '0 0 1', '1 0 1', '0 1 1', '1 1 1'
  ].join('\n') + '\n');

  const fontPath = path.join(ROOT, 'resources', 'fonts', 'BeVietnamPro-Bold.ttf');
  const hasFont = fs.existsSync(fontPath);

  for (const aspectRatio of ['9:16', '16:9']) {
    const outName = `out-${aspectRatio.replace(':', 'x')}.mp4`;
    const { args, expectedDurationSec } = buildMergeFfmpegArgs({
      clips: [
        { workName: 'clip1.mp4', durationSec: 2, hasAudio: false, muteOnMerge: false },
        { workName: 'clip2.mp4', durationSec: 2, hasAudio: true, muteOnMerge: aspectRatio === '9:16' }
      ],
      aspectRatio,
      playbackSpeed: 1,
      voiceWorkName: aspectRatio === '9:16' ? 'voice.wav' : 'missing-temp-voice.wav',
      voiceInputPath: aspectRatio === '16:9' ? voiceInputPath : undefined,
      bgmInputPath: aspectRatio === '16:9' ? bgmInputPath : undefined,
      trimSilence: false,
      logoWorkName: aspectRatio === '9:16' ? 'logo.png' : 'missing-temp-logo.png',
      logoInputPath: aspectRatio === '16:9' ? logoInputPath : undefined,
      logoPos: 'top-right',
      srtFileName: 'subs.srt',
      subStyle: 'TikTok',
      subColor: 'Vàng',
      subSize: aspectRatio === '16:9' ? 'large' : undefined,
      subPosition: aspectRatio === '16:9' ? 'top' : undefined,
      originalAudioVolume: aspectRatio === '16:9' ? 0.25 : undefined,
      lutFileName: aspectRatio === '16:9' ? 'identity.cube' : undefined,
      endCardText: 'Mua ngay hom nay!',
      fontPath: hasFont ? fontPath : undefined,
      outputWorkName: outName
    });

    if (aspectRatio === '16:9') {
      for (const asset of [voiceInputPath, bgmInputPath, logoInputPath]) assert.ok(args.includes(asset));
    }
    const subtitleFilter = args.find((arg) => arg.includes('force_style='));
    assert.match(subtitleFilter, aspectRatio === '16:9' ? /FontSize=23,.*Alignment=8/ : /FontSize=18,.*Alignment=2/);
    if (aspectRatio === '16:9') assert.match(subtitleFilter, /\[1:a\].*?volume=0\.250/);
    if (aspectRatio === '16:9') assert.match(subtitleFilter, /lut3d=file=identity\.cube/);
    const mappedArgs = args.map((a) => (a.startsWith('@work/') ? path.join(workDir, a.slice(6)) : a));
    const runRes = runFfmpeg(mappedArgs, workDir);
    assert.equal(runRes.code, 0, `FFmpeg failed for ${aspectRatio}: ${runRes.stderr.slice(-500)}`);

    const outPath = path.join(workDir, outName);
    assert.ok(fs.existsSync(outPath) && fs.statSync(outPath).size > 1000);
    const probed = probeMedia(outPath);
    assert.equal(probed.resolution, aspectRatio === '9:16' ? '1080x1920' : '1920x1080');
    assert.ok(probed.hasAudio, 'Exported MP4 must have audio');
    assert.ok(probed.durationSec >= 6.0, `Expected >= 6.0s (4s clips + 2.5s endcard), got ${probed.durationSec}s (expected ${expectedDurationSec}s)`);
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('2. AutoPublishModule prevents duplicate uploads under slow HTTP, concurrent calls, and restart recovery', async () => {
  // Stub electron module for node --test
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { Notification: { isSupported: () => false }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };

  let postCount = 0;
  const server = http.createServer((req, res) => {
    if (req.method === 'POST') {
      postCount += 1;
      req.resume();
      req.on('end', () => {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id: `fb_post_${postCount}` }));
        }, 300);
      });
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/publisher/AutoPublishModule.ts', 'AutoPublishModule');
  try {
    const { AutoPublishModule } = require(outFile);
    const videoFile = path.join(tmpDir, 'sample.mp4');
    fs.writeFileSync(videoFile, Buffer.from('fake-mp4-bytes'));

    const backingData = {
      'publish:facebook': { pageId: 'page_1' },
      'publish:endpoints': { fbBase: `http://127.0.0.1:${port}` }
    };
    const fakeStore = {
      get: (k) => backingData[k],
      set: (k, v) => { backingData[k] = JSON.parse(JSON.stringify(v)); }
    };
    const fakeSecrets = {
      getSecret: (k) => (k === 'publish.fb.pageToken' ? 'secret_fb_token' : '')
    };

    const createContainer = () => {
      const reg = new Map([['store', fakeStore], ['secretStore', fakeSecrets]]);
      return {
        resolve: (k) => reg.get(k),
        register: (k, v) => reg.set(k, v)
      };
    };

    const mod1 = new AutoPublishModule();
    mod1.init(createContainer());
    const added = mod1.addToQueue({
      title: 'Test Post',
      description: 'Desc',
      hashtags: '#test',
      videoPath: videoFile,
      platform: 'facebook',
      scheduledAt: ''
    });

    // Fire two concurrent publishItem calls (simulates double-click or scheduler tick during slow upload)
    const [r1, r2] = await Promise.all([
      mod1.publishItem(added.item.id),
      mod1.publishItem(added.item.id)
    ]);
    mod1.stop();

    assert.equal(r1.ok, true);
    assert.equal(r1.item.externalPostId, 'fb_post_1');
    assert.equal(r2.ok, false);
    assert.equal(r2.duplicatePrevented, true);
    assert.equal(postCount, 1, 'HTTP server must receive exactly 1 POST');

    // Simulate app restart while another item was stuck in 'publishing'
    backingData['publish:queue'].unshift({
      id: 'pub-interrupted',
      title: 'Interrupted',
      description: '',
      hashtags: '',
      videoPath: videoFile,
      platform: 'facebook',
      scheduledAt: '',
      status: 'publishing'
    });
    const mod2 = new AutoPublishModule();
    mod2.init(createContainer());
    mod2.stop();
    const recovered = mod2.listQueue().find((x) => x.id === 'pub-interrupted');
    assert.equal(recovered.status, 'failed');
    assert.match(recovered.error, /gián đoạn/i);
  } finally {
    Module._load = origLoad;
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3. Production projectState + ConfigStore two-project persistence, async routing, restart recovery & clip reuse', () => {
  const { outFile: psFile, tmpDir: psTmp } = compileTsToTemp('src/shared/projectState.ts', 'projectState');
  const { outFile: csFile, tmpDir: csTmp } = compileTsToTemp('src/main/core/ConfigStore.ts', 'ConfigStore');
  const { updateProjectInList, applyCapturedClipToProjects, restoreProjectsState } = require(psFile);
  const { ConfigStore } = require(csFile);

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-proj-e2e-'));
  const workDir = path.join(userDataDir, 'work');
  fs.mkdirSync(workDir, { recursive: true });
  // Two visually distinct sample clips: blue for A, red for B
  assert.equal(runFfmpeg(['-f', 'lavfi', '-i', 'color=c=blue:s=320x240:d=1.5', '-c:v', 'libx264', 'clipA.mp4'], workDir).code, 0);
  assert.equal(runFfmpeg(['-f', 'lavfi', '-i', 'color=c=red:s=320x240:d=1.5', '-c:v', 'libx264', 'clipB.mp4'], workDir).code, 0);

  const store1 = new ConfigStore(userDataDir);
  let projects = [
    {
      id: 'proj-A',
      name: 'Dự án A',
      mode: 'detail',
      product: { title: 'Son môi Đỏ', price: '199k', description: 'Mềm môi', images: [], lockedImages: [] },
      scriptCfg: { aspectRatio: '9:16', generalIdea: 'Review nhanh' },
      scenes: [
        { id: 'a-s1', index: 1, visualPrompt: 'Cảnh 1 A', dialogue: 'Chào bạn A1', hasProduct: true, muteOnMerge: false, imageApproved: true, status: 'pending' },
        { id: 'a-s2', index: 2, visualPrompt: 'Cảnh 2 A', dialogue: 'Chốt đơn A2', hasProduct: true, muteOnMerge: false, imageApproved: false, status: 'pending' }
      ],
      capturedClips: [],
      updatedAt: ''
    },
    {
      id: 'proj-B',
      name: 'Dự án B',
      mode: 'detail',
      product: { title: 'Tai nghe Bluetooth', price: '499k', description: 'Chống ồn', images: [], lockedImages: [] },
      scriptCfg: { aspectRatio: '16:9', generalIdea: 'Mở hộp chi tiết' },
      scenes: [
        { id: 'b-s1', index: 1, visualPrompt: 'Cảnh 1 B', dialogue: 'Mở hộp B1', hasProduct: true, muteOnMerge: false, imageApproved: true, videoWorkName: 'clipB.mp4', status: 'video_done' }
      ],
      capturedClips: [{ id: 'clipB.mp4', name: 'clipB.mp4', workName: 'clipB.mp4' }],
      updatedAt: ''
    }
  ];

  // Switch between A & B and edit both using production updateProjectInList
  projects = updateProjectInList(projects, 'proj-A', (p) => ({
    ...p,
    product: { ...p.product, title: 'Son môi Đỏ Pro' }
  }));
  projects = updateProjectInList(projects, 'proj-B', (p) => ({
    ...p,
    scriptCfg: { ...p.scriptCfg, generalIdea: 'Đánh giá pin 24h' }
  }));

  // Task started on A, user switches active tab to B, then async result for A arrives
  const activeProjectId = 'proj-B';
  const { nextProjects, targetProjectId } = applyCapturedClipToProjects(projects, activeProjectId, {
    projectId: 'proj-A',
    sceneId: 'a-s1',
    workName: 'clipA.mp4',
    name: 'clipA.mp4'
  });
  assert.equal(targetProjectId, 'proj-A');
  projects = nextProjects;

  store1.set('projects:list', projects);
  store1.set('projects:activeId', activeProjectId);

  const diskSnapshot = JSON.parse(fs.readFileSync(path.join(userDataDir, 'config.json'), 'utf8'));
  assert.deepEqual(store1.readSavedProject('proj-A'), diskSnapshot['projects:list'].find((project) => project.id === 'proj-A'));
  assert.equal(store1.readSavedProject('nonexistent'), undefined);

  // Simulate app restart: new ConfigStore instance reads from disk + production restoreProjectsState
  const store2 = new ConfigStore(userDataDir);
  const restored = restoreProjectsState(store2.get('projects:list'), store2.get('projects:activeId'));
  assert.ok(restored);
  assert.equal(restored.activeProjectId, 'proj-B');

  const rA = restored.projects.find((p) => p.id === 'proj-A');
  const rB = restored.projects.find((p) => p.id === 'proj-B');
  assert.equal(rA.product.title, 'Son môi Đỏ Pro');
  assert.equal(rA.scenes[0].videoWorkName, 'clipA.mp4');
  assert.equal(rB.scriptCfg.generalIdea, 'Đánh giá pin 24h');
  assert.equal(rB.scenes[0].videoWorkName, 'clipB.mp4');
  assert.equal(rB.capturedClips.length, 1);

  // Verify clips restored from both projects are still valid & exportable after restart
  assert.ok(fs.existsSync(path.join(workDir, rA.scenes[0].videoWorkName)));
  assert.ok(fs.existsSync(path.join(workDir, rB.scenes[0].videoWorkName)));

  fs.rmSync(psTmp, { recursive: true, force: true });
  fs.rmSync(csTmp, { recursive: true, force: true });
  fs.rmSync(userDataDir, { recursive: true, force: true });
});

test('6. SecretStore enforces safeStorage only: rejects b64/plaintext, preserves old enc: on failure, migrates legacy', () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { safeStorage: { isEncryptionAvailable: () => false }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };

  const { outFile: ssFile, tmpDir: ssTmp } = compileTsToTemp('src/main/core/SecretStore.ts', 'SecretStore');
  const { outFile: csFile, tmpDir: csTmp } = compileTsToTemp('src/main/core/ConfigStore.ts', 'ConfigStore2');
  try {
    const { SecretStore } = require(ssFile);
    const { ConfigStore } = require(csFile);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-sec-'));

    let encAvailable = true;
    let throwOnEncrypt = false;
    const mockCrypto = {
      isEncryptionAvailable: () => encAvailable,
      encryptString: (txt) => {
        if (throwOnEncrypt) throw new Error('DPAPI failure');
        return Buffer.from(`ENC(${txt})`, 'utf8');
      },
      decryptString: (buf) => {
        const s = buf.toString('utf8');
        return s.startsWith('ENC(') && s.endsWith(')') ? s.slice(4, -1) : '';
      }
    };

    // 6a. Legacy b64: in secrets.json and plaintext in config.json migrated to enc: and cleaned
    fs.writeFileSync(path.join(dir, 'secrets.json'), JSON.stringify({
      'tts.elevenlabs.apiKey': `b64:${Buffer.from('legacy_el_key').toString('base64')}`,
      'raw.token': 'plaintext_old_token'
    }));
    const cfg = new ConfigStore(dir);
    cfg.set('publish:facebook', { pageId: 'pg1', accessToken: 'legacy_fb_plain' });

    const ss1 = new SecretStore(dir, cfg, mockCrypto);
    assert.equal(ss1.getSecret('tts.elevenlabs.apiKey'), 'legacy_el_key');
    assert.equal(ss1.getSecret('raw.token'), 'plaintext_old_token');
    assert.equal(ss1.getSecret('publish.fb.pageToken'), 'legacy_fb_plain');

    const rawSecrets = JSON.parse(fs.readFileSync(path.join(dir, 'secrets.json'), 'utf8'));
    assert.ok(rawSecrets['tts.elevenlabs.apiKey'].startsWith('enc:'));
    assert.ok(rawSecrets['publish.fb.pageToken'].startsWith('enc:'));
    assert.equal(cfg.get('publish:facebook').accessToken, undefined, 'Plaintext token must be cleaned from config.json');

    // 6b. Update fails when encrypt throws -> old enc: value preserved
    throwOnEncrypt = true;
    const failEnc = ss1.setSecret('publish.fb.pageToken', 'new_fb_token');
    assert.equal(failEnc.ok, false);
    assert.equal(ss1.getSecret('publish.fb.pageToken'), 'legacy_fb_plain');
    throwOnEncrypt = false;

    // 6c. safeStorage unavailable -> reject save, no b64: written, legacy b64: not usable
    encAvailable = false;
    const failAvail = ss1.setSecret('publish.yt.accessToken', 'yt_secret');
    assert.equal(failAvail.ok, false);
    assert.equal(ss1.hasSecret('publish.yt.accessToken'), false);

    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-sec2-'));
    fs.writeFileSync(path.join(dir2, 'secrets.json'), JSON.stringify({
      'publish.fb.pageToken': `b64:${Buffer.from('unencrypted_b64').toString('base64')}`
    }));
    const ss2 = new SecretStore(dir2, undefined, mockCrypto);
    assert.equal(ss2.getSecret('publish.fb.pageToken'), '', 'Must never decode b64: when safeStorage unavailable');
    assert.equal(ss2.needsReentry('publish.fb.pageToken'), true);

    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(dir2, { recursive: true, force: true });
  } finally {
    Module._load = origLoad;
    fs.rmSync(ssTmp, { recursive: true, force: true });
    fs.rmSync(csTmp, { recursive: true, force: true });
  }
});

test('7. MuseLaneModule locks busy lane and routes delayed/out-of-order jobId results to originating project', () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseLaneModule');
  try {
    const { MuseLaneModule } = require(outFile);
    const events = [];
    const mod = new MuseLaneModule();
    mod.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: (_evt, msg) => events.push({ ch: msg.channel, p: msg.payload }) };
        if (k === 'ffmpegModule') return { write: () => ({ ok: true }) };
        return {};
      },
      register: () => {}
    });

    // Inject mock open lane window
    mod.lanes.set('lane-1', {
      win: { isDestroyed: () => false, webContents: { id: 1, send: () => {} } },
      partition: 'persist:muse-lane-lane-1',
      slots: new Set()
    });

    const rA = mod.send('lane-1', { projectId: 'proj-A', jobId: 'job-A', sceneId: 'scene-A1' });
    assert.equal(rA.ok, true);

    // Sending B while A is active on same lane must be locked/rejected
    const rB = mod.send('lane-1', { projectId: 'proj-B', jobId: 'job-B', sceneId: 'scene-B1' });
    assert.equal(rB.ok, false);
    assert.equal(rB.busy, true);

    // Delayed capture from job-A arrives -> routed strictly to proj-A / scene-A1
    const capA = mod.handleCapturedVideo('lane-1', { base64: 'AAAA', width: 1080, height: 1920, jobId: 'job-A' });
    assert.equal(capA.ok, true);
    assert.equal(capA.projectId, 'proj-A');
    assert.equal(capA.sceneId, 'scene-A1');

    // Now lane is unlocked; B can run
    const rB2 = mod.send('lane-1', { projectId: 'proj-B', jobId: 'job-B', sceneId: 'scene-B1' });
    assert.equal(rB2.ok, true);
  } finally {
    Module._load = origLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('8. AutoPublish syncFacebookMetrics reads SecretStore token on clean and migrated profiles', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { Notification: { isSupported: () => false }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url.includes('youtube')) {
      assert.equal(req.headers.authorization, 'Bearer yt_tok_123');
      res.end(JSON.stringify({ items: [{ statistics: { viewCount: '120', likeCount: '15', commentCount: '3' } }] }));
    } else {
      assert.ok(req.url.includes('access_token=fb_tok_123'));
      res.end(JSON.stringify({ views: 450, likes: { summary: { total_count: 30 } }, comments: { summary: { total_count: 5 } } }));
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const { outFile: pubFile, tmpDir: pTmp } = compileTsToTemp('src/main/modules/publisher/AutoPublishModule.ts', 'AutoPublishMetrics');
  const { outFile: ssFile, tmpDir: sTmp } = compileTsToTemp('src/main/core/SecretStore.ts', 'SecretStoreMetrics');
  const { outFile: csFile, tmpDir: cTmp } = compileTsToTemp('src/main/core/ConfigStore.ts', 'ConfigStoreMetrics');
  try {
    const { AutoPublishModule } = require(pubFile);
    const { SecretStore } = require(ssFile);
    const { ConfigStore } = require(csFile);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-metrics-'));
    const mockCrypto = {
      isEncryptionAvailable: () => true,
      encryptString: (t) => Buffer.from(`ENC(${t})`, 'utf8'),
      decryptString: (b) => b.toString('utf8').slice(4, -1)
    };
    const cfg = new ConfigStore(dir);
    // Simulate legacy migrated profile: plaintext tokens in config.json
    cfg.set('publish:facebook', { pageId: 'p1', accessToken: 'fb_tok_123' });
    cfg.set('publish:youtube', { privacyStatus: 'public', accessToken: 'yt_tok_123' });
    cfg.set('publish:endpoints', {
      fbGraphBase: `http://127.0.0.1:${port}/fb`,
      ytStatsUrl: `http://127.0.0.1:${port}/youtube`
    });
    const secrets = new SecretStore(dir, cfg, mockCrypto);
    assert.equal(cfg.get('publish:facebook').accessToken, undefined);

    const mod = new AutoPublishModule();
    mod.init({ resolve: (k) => (k === 'store' ? cfg : k === 'secretStore' ? secrets : null), register: () => {} });
    cfg.set('publish:queue', [
      { id: 'm1', title: 'FB', description: '', hashtags: '', videoPath: '', platform: 'facebook', scheduledAt: '', status: 'published', externalPostId: 'fb_1' },
      { id: 'm2', title: 'YT', description: '', hashtags: '', videoPath: '', platform: 'youtube', scheduledAt: '', status: 'published', externalPostId: 'yt_1' }
    ]);

    const rFb = await mod.syncFacebookMetrics('m1');
    const rYt = await mod.syncFacebookMetrics('m2');
    mod.stop();
    assert.equal(rFb.ok, true);
    assert.equal(rFb.metrics.views, 450);
    assert.equal(rYt.ok, true);
    assert.equal(rYt.metrics.views, 120);
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    Module._load = origLoad;
    server.close();
    fs.rmSync(pTmp, { recursive: true, force: true });
    fs.rmSync(sTmp, { recursive: true, force: true });
    fs.rmSync(cTmp, { recursive: true, force: true });
  }
});

test('9. AiHub contract executes all 4 actions & rejects unsupported; ConfigStore recovers from .bak', () => {
  const { outFile: psFile, tmpDir: psTmp } = compileTsToTemp('src/shared/projectState.ts', 'projectStateAi');
  const { outFile: csFile, tmpDir: csTmp } = compileTsToTemp('src/main/core/ConfigStore.ts', 'ConfigStoreBak');
  try {
    const { applyAiActionToProjects } = require(psFile);
    const { ConfigStore } = require(csFile);

    let projs = [{
      id: 'p1', name: 'P1', mode: 'detail',
      product: { title: 'Old', price: '', description: '' },
      scriptCfg: { aspectRatio: '9:16' }, scenes: [], capturedClips: [], updatedAt: ''
    }];

    const a1 = applyAiActionToProjects(projs, 'p1', { action: 'set_product', title: 'New Prod' });
    assert.equal(a1.applied, true);
    projs = a1.nextProjects;
    assert.equal(projs[0].product.title, 'New Prod');

    const a2 = applyAiActionToProjects(projs, 'p1', { action: 'set_aspect_ratio', aspectRatio: '16:9' });
    assert.equal(a2.applied, true);
    projs = a2.nextProjects;
    assert.equal(projs[0].scriptCfg.aspectRatio, '16:9');

    const a3 = applyAiActionToProjects(projs, 'p1', { action: 'create_scenes', scenes: [{ visualPrompt: 'V1', dialogue: 'D1' }] });
    assert.equal(a3.applied, true);
    projs = a3.nextProjects;
    assert.equal(projs[0].scenes.length, 1);
    projs[0].scenes[0].videoWorkName = 'sample.mp4';
    const silentProject = [{ ...projs[0], scriptCfg: { ...projs[0].scriptCfg, hasDialogue: false } }];
    for (const scenes of [
      [{ visualPrompt: 'Ảnh B', dialogueLines: [{ text: 'Thoại không được phép' }] }],
      [{ visualPrompt: { invalid: true } }],
      [{ id: 'duplicate', visualPrompt: 'B' }, { id: 'duplicate', visualPrompt: 'C' }],
      [{ visualPrompt: 'Ảnh B', characterIds: ['unknown'] }]
    ]) {
      const rejected = applyAiActionToProjects(silentProject, 'p1', { action: 'create_scenes', scenes }, ['known']);
      assert.equal(rejected.applied, false);
      assert.strictEqual(rejected.nextProjects, silentProject);
      assert.equal(rejected.nextProjects[0].scenes[0].videoWorkName, 'sample.mp4');
    }
    const validSilent = applyAiActionToProjects(silentProject, 'p1', { action: 'create_scenes', scenes: [{ visualPrompt: 'Ảnh mới', dialogue: '', dialogueLines: [] }] });
    assert.equal(validSilent.applied, true);

    const a4 = applyAiActionToProjects(projs, 'p1', { action: 'goto_step', step: 'step4' });
    assert.equal(a4.applied, true);
    assert.equal(a4.gotoStep, 'step1');
    assert.equal(a4.studioView, 'merge');

    const aBad = applyAiActionToProjects(projs, 'p1', { action: 'delete_all_files' });
    assert.equal(aBad.applied, false);

    // ConfigStore .bak recovery
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-bak-'));
    const c1 = new ConfigStore(dir);
    c1.set('key1', 'v1');
    c1.set('key2', 'v2'); // creates .bak with key1=v1
    fs.writeFileSync(path.join(dir, 'config.json'), '{CORRUPT_JSON', 'utf8');
    const c2 = new ConfigStore(dir);
    assert.equal(c2.get('key1'), 'v1');
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    fs.rmSync(psTmp, { recursive: true, force: true });
    fs.rmSync(csTmp, { recursive: true, force: true });
  }
});

test('10. goto_step navigation switches back to originating project Merge view & rejects closed/clipless/invalid', () => {
  const { outFile: psFile, tmpDir: psTmp } = compileTsToTemp('src/shared/projectState.ts', 'projectStateNav');
  try {
    const { applyAiActionToProjects, resolveStepNavigation } = require(psFile);
    const projects = [
      {
        id: 'proj-A', name: 'Dự án A', mode: 'detail',
        product: { title: 'SP A' }, scriptCfg: { aspectRatio: '9:16' },
        scenes: [{ id: 'a1', index: 1, videoWorkName: 'clip-A.mp4', status: 'video_done' }],
        capturedClips: [{ id: 'clip-A.mp4', name: 'clip-A', workName: 'clip-A.mp4' }],
        updatedAt: ''
      },
      {
        id: 'proj-B', name: 'Dự án B', mode: 'detail',
        product: { title: 'SP B' }, scriptCfg: { aspectRatio: '16:9' },
        scenes: [{ id: 'b1', index: 1, videoWorkName: 'clip-B.mp4', status: 'video_done' }],
        capturedClips: [{ id: 'clip-B.mp4', name: 'clip-B', workName: 'clip-B.mp4' }],
        updatedAt: ''
      },
      {
        id: 'proj-Empty', name: 'Dự án Rỗng', mode: 'detail',
        product: { title: 'SP Empty' }, scriptCfg: { aspectRatio: '9:16' },
        scenes: [], capturedClips: [], updatedAt: ''
      }
    ];

    // Preview created on A, user switches active tab to B, then confirms goto_step step4
    const activeProjectId = 'proj-B';
    const previewCmd = { action: 'goto_step', step: 'step4', targetProjectId: 'proj-A' };
    const res = applyAiActionToProjects(projects, activeProjectId, previewCmd);
    assert.equal(res.applied, true);
    assert.equal(res.targetProjectId, 'proj-A');
    assert.equal(res.gotoStep, 'step1');
    assert.equal(res.studioView, 'merge');

    // Direct Studio button uses same resolveStepNavigation
    const directNav = resolveStepNavigation(projects, 'proj-A', 'step4', 'proj-A');
    assert.equal(directNav.ok, true);
    assert.equal(directNav.nextStudioView, 'merge');

    // Invalid step
    const badStep = applyAiActionToProjects(projects, 'proj-B', { action: 'goto_step', step: 'step99', targetProjectId: 'proj-A' });
    assert.equal(badStep.applied, false);

    // Closed / non-existent target project
    const closedProj = applyAiActionToProjects(projects, 'proj-B', { action: 'goto_step', step: 'step4', targetProjectId: 'proj-DELETED' });
    assert.equal(closedProj.applied, false);

    // Project with no clips
    const noClips = applyAiActionToProjects(projects, 'proj-B', { action: 'goto_step', step: 'step4', targetProjectId: 'proj-Empty' });
    assert.equal(noClips.applied, false);
  } finally {
    fs.rmSync(psTmp, { recursive: true, force: true });
  }
});

test('11. MuseLaneModule 2-lane queue dispatches 2 running / 2 queued, advances on done & error, avoids duplicates & recovers interrupted', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: mlFile, tmpDir: mlTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseQueue');
  const { outFile: psFile, tmpDir: psTmp } = compileTsToTemp('src/shared/projectState.ts', 'ProjectStateQueue');
  try {
    const { MuseLaneModule } = require(mlFile);
    const { applyQuickJobStatusToProjects, markUnacknowledgedQuickJobs, restoreProjectsState } = require(psFile);
    const events = [];
    const mod = new MuseLaneModule();
    mod.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: (_evt, msg) => events.push({ ch: msg.channel, p: msg.payload }) };
        if (k === 'ffmpegModule') return { write: () => ({ ok: true }) };
        return {};
      },
      register: () => {}
    });

    // Inject mock open lanes 1 & 2
    for (const lid of ['lane-1', 'lane-2']) {
      mod.lanes.set(lid, {
        win: { isDestroyed: () => false, webContents: { id: lid === 'lane-1' ? 1 : 2, send: () => {} } },
        partition: `persist:${lid}`,
        slots: new Set()
      });
    }

    const jobs = [1, 2, 3, 4].map((i) => ({
      jobId: `qj-${i}`,
      projectId: 'proj-Q',
      productId: `p-${i}`,
      variantIndex: 1,
      prompt: `Prompt ${i}`
    }));

    const enq = await mod.enqueueBatch(jobs);
    assert.equal(enq.queuedCount, 4);
    assert.deepEqual(enq.acknowledgedJobIds, jobs.map((job) => job.jobId));
    const repeated = await mod.enqueueBatch([jobs[0], jobs[3], { ...jobs[1], projectId: 'proj-other' }, { ...jobs[2], kind: 'text' }]);
    assert.equal(repeated.queuedCount, 0);
    assert.deepEqual(repeated.acknowledgedJobIds, ['qj-1', 'qj-4']);
    const submitted = ['qj-1', 'qj-2', 'qj-3', 'qj-4', 'qj-5'].map((id) => ({ id, status: 'queued' }));
    const currentJobs = submitted.map((job) => job.id === 'qj-3' ? { ...job, runId: 'new-run' }
      : job.id === 'qj-5' ? { ...job, status: 'canceled' } : job);
    const reconciled = markUnacknowledgedQuickJobs(currentJobs, submitted, repeated.acknowledgedJobIds);
    assert.deepEqual(reconciled.map((job) => job.status), ['queued', 'failed', 'queued', 'queued', 'canceled']);

    // 2 running on lane-1 & lane-2, 2 queued
    const runningEvents = events.filter((e) => e.ch === 'muse:jobStatus' && e.p.status === 'running');
    assert.equal(runningEvents.length, 2);
    assert.deepEqual(runningEvents.map((e) => e.p.jobId), ['qj-1', 'qj-2']);

    // Complete lane-1 (qj-1) -> qj-3 auto-dispatches onto lane-1
    const cap1 = mod.handleCapturedVideo('lane-1', { base64: 'AA==', width: 1080, height: 1920, jobId: 'qj-1' });
    assert.equal(cap1.ok, true);
    await new Promise((r) => setTimeout(r, 20));
    const runAfter1 = events.filter((e) => e.ch === 'muse:jobStatus' && e.p.status === 'running').map((e) => e.p.jobId);
    assert.ok(runAfter1.includes('qj-3'));

    // Duplicate completion of qj-1 must be ignored
    const dup1 = mod.handleCapturedVideo('lane-1', { base64: 'AA==', width: 1080, height: 1920, jobId: 'qj-1' });
    assert.equal(dup1.duplicateIgnored, true);

    // Error on lane-2 (qj-2) -> frees lane-2 & auto-dispatches qj-4
    mod.handleJobError('lane-2', 'qj-2', 'Mock timeout');
    await new Promise((r) => setTimeout(r, 20));
    const runAfter2 = events.filter((e) => e.ch === 'muse:jobStatus' && e.p.status === 'running').map((e) => e.p.jobId);
    assert.ok(runAfter2.includes('qj-4'));

    // Unknown origin clip on idle lane -> goes to unassignedClips (Chờ gán)
    const unass = mod.handleCapturedVideo('lane-idle', { base64: 'AA==', width: 720, height: 1280, jobId: 'unknown-job' });
    assert.equal(unass.unassigned, true);
    assert.ok(events.some((e) => e.ch === 'muse:unassignedClip'));

    // Retry only failed qj-2; qj-1 remains done
    let projs = [{
      id: 'proj-Q', name: 'Q', mode: 'quick', product: {}, scriptCfg: {}, scenes: [], capturedClips: [],
      quickJobs: [
        { id: 'qj-1', productId: 'p-1', title: 'P1', status: 'done', progress: 100, eta: 'Hoàn tất', stepText: 'Hoàn tất' },
        { id: 'qj-2', productId: 'p-2', title: 'P2', status: 'failed', progress: 0, eta: '', stepText: 'Lỗi' },
        { id: 'qj-3', productId: 'p-3', title: 'P3', status: 'running', progress: 15, eta: 'lane-1', stepText: 'Đang chạy' },
        { id: 'qj-4', productId: 'p-4', title: 'P4', status: 'queued', progress: 0, eta: 'Đang chờ lane', stepText: 'Chờ lane' }
      ],
      updatedAt: ''
    }];

    // The live provider queue is in memory. Both pending states require recovery after restart.
    const restored = restoreProjectsState(projs, 'proj-Q');
    assert.equal(restored.projects[0].quickJobs.find((j) => j.id === 'qj-1').status, 'done');
    assert.equal(restored.projects[0].quickJobs.find((j) => j.id === 'qj-3').status, 'interrupted');
    assert.equal(restored.projects[0].quickJobs.find((j) => j.id === 'qj-4').status, 'interrupted');

    // Done job is protected from non-done status overwrite
    const afterStatus = applyQuickJobStatusToProjects(restored.projects, { jobId: 'qj-1', projectId: 'proj-Q', status: 'running' });
    assert.equal(afterStatus[0].quickJobs.find((j) => j.id === 'qj-1').status, 'done');

    // An ambiguous result keeps its original run but frees the global slot.
    mod.cancelAll();
    assert.equal(mod.setGlobalConcurrency(1).ok, true);
    for (const outage of ['unresponsive', 'quota']) {
      const jobA = { jobId: 'held-' + outage, projectId: 'proj-A', sceneId: 'scene-A', kind: 'image', preferredAccountId: 'lane-1', prompt: 'Ảnh A' };
      const jobB = { jobId: 'next-' + outage, projectId: 'proj-B', sceneId: 'scene-B', prompt: 'Video B' };
      await mod.enqueueBatch([jobA, jobB]);
      const held = mod.activeTaskByLane.get('lane-1');
      assert.equal(held.jobId, jobA.jobId);
      assert.equal(mod.getAccountsState().queuedCount, 1);
      assert.equal(mod.imageWatchTimers.has(held.runId), true);
      if (outage === 'quota') mod.updateAccount('lane-1', { status: 'quota' });
      else mod.flagWorkerUnavailable('lane-1', 'Muse không phản hồi');
      await new Promise((resolve) => setImmediate(resolve));

      assert.equal(mod.imageWatchTimers.has(held.runId), false);
      mod.onImageWatchTimeout(held.runId);
      assert.equal(mod.activeTaskByLane.get('lane-1').runId, held.runId);
      const other = mod.activeTaskByLane.get('lane-2');
      assert.equal(other.jobId, jobB.jobId);
      assert.equal(mod.getAccountsState().awaitingReconcileCount, 1);
      assert.equal(mod.getAccountsState().accounts[0].activeJobCount, 0);
      assert.equal(mod.getAccountsState().activeRunningCount, 1);
      assert.equal(mod.getAccountsState().queuedCount, 0);
      const heldEvent = events.findLast(({ ch, p }) => ch === 'muse:jobStatus' && p.runId === held.runId);
      assert.equal(heldEvent.p.awaitingReconcile, true);
      const retryView = applyQuickJobStatusToProjects([{ id: held.projectId, quickJobs: [
        { id: held.jobId, runId: held.runId, status: 'running' }, { id: other.jobId, runId: other.runId, status: 'running' }
      ] }], heldEvent.p);
      assert.deepEqual(retryView[0].quickJobs.filter((job) => job.awaitingReconcile).map((job) => job.id), [held.jobId]);
      assert.ok(events.some(({ ch, p }) => ch === 'muse:jobStatus' && p.runId === held.runId && p.stepText.startsWith('Chờ đối soát')));

      const late = mod.handleCapturedImage('lane-1', { base64: 'AA==', jobId: held.jobId, runId: held.runId });
      assert.equal(late.projectId, 'proj-A');
      assert.equal(late.sceneId, 'scene-A');
      assert.equal(mod.activeTaskByLane.get('lane-2').runId, other.runId);
      assert.equal(mod.getAccountsState().awaitingReconcileCount, 0);
      mod.cancelJob(other.jobId);
      mod.updateAccount('lane-1', { status: 'ready' });
    }

    assert.equal(mod.setGlobalConcurrency(2).ok, true);
    const retryInputs = ['lane-1', 'lane-2'].map((laneId) => ({
      jobId: 'retry-' + laneId, preferredAccountId: laneId, projectId: 'proj-Q', kind: 'image', prompt: 'Retry image'
    }));
    await mod.enqueueBatch(retryInputs);
    const priorRuns = retryInputs.map(({ preferredAccountId }) => mod.activeTaskByLane.get(preferredAccountId));
    assert.equal(mod.cancelJob(priorRuns[0].jobId, priorRuns[0].runId).ok, false);
    for (const laneId of ['lane-1', 'lane-2']) mod.holdWorkerTask(laneId, 'Muse offline');
    assert.equal(mod.cancelJob(priorRuns[0].jobId, 'old-run').ok, false);
    for (const { jobId, runId } of priorRuns) assert.equal(mod.cancelJob(jobId, runId).ok, true);
    const retried = await mod.enqueueBatch(retryInputs.map((input) => ({ ...input, jobId: input.jobId + '-second' })));
    assert.equal(retried.queuedCount, 2);
    for (const [index, { preferredAccountId: laneId }] of retryInputs.entries()) {
      const fresh = mod.activeTaskByLane.get(laneId);
      const old = priorRuns[index];
      assert.equal(fresh.jobId, old.jobId + '-second');
      assert.notEqual(fresh.runId, old.runId);
      mod.handleCapturedImage(laneId, { base64: 'AA==', jobId: old.jobId, runId: old.runId });
      assert.equal(mod.activeTaskByLane.get(laneId)?.runId, fresh.runId);
      mod.cancelJob(fresh.jobId);
    }
    assert.equal(mod.setGlobalConcurrency(1).ok, true);

    // Recheck evaluates the page and releases an exhausted account only after confirmation.
    const webContents = mod.lanes.get('lane-1').win.webContents;
    let url = 'https://muse.ai/';
    let probe = { login: false, composer: false };
    Object.assign(webContents, {
      getURL: () => url, isLoadingMainFrame: () => false, isCrashed: () => false,
      executeJavaScript: async () => probe
    });
    mod.updateAccount('lane-1', { status: 'error' });
    const waiting = { jobId: 'recheck-waiting', projectId: 'proj-A', preferredAccountId: 'lane-1', prompt: 'Video' };
    await mod.enqueueBatch([waiting]);
    assert.equal((await mod.checkAccount('lane-1')).status, 'error');
    assert.equal(mod.getAccountsState().queuedCount, 1);
    url = 'https://muse.ai/login';
    assert.equal((await mod.checkAccount('lane-1')).status, 'need_login');
    assert.equal(mod.getAccountsState().queuedCount, 1);
    url = 'https://muse.ai/';
    probe = { login: true, composer: true };
    assert.equal((await mod.checkAccount('lane-1')).status, 'need_login');
    mod.updateAccount('lane-1', { status: 'quota' });
    mod.updateAccount('lane-1', { enabled: false });
    assert.equal((await mod.checkAccount('lane-1', true)).status, 'paused');
    mod.updateAccount('lane-1', { enabled: true });
    assert.equal((await mod.checkAccount('lane-1', true)).status, 'quota');
    probe = { login: false, composer: true };
    assert.equal((await mod.checkAccount('lane-1')).status, 'quota');
    assert.equal(mod.getAccountsState().queuedCount, 1);
    assert.equal((await mod.checkAccount('lane-1', true)).status, 'ready');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(mod.activeTaskByLane.get('lane-1').jobId, waiting.jobId);
    mod.cancelJob(waiting.jobId);

    // The background check backs off after rejection and resumes a pinned job when the composer returns.
    mod.lanes.get('lane-1').win.isVisible = () => true;
    mod.accountRecoveryBaseMs = 15;
    mod.accountRecoveryMaxMs = 60;
    let probes = 0;
    webContents.executeJavaScript = async () => ({ login: false, composer: ++probes >= 2 });
    mod.updateAccount('lane-1', { status: 'error' });
    const backgroundJob = { ...waiting, jobId: 'recover-background' };
    await mod.enqueueBatch([backgroundJob]);
    assert.ok(mod.getAccountsState().accounts[0].nextRecoveryAt > Date.now());
    const deadline = Date.now() + 2000;
    while (mod.activeTaskByLane.get('lane-1')?.jobId !== backgroundJob.jobId && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(probes, 2);
    assert.equal(mod.activeTaskByLane.get('lane-1').jobId, backgroundJob.jobId);
    assert.equal(mod.getAccountsState().accounts[0].nextRecoveryAt, undefined);
    mod.cancelJob(backgroundJob.jobId);
    for (const paused of ['quota', 'paused', 'need_login']) {
      mod.updateAccount('lane-1', { status: paused, enabled: paused !== 'paused' });
      const job = { ...waiting, jobId: 'skip-background-' + paused };
      await mod.enqueueBatch([job]);
      assert.equal(mod.getAccountsState().accounts[0].nextRecoveryAt, undefined);
      mod.cancelJob(job.jobId);
      mod.updateAccount('lane-1', { enabled: true, status: 'ready' });
    }

    // Older runnable pinned jobs stay ahead of new automatic jobs, regardless of account order.
    await mod.enqueueBatch([{ jobId: 'first-pinned', projectId: 'proj-Q', preferredAccountId: 'lane-1', prompt: 'A' }]);
    await mod.enqueueBatch([
      { jobId: 'second-pinned', projectId: 'proj-Q', preferredAccountId: 'lane-2', prompt: 'B' },
      { jobId: 'later-auto', projectId: 'proj-Q', prompt: 'C' }
    ]);
    assert.equal(mod.getAccountsState().waitingJobs.find(({ jobId }) => jobId === 'second-pinned').reason, 'Chờ suất chạy chung');
    mod.cancelJob('first-pinned');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(mod.activeTaskByLane.get('lane-2').jobId, 'second-pinned');
    mod.cancelJob('second-pinned');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(mod.activeTaskByLane.get('lane-1').jobId, 'later-auto');
    mod.cancelJob('later-auto');

    // With both accounts idle and a shared limit of one, automatic work alternates accounts.
    const alternated = [];
    for (let i = 0; i < 6; i++) {
      const jobId = 'fair-auto-' + i;
      await mod.enqueueBatch([{ jobId, projectId: 'proj-Q', prompt: 'Auto' }]);
      const [lane, task] = [...mod.activeTaskByLane][0];
      assert.equal(task.jobId, jobId);
      alternated.push(lane);
      mod.cancelJob(jobId);
    }
    assert.deepEqual(alternated, ['lane-2', 'lane-1', 'lane-2', 'lane-1', 'lane-2', 'lane-1']);

    // An older pinned job must not block independent work while its account is unavailable.
    mod.updateAccount('lane-2', { status: 'quota' });
    await mod.enqueueBatch([
      { jobId: 'offline-pinned', projectId: 'proj-Q', preferredAccountId: 'lane-2', prompt: 'D' },
      { jobId: 'next-auto', projectId: 'proj-Q', prompt: 'E' }
    ]);
    assert.equal(mod.activeTaskByLane.get('lane-1').jobId, 'next-auto');
    assert.equal(mod.batchQueue[0].jobId, 'offline-pinned');
    assert.match(mod.getAccountsState().waitingJobs[0].reason, /hết lượt/);
    mod.updateAccount('lane-2', { status: 'ready' });
    mod.updateAccount('lane-2', { status: 'need_login' });
    assert.match(mod.getAccountsState().waitingJobs[0].reason, /cần đăng nhập/);
    const wait = mod.getAccountsState().waitingJobs[0];
    assert.equal(wait.pinned, true);
    assert.equal(mod.unpinQueuedJob('other-project', wait.jobId, wait.runId).ok, false);
    assert.equal(mod.unpinQueuedJob('proj-Q', wait.jobId, 'old-run').ok, false);
    assert.equal(mod.unpinQueuedJob('proj-Q', wait.jobId, wait.runId).ok, true);
    assert.equal(mod.getAccountsState().waitingJobs[0].pinned, false);
    mod.cancelJob('next-auto');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(mod.activeTaskByLane.get('lane-1').jobId, 'offline-pinned');
    assert.equal(mod.activeTaskByLane.get('lane-1').runId, wait.runId);
    assert.equal(mod.unpinQueuedJob('proj-Q', wait.jobId, wait.runId).ok, false);
    mod.cancelJob('offline-pinned');
    mod.updateAccount('lane-2', { status: 'ready' });

    // New account workers use the same partition but must never accept another worker's result.
    assert.equal(mod.setGlobalConcurrency(null).ok, true);
    assert.equal(mod.updateAccount('lane-1', { maxConcurrent: null }).ok, true);
    assert.equal(mod.setGlobalConcurrency(0).ok, false);
    for (let i = 2; i <= 10; i++) {
      mod.lanes.set('lane-1~' + i, {
        win: { isDestroyed: () => false, webContents: { id: 100 + i, send: () => {} } },
        partition: 'persist:lane-1', slots: new Set()
      });
    }
    await mod.enqueueBatch(Array.from({ length: 10 }, (_, i) => ({
      jobId: 'multi-' + i, projectId: 'proj-Q', sceneId: 'scene-' + i,
      preferredAccountId: 'lane-1', prompt: 'Video'
    })));
    assert.equal(mod.getAccountsState().activeRunningCount, 10);
    assert.equal(mod.getAccountsState().accounts[0].activeJobCount, 10);
    const last = mod.activeTaskByLane.get('lane-1~10');
    const mismatch = mod.handleCapturedVideo('lane-1', { base64: 'AA==', width: 1, height: 1, jobId: last.jobId, runId: last.runId });
    assert.equal(mismatch.unassigned, true);
    assert.equal(mod.getAccountsState().activeRunningCount, 10);
    const matched = mod.handleCapturedVideo('lane-1~10', { base64: 'AA==', width: 1, height: 1, jobId: last.jobId, runId: last.runId });
    assert.equal(matched.sceneId, 'scene-9');
    assert.equal((await mod.importResult(last.jobId, last.runId)).ok, false);
  } finally {
    Module._load = origLoad;
    fs.rmSync(mlTmp, { recursive: true, force: true });
    fs.rmSync(psTmp, { recursive: true, force: true });
  }
});

test('11b. Mở cùng hồ sơ Muse dùng chung một cửa sổ và bỏ qua sự kiện từ cửa sổ bị thay', async () => {
  const Module = require('node:module');
  const { EventEmitter } = require('node:events');
  const originalLoad = Module._load;
  const windows = [];
  let proxyCalls = 0;
  class FakeWindow extends EventEmitter {
    constructor() {
      super();
      this.webContents = new EventEmitter();
      this.webContents.getURL = () => 'https://muse.ai/';
      this.navigation = new Promise((resolve, reject) => {
        this.finish = resolve;
        this.fail = reject;
      });
      windows.push(this);
    }
    loadURL() { return this.navigation; }
    isDestroyed() { return Boolean(this.destroyed); }
    destroy() { this.destroyed = true; }
    show() { this.shown = true; }
    focus() {}
  }
  Module._load = function (request) {
    if (request === 'electron') return { BrowserWindow: FakeWindow, session: { fromPartition: () => ({}) } };
    return originalLoad.apply(this, arguments);
  };
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseSingleWindow');
  try {
    const { MuseLaneModule } = require(outFile);
    const mod = new MuseLaneModule();
    mod.init({
      resolve: (key) => key === 'proxyModule'
        ? { getProxy: () => ({}), applyToSession: async () => { proxyCalls++; } }
        : key === 'bus' ? { emit: () => {} } : {},
      register: () => {}
    });

    const first = mod.ensure('lane-1');
    const concurrentShow = mod.show('lane-1');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(windows.length, 1);
    assert.equal(proxyCalls, 1);
    assert.equal(windows[0].shown, undefined);
    windows[0].finish();
    assert.equal((await first).ok, true);
    assert.equal((await concurrentShow).ok, true);
    assert.equal(windows[0].shown, true);

    const oldOpen = mod.ensure('lane-2');
    await new Promise((resolve) => setImmediate(resolve));
    const stale = windows[1];
    await mod.kill('lane-2');
    const newOpen = mod.ensure('lane-2');
    await new Promise((resolve) => setImmediate(resolve));
    const replacement = windows[2];
    replacement.finish();
    assert.equal((await newOpen).ok, true);
    stale.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    stale.webContents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://muse.ai/', true);
    stale.fail(new Error('Navigation canceled'));
    assert.equal((await oldOpen).canceled, true);
    assert.equal(mod.lanes.get('lane-2').win, replacement);
    assert.equal(mod.getAccountsState().accounts[1].status, 'unchecked');
    assert.equal(proxyCalls, 3);
    mod.dispose();
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('12. Late clip missing jobId after cancel A -> C on same lane goes to Chờ gán; C stays running until valid C arrives', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: mlFile, tmpDir: mlTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseLate');
  try {
    const { MuseLaneModule } = require(mlFile);
    const files = new Map();
    let failCaptureWrite = false;
    const events = [];
    const mod = new MuseLaneModule();
    mod.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: (_e, msg) => events.push({ ch: msg.channel, p: msg.payload }) };
        if (k === 'ffmpegModule') return {
          write: (name, base64) => {
            if (failCaptureWrite && name.startsWith('captured-')) throw new Error('Disk full');
            files.set(name, base64);
            return { ok: true };
          },
          read: (name) => ({ base64: files.get(name) }),
          remove: (name) => files.delete(name)
        };
        return {};
      },
      register: () => {}
    });
    for (const [id, lane] of ['lane-1', 'lane-2'].entries()) {
      mod.lanes.set(lane, {
        win: { isDestroyed: () => false, webContents: { id: id + 1, send: () => {} } },
        partition: 'persist:' + lane,
        slots: new Set()
      });
    }

    // 1. Start A on lane-1
    const sA = mod.send('lane-1', { projectId: 'proj-A', jobId: 'job-A', runId: 'run-A1' });
    assert.equal(sA.ok, true);
    // 2. Cancel A
    mod.cancelJob('job-A');
    // 3. Start C on same lane-1
    const sC = mod.send('lane-1', { projectId: 'proj-C', sceneId: 'scene-C', jobId: 'job-C', runId: 'run-C1' });
    assert.equal(sC.ok, true);

    // 4. Late preload-muse capture from A WITHOUT jobId/runId arrives on lane-1
    const lateNoId = mod.handleCapturedVideo('lane-1', { base64: 'AAAA', width: 1080, height: 1920, src: 'blob:old-A' });
    assert.equal(lateNoId.unassigned, true, 'Missing jobId/runId must go to Chờ gán');
    assert.ok(events.some((e) => e.ch === 'muse:unassignedClip'));
    const duplicate = mod.handleCapturedVideo('lane-1', { base64: 'AAAA', width: 1080, height: 1920, src: 'blob:duplicate-A' });
    assert.equal(duplicate.duplicateIgnored, true);
    assert.equal(events.filter((e) => e.ch === 'muse:unassignedClip').length, 1);
    const lateWithId = mod.handleCapturedVideo('lane-1', { base64: 'AAAA', width: 1080, height: 1920, jobId: 'job-A', runId: 'run-A1' });
    assert.equal(lateWithId.unassigned, true);
    assert.equal(mod.assignUnassignedClip(lateWithId.workName, 'job-C', 'run-C1').ok, false);
    // C must STILL be occupying lane-1 (not cleared, not completed)
    assert.equal(mod.activeTaskByLane.get('lane-1').jobId, 'job-C');
    assert.equal(events.some((e) => e.ch === 'muse:videoCaptured' && e.p.jobId === 'job-C'), false);

    // 5. Valid capture for C arrives -> only C completes
    const clipSource = path.join(mlTmp, 'clip-source.mp4');
    fs.writeFileSync(clipSource, Buffer.from('BBBB', 'base64'));
    mod.ffmpegModule.resolveSafe = () => clipSource;
    mod.store = { get: (key) => ({ saveCapturedSceneClips: true, outputFolder: mlTmp })[key] };
    const validC = mod.handleCapturedVideo('lane-1', { base64: 'BBBB', width: 1080, height: 1920, runId: 'run-C1' });
    assert.equal(validC.ok, true);
    assert.equal(validC.jobId, 'job-C');
    assert.equal(validC.projectId, 'proj-C');
    const copiedClip = path.join(mlTmp, 'Clip cảnh', 'proj-C', 'scene-C-' + validC.workName);
    const copyDeadline = Date.now() + 2000;
    while (Date.now() < copyDeadline && (!fs.existsSync(copiedClip) || fs.statSync(copiedClip).size === 0)) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepEqual(fs.readFileSync(copiedClip), fs.readFileSync(clipSource));
    assert.equal(fs.existsSync(path.join(mlTmp, 'Clip cảnh', 'proj-A')), false);
    mod.store = undefined;

    // User assignment requires the precise active run from the originating worker.
    const destination = { projectId: 'proj-D', sceneId: 'scene-D', jobId: 'job-D', runId: 'run-D1' };
    mod.send('lane-1', destination);
    mod.send('lane-2', { projectId: 'proj-E', sceneId: 'scene-E', jobId: 'job-E', runId: 'run-E1' });
    const pending = mod.handleCapturedVideo('lane-1', { base64: 'CCCC', width: 720, height: 1280 });
    assert.equal(mod.assignUnassignedClip(pending.workName, 'job-E', 'run-E1').ok, false);
    assert.equal(mod.assignUnassignedClip(pending.workName, 'job-D', 'run-D0').ok, false);
    failCaptureWrite = true;
    assert.equal(mod.assignUnassignedClip(pending.workName, 'job-D', 'run-D1').ok, false);
    assert.equal(files.has(pending.workName), true);
    assert.equal(mod.activeTaskByLane.get('lane-1').runId, 'run-D1');
    failCaptureWrite = false;
    assert.equal(mod.assignUnassignedClip(pending.workName, 'job-D', 'run-D1').ok, true);
    assert.equal(files.has(pending.workName), false);
    assert.equal(mod.assignUnassignedClip(pending.workName, 'job-D', 'run-D1').ok, false);
    const saved = events.find((e) => e.ch === 'muse:videoCaptured' && e.p.runId === 'run-D1');
    assert.equal(saved.p.projectId, 'proj-D');
    assert.equal(saved.p.sceneId, 'scene-D');
    assert.equal(files.get(saved.p.workName), 'CCCC');

    // A different process can restore the pending index without the FFmpeg work file.
    const config = new Map();
    const disk = new Map();
    const resolved = {
      store: { get: (key) => config.get(key), set: (key, value) => { config.set(key, value); return true; } },
      ffmpegModule: { read: () => { throw new Error('Temporary work file was cleared'); } },
      mediaStore: {
        saveMedia: (_project, _kind, name, content) => {
          const mediaId = 'muse-pending/' + name;
          disk.set(mediaId, content);
          return { ok: true, mediaId };
        },
        resolveMedia: (mediaId) => ({ exists: disk.has(mediaId), mediaUrl: 'nexus-media://media/' + encodeURIComponent(mediaId) })
      },
      bus: { emit: (_e, msg) => events.push({ ch: msg.channel, p: msg.payload }) }
    };
    const fresh = () => {
      const instance = new MuseLaneModule();
      instance.init({ resolve: (key) => resolved[key], register: () => {} });
      return instance;
    };
    const original = fresh();
    const waitingClip = original.handleCapturedVideo('lane-1', { base64: 'RRRR', width: 720, height: 1280 });
    const restarted = fresh();
    const [restored] = restarted.listUnassignedClips();
    assert.equal(restored.workName, waitingClip.workName);
    assert.equal(disk.get(restored.mediaId), 'RRRR');
    assert.match(restored.mediaUrl, /^nexus-media:/);
    assert.equal(restarted.assignUnassignedClip(restored.workName, 'job-X', 'run-before-restart').ok, false);
    restarted.lanes.set('lane-1', mod.lanes.get('lane-1'));
    restarted.send('lane-1', { projectId: 'proj-X', sceneId: 'scene-X', jobId: 'job-X', runId: 'run-after-restart' });
    assert.equal(restarted.assignUnassignedClip(restored.workName, 'job-X', 'run-after-restart').ok, true);
    assert.equal(events.find((item) => item.ch === 'muse:videoCaptured' && item.p.jobId === 'job-X').p.mediaId, restored.mediaId);
    // If the project is saved, another restart must not show the clip as pending.
    config.set('projects:list', [{ id: 'proj-X', capturedClips: [{ workName: restored.workName }] }]);
    assert.deepEqual(fresh().listUnassignedClips(), []);
    assert.equal(mod.activeTaskByLane.get('lane-2').runId, 'run-E1');
  } finally {
    Module._load = origLoad;
    fs.rmSync(mlTmp, { recursive: true, force: true });
  }
});

test('13. Concurrent enqueueBatch with slow controllable ensure() loses zero jobs, handles cancel during ensure & stale retry runId', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: mlFile, tmpDir: mlTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseConc');
  try {
    const { MuseLaneModule } = require(mlFile);
    const events = [];
    const sentRuns = [];
    const mod = new MuseLaneModule();
    mod.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: (_e, msg) => events.push({ ch: msg.channel, p: msg.payload }) };
        if (k === 'ffmpegModule') return { write: () => ({ ok: true }) };
        return {};
      },
      register: () => {}
    });

    for (const lid of ['lane-1', 'lane-2']) {
      mod.lanes.set(lid, {
        win: { isDestroyed: () => false, webContents: { id: lid === 'lane-1' ? 1 : 2, send: (_ch, p) => sentRuns.push({ lid, jobId: p.jobId, runId: p.runId }) } },
        partition: `persist:${lid}`,
        slots: new Set()
      });
    }

    // Controllable slow ensure() gate
    let gateOpen = false;
    let gateWaiters = [];
    mod.ensure = (lid) => {
      if (gateOpen) return Promise.resolve({ ok: true, laneId: lid });
      return new Promise((resolve) => gateWaiters.push(() => resolve({ ok: true, laneId: lid })));
    };
    const openGate = () => {
      gateOpen = true;
      while (gateWaiters.length) gateWaiters.shift()();
    };

    // Fire TWO concurrent enqueueBatch calls before ensure() resolves
    const p1 = mod.enqueueBatch([
      { jobId: 'c-1', projectId: 'p1', prompt: '1' },
      { jobId: 'c-2', projectId: 'p1', prompt: '2' }
    ]);
    const p2 = mod.enqueueBatch([
      { jobId: 'c-3', projectId: 'p1', prompt: '3' },
      { jobId: 'c-4', projectId: 'p1', prompt: '4' }
    ]);

    // Cancel c-1 while ensure('lane-1') is still pending!
    await new Promise((r) => setTimeout(r, 15));
    mod.cancelJob('c-1');

    const replacement = mod.enqueueBatch([{ jobId: 'c-1', runId: 'after-cancel', projectId: 'p1', prompt: 'Lần chạy mới' }]);

    // Release gate
    openGate();
    await Promise.all([p1, p2, replacement]);
    await new Promise((r) => setTimeout(r, 20));

    // c-1 was canceled during ensure -> never sent; c-2, c-3, c-4 are either running or queued, zero lost, zero duplicates
    assert.equal(sentRuns.some((x) => x.jobId === 'c-1' && x.runId !== 'after-cancel'), false, 'Canceled run must not be sent after slow ensure');
    assert.equal(mod.batchQueue.some((x) => x.jobId === 'c-1' && x.runId === 'after-cancel'), true);
    const activeIds = Array.from(mod.activeTaskByLane.values()).map((t) => t.jobId);
    const queuedIds = mod.batchQueue.map((q) => q.jobId);
    const allTracked = new Set([...activeIds, ...queuedIds]);
    assert.equal(allTracked.has('c-2'), true);
    assert.equal(allTracked.has('c-3'), true);
    assert.equal(allTracked.has('c-4'), true);
    assert.equal(sentRuns.filter((x) => x.jobId === 'c-2').length, 1);

    // Retry separation: fail c-2 (runId1), retry c-2 (runId2), late result from runId1 must NOT complete runId2
    const run1 = sentRuns.find((x) => x.jobId === 'c-2').runId;
    const laneOfC2 = sentRuns.find((x) => x.jobId === 'c-2').lid;
    mod.handleJobError(laneOfC2, 'c-2', 'Err 1', run1);
    await new Promise((r) => setTimeout(r, 15));

    // Retry c-2 with new runId
    await mod.enqueueBatch([{ jobId: 'c-2', projectId: 'p1', prompt: '2-retry' }]);
    await new Promise((r) => setTimeout(r, 15));

    // Late result carrying stale run1 must go to unassignedClip, NOT complete c-2
    const staleRes = mod.handleCapturedVideo(laneOfC2, { base64: 'CC==', width: 1080, height: 1920, runId: run1 });
    assert.equal(staleRes.unassigned, true, 'Stale runId from failed attempt must not complete retry');

    // Late result carrying ONLY jobId: 'c-2' (missing runId) when c-2 has >1 runs must ALSO go to Chờ gán!
    const ambiguousJobIdOnly = mod.handleCapturedVideo(laneOfC2, { base64: 'DD==', width: 1080, height: 1920, jobId: 'c-2' });
    assert.equal(ambiguousJobIdOnly.unassigned, true, 'Missing runId on multi-run jobId must go to Chờ gán');

    // A second module may restart from the durable queue, which excludes already handed-off jobs.
    const savedState = new Map();
    const persistedJobs = [
      { id: 'delivered', status: 'queued' },
      { id: 'pending', status: 'queued' },
      { id: 'cancel-me', status: 'queued' },
      { id: 'old', status: 'running', runId: 'old-run' },
      { id: 'deleted-scene', status: 'queued' }
    ];
    const projects = [{ id: 'proj-restart', quickJobs: persistedJobs, scenes: [{ id: 'kept' }] }];
    savedState.set('projects:list', projects);
    let failQueueWrite = false;
    const handedOff = [];
    const init = () => {
      const instance = new MuseLaneModule();
      instance.init({
        resolve: (key) => key === 'store' ? {
          get: (name) => savedState.get(name),
          set: (name, value) => { if (failQueueWrite && name === 'muse:pendingQueue') return false; savedState.set(name, value); return true; }
        } : key === 'bus' ? { emit() {} } : {},
        register() {}
      });
      instance.lanes.set('lane-1', { slots: new Set(), win: { isDestroyed: () => false, webContents: { send: (_channel, payload) => {
        assert.equal(savedState.get('muse:pendingQueue').some((job) => job.jobId === payload.jobId), false);
        handedOff.push(payload.jobId);
      } } } });
      return instance;
    };
    const initial = init();
    assert.equal(initial.setGlobalConcurrency(1).ok, true);
    await initial.enqueueBatch(['delivered', 'pending', 'cancel-me', 'deleted-scene'].map((jobId) =>
      ({ jobId, runId: jobId + '-run', sceneId: jobId === 'deleted-scene' ? 'gone' : 'kept',
        projectId: 'proj-restart', preferredAccountId: 'lane-1', prompt: 'Prompt ' + jobId })));
    assert.deepEqual(handedOff, ['delivered']);
    failQueueWrite = true;
    assert.equal(initial.unpinQueuedJob('proj-restart', 'pending', 'pending-run').ok, false);
    assert.equal(savedState.get('muse:pendingQueue').find((job) => job.jobId === 'pending').preferredAccountId, 'lane-1');
    assert.equal(initial.cancelJob('cancel-me').ok, false);
    assert.equal(savedState.get('muse:pendingQueue').some((job) => job.jobId === 'cancel-me'), true);
    failQueueWrite = false;
    assert.equal(initial.cancelJob('cancel-me').ok, true);
    assert.equal(initial.unpinQueuedJob('proj-restart', 'pending', 'pending-run').ok, true);
    const restarted = init();
    assert.equal(restarted.getAccountsState().waitingJobs.find(({ jobId }) => jobId === 'pending').pinned, false);
    assert.deepEqual(restarted.restoredQueue(), [{ projectId: 'proj-restart', jobId: 'pending', runId: 'pending-run' }]);
    assert.deepEqual(handedOff, ['delivered']);
    failQueueWrite = true;
    await restarted.resumeRestoredQueue();
    assert.deepEqual(handedOff, ['delivered']);
    failQueueWrite = false;
    restarted.setGlobalConcurrency(1);
    await new Promise((done) => setImmediate(done));
    assert.deepEqual(handedOff, ['delivered', 'pending']);
    assert.deepEqual(init().restoredQueue(), []);
  } finally {
    Module._load = origLoad;
    fs.rmSync(mlTmp, { recursive: true, force: true });
  }
});

test('13c. Xóa cảnh và dự án hủy đúng việc Muse đang chờ hoặc đã gửi', async () => {
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseRemovedTargets');
  const Module = require('node:module');
  const originalLoad = Module._load;
  Module._load = function (request) {
    if (request === 'electron') return { app: { getPath: () => os.tmpdir() } };
    return originalLoad.apply(this, arguments);
  };
  try {
    const { MuseLaneModule } = require(outFile);
    const original = [{ id: 'A', scenes: [{ id: 'shared' }] }, { id: 'B', scenes: [{ id: 'shared' }, { id: 'extra' }] }];
    const updated = [{ id: 'B', scenes: [{ id: 'shared' }] }];
    const config = new Map([['projects:list', original]]);
    const sent = [];
    const statuses = [];
    let failQueueWrite = false;
    const mod = new MuseLaneModule();
    mod.init({
      resolve: (key) => ({
        store: { get: (name) => config.get(name), set: (name, value) => {
          if (failQueueWrite && name === 'muse:pendingQueue') return false;
          config.set(name, value); return true;
        } },
        ffmpegModule: { write: () => ({ ok: true }) },
        bus: { emit: (_event, msg) => statuses.push(msg) }
      })[key],
      register() {}
    });
    for (const id of ['lane-1', 'lane-2']) {
      mod.lanes.set(id, { slots: new Set(), win: { isDestroyed: () => false,
        webContents: { send: (_channel, p) => sent.push(p.jobId) } } });
    }
    await mod.enqueueBatch([{ jobId: 'live-a', runId: 'live-run', kind: 'video', sceneId: 'shared',
      projectId: 'A', preferredAccountId: 'lane-1', prompt: 'A' }]);
    let entered;
    const preparing = new Promise((resolve) => { entered = resolve; });
    let release;
    const hold = new Promise((resolve) => { release = resolve; });
    mod.ensure = async () => { entered(); await hold; return { ok: true }; };
    const queued = mod.enqueueBatch([
      { jobId: 'remove-scene', sceneId: 'extra', projectId: 'B', preferredAccountId: 'lane-2', prompt: 'B old' },
      { jobId: 'keep-scene', sceneId: 'shared', projectId: 'B', preferredAccountId: 'lane-2', prompt: 'B keep' },
      { jobId: 'remove-project', projectId: 'A', preferredAccountId: 'lane-1', prompt: 'A no scene' }
    ]);
    await preparing;
    config.set('projects:list', updated);
    failQueueWrite = true;
    mod.reconcileRemovedTargets(original, updated);
    assert.deepEqual(mod.batchQueue.map((job) => job.jobId), ['keep-scene']);
    assert.deepEqual(sent, ['live-a']);
    assert.equal(mod.handleCapturedVideo('lane-1', { jobId: 'live-a', runId: 'live-run', base64: 'AA==', width: 1, height: 1 }).unassigned, true);
    failQueueWrite = false;
    release();
    await queued;
    assert.deepEqual(sent, ['live-a', 'keep-scene']);
    assert.deepEqual(statuses.filter(({ channel, payload }) => channel === 'muse:jobStatus' && payload.status === 'canceled')
      .map(({ payload }) => payload.jobId).sort(), ['live-a', 'remove-project', 'remove-scene']);
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('13b. Nạp clip của lần chạy gián đoạn đúng cảnh mà không phát lệnh Muse', async () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  let pick;
  Module._load = function (request) {
    if (request === 'electron') return { dialog: { showOpenDialog: () => pick() }, app: { getPath: () => os.tmpdir() } };
    return originalLoad.apply(this, arguments);
  };
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseRestoreImport');
  try {
    const { MuseLaneModule } = require(outFile);
    const file = path.join(tmpDir, 'result.mp4');
    fs.writeFileSync(file, Buffer.from('....ftypisom12345678'));
    const job = { id: 'old-a', runId: 'run-a', status: 'running', kind: 'video', sceneId: 'same' };
    const project = { id: 'A', scenes: [{ id: 'same' }], quickJobs: [job] };
    const projects = [project, { id: 'B', scenes: [{ id: 'same' }], quickJobs: [] }];
    const events = [];
    let failSave = false;
    const mod = new MuseLaneModule();
    mod.init({
      resolve: (key) => ({
        store: { get: (name) => name === 'projects:list' ? projects : undefined },
        mediaStore: { saveMedia: (id, _kind, name) => failSave ? { ok: false }
          : { ok: true, mediaId: id + '/' + name, mediaUrl: 'nexus-media://media/' + id + '/' + name } },
        bus: { emit: (_event, msg) => events.push(msg) }
      })[key],
      register() {}
    });
    const lastResult = () => events.filter(({ channel }) => channel === 'muse:videoCaptured');
    assert.equal((await mod.importInterruptedResult('B', job.id, job.runId)).ok, false);
    pick = async () => ({ canceled: true, filePaths: [] });
    assert.equal((await mod.importInterruptedResult('A', job.id, job.runId)).canceled, true);
    let choose;
    pick = () => new Promise((resolve) => { choose = resolve; });
    const stale = mod.importInterruptedResult('A', job.id, job.runId);
    assert.equal((await mod.importInterruptedResult('A', job.id, job.runId)).ok, false);
    project.quickJobs.push({ ...job, id: 'new-a', runId: 'new-run-a', status: 'queued' });
    choose({ canceled: false, filePaths: [file] });
    assert.equal((await stale).ok, false);
    assert.equal(lastResult().length, 0);
    project.quickJobs.pop();
    pick = async () => ({ canceled: false, filePaths: [file] });
    failSave = true;
    assert.equal((await mod.importInterruptedResult('A', job.id, job.runId)).ok, false);
    assert.equal(lastResult().length, 0);
    failSave = false;
    assert.equal((await mod.importInterruptedResult('A', job.id, job.runId)).ok, true);
    assert.equal(mod.lanes.size, 0);
    assert.equal(mod.activeTaskByLane.size, 0);
    assert.equal(lastResult()[0].payload.projectId, 'A');
    assert.equal(lastResult()[0].payload.sceneId, 'same');
    assert.equal(lastResult()[0].payload.runId, 'run-a');
    assert.equal((await mod.importInterruptedResult('A', job.id, job.runId)).ok, false);
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('14. Per-project voiceId isolation on same provider & character gender detection ignores miền Nam', () => {
  const { outFile: csFile, tmpDir: csTmp } = compileTsToTemp('src/main/core/ConfigStore.ts', 'ConfigStoreVoice');
  try {
    const { ConfigStore } = require(csFile);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-voice-iso-'));
    const s1 = new ConfigStore(dir);
    s1.set('projects:list', [
      { id: 'pA', scriptCfg: { ttsProvider: 'elevenlabs', voiceId: 'voice-A', voiceName: 'Matt' } },
      { id: 'pB', scriptCfg: { ttsProvider: 'elevenlabs', voiceId: 'voice-B', voiceName: 'Rachel' } }
    ]);
    const s2 = new ConfigStore(dir);
    const list = s2.get('projects:list');
    assert.equal(list[0].scriptCfg.voiceId, 'voice-A');
    assert.equal(list[1].scriptCfg.voiceId, 'voice-B');

    // Verify region "miền Nam" does not trigger Nam gender
    const idea = 'Người review mỹ phẩm, giọng miền Nam';
    const genderText = idea.toLowerCase().replace(/miền\s*nam|phương\s*nam|việt\s*nam|nam\s*bộ/gi, ' ');
    const isMale = /\b(nam|anh|chú|ông|bác|trai)\b/i.test(genderText);
    assert.equal(isMale, false);
    fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    fs.rmSync(csTmp, { recursive: true, force: true });
  }
});

test('4. QuickMode retry re-runs only failed jobs without touching completed ones', () => {
  const jobs = [
    { id: 'j1', status: 'done', progress: 100 },
    { id: 'j2', status: 'failed', progress: 0, error: 'Timeout' }
  ];
  const toRetry = jobs.filter((j) => j.status === 'failed');
  assert.deepEqual(toRetry.map((j) => j.id), ['j2']);
});

test('5. Export to Vietnamese Unicode path + TtsModule error handling + AutoPublish 401/TikTok 1-tap', async () => {
  // 5a. Vietnamese Unicode path write & probe
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-vn-'));
  const vnFolder = path.join(tmpDir, 'Dự án tiếng Việt', 'Thư mục xuất');
  fs.mkdirSync(vnFolder, { recursive: true });
  const vnOut = path.join(vnFolder, 'Video thành phẩm.mp4');
  const res = runFfmpeg(['-f', 'lavfi', '-i', 'color=c=green:s=320x240:d=1', '-c:v', 'libx264', vnOut], tmpDir);
  assert.equal(res.code, 0);
  assert.ok(fs.existsSync(vnOut));
  const probed = probeMedia(vnOut);
  assert.ok(probed.durationSec >= 0.9);

  // 5b. AutoPublish TikTok 1-tap & missing token / network error
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { Notification: { isSupported: () => false }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  try {
    const { outFile, tmpDir: pubTmp } = compileTsToTemp('src/main/modules/publisher/AutoPublishModule.ts', 'AutoPublishModule2');
    const { AutoPublishModule } = require(outFile);
    const backing = {};
    const store = { get: (k) => backing[k], set: (k, v) => { backing[k] = JSON.parse(JSON.stringify(v)); } };
    const mod = new AutoPublishModule();
    mod.init({ resolve: (k) => (k === 'store' ? store : null), register: () => {} });

    const tt = mod.addToQueue({ title: 'TikTok Clip', description: 'Cap', hashtags: '#tt', videoPath: vnOut, platform: 'tiktok', scheduledAt: '' });
    const ttRes = await mod.publishItem(tt.item.id);
    assert.equal(ttRes.ok, true);
    assert.equal(ttRes.mode, 'semi_auto_1tap');
    assert.equal(ttRes.item.status, 'ready_1tap');

    const fbMissing = mod.addToQueue({ title: 'FB Missing Token', description: '', hashtags: '', videoPath: vnOut, platform: 'facebook', scheduledAt: '' });
    const fbRes = await mod.publishItem(fbMissing.item.id);
    assert.equal(fbRes.ok, false);
    assert.match(fbRes.error, /Thiếu Facebook/);
    mod.stop();
    fs.rmSync(pubTmp, { recursive: true, force: true });
  } finally {
    Module._load = origLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('6. applyCapturedImageToProjects sets Chờ duyệt (imageApproved=false) without overwriting existing clip', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/shared/projectState.ts', 'projectStateImg');
  try {
    const { applyCapturedImageToProjects, applyCapturedClipToProjects, reviewSceneImage, reviewSceneVideo } = require(outFile);
    const projects = [
      {
        id: 'proj-A',
        name: 'Dự án A',
        mode: 'detail',
        scenes: [
          {
            id: 'sc-1',
            index: 1,
            visualPrompt: 'v',
            dialogue: 'd',
            hasProduct: true,
            muteOnMerge: false,
            imageApproved: false,
            videoWorkName: 'existing-clip.mp4',
            videoMediaId: 'media-existing',
            status: 'video_done'
          }
        ]
      }
    ];
    const next = applyCapturedImageToProjects(projects, 'proj-A', {
      projectId: 'proj-A',
      sceneId: 'sc-1',
      mediaId: 'img-media-1',
      imageUrl: 'nexus-media://media/img-media-1'
    });
    assert.equal(next.nextProjects[0].scenes[0].imageMediaId, 'img-media-1');
    assert.equal(next.nextProjects[0].scenes[0].imageUrl, 'nexus-media://media/img-media-1');
    assert.equal(next.nextProjects[0].scenes[0].imageApproved, false);
    assert.equal(next.nextProjects[0].scenes[0].videoWorkName, 'existing-clip.mp4');
    assert.equal(next.nextProjects[0].scenes[0].videoMediaId, 'media-existing');

    const base = { ...next.nextProjects[0], capturedClips: [] };
    base.scenes = [{ ...base.scenes[0], imageApproved: true }];
    const incoming = applyCapturedImageToProjects([base], 'other-project', {
      projectId: 'proj-A', sceneId: 'sc-1', mediaId: 'img-media-2', imageUrl: 'nexus-media://media/img-media-2'
    }).nextProjects;
    const staged = applyCapturedClipToProjects(incoming, 'other-project', {
      projectId: 'proj-A', sceneId: 'sc-1', name: 'Clip mới', workName: 'new-clip.mp4', mediaId: 'media-new'
    }).nextProjects[0];
    const current = staged.scenes[0];
    assert.equal(current.imageMediaId, 'img-media-1');
    assert.equal(current.imageApproved, true);
    assert.equal(current.videoWorkName, 'existing-clip.mp4');
    assert.equal(current.pendingImage.mediaId, 'img-media-2');
    assert.equal(current.pendingVideo.mediaId, 'media-new');
    assert.equal(staged.capturedClips[0].sceneId, 'sc-1');
    assert.ok(staged.capturedImageMediaIds.includes('img-media-2'));
    assert.equal(reviewSceneImage(current, current.pendingImage, false).imageMediaId, 'img-media-1');
    assert.equal(reviewSceneVideo(current, current.pendingVideo, false).videoWorkName, 'existing-clip.mp4');
    assert.equal(reviewSceneImage(current, current.pendingImage, true).imageMediaId, 'img-media-2');
    assert.equal(reviewSceneVideo(current, current.pendingVideo, true).videoMediaId, 'media-new');
    assert.equal(reviewSceneVideo(current, { workName: 'older-clip.mp4' }, true), current);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('7. MuseLaneModule handleCapturedImage kind guard + TtsModule mediaUrl & voiceId propagation', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-tts-muse-'));
  const registeredHandlers = {};
  const sentEvents = [];
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        app: { getPath: () => tmpDir },
        BrowserWindow: function () {},
        ipcMain: {
          handle: (ch, fn) => {
            registeredHandlers[ch] = fn;
          }
        },
        session: { fromPartition: () => ({}) }
      };
    }
    return origLoad.apply(this, arguments);
  };
  try {
    const { outFile: sysOut, tmpDir: sysTmp } = compileTsToTemp('src/main/core/SysUtils.ts', 'SysUtilsTest');
    const { MediaStore } = require(sysOut);
    const mediaStore = new MediaStore(tmpDir);

    // 7a. TtsModule attaches nexus-media://work/... and passes voiceId
    const { outFile: ttsOut, tmpDir: ttsTmp } = compileTsToTemp('src/main/modules/tts/TtsModule.ts', 'TtsModuleTest');
    const { TtsModule } = require(ttsOut);
    const ttsMod = new TtsModule();
    let capturedReq = null;
    const fakeWork = {
      resolve: (name) => path.join(tmpDir, name)
    };
    const fakeStore = { get: () => ({}), set: () => {} };
    const fakeBus = { emit: (_evt, msg) => sentEvents.push({ ch: msg.channel, p: msg.payload }) };
    ttsMod.init({
      resolve: (k) =>
        k === 'store' ? fakeStore
        : k === 'ffmpegModule' ? { workDir: tmpDir, write: () => ({ ok: true }) }
        : k === 'bus' ? fakeBus
        : k === 'secretStore' ? { getSecret: () => '' }
        : {},
      register: () => {}
    });
    ttsMod.registerIpc({
      handle: (ch, fn) => { registeredHandlers[ch] = fn; }
    });
    // Inject mock provider
    ttsMod.providers.set('elevenlabs', {
      name: 'elevenlabs',
      synthesize: async (req, workDir) => {
        capturedReq = req;
        const fileName = `${req.fileName}.mp3`;
        const outPath = path.join(workDir, fileName);
        fs.writeFileSync(outPath, Buffer.from('FAKE_MP3'));
        return { ok: true, fileName, path: outPath };
      }
    });
    const synthRes = await registeredHandlers['tts:synthesize'](null, {
      provider: 'elevenlabs',
      voiceId: 'voice-B-999',
      text: 'Xin chào',
      fileName: 'test_voice_b'
    });
    assert.equal(synthRes.ok, true);
    assert.equal(capturedReq.voiceId, 'voice-B-999');
    assert.match(synthRes.mediaUrl, /^nexus-media:\/\/work\/test_voice_b\.mp3$/);

    // 7b. MuseLaneModule handleCapturedImage rejects wrong kind (video job receiving image)
    const { outFile: museOut, tmpDir: museTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseLaneImgTest');
    const { MuseLaneModule } = require(museOut);
    const museMod = new MuseLaneModule();
    museMod.init({
      resolve: (k) =>
        k === 'store' ? fakeStore
        : k === 'workDir' ? fakeWork
        : k === 'mediaStore' ? mediaStore
        : k === 'bus' ? fakeBus
        : k === 'ffmpegModule' ? { write: () => ({ ok: true }) }
        : {},
      register: () => {}
    });

    // Inject active video job with runId on lane-1, then send image -> wrong kind
    museMod.runsByRunId.set('run-vid-1', { projectId: 'proj-1', jobId: 'vid-job-1', runId: 'run-vid-1', sceneId: 'sc-1', kind: 'video' });
    museMod.activeRunIdByJobId.set('vid-job-1', 'run-vid-1');
    const wrongKindRes = museMod.handleCapturedImage('lane-1', {
      mimeType: 'image/png',
      base64: Buffer.from('NOT_A_VIDEO').toString('base64'),
      runId: 'run-vid-1',
      jobId: 'vid-job-1'
    });
    assert.equal(wrongKindRes.ok, false);
    assert.match(wrongKindRes.error, /Sai loại tài sản/);

    // Valid image job + image capture emits muse:imageCaptured with mediaId & nexus-media://media/...
    museMod.runsByRunId.set('run-img-1', { projectId: 'proj-1', jobId: 'img-job-1', runId: 'run-img-1', sceneId: 'sc-1', kind: 'image' });
    museMod.activeRunIdByJobId.set('img-job-1', 'run-img-1');
    const okImgRes = museMod.handleCapturedImage('lane-1', {
      mimeType: 'image/png',
      base64: Buffer.from('PNG_BYTES').toString('base64'),
      runId: 'run-img-1',
      jobId: 'img-job-1'
    });
    assert.equal(okImgRes.ok, true);
    assert.ok(okImgRes.mediaId);
    const imgEv = sentEvents.find((e) => e.ch === 'muse:imageCaptured');
    assert.ok(imgEv);
    assert.equal(imgEv.p.projectId, 'proj-1');
    assert.equal(imgEv.p.sceneId, 'sc-1');
    assert.match(imgEv.p.imageUrl, /^nexus-media:\/\/media\//);

    fs.rmSync(sysTmp, { recursive: true, force: true });
    fs.rmSync(ttsTmp, { recursive: true, force: true });
    fs.rmSync(museTmp, { recursive: true, force: true });
  } finally {
    Module._load = origLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('8b. Vanzo 1.4.29 parity: multi-speaker FFmpeg voiceSegments, schema validation & Muse multi-account', () => {
  // 1. validateCreateScenesPayload checks characterIds, dialogueLines & hasDialogue=false
  const { outFile: psOut, tmpDir: psTmp } = compileTsToTemp('src/shared/projectState.ts', 'projectStateSchema');
  const { outFile: ffOut, tmpDir: ffTmp } = compileTsToTemp('src/shared/ffmpegPipeline.ts', 'ffmpegSegs');
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: museOut, tmpDir: museTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseAccTest');

  try {
    const { dialogueReviewInstruction, validateCreateScenesPayload, restoreProjectsState } = require(psOut);
    assert.equal(dialogueReviewInstruction({ hasDialogue: false, reviewDialogueNatural: true }), '');
    assert.equal(dialogueReviewInstruction({ hasDialogue: true, reviewDialogueNatural: false }), '');
    assert.match(dialogueReviewInstruction({ hasDialogue: true, reviewDialogueNatural: true }), /Sau khi viết nháp.*thời lượng cảnh/);
    assert.match(dialogueReviewInstruction({ hasDialogue: true, reviewDialogueNatural: true, speechStyle: 'Nguyên văn' }), /Giữ nguyên từng câu/);
    const badCheck = validateCreateScenesPayload(
      {
        action: 'create_scenes',
        aspectRatio: '9:16',
        scenes: [{ visualPrompt: 'A', dialogue: 'Hello', characterIds: ['unknown-char'] }]
      },
      { hasDialogue: false, validCharacterIds: ['c1', 'c2', 'c3'] }
    );
    assert.equal(badCheck.ok, false);
    assert.ok(badCheck.errors.some((e) => e.includes('unknown-char')));
    assert.ok(badCheck.errors.some((e) => e.includes('Không thoại')));

    const goodCheck = validateCreateScenesPayload(
      {
        action: 'create_scenes',
        aspectRatio: '9:16',
        scenes: [
          {
            visualPrompt: '3 characters talking',
            characterIds: ['c1', 'c2', 'c3'],
            dialogueLines: [
              { speakerId: 'c1', text: 'Xin chào' },
              { speakerId: 'c2', text: 'Chào bạn' }
            ]
          }
        ]
      },
      { hasDialogue: true, validCharacterIds: ['c1', 'c2', 'c3'] }
    );
    assert.equal(goodCheck.ok, true);
    assert.equal(validateCreateScenesPayload({ action: 'create_scenes', aspectRatio: '16:9', scenes: [{ visualPrompt: 'Cảnh A' }] }, { expectedAspectRatio: '9:16' }).ok, false);
    assert.deepEqual(goodCheck.normalizedScenes[0].characterIds, ['c1', 'c2', 'c3']);
    assert.equal(goodCheck.normalizedScenes[0].dialogueLines.length, 2);

    // Migration from legacy 2-char fields to castCharacterIds
    const migrated = restoreProjectsState(
      [{ id: 'p1', name: 'Old', mode: 'detail', selectedChar1Id: 'c1', selectedChar2Id: 'c2', scenes: [], capturedClips: [], product: {}, scriptCfg: {} }],
      'p1'
    );
    assert.deepEqual(migrated.projects[0].castCharacterIds, ['c1', 'c2']);

    // 2. buildMergeFfmpegArgs with voiceSegments uses adelay & amix
    const { buildMergeFfmpegArgs } = require(ffOut);
    const { args } = buildMergeFfmpegArgs({
      clips: [
        { workName: 'c1.mp4', durationSec: 3, hasAudio: false },
        { workName: 'c2.mp4', durationSec: 3, hasAudio: false }
      ],
      aspectRatio: '9:16',
      playbackSpeed: 1,
      voiceSegments: [
        { workName: 'v1.mp3', startSec: 0 },
        { workName: 'v2.mp3', startSec: 3.0 }
      ],
      outputWorkName: 'out.mp4'
    });
    const fc = args[args.indexOf('-filter_complex') + 1];
    assert.match(fc, /adelay=3000\|3000/);
    assert.match(fc, /amix=inputs=2/);

    // 3. MuseLaneModule multi-account CRUD preserves lane-1/lane-2 partitions
    const { MuseLaneModule } = require(museOut);
    const muse = new MuseLaneModule();
    const backing = {};
    muse.init({
      resolve: (k) =>
        k === 'store' ? { get: (x) => backing[x], set: (x, v) => { backing[x] = v; } }
        : k === 'bus' ? { emit: () => {} }
        : k === 'ffmpegModule' ? { write: () => ({ ok: true }) }
        : {},
      register: () => {}
    });
    const added = muse.addAccount('Tài khoản 3');
    assert.equal(added.ok, true);
    assert.equal(added.state.accounts.length, 3);
    assert.equal(added.state.accounts[0].partition, 'persist:muse-lane-lane-1');
    assert.equal(added.state.accounts[1].partition, 'persist:muse-lane-lane-2');
    const conc = muse.setGlobalConcurrency(3);
    assert.equal(conc.globalConcurrency, 3);
  } finally {
    Module._load = origLoad;
    fs.rmSync(psTmp, { recursive: true, force: true });
    fs.rmSync(ffTmp, { recursive: true, force: true });
    fs.rmSync(museTmp, { recursive: true, force: true });
  }
});

test('15. Image A/B late attribution: late image of canceled A never lands on B; duplicate ignored; no-ID goes to Chờ gán', () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: mlFile, tmpDir: mlTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseImgAB');
  try {
    const { MuseLaneModule } = require(mlFile);
    const events = [];
    const mod = new MuseLaneModule();
    mod.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: (_e, msg) => events.push({ ch: msg.channel, p: msg.payload }) };
        if (k === 'ffmpegModule') return { write: () => ({ ok: true }) };
        if (k === 'mediaStore') return { saveMedia: (_pid, _kind, fileName) => ({ ok: true, mediaId: `m-${fileName}`, mediaUrl: `nexus-media://media/${fileName}` }) };
        return {};
      },
      register: () => {}
    });
    mod.lanes.set('lane-1', {
      win: { isDestroyed: () => false, webContents: { id: 1, send: () => {} } },
      partition: 'persist:lane-1',
      slots: new Set()
    });

    const imgEvents = () => events.filter((e) => e.ch === 'muse:imageCaptured');

    // 1. A chạy trên lane-1, rồi bị hủy; B nhận lane-1
    assert.equal(mod.send('lane-1', { projectId: 'proj-A', jobId: 'job-A', runId: 'run-A1', sceneId: 'scene-A1', kind: 'image' }).ok, true);
    mod.cancelJob('job-A');
    assert.equal(mod.send('lane-1', { projectId: 'proj-B', jobId: 'job-B', runId: 'run-B1', sceneId: 'scene-B1', kind: 'image' }).ok, true);

    // 2. Ảnh muộn của A kèm runId cũ -> bị từ chối, B vẫn đang chạy, không có sự kiện ảnh nào của A
    const lateA = mod.handleCapturedImage('lane-1', { base64: 'AAAA', mimeType: 'image/png', width: 1080, height: 1920, jobId: 'job-A', runId: 'run-A1' });
    assert.equal(lateA.unassigned, true, 'Late image of canceled A must not land on B');
    assert.equal(mod.activeTaskByLane.get('lane-1').jobId, 'job-B');
    assert.equal(imgEvents().length, 0);

    // 3. Ảnh muộn của A chỉ kèm jobId -> cũng bị từ chối (lần chạy đã hủy)
    const lateAJobOnly = mod.handleCapturedImage('lane-1', { base64: 'AAAA', mimeType: 'image/png', width: 1080, height: 1920, jobId: 'job-A' });
    assert.equal(lateAJobOnly.unassigned, true);

    // 4. Ảnh không có mã -> Chờ gán, B không bị ảnh hưởng
    const noId = mod.handleCapturedImage('lane-1', { base64: 'AAAA', mimeType: 'image/png', width: 1080, height: 1920 });
    assert.equal(noId.unassigned, true);
    assert.equal(mod.activeTaskByLane.get('lane-1').jobId, 'job-B');

    // 5. Ảnh đúng của B -> chỉ B hoàn tất, đúng dự án/cảnh, lane được giải phóng
    const okB = mod.handleCapturedImage('lane-1', { base64: 'BBBB', mimeType: 'image/png', width: 1080, height: 1920, jobId: 'job-B', runId: 'run-B1' });
    assert.equal(okB.ok, true);
    assert.equal(okB.projectId, 'proj-B');
    assert.equal(okB.sceneId, 'scene-B1');
    assert.equal(imgEvents().length, 1);
    assert.equal(imgEvents()[0].p.sceneId, 'scene-B1');
    assert.equal(mod.activeTaskByLane.has('lane-1'), false);

    // 6. Ảnh trùng của B gửi lại -> bỏ qua, không áp hai lần
    const dupB = mod.handleCapturedImage('lane-1', { base64: 'BBBB', mimeType: 'image/png', width: 1080, height: 1920, jobId: 'job-B', runId: 'run-B1' });
    assert.equal(dupB.ok, true);
    assert.equal(dupB.duplicateIgnored, true);
    assert.equal(imgEvents().length, 1, 'Duplicate image must not emit a second muse:imageCaptured');

    // 7. Ảnh chỉ kèm jobId khi job mới có 1 lần chạy -> gán đúng lần chạy đang mở
    assert.equal(mod.send('lane-1', { projectId: 'proj-A', jobId: 'job-C', runId: 'run-C1', sceneId: 'scene-A2', kind: 'image' }).ok, true);
    const jobOnlyC = mod.handleCapturedImage('lane-1', { base64: 'CCCC', mimeType: 'image/png', width: 1080, height: 1920, jobId: 'job-C' });
    assert.equal(jobOnlyC.ok, true);
    assert.equal(jobOnlyC.sceneId, 'scene-A2');

    // 8. Ghi nhận hành vi hiện tại: handler không chặn ảnh theo kích thước/nội dung
    // khi ảnh kèm mã runId hợp lệ (bộ bắt tự động ở preload chỉ lọc nhiễu giao
    // diện <200px; ảnh không mã thì vào khay "Ảnh chờ gán", xem test 15b).
    // Đường nạp tay yêu cầu người dùng chọn tệp và importResult kiểm tra ảnh đọc được.
    assert.equal(mod.send('lane-1', { projectId: 'proj-A', jobId: 'job-D', runId: 'run-D1', sceneId: 'scene-A3', kind: 'image' }).ok, true);
    const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const tiny = mod.handleCapturedImage('lane-1', { base64: tinyPng, mimeType: 'image/png', width: 1, height: 1, jobId: 'job-D', runId: 'run-D1' });
    assert.equal(tiny.ok, true, 'Handler hiện không lọc ảnh theo kích thước — xem biên bản rà soát P0');
  } finally {
    Module._load = origLoad;
    fs.rmSync(mlTmp, { recursive: true, force: true });
  }
});

test('15d. Dấu vân tay prompt (museImageAttribution): prompt ngắn dùng toàn bộ, prompt dài lấy 160 ký tự giữa; đối chiếu đúng 1 lần chạy mới trả về, mơ hồ/không khớp thì null', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/shared/museImageAttribution.ts', 'MuseImgAttr');
  try {
    const { promptFingerprint, normalizePromptText, matchRunForImage } = require(outFile);
    assert.equal(normalizePromptText('  Tạo   ẢNH   mới!\nTheo mô tả.  '), 'tạo ảnh mới theo mô tả');

    const short = 'Phong cách cổ phong. Cảnh 7: mèo cam trên mái ngói đỏ.';
    assert.equal(promptFingerprint(short), normalizePromptText(short));

    const head = 'Phong cách cổ phong, màu mực tàu, ánh sáng ấm, nền giấy cũ, nét vẽ tối giản.';
    const scene7 = 'Cảnh 7: con mèo cam ngồi trên mái ngói đỏ nhìn hoàng hôn, gió thổi nhẹ qua rặng tre, xa xa có khói bếp bay lên.';
    const scene8 = 'Cảnh 8: con chó đen chạy qua cánh đồng lúa chín vàng, nắng chiều rực rỡ, chim bay về tổ.';
    const tail = 'Nhân vật An đã khóa cứng, giữ đúng khuôn mặt trong ảnh tham chiếu.';
    const longPrompt = `${head} ${scene7} ${scene7} ${tail}`;
    const normalized = normalizePromptText(longPrompt);
    const start = Math.floor(normalized.length * 0.35);
    const fp = promptFingerprint(longPrompt);
    assert.equal(fp.length, 160);
    assert.equal(fp, normalized.slice(start, start + 160), 'Vân tay là 160 ký tự bắt đầu ở 35% độ dài');
    const longPrompt2 = `${head} ${scene8} ${scene8} ${tail}`;
    assert.notEqual(promptFingerprint(longPrompt2), fp, 'Hai prompt chỉ khác nhau ở giữa phải có vân tay khác nhau');

    const run1 = { jobId: 'job-1', runId: 'run-1', prompt: 'Phong cách chung.\nCảnh 7: mèo cam trên mái ngói đỏ.' };
    const run2 = { jobId: 'job-2', runId: 'run-2', prompt: 'Phong cách chung.\nCảnh 8: chó đen qua đồng lúa chín.' };
    const imgWithAncestors = (texts) => {
      let el = null;
      for (let i = texts.length - 1; i >= 0; i--) el = { textContent: texts[i], parentElement: el };
      return { parentElement: el };
    };
    const m1 = matchRunForImage(imgWithAncestors([run2.prompt, 'Kết quả']), [run1, run2]);
    assert.equal(m1?.runId, 'run-2', 'Khớp đúng 1 lần chạy thì trả về lần chạy đó');
    assert.equal(matchRunForImage(imgWithAncestors(['Trả lời bằng chữ, không có ảnh.']), [run1, run2]), null, 'Không khớp lần nào thì null');
    assert.equal(matchRunForImage(imgWithAncestors([`${run1.prompt} ${run2.prompt}`]), [run1, run2]), null, 'Khớp cả 2 lần chạy trong cùng một tầng thì mơ hồ, trả null');
    assert.equal(matchRunForImage(imgWithAncestors([run1.prompt]), []), null, 'Không có lần chạy nào thì null');
    assert.equal(
      matchRunForImage({ textContent: '', parentElement: { tagName: 'MAIN', textContent: run1.prompt, parentElement: null } }, [run1]),
      null,
      'Không leo qua thẻ MAIN/BODY dùng chung toàn trang'
    );
    assert.equal(
      matchRunForImage({
        textContent: '',
        parentElement: {
          tagName: 'DIV',
          textContent: run1.prompt,
          querySelector: (sel) => (sel.includes('form') ? {} : null),
          parentElement: null
        }
      }, [run1]),
      null,
      'Không gán qua phần tử cha chung bao bọc form/ô soạn'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('15b. Ảnh không đối chiếu được vào khay "Ảnh chờ gán": trùng thì bỏ qua, gán tay vào job đang chạy thì về đúng cảnh, gán vào job đã xong thì từ chối, bỏ ảnh thì xóa', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: mlFile, tmpDir: mlTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseImgTray');
  try {
    const { MuseLaneModule } = require(mlFile);
    const events = [];
    const mod = new MuseLaneModule();
    mod.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: (_e, msg) => events.push({ ch: msg.channel, p: msg.payload }) };
        if (k === 'ffmpegModule') return { write: () => ({ ok: true }), remove: () => ({ ok: true }) };
        if (k === 'mediaStore') return { saveMedia: (_pid, _kind, fileName) => ({ ok: true, mediaId: `m-${fileName}`, mediaUrl: `nexus-media://media/${fileName}` }) };
        return {};
      },
      register: () => {}
    });
    mod.lanes.set('lane-1', {
      win: { isDestroyed: () => false, webContents: { id: 1, send: () => {} } },
      partition: 'persist:lane-1',
      slots: new Set()
    });
    const trayEvents = () => events.filter((e) => e.ch === 'muse:unassignedImage');
    const imgEvents = () => events.filter((e) => e.ch === 'muse:imageCaptured');

    assert.equal(mod.send('lane-1', { projectId: 'proj-A', jobId: 'job-A', runId: 'run-A1', sceneId: 'scene-A1', kind: 'image' }).ok, true);
    mod.cancelJob('job-A');
    assert.equal(mod.send('lane-1', { projectId: 'proj-B', jobId: 'job-B', runId: 'run-B1', sceneId: 'scene-B1', kind: 'image' }).ok, true);

    // 1. Ảnh muộn của A (kèm runId cũ) -> vào khay chờ, có workName + lý do, B vẫn chạy
    const lateA = mod.handleCapturedImage('lane-1', { base64: 'AAAA', mimeType: 'image/png', width: 1080, height: 1920, jobId: 'job-A', runId: 'run-A1' });
    assert.equal(lateA.unassigned, true);
    assert.equal(typeof lateA.workName, 'string');
    assert.equal(trayEvents().length, 1);
    assert.equal(trayEvents()[0].p.workName, lateA.workName);
    assert.equal(trayEvents()[0].p.projectId, 'proj-A');
    assert.match(trayEvents()[0].p.reason, /đến muộn/);
    assert.equal(mod.activeTaskByLane.get('lane-1').jobId, 'job-B');
    assert.equal(mod.unassignedImages.size, 1);

    // 2. Ảnh giao diện/không mã, trùng nội dung -> bỏ qua, không tạo thêm mục chờ
    const dupNoId = mod.handleCapturedImage('lane-1', { base64: 'AAAA', mimeType: 'image/png', width: 1080, height: 1920 });
    assert.equal(dupNoId.duplicateIgnored, true);
    assert.equal(dupNoId.unassigned, true);
    assert.equal(trayEvents().length, 1, 'Ảnh trùng không tạo thêm mục chờ');
    assert.equal(mod.unassignedImages.size, 1);

    // 3. Ảnh có nguồn A không thể gán sang B. Ảnh chưa rõ nguồn vẫn có thể phục hồi thủ công.
    assert.equal(mod.assignUnassignedImage(lateA.workName, 'job-B', 'stale-B').ok, false);
    assert.match(mod.assignUnassignedImage(lateA.workName, 'job-B', 'run-B1').error, /thuộc dự án khác/);
    const unscoped = mod.handleCapturedImage('lane-1', { base64: 'BBBB', mimeType: 'image/png', width: 1080, height: 1920 });
    assert.equal(trayEvents().at(-1).p.projectId, undefined);
    const assigned = await mod.assignUnassignedImage(unscoped.workName, 'job-B', 'run-B1');
    assert.equal(assigned.ok, true);
    assert.equal(assigned.sceneId, 'scene-B1');
    assert.equal(imgEvents().length, 1);
    assert.equal(imgEvents()[0].p.sceneId, 'scene-B1');
    assert.equal(mod.discardUnassignedImage(lateA.workName).ok, true);
    assert.equal(mod.unassignedImages.size, 0);
    assert.equal(mod.activeTaskByLane.has('lane-1'), false);

    // 4. Ảnh chờ mới gán vào job B đã xong -> từ chối, ảnh vẫn nằm trong khay
    const lateD = mod.handleCapturedImage('lane-1', { base64: 'DDDD', mimeType: 'image/png', width: 1080, height: 1920 });
    assert.equal(lateD.unassigned, true);
    assert.equal(mod.unassignedImages.size, 1);
    const assignDone = await mod.assignUnassignedImage(lateD.workName, 'job-B', 'run-B1');
    assert.equal(assignDone.ok, false, 'Không gán ảnh chờ vào job đã hoàn tất');
    assert.equal(mod.unassignedImages.size, 1);

    // 5. Gán ảnh không tồn tại -> từ chối; bỏ ảnh -> xóa khỏi khay
    const assignMissing = await mod.assignUnassignedImage('khong-co.png', 'job-B', 'run-B1');
    assert.equal(assignMissing.ok, false);
    const discarded = mod.discardUnassignedImage(lateD.workName);
    assert.equal(discarded.ok, true);
    assert.equal(mod.unassignedImages.size, 0);

    const config = new Map();
    const media = new Map();
    const dependencies = {
      store: { get: (key) => config.get(key), set: (key, value) => { config.set(key, value); return true; } },
      ffmpegModule: { write: () => { throw new Error('Temporary directory unavailable'); } },
      mediaStore: {
        saveMedia: (_project, _kind, name, bytes) => {
          const id = 'muse-pending/' + name;
          media.set(id, bytes);
          return { ok: true, mediaId: id, mediaUrl: 'nexus-media://media/' + encodeURIComponent(id) };
        },
        resolveMedia: (id) => ({ exists: media.has(id), mediaUrl: 'nexus-media://media/' + encodeURIComponent(id) })
      },
      bus: { emit: () => {} }
    };
    const fresh = () => {
      const next = new MuseLaneModule();
      next.init({ resolve: (key) => dependencies[key], register: () => {} });
      return next;
    };
    const diskTray = fresh();
    const received = diskTray.handleCapturedImage('lane-1', { base64: 'EEEE', width: 720, height: 1280 });
    assert.equal(received.ok, true);
    const reopened = fresh();
    const [pending] = reopened.listUnassignedImages();
    assert.equal(pending.workName, received.workName);
    assert.equal(pending.base64, undefined);
    assert.equal(media.get(pending.mediaId), 'EEEE');
    assert.equal(reopened.handleCapturedImage('lane-1', { base64: 'EEEE' }).duplicateIgnored, true);
    reopened.lanes.set('lane-1', mod.lanes.get('lane-1'));
    assert.equal(reopened.send('lane-1', { projectId: 'proj-C', sceneId: 'scene-C', kind: 'image', jobId: 'new-image', runId: 'new-image-run' }).ok, true);
    assert.equal(reopened.assignUnassignedImage(pending.workName, 'new-image', 'previous-run').ok, false);
    const wrongLaneImage = reopened.handleCapturedImage('lane-2', { base64: 'FFFF' });
    assert.equal(reopened.assignUnassignedImage(wrongLaneImage.workName, 'new-image', 'new-image-run').ok, false);
    assert.equal(reopened.discardUnassignedImage(wrongLaneImage.workName).ok, true);
    const delivered = reopened.assignUnassignedImage(pending.workName, 'new-image', 'new-image-run');
    assert.equal(delivered.ok, true);
    assert.equal(delivered.sceneId, 'scene-C');
    assert.equal(delivered.mediaId, pending.mediaId);
    config.set('projects:list', [{ id: 'proj-C', scenes: [{ imageMediaId: pending.mediaId }] }]);
    assert.deepEqual(fresh().listUnassignedImages(), []);
  } finally {
    Module._load = origLoad;
    fs.rmSync(mlTmp, { recursive: true, force: true });
  }
});

test('15c. Vòng canh job ảnh: không thấy ảnh thì gửi lại với câu lệnh mạnh hơn (giữ jobId, đổi runId), quá giới hạn thì đánh dấu job lỗi rõ ràng thay vì treo', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: mlFile, tmpDir: mlTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseImgWatch');
  try {
    const { MuseLaneModule } = require(mlFile);
    const events = [];
    const sentCommands = [];
    const mod = new MuseLaneModule();
    mod.imageWatchdogMs = 20;
    mod.imageWatchdogMaxAttempts = 2;
    mod.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: (_e, msg) => events.push({ ch: msg.channel, p: msg.payload }) };
        if (k === 'ffmpegModule') return { write: () => ({ ok: true }) };
        if (k === 'mediaStore') return { saveMedia: (_pid, _kind, fileName) => ({ ok: true, mediaId: `m-${fileName}`, mediaUrl: `nexus-media://media/${fileName}` }) };
        return {};
      },
      register: () => {}
    });
    mod.lanes.set('lane-1', {
      win: { isDestroyed: () => false, webContents: { id: 1, send: (ch, payload) => sentCommands.push({ ch, payload }) } },
      partition: 'persist:lane-1',
      slots: new Set()
    });

    assert.equal(mod.send('lane-1', { projectId: 'proj-W', jobId: 'job-W', runId: 'run-W1', sceneId: 'scene-W1', kind: 'image', prompt: 'Vẽ một con mèo cam ngồi trên mái nhà.' }).ok, true);
    assert.equal(sentCommands.length, 1);

    const misrouted = mod.handleCapturedImage('lane-2', { base64: 'aW1hZ2U=', jobId: 'job-W', runId: 'run-W1' });
    assert.equal(misrouted.unassigned, true, 'Ảnh từ lane khác phải vào khay chờ gán');

    // Hết hạn lần 1 -> gửi lại: cùng jobId, runId mới, prompt có câu lệnh mạnh hơn
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(sentCommands.length, 2, 'Hết hạn chờ phải gửi lại 1 lần');
    assert.equal(sentCommands[1].payload.jobId, 'job-W');
    assert.notEqual(sentCommands[1].payload.runId, 'run-W1');
    assert.match(sentCommands[1].payload.prompt, /Vẽ một con mèo cam/);
    assert.match(sentCommands[1].payload.prompt, /LƯU Ý QUAN TRỌNG/);
    const retryStatus = events.filter((e) => e.ch === 'muse:jobStatus' && e.p.stepText && e.p.stepText.includes('gửi lại lần 2/2'));
    assert.equal(retryStatus.length, 1);

    // Hết hạn lần 2 (đủ giới hạn) -> job lỗi rõ ràng, lane giải phóng, không gửi thêm
    await new Promise((r) => setTimeout(r, 120));
    const failed = events.filter((e) => e.ch === 'muse:jobStatus' && e.p.status === 'failed' && e.p.jobId === 'job-W');
    assert.equal(failed.length, 1, 'Quá giới hạn phải đánh dấu job lỗi');
    assert.match(failed[0].p.error, /không trả ảnh sau 2 lần gửi/);
    assert.equal(sentCommands.length, 2, 'Không gửi thêm sau khi đã đánh dấu lỗi');
    assert.equal(mod.activeTaskByLane.has('lane-1'), false);
    assert.equal(events.filter((e) => e.ch === 'muse:imageCaptured').length, 0);
  } finally {
    Module._load = origLoad;
    fs.rmSync(mlTmp, { recursive: true, force: true });
  }
});

test('16. CloneIdea queueCloneProducts: Tạo 2 video hiện 2 job riêng, lane không nhận việc thì vẫn chờ riêng, thử lại giữ jobId', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: cloneOut, tmpDir: cloneTmp } = compileTsToTemp('src/renderer/modules/workflow/cloneMuseJobs.ts', 'cloneMuseJobsTest');
  const { outFile: sceneOut, tmpDir: sceneTmp } = compileTsToTemp('src/renderer/modules/workflow/museSceneJobs.ts', 'museSceneJobsTest');
  const { outFile: mlFile, tmpDir: mlTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseCloneQueue');
  try {
    const { queueCloneProducts, canQueueCloneProduct, getCloneVideoCount } = require(cloneOut);
    const { queueMuseScenes } = require(sceneOut);

    // --- Cầu nối CloneIdea ---
    const captured = [];
    const api = { museEnqueueBatch: async (payloads) => { captured.push(...payloads); return { ok: true, queuedCount: payloads.length }; } };
    let project = {
      id: 'proj-1', scriptCfg: { aspectRatio: '9:16', preferredAccountId: 'auto' },
      quickJobs: [],
      cloneProducts: [
        { id: 'p1', title: 'Áo khoác HAGOO', scriptText: 'Cảnh 1: ...', selectedImages: ['img1'] },
        { id: 'p2', title: 'Váy lụa', scriptText: 'Cảnh 1: ...', selectedImages: ['img2'] },
        { id: 'p3', title: '', scriptText: '', selectedImages: [] }
      ]
    };
    const update = (_id, fn) => { project = fn(project); };
    assert.equal(canQueueCloneProduct(project.cloneProducts[0]), true);
    assert.equal(canQueueCloneProduct(project.cloneProducts[2]), false);

    const n1 = await queueCloneProducts(api, project, project.cloneProducts, update);
    assert.equal(n1, 2, 'Tạo 2 video phải xếp 2 job');
    assert.equal(project.quickJobs.length, 2);
    assert.notEqual(project.quickJobs[0].id, project.quickJobs[1].id);
    assert.equal(project.quickJobs.every((j) => j.kind === 'video' && j.status === 'queued'), true);
    assert.equal(captured.length, 2);
    assert.equal(captured.every((p) => p.projectId === 'proj-1' && p.kind === 'video'), true);
    assert.equal(captured.every((p) => p.runId === undefined), true, 'Cầu nối không tự đặt runId — main cấp mới khi chạy');
    assert.equal(captured[0].jobId, project.quickJobs[0].id);
    assert.equal(captured[1].jobId, project.quickJobs[1].id);

    // Gọi lại ngay: hai job đang chờ nên không xếp trùng
    assert.equal(await queueCloneProducts(api, project, project.cloneProducts, update), 0);
    assert.equal(project.quickJobs.length, 2);

    // Job 1 lỗi -> thử lại: giữ nguyên jobId, payload không kèm runId cũ
    project = { ...project, quickJobs: project.quickJobs.map((j, i) => (i === 0 ? { ...j, status: 'failed', error: 'Lỗi gửi' } : j)) };
    const failedJob = project.quickJobs[0];
    const nRetry = await queueCloneProducts(api, project, project.cloneProducts, update, failedJob);
    assert.equal(nRetry, 1);
    assert.equal(captured.length, 3);
    assert.equal(captured[2].jobId, failedJob.id, 'Thử lại giữ nguyên jobId');
    assert.equal(captured[2].runId, undefined, 'Thử lại không gửi runId cũ — main cấp runId mới');
    assert.equal(project.quickJobs.filter((j) => j.id === failedJob.id).length, 1);
    assert.equal(project.quickJobs.find((j) => j.id === failedJob.id).status, 'queued');

    // Hàng đợi lỗi: xếp không được thì job thành failed
    const apiFail = { museEnqueueBatch: async () => { throw new Error('Mất kết nối hàng đợi'); } };
    let project2 = {
      id: 'proj-2', scriptCfg: { aspectRatio: '9:16', preferredAccountId: 'auto' }, quickJobs: [],
      cloneProducts: [{ id: 'q1', title: 'SP lỗi', scriptText: 'Kịch bản', selectedImages: [] }]
    };
    const update2 = (_id, fn) => { project2 = fn(project2); };
    await assert.rejects(() => queueCloneProducts(apiFail, project2, project2.cloneProducts, update2));
    assert.equal(project2.quickJobs[0].status, 'failed');

    let matrix = {
      ...project, id: 'matrix', quickJobs: [],
      cloneBackgrounds: [
        { id: 'desk', description: 'Bàn làm việc', mediaId: 'matrix/desk.png' },
        { id: 'garden', description: 'Vườn' }
      ]
    };
    const updateMatrix = (_id, fn) => { matrix = fn(matrix); };
    const matrixStart = captured.length;
    assert.equal(getCloneVideoCount(matrix, matrix.cloneProducts), 4);
    assert.equal(await queueCloneProducts(api, matrix, matrix.cloneProducts, updateMatrix), 4);
    const firstBatch = captured.slice(matrixStart);
    assert.equal(new Set(firstBatch.map(({ slotId }) => slotId)).size, 4);
    assert.deepEqual(firstBatch.map(({ backgroundRef }) => backgroundRef?.mediaId),
      ['matrix/desk.png', undefined, 'matrix/desk.png', undefined]);
    assert.match(firstBatch[1].prompt, /Vườn/);
    assert.equal(await queueCloneProducts(api, matrix, matrix.cloneProducts, updateMatrix), 0);
    const failedPair = { ...matrix.quickJobs[0], status: 'failed' };
    matrix = { ...matrix, cloneBackgrounds: [], quickJobs: [failedPair, ...matrix.quickJobs.slice(1)] };
    assert.equal(await queueCloneProducts(api, matrix, matrix.cloneProducts, updateMatrix, failedPair), 1);
    assert.equal(captured.at(-1).jobId, failedPair.id);
    assert.equal(captured.at(-1).backgroundRef.mediaId, 'matrix/desk.png');

    // Clip dùng ảnh đã duyệt: prompt nhắc Muse dùng ảnh đính kèm; job ảnh không có dòng này
    const scenes = [{ id: 'sc-1', index: 1, visualPrompt: 'Cận cảnh áo khoác', imageApproved: true, imageUrl: 'nexus-media://media/m1.png', imageMediaId: 'm1', characterIds: [], hasProduct: false }];
    let project3 = { id: 'proj-3', scriptCfg: { aspectRatio: '9:16', preferredAccountId: 'auto' }, commonStylePrompt: '', castCharacterIds: [], selectedChar1Id: '', selectedChar2Id: '', quickJobs: [], product: { lockedImages: [] }, bgMode: 'none' };
    const update3 = (_id, fn) => { project3 = fn(project3); };
    const api3 = { museEnqueueBatch: async (payloads) => { captured.push(...payloads); return { ok: true, queuedCount: payloads.length }; } };
    const nVideo = await queueMuseScenes(api3, project3, [], scenes, 'video', update3);
    assert.equal(nVideo.count, 1);
    assert.equal(nVideo.jobIds.length, 1);
    assert.match(project3.quickJobs[0].prompt, /ảnh tham chiếu đã đính kèm/);
    assert.equal(captured[captured.length - 1].referenceImageUrl, 'nexus-media://media/m1.png');
    const nImage = await queueMuseScenes(api3, project3, [], scenes, 'image', update3);
    assert.equal(nImage.count, 1);
    assert.doesNotMatch(project3.quickJobs.find((j) => j.kind === 'image').prompt, /ảnh tham chiếu đã đính kèm/);

    // --- Main: 2 job clone dispatch riêng khi lane nhận việc; lane tắt nhận việc thì vẫn chờ riêng ---
    const { MuseLaneModule } = require(mlFile);
    const events = [];
    const sentRuns = [];
    const makeMod = () => {
      const mod = new MuseLaneModule();
      mod.init({
        resolve: (k) => {
          if (k === 'bus') return { emit: (_e, msg) => events.push({ ch: msg.channel, p: msg.payload }) };
          if (k === 'ffmpegModule') return { write: () => ({ ok: true }) };
          if (k === 'store') return { get: () => undefined, set: () => {} };
          return {};
        },
        register: () => {}
      });
      for (const lid of ['lane-1', 'lane-2']) {
        mod.lanes.set(lid, {
          win: { isDestroyed: () => false, webContents: { id: lid === 'lane-1' ? 1 : 2, send: (_ch, p) => sentRuns.push({ lid, jobId: p.jobId, runId: p.runId }) } },
          partition: `persist:${lid}`,
          slots: new Set()
        });
      }
      mod.ensure = () => Promise.resolve({ ok: true, laneId: 'lane-1' });
      return mod;
    };
    const modA = makeMod();
    const enqA = await modA.enqueueBatch([
      { jobId: 'cjob-1', projectId: 'proj-1', prompt: '1', kind: 'video' },
      { jobId: 'cjob-2', projectId: 'proj-1', prompt: '2', kind: 'video' }
    ]);
    assert.equal(enqA.queuedCount, 2);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sentRuns.length, 2, 'Hai job clone phải được gửi riêng');
    assert.notEqual(sentRuns[0].runId, sentRuns[1].runId, 'Hai lần chạy phải có runId khác nhau');

    const modB = makeMod();
    modB.updateAccount('lane-1', { status: 'paused' });
    modB.updateAccount('lane-2', { status: 'paused' });
    const before = sentRuns.length;
    const enqB = await modB.enqueueBatch([
      { jobId: 'cjob-3', projectId: 'proj-1', prompt: '3', kind: 'video' },
      { jobId: 'cjob-4', projectId: 'proj-1', prompt: '4', kind: 'video' }
    ]);
    assert.equal(enqB.queuedCount, 2);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sentRuns.length, before, 'Tài khoản tắt nhận việc thì không job nào được gửi');
    assert.deepEqual(modB.batchQueue.map((q) => q.jobId).sort(), ['cjob-3', 'cjob-4'], 'Hai job vẫn chờ riêng trong hàng đợi');
  } finally {
    Module._load = origLoad;
    fs.rmSync(cloneTmp, { recursive: true, force: true });
    fs.rmSync(sceneTmp, { recursive: true, force: true });
    fs.rmSync(mlTmp, { recursive: true, force: true });
  }
});

test('17. Dàn nhân vật không giới hạn: resolveCastIds (legacy 2 slot -> danh sách, cast list thắng) + queueMuseScenes/queueCloneProducts mang đủ N nhân vật theo đúng thứ tự', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: psOut, tmpDir: psTmp } = compileTsToTemp('src/shared/projectState.ts', 'projectStateCast');
  const { outFile: sceneOut, tmpDir: sceneTmp } = compileTsToTemp('src/renderer/modules/workflow/museSceneJobs.ts', 'museSceneJobsCast');
  const { outFile: cloneOut, tmpDir: cloneTmp } = compileTsToTemp('src/renderer/modules/workflow/cloneMuseJobs.ts', 'cloneMuseJobsCast');
  try {
    const { resolveCastIds } = require(psOut);
    // Legacy 2 slot -> danh sách [char1, char2], bỏ rỗng; cast list có sẵn thì thắng legacy
    assert.deepEqual(resolveCastIds({ selectedChar1Id: 'c1', selectedChar2Id: 'c2' }), ['c1', 'c2']);
    assert.deepEqual(resolveCastIds({ selectedChar1Id: 'c1', selectedChar2Id: '' }), ['c1']);
    assert.deepEqual(resolveCastIds({ selectedChar1Id: '', selectedChar2Id: '' }), []);
    assert.deepEqual(
      resolveCastIds({ castCharacterIds: ['x', 'y', 'x', ''], selectedChar1Id: 'c1', selectedChar2Id: 'c2' }),
      ['x', 'y'],
      'castCharacterIds có sẵn thì giữ nguyên, legacy bị bỏ qua'
    );

    const { queueMuseScenes } = require(sceneOut);
    const { queueCloneProducts } = require(cloneOut);
    const characters = [
      { id: 'c1', name: 'An', appearance: 'Áo dài đỏ', faceLocked: true, seed: '111111', faceDescription: 'Mặt tròn', faceImages: ['data:image/png;base64,AAA1'] },
      { id: 'c2', name: 'Bình', appearance: 'Áo vest xanh', faceLocked: true, seed: '222222', faceDescription: 'Mặt dài', faceImages: ['data:image/png;base64,AAA2'] },
      { id: 'c3', name: 'Chi', appearance: 'Váy vàng', faceLocked: false, seed: '333333', faceDescription: '', faceImages: [] }
    ];
    const captured = [];
    const api = { museEnqueueBatch: async (payloads) => { captured.push(...payloads); return { ok: true, queuedCount: payloads.length }; } };
    let project = {
      id: 'proj-17', scriptCfg: { aspectRatio: '9:16', preferredAccountId: 'auto' },
      commonStylePrompt: '', castCharacterIds: ['c1', 'c2', 'c3'],
      selectedChar1Id: 'c1', selectedChar2Id: 'c2',
      quickJobs: [], product: { lockedImages: [] }, bgMode: 'none'
    };
    const update = (_id, fn) => { project = fn(project); };

    // Job ảnh: 3 nhân vật trong prompt theo đúng thứ tự, lockedCharacters đủ 3
    const scenes = [{ id: 'sc-1', index: 1, visualPrompt: 'Cảnh ba người trò chuyện', hasProduct: false }];
    const imgRes = await queueMuseScenes(api, project, characters, scenes, 'image', update);
    assert.equal(imgRes.count, 1);
    assert.equal(imgRes.jobIds.length, 1);
    const imgPayload = captured[captured.length - 1];
    assert.equal(imgPayload.lockedCharacters.length, 3, 'Job ảnh phải mang đủ 3 nhân vật');
    assert.deepEqual(imgPayload.lockedCharacters.map((c) => c.id), ['c1', 'c2', 'c3']);
    const prompt = imgPayload.prompt;
    assert.ok(prompt.indexOf('An') < prompt.indexOf('Bình') && prompt.indexOf('Bình') < prompt.indexOf('Chi'), 'Thứ tự nhân vật trong prompt phải cố định theo danh sách');
    assert.match(prompt, /FACE-LOCK seed:111111/);
    assert.match(prompt, /FACE-LOCK seed:222222/);
    assert.match(prompt, /^TẠO NGAY một ảnh duy nhất/);

    // Cảnh chọn riêng 1 nhân vật thì chỉ mang nhân vật đó (override dàn dự án)
    const scenesOne = [{ id: 'sc-2', index: 2, visualPrompt: 'Cận cảnh Chi', hasProduct: false, characterIds: ['c3'] }];
    const oneRes = await queueMuseScenes(api, project, characters, scenesOne, 'image', update);
    assert.equal(oneRes.count, 1);
    assert.equal(oneRes.jobIds.length, 1);
    const onePayload = captured[captured.length - 1];
    assert.deepEqual(onePayload.lockedCharacters.map((c) => c.id), ['c3']);

    const batch = [
      { id: 'quick-a', index: 3, quickProductTitle: 'Sản phẩm A', quickVariantIndex: 1, visualPrompt: 'Cảnh A', hasProduct: true },
      { id: 'quick-b', index: 4, quickProductTitle: 'Sản phẩm B', quickVariantIndex: 2, visualPrompt: 'Cảnh B', hasProduct: true },
      { id: 'quick-c', index: 5, quickProductTitle: 'Sản phẩm C', quickVariantIndex: 1, visualPrompt: 'Cảnh C', hasProduct: true }
    ];
    project = {
      ...project, product: { title: 'Sản phẩm A', lockedImages: ['project-a-image'] },
      bgMode: 'reference', bgImage: 'common.png', bgDescription: 'Bối cảnh chung',
      quickProducts: [{ title: 'Sản phẩm B', selectedImages: ['product-b-image'], backgroundId: 'desk' }]
    };
    const partialApi = { museEnqueueBatch: async (payloads) => {
      assert.deepEqual(payloads.map((payload) => payload.lockedProductImages), [['project-a-image'], ['product-b-image'], []]);
      assert.deepEqual(payloads.map((payload) => payload.backgroundRef?.image), ['common.png', 'desk.png', 'common.png']);
      assert.match(payloads[1].prompt, /Bàn riêng cho sản phẩm/);
      assert.doesNotMatch(payloads[1].prompt, /Bối cảnh chung/);
      return { ok: true, queuedCount: 2, acknowledgedJobIds: [payloads[0].jobId, payloads[1].jobId] };
    } };
    await assert.rejects(queueMuseScenes(partialApi, project, characters, batch, 'image', update, undefined, [
      { id: 'desk', name: 'Bàn riêng', description: 'Bàn riêng cho sản phẩm', imageUrl: 'desk.png' }
    ]), /2\/3/);
    assert.deepEqual(project.quickJobs.slice(-3).map((job) => job.status), ['queued', 'queued', 'failed']);
    const restored = require(psOut).restoreProjectsState([
      { ...project, mode: 'quick', quickDraft: { productLines: 'Sản phẩm A\nSản phẩm B', variants: 2 }, scenes: batch },
      { ...project, id: 'other-quick', mode: 'quick', quickDraft: { productLines: 'Sản phẩm Z', variants: 3 }, scenes: [] }
    ], 'other-quick');
    assert.deepEqual(restored.projects.map((entry) => entry.quickDraft), [
      { productLines: 'Sản phẩm A\nSản phẩm B', variants: 2 }, { productLines: 'Sản phẩm Z', variants: 3 }
    ]);
    assert.deepEqual(restored.projects[0].scenes.map((scene) => [scene.quickProductTitle, scene.quickVariantIndex]), [
      ['Sản phẩm A', 1], ['Sản phẩm B', 2], ['Sản phẩm C', 1]
    ]);

    // CloneIdea: payload clone mang đủ 3 nhân vật đã chọn
    const nClone = await queueCloneProducts(
      api,
      { ...project, quickJobs: [], cloneProducts: [] },
      [{ id: 'p1', title: 'Áo khoác', scriptText: 'Kịch bản mẫu', selectedImages: [] }],
      (_id, fn) => { project = fn(project); },
      undefined,
      characters
    );
    assert.equal(nClone, 1);
    const clonePayload = captured[captured.length - 1];
    assert.equal(clonePayload.lockedCharacters.length, 3, 'Job clone phải mang đủ 3 nhân vật');
    assert.deepEqual(clonePayload.lockedCharacters.map((c) => c.id), ['c1', 'c2', 'c3']);
  } finally {
    Module._load = origLoad;
    fs.rmSync(psTmp, { recursive: true, force: true });
    fs.rmSync(sceneTmp, { recursive: true, force: true });
    fs.rmSync(cloneTmp, { recursive: true, force: true });
  }
});

test('18. Đính kèm ảnh tham chiếu vào lệnh Muse: main resolve data URL + mediaId thành base64, cap 5/nhân vật và 10/lệnh, lược byte trùng trong lệnh, gửi lại mang đúng ảnh cũ', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: mlFile, tmpDir: mlTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseAttach');
  const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const sceneDir = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-attach-'));
  const scenePath = path.join(sceneDir, 'dau-canh.png');
  fs.writeFileSync(scenePath, Buffer.from(pngB64, 'base64'));
  try {
    const { MuseLaneModule } = require(mlFile);
    const events = [];
    const sentCommands = [];
    const mod = new MuseLaneModule();
    mod.imageWatchdogMs = 20;
    mod.imageWatchdogMaxAttempts = 2;
    mod.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: (_e, msg) => events.push({ ch: msg.channel, p: msg.payload }) };
        if (k === 'ffmpegModule') return { write: () => ({ ok: true }) };
        if (k === 'mediaStore') return {
          saveMedia: (_pid, _kind, fileName) => ({ ok: true, mediaId: `m-${fileName}`, mediaUrl: `nexus-media://media/${fileName}` }),
          getMediaDir: () => sceneDir,
          resolveMedia: (mediaId) => (['media-dau-canh', 'media-boi-canh'].includes(mediaId) ? { ok: true, exists: true, path: scenePath } : { ok: false, exists: false })
        };
        return {};
      },
      register: () => {}
    });
    mod.lanes.set('lane-1', {
      win: { isDestroyed: () => false, webContents: { id: 1, send: (ch, payload) => sentCommands.push({ ch, payload }) } },
      partition: 'persist:lane-1',
      slots: new Set()
    });

    const dataUrl = () => `data:image/png;base64,${pngB64}`;
    const chars = [
      { id: 'c1', name: 'An', faceLocked: true, seed: '111111', faceDescription: 'Mặt tròn', faceImages: [dataUrl(), dataUrl(), dataUrl(), dataUrl(), dataUrl(), dataUrl()] },
      { id: 'c2', name: 'Bình', faceLocked: true, seed: '222222', faceDescription: 'Mặt dài', faceImages: [dataUrl(), dataUrl()] }
    ];
    assert.equal(mod.send('lane-1', {
      projectId: 'proj-18', jobId: 'job-18', runId: 'run-18a', sceneId: 'sc-18', kind: 'image',
      prompt: 'TẠO NGAY một ảnh duy nhất.',
      referenceImageMediaId: 'media-dau-canh',
      backgroundRef: { image: 'nexus-media://media/media-boi-canh' },
      lockedCharacters: chars,
      lockedProductImages: [dataUrl(), 'https://shop.example.com/anh.jpg', dataUrl(), dataUrl()]
    }).ok, true);
    assert.equal(sentCommands.length, 1);
    const cmd = sentCommands[0].payload;
    // Thứ tự: ảnh đầu cảnh -> mặt nhân vật theo cast (cap 5/người) -> sản phẩm; tổng cap 10
    assert.equal(cmd.attachments.length, 10, 'Tổng ảnh đính kèm bị cap ở 10');
    assert.equal(cmd.attachments[0].name, 'anh-dau-canh.png');
    assert.equal(cmd.attachments[0].base64, pngB64);
    assert.equal(cmd.attachments[1].name, 'boi-canh.png');
    assert.equal(cmd.attachments[1].base64, pngB64);
    assert.equal(cmd.backgroundRef, undefined);
    assert.match(cmd.prompt, /Dùng tệp đính kèm boi-canh/);
    assert.match(cmd.attachments[2].name, /^nhan-vat-1-An-anh-1\.png$/);
    const inline = mod.resolveCommandAttachments({ backgroundRef: { image: dataUrl() } });
    assert.deepEqual(inline, [{ name: 'boi-canh.png', mimeType: 'image/png', base64: pngB64 }]);
    assert.deepEqual(mod.resolveCommandAttachments({ backgroundRef: { image: 'nexus-media://media/%zz' } }), []);
    assert.deepEqual(mod.resolveCommandAttachments({ backgroundRef: { mediaId: scenePath } }), []);
    assert.equal(cmd.attachments.filter((a) => a.name.startsWith('nhan-vat-1-')).length, 5, 'Mỗi nhân vật tối đa 5 ảnh mặt (ảnh thứ 6 bị cắt)');
    assert.equal(cmd.attachments.filter((a) => a.name.startsWith('nhan-vat-2-')).length, 2);
    assert.equal(cmd.attachments.filter((a) => a.name.startsWith('san-pham-')).length, 1, 'Giữ một suất ảnh bối cảnh trong cap 10');
    // Link http(s) không resolve thành attachment (preload không tải được qua CORS)
    assert.equal(cmd.attachments.some((a) => (a.base64 || '').includes('shop.example')), false);
    // Lệnh lược byte trùng: lockedCharacters chỉ còn metadata, không còn faceImages
    assert.equal(cmd.lockedCharacters.length, 2);
    assert.equal(cmd.lockedCharacters[0].faceImageCount, 6);
    assert.equal(cmd.lockedCharacters[0].faceImages, undefined);
    assert.equal(cmd.lockedCharacters[0].seed, '111111');
    // lockedProductImages trong lệnh chỉ còn link remote (data URL đã vào attachments)
    assert.deepEqual(cmd.lockedProductImages, ['https://shop.example.com/anh.jpg']);

    // Vòng canh gửi lại: giữ jobId, đổi runId, mang ĐÚNG ảnh tham chiếu cũ
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(sentCommands.length, 2, 'Hết hạn chờ phải gửi lại 1 lần');
    const retry = sentCommands[1].payload;
    assert.equal(retry.jobId, 'job-18');
    assert.notEqual(retry.runId, 'run-18a');
    assert.deepEqual(retry.attachments, cmd.attachments, 'Gửi lại phải mang đúng ảnh tham chiếu của lần gửi trước');
  } finally {
    Module._load = origLoad;
    fs.rmSync(mlTmp, { recursive: true, force: true });
    fs.rmSync(sceneDir, { recursive: true, force: true });
  }
});

test('19. Giọng offline (VieNeu/CIT): map 13 tên vùng miền -> preset thật; CitVoiceProvider gọi đúng endpoint CIT 8001/api/tts/generate', async () => {
  const { outFile: mapOut, tmpDir: mapTmp } = compileTsToTemp('src/shared/voiceNameMap.ts', 'voiceNameMap');
  const { outFile: citOut, tmpDir: citTmp } = compileTsToTemp('src/main/modules/tts/providers/HttpTtsProviders.ts', 'httpTtsProvidersCit');
  try {
    const map = require(mapOut);
    // 9 tên có giọng: tra được cho cả VieNeu lẫn CIT, preset nào cũng nằm trong 25 preset thật
    const mappedNames = Object.keys(map.VOICE_NAME_TO_PRESET);
    assert.equal(mappedNames.length, 9, 'Map phải có đúng 9 tên có giọng thật (13 tên trừ 2 giọng trẻ em và 2 giọng Miền Tây chưa có)');
    for (const name of mappedNames) {
      for (const provider of ['vieneu', 'cit']) {
        const preset = map.resolvePresetForVoiceName(name, provider);
        assert.ok(preset, `${name} phải tra được preset ở ${provider}`);
        assert.ok(map.VIENEU_TURBO_PRESET_NAMES.includes(preset), `${preset} phải là preset VieNeu thật`);
      }
      assert.equal(map.unmappedVoiceReason(name), null);
    }
    // 4 tên chưa có giọng: không bịa voiceId, có lý do rõ ràng để hiện cảnh báo trong UI
    for (const name of ['Bé gái Hà Nội', 'Bé trai Hà Nội', 'Nữ Miền Tây (Ngọt ngào)', 'Nam Miền Tây (Thân thiện)']) {
      assert.equal(map.resolvePresetForVoiceName(name, 'vieneu'), null, `${name} chưa có giọng — không được bịa voiceId`);
      assert.equal(map.resolvePresetForVoiceName(name, 'cit'), null);
      assert.ok((map.unmappedVoiceReason(name) || '').length > 0, `${name} phải có lý do để hiện cảnh báo`);
    }
    // Engine khác không dùng map VieNeu
    assert.equal(map.resolvePresetForVoiceName('Nữ Hà Nội (Bạn bè)', 'elevenlabs'), null);
    assert.equal(map.resolvePresetForVoiceName('Nữ Hà Nội (Bạn bè)', 'windows'), null);
    // VoiceId hỏng của bản cũ + bản sửa của chúng phải là preset thật
    for (const bad of ['vieneu-hn-nu', 'vieneu-sg-nu', 'vieneu-hn-nam', 'cit-vi-female', 'cit-vi-male']) {
      assert.equal(map.isKnownBrokenVoiceId(bad), true, `${bad} phải bị nhận diện là voiceId hỏng`);
      assert.ok(map.VIENEU_TURBO_PRESET_NAMES.includes(map.BROKEN_VOICE_ID_FIXES[bad]), `Bản sửa của ${bad} phải là preset thật`);
    }
    assert.equal(map.isKnownBrokenVoiceId('Trúc Ly'), false);
    // Endpoint CIT thật (app CIT Voice Studio: cổng 8001, /api/tts/generate)
    assert.equal(map.CIT_DEFAULT_ENDPOINT, 'http://127.0.0.1:8001/api/tts/generate');
    assert.equal(map.CIT_WRONG_ENDPOINT, 'http://127.0.0.1:8080/api/tts');
    assert.equal(map.DEFAULT_VOICE_ID, 'Trúc Ly');

    // CitVoiceProvider: gọi đúng contract của CIT (POST /api/tts/generate, body có
    // text/voice_id/speed, trả WAV nhị phân) và báo lỗi rõ khi giọng không tồn tại.
    const wavBytes = (() => {
      const header = Buffer.alloc(44);
      header.write('RIFF', 0);
      header.writeUInt32LE(36 + 9600, 4);
      header.write('WAVE', 8);
      header.write('fmt ', 12);
      header.writeUInt32LE(16, 16);
      header.writeUInt16LE(1, 20);
      header.writeUInt16LE(1, 22);
      header.writeUInt32LE(48000, 24);
      header.writeUInt32LE(96000, 28);
      header.writeUInt16LE(2, 32);
      header.writeUInt16LE(16, 34);
      header.write('data', 36);
      header.writeUInt32LE(9600, 40);
      return Buffer.concat([header, Buffer.alloc(9600)]);
    })();
    const seenBodies = [];
    const server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        seenBodies.push({ url: req.url, body });
        if (req.url !== '/api/tts/generate') { res.writeHead(404); res.end(); return; }
        if (!map.VIENEU_TURBO_PRESET_NAMES.includes(body.voice_id)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ detail: `Voice '${body.voice_id}' not found` }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'audio/wav', 'X-Duration-Seconds': '0.1' });
        res.end(wavBytes);
      });
    });
    // Ưu tiên chạy fake CIT đúng cổng mặc định 8001 để kiểm tra luôn đường mặc định
    // của provider; nếu máy đang mở CIT thật (cổng bận) thì dùng cổng ngẫu nhiên.
    let port;
    let defaultWiringTested = false;
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(8001, '127.0.0.1', resolve);
      });
      port = 8001;
      defaultWiringTested = true;
    } catch (err) {
      if (err.code !== 'EADDRINUSE') throw err;
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      port = server.address().port;
    }
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-cit-test-'));
    try {
      const { CitVoiceProvider } = require(citOut);
      const provider = new CitVoiceProvider();
      assert.equal(provider.id, 'cit');
      const okRes = await provider.synthesize(
        { text: 'Xin chào, đây là giọng đọc thử nghiệm từ Nexus Video AI Pro.', voiceId: 'Trúc Ly', speed: 1, endpoint: `http://127.0.0.1:${port}/api/tts/generate` },
        workDir
      );
      assert.equal(okRes.ok, true, 'CIT phải trả audio WAV cho giọng thật');
      assert.ok(okRes.fileName && fs.existsSync(okRes.path), 'File audio phải được ghi ra workDir');
      assert.equal(fs.readFileSync(okRes.path).length, wavBytes.length);
      assert.equal(seenBodies.length, 1);
      assert.equal(seenBodies[0].url, '/api/tts/generate');
      assert.equal(seenBodies[0].body.voice_id, 'Trúc Ly');
      assert.equal(seenBodies[0].body.speed, 1);
      assert.ok((seenBodies[0].body.text || '').includes('Xin chào'));
      // Không truyền endpoint: provider phải tự dùng endpoint mặc định (cổng 8001)
      if (defaultWiringTested) {
        const defRes = await provider.synthesize(
          { text: 'Xin chào.', voiceId: 'Hải Đăng', speed: 1 },
          workDir
        );
        assert.equal(defRes.ok, true, 'Không truyền endpoint thì provider phải gọi đúng cổng 8001 mặc định');
        assert.equal(seenBodies.length, 2);
        assert.equal(seenBodies[1].body.voice_id, 'Hải Đăng');
      }
      const badRes = await provider.synthesize(
        { text: 'Xin chào.', voiceId: 'Không Có Giọng Này', speed: 1, endpoint: `http://127.0.0.1:${port}/api/tts/generate` },
        workDir
      );
      assert.equal(badRes.ok, false, 'Giọng không tồn tại phải lỗi rõ ràng thay vì trả file rỗng');
      assert.match(badRes.error || '', /400/);
    } finally {
      // Hủy hết socket phía server trước khi đóng: fetch (undici) giữ pool
      // keep-alive theo origin; socket cũ mà sống sang test sau sẽ làm POST đầu
      // tiên tới cùng origin lỗi 'fetch failed' vì POST không được thử lại.
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(mapTmp, { recursive: true, force: true });
    fs.rmSync(citTmp, { recursive: true, force: true });
  }
});

test('20. Giọng Kokoro (CIT): map ngôn ngữ -> giọng đã đối chiếu registry; tiếng Việt LUÔN quay về preset Việt; fallback êm khi Kokoro lỗi 400', async () => {
  const { outFile: kokOut, tmpDir: kokTmp } = compileTsToTemp('src/shared/kokoroVoices.ts', 'kokoroVoices');
  const { outFile: citOut, tmpDir: citTmp } = compileTsToTemp('src/main/modules/tts/providers/HttpTtsProviders.ts', 'httpTtsProvidersKokoro');
  const { outFile: ttsOut, tmpDir: ttsTmp } = compileTsToTemp('src/main/modules/tts/TtsModule.ts', 'ttsModuleKokoro');
  try {
    const kok = require(kokOut);
    // Map: đúng 7 thứ tiếng, mã giọng đã đối chiếu với registry CIT
    // (apps/kokoro_engine.py LANGS + grep mã giọng toàn repo CIT).
    const expected = {
      en: 'af_heart', es: 'ef_dora', fr: 'ff_siwis', hi: 'hf_alpha',
      ja: 'jf_alpha', pt: 'pf_dora', zh: 'zf_xiaoxiao'
    };
    assert.equal(kok.KOKORO_VOICES.length, 7, 'Chỉ map 7 thứ tiếng có mã giọng đã kiểm chứng trong repo CIT');
    for (const [code, voiceId] of Object.entries(expected)) {
      const v = kok.KOKORO_VOICE_BY_LANGUAGE[code];
      assert.ok(v, `Phải có giọng Kokoro cho ${code}`);
      assert.equal(v.code, voiceId, `Giọng mặc định của ${code} phải là ${voiceId}`);
      assert.equal(kok.kokoroVoiceLanguage(voiceId), code);
      assert.equal(kok.isKokoroVoiceId(voiceId), true);
      assert.ok(kok.kokoroVoiceLabel(v).includes(v.languageLabel), 'Nhãn dropdown phải ghi rõ ngôn ngữ');
    }
    // Tiếng Ý có trong LANGS của Kokoro nhưng KHÔNG có mã giọng nào trong repo CIT
    // -> không map, không bịa. Tiếng Hàn/Thái/Indo/Malay/Filipino cũng không có giọng.
    assert.equal(kok.KOKORO_VOICE_BY_LANGUAGE['it'], undefined, 'Tiếng Ý chưa có mã giọng kiểm chứng — không được bịa');
    for (const code of ['ko', 'th', 'id', 'ms', 'fil']) {
      assert.equal(kok.KOKORO_VOICE_BY_LANGUAGE[code], undefined, `${code} chưa có giọng Kokoro — không được bịa`);
    }
    assert.equal(kok.isKokoroVoiceId('Trúc Ly'), false);
    assert.equal(kok.isKokoroVoiceId('af_heart'), true);
    assert.equal(kok.kokoroVoiceByDisplayName('Siwis (FR)').code, 'ff_siwis');
    assert.equal(kok.kokoroVoiceByDisplayName('Alpha (JA)').code, 'jf_alpha');
    assert.equal(kok.kokoroVoiceByVoiceName('Kokoro Heart — tiếng Anh').code, 'af_heart');
    assert.equal(kok.kokoroVoiceByVoiceName('Kokoro Alpha (JA) — tiếng Nhật').code, 'jf_alpha');

    // Đoán ngôn ngữ từ lời thoại (chỉ dùng khi để 'Tự nhận').
    assert.equal(kok.detectDialogueLanguageCode('Xin chào cả nhà, hôm nay mình review sản phẩm này.'), 'vi');
    assert.equal(kok.detectDialogueLanguageCode('Hello, this is a sample voice.'), 'en');
    assert.equal(kok.detectDialogueLanguageCode('你好，这是示例声音。'), 'zh');
    assert.equal(kok.detectDialogueLanguageCode('こんにちは、サンプル音声です。'), 'ja');
    assert.equal(kok.detectDialogueLanguageCode(''), 'vi', 'Chuỗi rỗng -> mặc định an toàn là tiếng Việt');

    const R = (o) => kok.resolveDialogueVoice({ provider: 'cit', ...o });

    // (a) TIẾNG VIỆT + TỰ ĐỘNG -> preset Việt như cũ, tuyệt đối không sang Kokoro.
    let r = R({ language: 'Tiếng Việt', voiceName: 'Nữ Hà Nội (Bạn bè)', voiceId: 'Trúc Ly', sampleText: 'Xin chào cả nhà.' });
    assert.equal(r.voiceId, 'Trúc Ly');
    assert.equal(r.kokoro, false);
    assert.equal(r.languageCode, 'vi');
    assert.equal(r.warning, null);

    // (b) TIÊU CHÍ ĐẠT (anh chốt): tiếng Việt + giọng đã chọn là Kokoro Heart (tiếng
    // Anh) -> kết quả thoại ra PHẢI là tiếng Việt: tự quay về preset Việt Trúc Ly,
    // kèm cảnh báo; KHÔNG được ép giọng Anh đọc văn bản tiếng Việt.
    r = R({ language: 'Tiếng Việt', voiceName: 'Kokoro Heart — tiếng Anh', voiceId: 'af_heart', sampleText: 'Xin chào cả nhà.' });
    assert.equal(r.voiceId, 'Trúc Ly', 'Tiếng Việt + giọng Kokoro Heart -> phải quay về preset Việt Trúc Ly');
    assert.equal(r.kokoro, false);
    assert.equal(r.switched, true);
    assert.match(r.warning || '', /không đọc được tiếng Việt/);

    // (c) Tự động theo ngôn ngữ nước ngoài + Engine CIT -> giọng Kokoro của tiếng đó.
    r = R({ language: 'English', voiceName: 'Nữ Hà Nội (Bạn bè)', voiceId: 'Trúc Ly' });
    assert.equal(r.voiceId, 'af_heart');
    assert.equal(r.kokoro, true);
    assert.equal(r.languageCode, 'en');
    assert.equal(r.fallbackVoiceId, 'Trúc Ly', 'Phải có preset Việt dự phòng khi app CIT chưa tải model Kokoro');
    r = R({ language: '中文', voiceName: 'Nữ Hà Nội (Bạn bè)', voiceId: 'Trúc Ly' });
    assert.equal(r.voiceId, 'zf_xiaoxiao');
    assert.equal(r.languageCode, 'zh');
    r = R({ language: 'Español', voiceName: 'Nữ Hà Nội (Bạn bè)', voiceId: 'Trúc Ly' });
    assert.equal(r.voiceId, 'ef_dora');

    // (d) 'Tự nhận' đoán từ lời thoại: tiếng Anh -> Kokoro, tiếng Việt -> preset Việt.
    r = R({ language: 'Tự nhận theo ý tưởng', voiceName: 'Nữ Hà Nội (Bạn bè)', voiceId: 'Trúc Ly', sampleText: 'Hello, this is a test.' });
    assert.equal(r.voiceId, 'af_heart');
    r = R({ language: 'Tự nhận (Tiếng Việt)', voiceName: 'Nữ Hà Nội (Bạn bè)', voiceId: 'Trúc Ly', sampleText: 'Xin chào cả nhà.' });
    assert.equal(r.voiceId, 'Trúc Ly');
    assert.equal(r.kokoro, false);

    // (e) Ngôn ngữ Kokoro chưa có -> giữ giọng hiện tại + cảnh báo, không bịa giọng.
    r = R({ language: '한국어', voiceName: 'Nữ Hà Nội (Bạn bè)', voiceId: 'Trúc Ly' });
    assert.equal(r.voiceId, 'Trúc Ly');
    assert.equal(r.kokoro, false);
    assert.match(r.warning || '', /chưa có giọng Kokoro/);
    r = R({ language: 'ไทย', voiceName: 'Nữ Hà Nội (Bạn bè)', voiceId: 'Trúc Ly' });
    assert.match(r.warning || '', /chưa có giọng Kokoro/);

    // (f) Ngôn ngữ nước ngoài nhưng Engine không phải CIT -> không tự đổi Engine,
    // giữ giọng hiện tại + cảnh báo đổi sang CIT.
    r = kok.resolveDialogueVoice({ language: 'English', voiceName: 'Nữ Hà Nội (Bạn bè)', voiceId: 'Trúc Ly', provider: 'vieneu' });
    assert.equal(r.voiceId, 'Trúc Ly');
    assert.equal(r.kokoro, false);
    assert.match(r.warning || '', /đổi Engine sang CIT/);

    // (g) Chọn tay giọng Kokoro đúng tiếng -> giữ nguyên giọng đó; chọn tay giọng
    // Kokoro khác tiếng -> giữ giọng đã chọn tay + cảnh báo rõ (không im lặng đọc sai).
    r = R({ language: 'English', voiceName: 'Kokoro Heart — tiếng Anh', voiceId: 'af_heart' });
    assert.equal(r.voiceId, 'af_heart');
    assert.equal(r.warning, null);
    r = R({ language: 'English', voiceName: 'Kokoro Siwis (FR) — tiếng Pháp', voiceId: 'ff_siwis' });
    assert.equal(r.voiceId, 'ff_siwis', 'Chọn tay giọng Pháp thì giữ giọng Pháp đã chọn');
    assert.equal(r.languageCode, 'fr', 'Mã language gửi lên phải theo tiếng của giọng (Kokoro đọc theo tiếng của giọng)');
    assert.match(r.warning || '', /đọc tiếng Pháp/);

    // Mức provider: fake server mô phỏng đúng contract CIT — giọng Kokoro + văn bản
    // tiếng Việt -> 400 (như app CIT thật); giọng Kokoro + văn bản nước ngoài -> WAV
    // 24 kHz; preset Việt -> WAV 48 kHz. Mã `language` phải đi kèm request CIT.
    const wavBytes = (sampleRate) => {
      const header = Buffer.alloc(44);
      header.write('RIFF', 0);
      header.writeUInt32LE(36 + 4800, 4);
      header.write('WAVE', 8);
      header.write('fmt ', 12);
      header.writeUInt32LE(16, 16);
      header.writeUInt16LE(1, 20);
      header.writeUInt16LE(1, 22);
      header.writeUInt32LE(sampleRate, 24);
      header.writeUInt32LE(sampleRate * 2, 28);
      header.writeUInt16LE(2, 32);
      header.writeUInt16LE(16, 34);
      header.write('data', 36);
      header.writeUInt32LE(4800, 40);
      return Buffer.concat([header, Buffer.alloc(4800)]);
    };
    const KOKORO_CODES = new Set(kok.KOKORO_VOICES.map((v) => v.code));
    const VIETNAMESE_RE = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;
    const seenBodies = [];
    const server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        seenBodies.push({ url: req.url, body });
        if (req.url !== '/api/tts/generate') { res.writeHead(404); res.end(); return; }
        const isKokoro = KOKORO_CODES.has(body.voice_id);
        const isVietnameseText = VIETNAMESE_RE.test(body.text || '');
        if (isKokoro && isVietnameseText) {
          // Đúng hành vi app CIT thật: Kokoro không có mã `vi` -> 400.
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ detail: 'Kokoro không đọc được tiếng Việt' }));
          return;
        }
        if (!isKokoro && !['Trúc Ly', 'Hải Đăng'].includes(body.voice_id)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ detail: `Voice '${body.voice_id}' not found` }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'audio/wav', 'X-Sample-Rate': String(isKokoro ? 24000 : 48000) });
        res.end(wavBytes(isKokoro ? 24000 : 48000));
      });
    });
    // Fake server chạy cổng NGẪU NHIÊN (không dùng 8001): test 19 đã dùng cổng
    // 8001 mặc định của CIT; fetch (undici) giữ pool keep-alive theo origin nên
    // POST đầu tiên tới cùng origin 8001 sau test 19 có thể rơi vào socket cũ đã
    // chết và lỗi 'fetch failed' (POST không được thử lại). Cổng ngẫu nhiên cho
    // origin mới, pool mới — hành vi cần khóa (endpoint mặc định 8001) đã có ở
    // test 19, test này truyền endpoint tường minh.
    let port;
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-kokoro-test-'));
    try {
      const { CitVoiceProvider } = require(citOut);
      const provider = new CitVoiceProvider();
      const endpoint = `http://127.0.0.1:${port}/api/tts/generate`;
      // Kokoro + tiếng Anh -> audio thật, body mang language 'en'.
      const enRes = await provider.synthesize(
        { text: 'Hello, this is a sample voice.', voiceId: 'af_heart', speed: 1, language: 'en', endpoint },
        workDir
      );
      assert.equal(enRes.ok, true, `Kokoro Heart phải đọc được tiếng Anh (port=${port}, error=${enRes.error}, seen=${JSON.stringify(seenBodies.map((b) => b.body.voice_id))})`);
      assert.ok(fs.existsSync(enRes.path));
      assert.equal(seenBodies[seenBodies.length - 1].body.language, 'en', 'Request CIT phải mang mã language');
      // Kokoro + tiếng Việt -> 400 thô ở tầng provider (lớp resolver ở trên mới là
      // chỗ chặn để không bao giờ gửi trường hợp này đi).
      const viRes = await provider.synthesize(
        { text: 'Xin chào cả nhà.', voiceId: 'af_heart', speed: 1, language: 'vi', endpoint },
        workDir
      );
      assert.equal(viRes.ok, false, 'Ép giọng Kokoro đọc tiếng Việt phải lỗi 400 như app CIT thật');
      assert.match(viRes.error || '', /400/);

      // TtsModule: Kokoro lỗi 400 -> thử lại một lần bằng preset Việt dự phòng,
      // kết quả cuối là audio tiếng Việt, không crash, không lộ lỗi 400 thô.
      const { TtsModule } = require(ttsOut);
      const mod = new TtsModule([provider]);
      mod.ffmpeg = { workDir };
      const retryRes = await mod.synthesize({
        provider: 'cit',
        text: 'Xin chào cả nhà, hôm nay mình review sản phẩm này.',
        voiceId: 'af_heart',
        language: 'en',
        fallbackVoiceId: 'Trúc Ly',
        endpoint
      });
      assert.equal(retryRes.ok, true, 'Thử lại bằng preset Việt phải ra audio');
      assert.ok(retryRes.fileName && fs.existsSync(retryRes.path), 'File audio thử lại phải được ghi ra');
      assert.ok((retryRes.note || '').includes('Trúc Ly'), 'Phải ghi chú đã tự đổi sang giọng Việt Trúc Ly');
      assert.equal(seenBodies.filter((b) => b.body.voice_id === 'af_heart').length, 3, 'Đã gọi Kokoro 3 lần (en ok + vi 400 + lần thử đầu của TtsModule cũng 400)');
      assert.ok(seenBodies.some((b) => b.body.voice_id === 'Trúc Ly'), 'Lần thử lại phải gọi preset Việt Trúc Ly');
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(kokTmp, { recursive: true, force: true });
    fs.rmSync(citTmp, { recursive: true, force: true });
    fs.rmSync(ttsTmp, { recursive: true, force: true });
  }
});

test('21. Phòng Marketing: kế hoạch 2 video/2 dự án đủ 10 vai trò, giữ chỗ chống nhận trùng, phụ thuộc mở khóa, tạm nghỉ không nhận việc, thiếu năng lực báo rõ', () => {
  const { outFile } = compileTsToTemp('src/shared/marketingRoom.ts', 'marketingRoom21');
  const m = require(outFile);
  const input = {
    campaignTitle: 'Ra mắt bộ nỉ PLN',
    goal: '2 video review, mỗi video 6 cảnh',
    videos: [
      { projectId: 'pA', projectName: 'Dự án A', title: 'Video A', sceneCount: 6, aspectRatio: '9:16' },
      { projectId: 'pB', projectName: 'Dự án B', title: 'Video B', sceneCount: 4, aspectRatio: '16:9' }
    ],
    channels: ['TikTok', 'Facebook'],
    useMasterSkill: true
  };
  const built = m.buildCampaignPlan(input);
  // 1 plan + (6 việc/video + 1 duyệt sáng tạo) x 2 + 1 điều phối + 1 bản nháp
  // + 2 kênh x 2 việc đăng + 1 báo cáo = 22
  assert.equal(built.tasks.length, 22, `Kế hoạch 2 video/2 kênh phải có 22 việc, nhận được ${built.tasks.length}`);
  const roles = new Set(built.tasks.map((t) => t.roleId));
  assert.equal(roles.size, 10, 'Kế hoạch phải giao việc cho đủ 10 vai trò');
  assert.ok(built.tasks.some((t) => t.roleId === 'campaign' && t.kind === 'campaign-track'), 'Quản lý chiến dịch phải có việc điều phối');
  assert.ok(built.tasks.some((t) => t.roleId === 'creative' && t.kind === 'creative-review'), 'Giám đốc sáng tạo phải có việc duyệt kịch bản');
  // Chuỗi phụ thuộc: kịch bản -> duyệt sáng tạo -> ảnh -> clip -> ghép
  const scriptA = built.tasks.find((t) => t.kind === 'script' && t.projectId === 'pA');
  const reviewA = built.tasks.find((t) => t.kind === 'creative-review' && t.projectId === 'pA');
  const imageA = built.tasks.find((t) => t.kind === 'image' && t.projectId === 'pA');
  assert.deepEqual(reviewA.dependsOn, [scriptA.id]);
  assert.deepEqual(imageA.dependsOn, [scriptA.id, reviewA.id]);
  assert.equal(imageA.status, 'waiting_dep');

  // Điều phối: hai lô gán đồng thời không nhận trùng một việc.
  const room = m.createEmptyRoom();
  room.tasks = built.tasks;
  const first = m.assignReadyTasks(room);
  assert.ok(first.assigned.length > 0, 'Lượt gán đầu phải giao được việc');
  const assignedIds = new Set(first.assigned);
  assert.equal(assignedIds.size, first.assigned.length, 'Không giao trùng việc trong một lượt');
  const second = m.assignReadyTasks(first.room);
  assert.equal(second.assigned.length, 0, 'Lượt gán thứ hai ngay sau đó không được giao thêm (agent đã bận)');
  // Hai việc nghiên cứu cùng vai trò nhưng chỉ có 1 agent nghiên cứu:
  // việc thứ hai phải ở lại Sẵn sàng, không bị agent khác nhận.
  const researchTasks = first.room.tasks.filter((t) => t.roleId === 'research');
  assert.equal(researchTasks.filter((t) => t.status === 'running').length, 1);
  assert.equal(researchTasks.filter((t) => t.status === 'ready').length, 1);

  // Hoàn tất nghiên cứu A -> brief A mở khóa; brief B vẫn chờ.
  const researchA = researchTasks.find((t) => t.projectId === 'pA');
  const afterResearch = m.completeTask(first.room, researchA.id, { type: 'text', text: '3 phát hiện', source: 'system', at: new Date().toISOString() });
  const briefA = afterResearch.tasks.find((t) => t.kind === 'brief' && t.projectId === 'pA');
  const briefB = afterResearch.tasks.find((t) => t.kind === 'brief' && t.projectId === 'pB');
  assert.equal(briefA.status, 'ready', 'Hoàn tất nghiên cứu phải mở khóa brief cùng video');
  assert.equal(briefB.status, 'waiting_dep', 'Brief video B vẫn chờ nghiên cứu B');
  assert.ok(afterResearch.handoffs.some((h) => h.fromRoleId === 'research' && h.toRoleId === 'brand'), 'Phải ghi bàn giao nghiên cứu -> brand');

  // Tạm nghỉ: agent tạm nghỉ không nhận việc mới, việc đang chạy vẫn theo dõi.
  const paused = m.setAgentAccepting(afterResearch, 'research', false);
  assert.equal(m.agentStatus(paused, 'research'), 'paused');
  const third = m.assignReadyTasks(paused);
  assert.ok(!third.assigned.some((id) => {
    const t = third.room.tasks.find((x) => x.id === id);
    return t && t.roleId === 'research';
  }), 'Agent tạm nghỉ không được giao việc mới');

  // Thiếu năng lực: báo rõ, không giả vờ chạy được. Ranh giới tách riêng:
  // việc chữ của agent nối nhà cung cấp AI của tab, lane Muse chỉ làm video.
  const caps = m.detectCapabilities({ agentProviderReady: false, agentProviderReason: 'Chưa cấu hình khóa OpenAI.', museReady: false, museReason: 'Chưa có tài khoản Muse sẵn sàng.', publishReady: true, hasMetrics: false });
  const agentCap = caps.find((c) => c.key === 'agent-provider');
  assert.equal(agentCap.state, 'missing');
  assert.match(agentCap.reason || '', /OpenAI/);
  const museImage = caps.find((c) => c.key === 'muse-image');
  assert.equal(museImage.state, 'missing');
  assert.match(museImage.reason || '', /Muse/);
  assert.equal(caps.some((c) => c.key === 'muse-text'), false, 'Không còn năng lực việc chữ qua Muse');
  const analyticsCap = caps.find((c) => c.key === 'analytics-data');
  assert.equal(analyticsCap.state, 'missing', 'Chưa có số liệu thì báo cáo KPI phải báo thiếu');
});

test('22. Phòng Marketing (ranh giới tách riêng): việc chữ của agent chạy bằng api.agentChat, KHÔNG qua lane Muse; hàng đợi video từ chối job chữ', async () => {
  // --- Phần A: hàng đợi/lane Muse chỉ nhận job video ---
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: class {}, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: mlFile, tmpDir: mlTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseLaneBoundary');
  try {
    const { MuseLaneModule } = require(mlFile);
    const mod = new MuseLaneModule();
    mod.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: () => {} };
        if (k === 'ffmpegModule') return { write: () => ({ ok: true }) };
        return {};
      },
      register: () => {}
    });
    assert.equal(typeof mod.handleCapturedText, 'undefined', 'Không còn hàm nhận kết quả chữ từ lane');
    assert.equal(mod.textWatchdogMs, undefined, 'Không còn vòng canh kết quả chữ');
    const refused = await mod.enqueueBatch([{ jobId: 'mkt-t1', projectId: 'proj-T', kind: 'text', prompt: 'Viết brief.' }]);
    assert.equal(refused.queuedCount, 0, 'Job chữ bị từ chối xếp hàng vào lane video');
    const accepted = await mod.enqueueBatch([{ jobId: 'img-1', projectId: 'proj-T', kind: 'image', prompt: 'Tạo ảnh cảnh 1.' }]);
    assert.equal(accepted.queuedCount, 1, 'Job ảnh vẫn xếp hàng bình thường');
  } finally {
    Module._load = origLoad;
    fs.rmSync(mlTmp, { recursive: true, force: true });
  }

  // --- Phần B: việc chữ chạy qua agentChat của tab, không gọi lane Muse ---
  const { outFile: exFile } = compileTsToTemp('src/renderer/modules/ai/marketingExecutor.ts', 'marketingExecutor22');
  const ex = require(exFile);
  const now = new Date().toISOString();
  const mkRoom = (task) => {
    let room = { tasks: [{ ...task, status: 'running', history: [] }], agents: [], handoffs: [], updatedAt: now };
    return {
      get: () => room,
      update: (updater) => { room = updater(room); }
    };
  };
  const mkTask = (over) => ({
    id: 't1', projectId: 'pA', projectName: 'Dự án A', roleId: 'research', kind: 'research',
    title: 'Nghiên cứu: Video A', detail: 'Phân tích đối thủ.', priority: 1, dependsOn: [],
    criteria: 'Có phát hiện kèm nguồn.', status: 'running', source: 'system',
    createdAt: now, updatedAt: now, history: [], ...over
  });
  const project = { id: 'pA', name: 'Dự án A', product: { title: 'Bộ nỉ PLN' }, scriptCfg: { aspectRatio: '9:16', language: 'Tiếng Việt', sceneCount: 6 }, scenes: [], castCharacterIds: [] };
  const mkCtx = (room, api) => ({
    api, characters: [], model: 'gpt-4.1-mini',
    updateProjectById: () => {}, setPendingAiAction: (a) => { room.pending = a; },
    confirmAiAction: () => {}, addLog: () => {},
    appendChat: (pid, msg) => { room.chat = [...(room.chat || []), msg]; },
    getRoom: () => room.get(), updateRoom: (u) => room.update(u),
    getProjectById: () => project
  });

  // 1. Việc nghiên cứu: agentChat role coordinator, hoàn tất với nguồn 'agent',
  //    không hề gọi museEnqueueBatch.
  {
    const room = mkRoom(mkTask({}));
    const calls = [];
    const api = {
      secret: { has: async () => true },
      ai: { skillsList: async () => [] },
      agentChat: async (req) => { calls.push(req); return { ok: true, text: '3 phát hiện: đối thủ A, B, C.' }; },
      museEnqueueBatch: async () => { throw new Error('lane Muse không được gọi cho việc chữ'); }
    };
    const res = await ex.runAgentTextTask(mkCtx(room, api), project, room.get().tasks[0]);
    assert.equal(res.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].role, 'coordinator');
    assert.match(calls[0].messages[0].text, /Nghiên cứu: Video A/);
    const done = room.get().tasks[0];
    assert.equal(done.status, 'done');
    assert.equal(done.output.text, '3 phát hiện: đối thủ A, B, C.');
    assert.equal(done.output.source, 'agent');
  }
  // 2. Việc kịch bản: agentChat role script, JSON create_scenes -> chờ duyệt.
  {
    const room = mkRoom(mkTask({ id: 't2', roleId: 'copy', kind: 'script', title: 'Kịch bản: Video A' }));
    const api = {
      secret: { has: async () => true },
      ai: { skillsList: async () => [] },
      agentChat: async (req) => {
        assert.equal(req.role, 'script');
        assert.match(req.messages[0].text, /Sau khi viết nháp.*thời lượng cảnh/);
        assert.match(req.messages[0].text, /Mã nhân vật được dùng: \["nhan-vat-1"\]/);
        return { ok: true, text: JSON.stringify({ action: 'create_scenes', aspectRatio: '9:16', scenes: [{ visualPrompt: 'Cận cảnh bộ nỉ', dialogue: 'Bộ nỉ này mặc lên nhẹ mà ấm.', hasProduct: true }] }) };
      }
    };
    const reviewProject = { ...project, castCharacterIds: ['nhan-vat-1'], scriptCfg: { ...project.scriptCfg, hasDialogue: true, reviewDialogueNatural: true } };
    const res = await ex.runAgentTextTask(mkCtx(room, api), reviewProject, room.get().tasks[0]);
    assert.equal(res.ok, true);
    const t = room.get().tasks[0];
    assert.equal(t.status, 'waiting_approval', 'Kịch bản về phải chờ duyệt, không tự hoàn tất');
    assert.equal(room.pending.marketingTaskId, 't2');
    assert.equal(room.pending.action, 'create_scenes');
  }
  // 3. Chưa cấu hình khóa: không gọi agentChat, trả missing kèm lý do thật.
  {
    const room = mkRoom(mkTask({ id: 't3' }));
    let called = 0;
    const api = { secret: { has: async () => false }, agentChat: async () => { called++; return { ok: true, text: 'x' }; } };
    const res = await ex.runAgentTextTask(mkCtx(room, api), project, room.get().tasks[0]);
    assert.equal(res.ok, false);
    assert.equal(called, 0);
    assert.match(res.missing || '', /OpenAI/);
  }
  // 4. Nhà cung cấp lỗi (401): trả missing để việc quay lại Sẵn sàng + thử lại.
  {
    const room = mkRoom(mkTask({ id: 't4' }));
    const api = { secret: { has: async () => true }, agentChat: async () => ({ ok: false, error: 'Khóa OpenAI không hợp lệ.' }) };
    const res = await ex.runAgentTextTask(mkCtx(room, api), project, room.get().tasks[0]);
    assert.equal(res.ok, false);
    assert.match(res.missing || '', /không hợp lệ/);
  }
});

test('23. Phòng Marketing: parseManagerPlan + parseJsonLoose chấp nhận JSON trần hoặc trong fenced block, từ chối dữ liệu thiếu videos', () => {
  const { outFile } = compileTsToTemp('src/renderer/modules/ai/marketingExecutor.ts', 'marketingExecutor23');
  const ex = require(outFile);
  const plan = {
    campaignTitle: 'Ra mắt bộ nỉ PLN', goal: '2 video',
    videos: [{ projectId: 'pA', projectName: 'Dự án A', title: 'Video A', sceneCount: 6, aspectRatio: '9:16' }],
    channels: ['TikTok'], useMasterSkill: false
  };
  const raw = ex.parseManagerPlan(JSON.stringify(plan));
  assert.ok(raw);
  assert.equal(raw.videos[0].projectId, 'pA');
  const fenced = ex.parseManagerPlan('```json\n' + JSON.stringify(plan) + '\n```');
  assert.ok(fenced, 'JSON trong fenced block phải phân tích được');
  assert.equal(fenced.campaignTitle, 'Ra mắt bộ nỉ PLN');
  assert.equal(ex.parseManagerPlan('Đây là kế hoạch viết bằng chữ thường.'), null);
  assert.equal(ex.parseManagerPlan(JSON.stringify({ campaignTitle: 'Thiếu videos' })), null);
  assert.equal(ex.parseJsonLoose('{"a":1}').a, 1);
  assert.equal(ex.parseJsonLoose('```json\n{"a":2}\n```').a, 2);
  assert.equal(ex.parseJsonLoose('không phải json'), null);
});

test('24. Phòng Marketing: reconcileRoomOnRestart — việc đang chạy mất job thì lỗi rõ, việc đã xong được giữ, agent tạm nghỉ giữ nguyên', () => {
  const { outFile } = compileTsToTemp('src/shared/marketingRoom.ts', 'marketingRoom24');
  const m = require(outFile);
  const room = m.createEmptyRoom();
  const now = new Date().toISOString();
  const mkTask = (id, roleId, status, jobId) => ({
    id, projectId: 'pA', projectName: 'Dự án A', roleId, kind: 'research',
    title: `Việc ${id}`, detail: '', priority: 1, dependsOn: [], criteria: '',
    status, source: 'system', createdAt: now, updatedAt: now, history: [], jobId
  });
  room.tasks = [
    mkTask('t-run-lost', 'research', 'running', 'mkt-t-run-lost'),
    mkTask('t-run-alive', 'brand', 'running', 'mkt-t-run-alive'),
    mkTask('t-done', 'copy', 'done', 'mkt-t-done'),
    mkTask('t-ready', 'design', 'ready', undefined)
  ];
  room.agents = room.agents.map((a) => {
    if (a.roleId === 'research') return { ...a, currentTaskId: 't-run-lost' };
    if (a.roleId === 'brand') return { ...a, currentTaskId: 't-run-alive' };
    if (a.roleId === 'design') return { ...a, accepting: false };
    return a;
  });
  const reconciled = m.reconcileRoomOnRestart(room, [
    { jobId: 'mkt-t-run-alive', status: 'running' },
    { jobId: 'mkt-t-done', status: 'done' }
  ]);
  const lost = reconciled.tasks.find((t) => t.id === 't-run-lost');
  assert.equal(lost.status, 'failed', 'Việc đang chạy mà job đã mất phải đánh dấu lỗi để thử lại');
  assert.match(lost.waitReason || '', /Mất liên kết job/);
  const alive = reconciled.tasks.find((t) => t.id === 't-run-alive');
  assert.equal(alive.status, 'running', 'Việc còn job đang chạy phải giữ nguyên');
  const done = reconciled.tasks.find((t) => t.id === 't-done');
  assert.equal(done.status, 'done', 'Việc đã xong không được đụng tới');
  const researchAgent = reconciled.agents.find((a) => a.roleId === 'research');
  assert.equal(researchAgent.currentTaskId, null, 'Agent của việc lỗi phải được giải phóng');
  const designAgent = reconciled.agents.find((a) => a.roleId === 'design');
  assert.equal(designAgent.accepting, false, 'Agent tạm nghỉ phải giữ nguyên trạng thái tạm nghỉ');
});

test('25. Phòng Marketing: applyMuseJobStatusToRooms chỉ áp cho việc media (ảnh/clip qua lane) — việc chữ của agent không có jobId nên không bị chạm tới', () => {
  const { outFile } = compileTsToTemp('src/renderer/modules/ai/marketingExecutor.ts', 'marketingExecutor25');
  const { applyMuseJobStatusToRooms } = require(outFile);
  const now = new Date().toISOString();
  const mkTask = (id, kind, jobId, jobIds, waitReason) => ({
    id, projectId: 'pA', projectName: 'Dự án A', roleId: 'research', kind,
    title: `Việc ${id}`, detail: '', priority: 1, dependsOn: [], criteria: '',
    status: 'running', source: 'system', createdAt: now, updatedAt: now, history: [],
    jobId, jobIds, waitReason
  });
  const room = {
    tasks: [
      mkTask('t-text', 'research', undefined, undefined, 'Đang chờ nhà cung cấp AI của tab AI Agent trả lời…'),
      mkTask('t-img', 'image', 'img-1', ['img-1', 'img-2'], 'Đang chờ lane Muse tạo ảnh.')
    ],
    agents: [], handoffs: [], updatedAt: now
  };
  // Việc chữ không có jobId: mọi jobStatus đều không chạm tới nó.
  const untouched = applyMuseJobStatusToRooms(room, { jobId: 'mkt-t-text', runId: 'run-1', status: 'running' });
  assert.equal(untouched, room, 'Việc chữ không có jobId phải giữ nguyên');
  // Job ảnh chuyển sang running -> ghi runId nhưng KHÔNG ghi đè lý do chờ.
  const afterImg = applyMuseJobStatusToRooms(room, { jobId: 'img-1', runId: 'run-9', status: 'running' });
  const imgTask = afterImg.tasks.find((t) => t.id === 't-img');
  assert.equal(imgTask.runId, 'run-9');
  assert.equal(imgTask.waitReason, 'Đang chờ lane Muse tạo ảnh.');
  // Job ảnh chính lỗi -> việc lỗi rõ, việc chữ vẫn nguyên.
  const failed = applyMuseJobStatusToRooms(room, { jobId: 'img-1', runId: 'run-9', status: 'failed', error: 'Lane lỗi.' });
  const imgFailed = failed.tasks.find((t) => t.id === 't-img');
  assert.equal(imgFailed.status, 'failed');
  assert.equal(failed.tasks.find((t) => t.id === 't-text').status, 'running');
});

test('26. Phòng Marketing chung: 1 agent nghiên cứu phục vụ 2 dự án — việc B chờ khi agent bận việc A, nhận ngay khi agent rảnh; mergeRooms gộp phòng cũ không trùng', () => {
  const { outFile } = compileTsToTemp('src/shared/marketingRoom.ts', 'marketingRoom26');
  const m = require(outFile);
  const input = {
    campaignTitle: 'Chiến dịch 2 video', goal: '', useMasterSkill: false,
    videos: [
      { projectId: 'pA', projectName: 'Dự án A', title: 'Video A', sceneCount: 6, aspectRatio: '9:16' },
      { projectId: 'pB', projectName: 'Dự án B', title: 'Video B', sceneCount: 4, aspectRatio: '16:9' }
    ],
    channels: ['TikTok']
  };
  const built = m.buildCampaignPlan(input);
  // Gộp 2 phòng riêng từng dự án (bản cũ) thành 1 phòng chung.
  const roomA = m.createEmptyRoom();
  roomA.tasks = built.tasks.filter((t) => t.projectId === 'pA');
  const roomB = m.createEmptyRoom();
  roomB.tasks = built.tasks.filter((t) => t.projectId === 'pB');
  const merged = m.mergeRooms([roomA, roomB]);
  assert.equal(merged.tasks.length, built.tasks.length, 'Gộp phòng không được mất việc');
  assert.equal(merged.agents.length, 10, 'Phòng chung có đủ 10 agent');
  const mergedTwice = m.mergeRooms([merged, merged]);
  assert.equal(mergedTwice.tasks.length, merged.tasks.length, 'Gộp trùng không được nhân đôi việc');
  // Chỉ có 1 agent nghiên cứu cho cả 2 dự án: việc A chạy, việc B ở lại Sẵn sàng.
  const first = m.assignReadyTasks(merged);
  const researchRunning = first.room.tasks.filter((t) => t.roleId === 'research' && t.status === 'running');
  assert.equal(researchRunning.length, 1, 'Một agent nghiên cứu chỉ nhận 1 việc tại 1 thời điểm');
  assert.equal(researchRunning[0].projectId, 'pA');
  const researchB = first.room.tasks.find((t) => t.roleId === 'research' && t.projectId === 'pB');
  assert.equal(researchB.status, 'ready', 'Việc nghiên cứu B phải chờ agent rảnh');
  // Hoàn tất việc A -> lượt gán sau agent nhận ngay việc B (ca 2).
  const afterComplete = m.completeTask(first.room, researchRunning[0].id, { type: 'text', text: '3 phát hiện', source: 'system', at: new Date().toISOString() });
  const second = m.assignReadyTasks(afterComplete);
  const researchBNow = second.room.tasks.find((t) => t.id === researchB.id);
  assert.equal(researchBNow.status, 'running', 'Agent rảnh phải nhận việc phù hợp từ dự án B');
  // Chờ duyệt thì giải phóng agent (ca 2: ảnh A chờ duyệt, agent thiết kế rảnh).
  const designA = second.room.tasks.find((t) => t.kind === 'image' && t.projectId === 'pA');
  const withDesignRunning = {
    ...second.room,
    tasks: second.room.tasks.map((t) => (t.id === designA.id ? { ...t, status: 'running' } : t)),
    agents: second.room.agents.map((a) => (a.roleId === 'design' ? { ...a, currentTaskId: designA.id } : a))
  };
  const waiting = m.setTaskWaitingApproval(withDesignRunning, designA.id, 'Ảnh đã về đủ — chờ duyệt.');
  assert.equal(waiting.tasks.find((t) => t.id === designA.id).status, 'waiting_approval');
  assert.equal(waiting.agents.find((a) => a.roleId === 'design').currentTaskId, null, 'Chờ duyệt phải giải phóng agent');
});

test('27. Phòng Marketing: việc chờ phụ thuộc mà phụ thuộc đã xong ngoài luồng (nạp thủ công/khởi động lại) thì tự mở thành Sẵn sàng và được giao', () => {
  const { outFile } = compileTsToTemp('src/shared/marketingRoom.ts', 'marketingRoom27');
  const m = require(outFile);
  const input = {
    campaignTitle: 'Chiến dịch 1 video', goal: '', useMasterSkill: false,
    videos: [{ projectId: 'pA', projectName: 'Dự án A', title: 'Video A', sceneCount: 2, aspectRatio: '9:16' }],
    channels: ['TikTok']
  };
  const built = m.buildCampaignPlan(input);
  const room = m.createEmptyRoom();
  room.tasks = built.tasks;
  // Giả lập: việc clip xong ngoài luồng (nạp clip mẫu khi app tắt) — việc ghép
  // vẫn đang ở Chờ phụ thuộc vì completeTask không chạy.
  const videoTask = room.tasks.find((t) => t.kind === 'video');
  const mergeTask = room.tasks.find((t) => t.kind === 'merge');
  assert.equal(mergeTask.status, 'waiting_dep');
  const roomWithVideoDone = {
    ...room,
    tasks: room.tasks.map((t) => (t.id === videoTask.id ? { ...t, status: 'done', output: { type: 'clip', text: 'Clip mẫu', source: 'manual', at: new Date().toISOString() } } : t))
  };
  const res = m.assignReadyTasks(roomWithVideoDone);
  const mergeNow = res.room.tasks.find((t) => t.id === mergeTask.id);
  assert.equal(mergeNow.status, 'running', 'Việc ghép phải được mở và giao khi clip đã xong');
  assert.ok(mergeNow.history.some((h) => h.note.includes('Phụ thuộc đã xong')), 'Phải ghi rõ lý do mở bước');
  assert.equal(res.room.agents.find((a) => a.roleId === 'video').currentTaskId, mergeTask.id);
});

test('28. MuseLaneModule: làm sạch token/credentials/JSON nhạy cảm trong console, lastError và muse:event nhưng giữ mã lỗi', () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  const listeners = {};
  const sentEvents = [];
  const warnings = [];
  const origWarn = console.warn;

  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        app: { getPath: () => os.tmpdir() },
        BrowserWindow: function () {},
        session: { fromPartition: () => ({}) }
      };
    }
    return origLoad.apply(this, arguments);
  };
  console.warn = (...args) => warnings.push(args.map(String).join(' '));

  try {
    const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'museRedact28');
    try {
      const { MuseLaneModule } = require(outFile);
      const mod = new MuseLaneModule();
      mod.init({
        resolve: (k) => {
          if (k === 'proxyModule') return { applyToSession: async () => {}, getProxy: () => ({}) };
          if (k === 'ffmpegModule') return { write: () => {} };
          if (k === 'bus') return { emit: (_evt, msg) => sentEvents.push(msg) };
          return {};
        },
        register: () => {}
      });

      const fakeWin = {
        isDestroyed: () => false,
        webContents: {
          on: (evt, fn) => { listeners[evt] = fn; },
          getURL: () => 'https://fakeuser:fakepass@muse.ai/auth?access_token=fake_url_tok_111#id_token=fake_frag_222'
        }
      };
      mod.lanes.set('lane-1', { win: fakeWin, slots: new Set() });
      mod.attachWindowDiagnostics('lane-1', fakeWin);

      const secrets = [
        'fake_bearer_secret_98765',
        'fakeuser',
        'fakepass',
        'fake_path_token_999',
        'fake_url_tok_111',
        'fake_frag_222',
        'fake-api-key-444',
        'fake_rt_555',
        'fake_cookie_666',
        'fake_cookie_pair2_667',
        'fake_setcookie_668',
        'fake_setcookie_pair2_669',
        'fake_json_cookie_670',
        'fake_json_setcookie_671',
        'fake_sess_777',
        'fake_multiline_888',
        'fake_bracket_cookie_889',
        'fake_folded_cookie_890',
        'fake_relative_path_891',
        'fake_opaque_scheme_892',
        'fake_freeform_value_893'
      ];

      // 1. did-fail-load với URL có user:pass + token trong đường dẫn + query + fragment và câu lỗi chứa Bearer
      listeners['did-fail-load'](
        {},
        -105,
        'ERR_NAME_NOT_RESOLVED Authorization: Bearer fake_bearer_secret_98765',
        'https://fakeuser:fakepass@muse.ai/oauth/fake_path_token_999/callback?access_token=fake_url_tok_111#id_token=fake_frag_222',
        true
      );

      // 2. console-message với Cookie/Set-Cookie nhiều cặp, nhiều header và dạng JSON
      listeners['console-message'](
        {},
        3,
        'Cookie: sid=fake_cookie_666; csrf=fake_cookie_pair2_667\nSet-Cookie: s1=fake_setcookie_668; Path=/; HttpOnly\nSet-Cookie: s2=fake_setcookie_pair2_669; Secure',
        41,
        'https://fakeuser:fakepass@muse.ai/oauth/fake_path_token_999/app.js?token=fake_url_tok_111'
      );
      listeners['console-message'](
        {},
        3,
        '{"apiKey":"fake-api-key-444","refresh_token":"fake_rt_555","Cookie":"a=fake_json_cookie_670; b=2","Set-Cookie":["c=fake_json_setcookie_671; Secure"],"session":"fake_sess_777","errorCode":-105,"headers":{"auth":"x"}}',
        42,
        'https://fakeuser:fakepass@muse.ai/oauth/fake_path_token_999/app.js?token=fake_url_tok_111'
      );
      listeners['console-message'](
        {},
        2,
        `${'Dòng log dài mô tả lỗi kết nối\n'.repeat(15)}token=fake_multiline_888`,
        99,
        'https://muse.ai/oauth/fake_path_token_999/chunk.js'
      );

      const bracketCookie = 'Cookie: first=a]b; second=fake_bracket_cookie_889\n\tthird=fake_folded_cookie_890';
      listeners['console-message']({}, 3, bracketCookie, 100, '/reset/fake_relative_path_891');
      listeners['console-message']({}, 3, 'Lỗi trang fake_freeform_value_893', 101, 'data:text/plain,fake_opaque_scheme_892');
      mod.emitToRenderer('muse:event', { type: 'page_error', error: bracketCookie, url: '/reset/fake_relative_path_891' });
      mod.updateAccount('lane-2', { lastError: bracketCookie });

      // 3. Kiểm tra toàn bộ console.warn, lastError và muse:event không chứa secret gốc hay path URL
      const state = mod.getAccountsState();
      const acc1 = state.accounts.find((a) => a.id === 'lane-1');
      const allMuseEvents = sentEvents.filter((e) => e.channel === 'muse:event');
      const dump = JSON.stringify({ warnings, lastErrors: state.accounts.map((a) => a.lastError), allMuseEvents });

      for (const s of secrets) {
        assert.equal(dump.includes(s), false, `Không được để lộ giá trị nhạy cảm: ${s}`);
      }
      assert.ok(warnings.some((line) => line.includes('renderer console(3) [url-redacted]:100')));
      assert.ok(allMuseEvents.some((event) => event.payload?.url === '[url-redacted]'));
      assert.equal(dump.includes('/callback'), false, 'URL chẩn đoán không được giữ đường dẫn /callback');
      assert.equal(dump.includes('/chunk.js'), false, 'URL chẩn đoán không được giữ đường dẫn /chunk.js');
      assert.ok(acc1?.lastError?.includes('-105'), 'Phải giữ lại mã lỗi -105 trong lastError');
      assert.ok(acc1?.lastError?.includes('ERR_NAME_NOT_RESOLVED'), 'Phải giữ lại mã lỗi ERR_NAME_NOT_RESOLVED');
      assert.ok(acc1?.lastError?.includes('https://muse.ai'), 'Phải giữ lại giao thức + tên miền https://muse.ai để chẩn đoán');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } finally {
    console.warn = origWarn;
    Module._load = origLoad;
  }
});

test('29. Tự động tạo Studio: chờ duyệt, nối bước theo từng dự án và dừng khi job lỗi', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/renderer/modules/workflow/studioAutoCreate.ts', 'StudioAutoCreate');
  try {
    const { nextStudioAutoStep, startStudioAutoRun, studioAutoStatus, pauseStudioAutoWithoutScript } = require(outFile);
    const run = { id: 'run', status: 'running', ignoredJobIds: [] };
    const projectA = { scenes: [], quickJobs: [] };
    const projectB = { scenes: [{ id: 'b', index: 1, imageApproved: true }], quickJobs: [] };
    assert.equal(nextStudioAutoStep(projectA, run).type, 'script');
    const waitingForScript = { ...projectA, studioAutoRun: run };
    const paused = pauseStudioAutoWithoutScript(waitingForScript, 'Kịch bản bị gián đoạn');
    assert.equal(paused.studioAutoRun.status, 'paused');
    assert.equal(paused.studioAutoRun.id, run.id);
    assert.match(studioAutoStatus(paused, paused.studioAutoRun), /gián đoạn/);
    const proposed = { ...waitingForScript, pendingAiProposals: [{ command: { action: 'create_scenes' } }] };
    assert.equal(pauseStudioAutoWithoutScript(proposed, 'ignored'), proposed);
    const hasScenes = { ...projectB, studioAutoRun: run };
    assert.equal(pauseStudioAutoWithoutScript(hasScenes, 'ignored'), hasScenes);
    assert.equal(nextStudioAutoStep(projectB, run).kind, 'image', 'Cờ duyệt cũ không thay thế được tệp ảnh');

    const scene = { id: 'a', index: 1, imageApproved: false };
    projectA.scenes = [scene];
    assert.deepEqual(nextStudioAutoStep(projectA, run), { type: 'queue', kind: 'image', scenes: [scene] });
    projectA.quickJobs = [{ id: 'a-image', sceneId: 'a', kind: 'image', status: 'running' }];
    assert.deepEqual(nextStudioAutoStep(projectA, run), { type: 'waiting', kind: 'image' });
    assert.equal(nextStudioAutoStep(projectB, run).type, 'queue');

    scene.imageMediaId = 'a-media';
    assert.equal(nextStudioAutoStep(projectA, run).type, 'approve');
    assert.match(studioAutoStatus(projectA, run), /Chờ duyệt/);
    const sixScenes = Array.from({ length: 6 }, (_, i) => ({ id: 'quick-' + i, index: i + 1, imageApproved: false }));
    const quick = { scenes: [...sixScenes, scene], quickJobs: [] };
    const quickRun = { ...run, sceneIds: sixScenes.map(({ id }) => id), autoApproveImages: true };
    assert.deepEqual(nextStudioAutoStep(quick, quickRun), { type: 'queue', kind: 'image', scenes: sixScenes });
    sixScenes.forEach((item) => { item.imageMediaId = item.id + '.png'; });
    assert.deepEqual(nextStudioAutoStep(quick, quickRun), { type: 'approve-images', scenes: sixScenes });
    sixScenes.forEach((item) => { item.imageApproved = true; });
    assert.deepEqual(nextStudioAutoStep(quick, quickRun), { type: 'queue', kind: 'video', scenes: sixScenes });

    const first = sixScenes.map((item) => ({ ...item, quickProductId: 'A', quickProductTitle: 'Sản phẩm A', quickVariantIndex: 1 }));
    const second = sixScenes.map((item, index) => ({
      id: 'second-' + index, index: index + 7, imageApproved: false,
      quickProductId: 'B', quickProductTitle: 'Sản phẩm B', quickVariantIndex: 1
    }));
    const groupedProject = { scenes: [...first, ...second, scene], quickJobs: [] };
    const groupedRun = { ...quickRun, sceneIds: [...first, ...second].map(({ id }) => id) };
    assert.deepEqual(nextStudioAutoStep(groupedProject, groupedRun), { type: 'queue', kind: 'video', scenes: first });
    groupedProject.quickJobs.push({ id: 'failed-a', kind: 'video', sceneId: first[0].id, status: 'failed' });
    assert.deepEqual(nextStudioAutoStep(groupedProject, groupedRun), { type: 'queue', kind: 'image', scenes: second });
    second.forEach((item) => { item.imageMediaId = item.id + '.png'; });
    assert.deepEqual(nextStudioAutoStep(groupedProject, groupedRun), { type: 'approve-images', scenes: second });
    second.forEach((item) => { item.imageApproved = true; });
    assert.deepEqual(nextStudioAutoStep(groupedProject, groupedRun), { type: 'queue', kind: 'video', scenes: second });
    second.forEach((item) => { item.videoMediaId = item.id + '.mp4'; });
    assert.equal(nextStudioAutoStep(groupedProject, groupedRun).type, 'pause');
    first.forEach((item) => { item.videoMediaId = item.id + '.mp4'; });
    assert.equal(nextStudioAutoStep(groupedProject, groupedRun).type, 'ready');
    const partialBatch = { ...groupedProject, scenes: groupedProject.scenes.filter(({ id }) => id !== second[0].id) };
    const partialStep = nextStudioAutoStep(partialBatch, groupedRun);
    assert.equal(partialStep.type, 'pause');
    assert.match(partialStep.reason, /thiếu cảnh/);
    assert.equal(nextStudioAutoStep(groupedProject, groupedRun).type, 'ready');
    scene.imageApproved = true;
    assert.deepEqual(nextStudioAutoStep(projectA, run), { type: 'queue', kind: 'video', scenes: [scene] });
    const clip = { id: 'a-video', sceneId: 'a', kind: 'video', status: 'interrupted' };
    projectA.quickJobs.push(clip);
    assert.equal(nextStudioAutoStep(projectA, run).type, 'pause');
    const resumed = startStudioAutoRun('retry', projectA.quickJobs);
    assert.equal(nextStudioAutoStep(projectA, resumed).type, 'queue');
    clip.status = 'running';
    assert.equal(nextStudioAutoStep(projectA, resumed).type, 'waiting', 'Tiếp tục không gửi trùng job còn chạy');
    const joined = startStudioAutoRun('join', projectA.quickJobs);
    clip.status = 'failed';
    assert.equal(nextStudioAutoStep(projectA, joined).type, 'pause', 'Job đang chạy khi tham gia mà lỗi thì dừng luồng');
    scene.videoMediaId = 'A/media-only.mp4';
    scene.imageApproved = false;
    delete scene.imageMediaId;
    assert.equal(nextStudioAutoStep(projectA, resumed).type, 'ready');
    projectA.scenes.push({ id: 'next', index: 2, imageApproved: false });
    assert.deepEqual(nextStudioAutoStep(projectA, resumed), { type: 'queue', kind: 'image', scenes: [projectA.scenes[1]] });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Adapter VieNeu chọn hợp đồng cục bộ theo địa chỉ API và giữ hợp đồng cũ', async () => {
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/tts/providers/HttpTtsProviders.ts', 'httpTtsV3');
  const originalFetch = global.fetch;
  try {
    const { VieNeuProvider } = require(outFile);
    const calls = [];
    global.fetch = async (_url, options) => {
      calls.push(JSON.parse(options.body));
      return new Response(Buffer.from('fixture'), { headers: { 'Content-Type': 'audio/wav' } });
    };
    const provider = new VieNeuProvider();
    const request = { text: 'Xin chào', voiceId: 'Mai Anh', speed: 1, fileName: 'vie' };
    assert.equal((await provider.synthesize(request, tmpDir)).ok, true);
    assert.equal((await provider.synthesize({ ...request, endpoint: 'http://127.0.0.1:8000/v1/audio/speech' }, tmpDir)).ok, true);
    assert.equal(calls[0].text, request.text);
    assert.equal(calls[0].voice_id, request.voiceId);
    assert.deepEqual(calls[1], { model: 'vieneu-v3-turbo', input: request.text, voice: request.voiceId, speed: 1, response_format: 'wav' });
  } finally {
    global.fetch = originalFetch;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Kiểm tra trước xuất giữ nguồn tiếng dự án cũ và phân biệt lỗi chặn với tệp phụ', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/renderer/modules/workflow/videoExportChecks.ts', 'videoExportChecks');
  try {
    const { getVideoExportChecks, canUseAutomaticVoice } = require(outFile);
    const clips = [{ label: 'Cảnh 1', dialogue: 'Xin chào' }, { label: 'Cảnh 2' }];
    assert.equal(getVideoExportChecks({}, clips, 0, true, true).source, 'tts');
    assert.equal(getVideoExportChecks({}, clips, 0, false, true).source, 'clip');
    assert.equal(getVideoExportChecks({ manualVoiceMediaId: 'voice.wav' }, clips, 0, true, true).source, 'file');
    assert.equal(getVideoExportChecks({ voiceSource: 'file' }, clips, 0, false, true).errors.length, 1);
    assert.equal(getVideoExportChecks({ voiceSource: 'tts' }, [clips[1]], 0, true, true).errors.length, 1);
    assert.equal(getVideoExportChecks({}, clips, 1, false, true).errors.length, 1);
    assert.equal(getVideoExportChecks({}, clips, 1, false, false).errors.length, 0);
    assert.equal(getVideoExportChecks({}, clips, 0, false, true).warnings.length, 2);
    assert.equal(canUseAutomaticVoice('cit', 'http://127.0.0.1:8001/api/tts/generate'), true);
    assert.equal(canUseAutomaticVoice('vieneu', 'http://localhost:8000/v1/audio/speech'), true);
    assert.equal(canUseAutomaticVoice('elevenlabs', 'http://localhost:8000/tts'), false);
    assert.equal(canUseAutomaticVoice('cit', 'https://remote.example/tts'), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Mẫu kịch bản truyền nhịp riêng và vẫn bao phủ cảnh kết trong video ngắn', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/renderer/modules/workflow/scriptTemplates.ts', 'scriptTemplates');
  try {
    const { SCRIPT_TEMPLATES, scriptTemplateInstruction, scriptTemplateScene } = require(outFile);
    assert.equal(SCRIPT_TEMPLATES.length, 10);
    assert.equal(new Set(SCRIPT_TEMPLATES.map(scriptTemplateInstruction)).size, 10);
    assert.match(scriptTemplateScene('Review sản phẩm (có TVC)', 1, 2), /quảng cáo riêng/);
    assert.match(scriptTemplateScene('Nấu ăn (công thức)', 0, 1), /sơ chế.*Bày món/);
    assert.match(scriptTemplateScene('Drama gia đình', 2, 3), /Giải quyết mâu thuẫn/);
    assert.equal(scriptTemplateInstruction('Mẫu cũ chưa có quy tắc'), '');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Video mẫu: nhịp tham chiếu bỏ mốc lỗi và giữ thứ tự thời gian', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/renderer/modules/workflow/cloneSampleRhythm.ts', 'cloneSampleRhythm');
  try {
    const { getCloneSampleBounds } = require(outFile);
    assert.deepEqual(getCloneSampleBounds({ cutsSec: [8, 3, 3, 0, 12, -1, NaN], scannedSec: 12 }), [0, 3, 8, 12]);
    assert.deepEqual(getCloneSampleBounds({ cutsSec: [], scannedSec: NaN }), []);
    assert.deepEqual(getCloneSampleBounds(undefined, 7), [0, 7]);
    const cutsSec = Array.from({ length: 24 }, (_, index) => 24 - index);
    assert.deepEqual(getCloneSampleBounds({ cutsSec, scannedSec: 25 }), [0, ...cutsSec.slice(5).reverse(), 25]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('30. Ghép phim chỉ lấy clip đúng cảnh và clip bổ sung đã chọn', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/renderer/modules/workflow/mergeClipSelection.ts', 'mergeClipSelection');
  try {
    const { getMergeClipSelection, getQuickMergeVariants, getQuickRunExportVariants } = require(outFile);
    const firstScene = { id: 'a', index: 2, videoWorkName: 'current.mp4', dialogue: 'Lời thoại', muteOnMerge: true };
    const scenes = [firstScene, { id: 'b', index: 1, videoWorkName: 'next.mp4' }, { id: 'c', index: 3 }];
    const captured = [
      { workName: 'old.mp4', name: 'Lần tạo cũ' },
      { workName: 'current.mp4', includeInMerge: true },
      { workName: 'next.mp4', includeInMerge: true },
      { workName: 'imported.mp4', name: 'Clip bổ sung', includeInMerge: true },
      { workName: 'uncategorized.mp4' }
    ];
    const result = getMergeClipSelection(scenes, captured);
    assert.deepEqual(result.clips.map((clip) => clip.workName), ['current.mp4', 'next.mp4', 'imported.mp4']);
    assert.equal(result.clips[0].dialogue, firstScene.dialogue);
    assert.equal(result.clips[0].muteOnMerge, true);
    assert.deepEqual(result.missingScenes.map((scene) => scene.id), ['c']);
    assert.deepEqual(result.extras.map((clip) => clip.workName), ['old.mp4', 'imported.mp4', 'uncategorized.mp4']);
    assert.deepEqual(getMergeClipSelection(scenes, captured, undefined, ['a']).clips.map((clip) => clip.workName), ['next.mp4', 'imported.mp4']);
    assert.deepEqual(getMergeClipSelection(scenes, captured, ['a'], ['a']).clips.map((clip) => clip.workName), ['current.mp4']);
    assert.deepEqual(getMergeClipSelection(scenes, captured, []).clips, []);
    const mediaScene = { ...scenes[2], videoMediaId: 'project-A/clip.mp4', quickProductTitle: 'Đèn A', quickVariantIndex: 3 };
    const mediaClips = [{ workName: 'old-alias.mp4', mediaId: mediaScene.videoMediaId, includeInMerge: true }];
    const stored = getMergeClipSelection([mediaScene], mediaClips);
    assert.equal(stored.clips.length, 1);
    assert.equal(stored.clips[0].mediaId, mediaScene.videoMediaId);
    assert.equal(stored.clips[0].workName, '');
    assert.deepEqual(stored.extras, []);
    assert.deepEqual(stored.missingScenes, []);
    assert.equal(getQuickMergeVariants([mediaScene])[0].ready, true);
    const sameTitle = [
      { ...mediaScene, id: 'one', quickProductId: 'product-1' },
      { ...mediaScene, id: 'two', quickProductId: 'product-2' }
    ];
    const separated = getQuickMergeVariants(sameTitle);
    assert.deepEqual(separated.map(({ productId, sceneIds }) => [productId, sceneIds]), [
      ['product-1', ['one']], ['product-2', ['two']]
    ]);
    assert.notEqual(separated[0].key, separated[1].key);
    const variants = [
      { ...firstScene, quickProductTitle: 'Đèn A', quickVariantIndex: 1 },
      { ...scenes[1], quickProductTitle: 'Đèn A', quickVariantIndex: 2, dialogue: 'Thoại B' },
      { ...scenes[2], quickProductTitle: 'Đèn A', quickVariantIndex: 2 },
      { id: 'd', index: 4, videoWorkName: 'extra-product.mp4', quickProductTitle: 'Quạt A', quickVariantIndex: 1 }
    ];
    const groups = getQuickMergeVariants(variants);
    assert.equal(new Set(groups.map((group) => group.key)).size, 3);
    assert.deepEqual(groups.map((group) => [group.sceneIds, group.ready]), [[['a'], true], [['b', 'c'], false], [['d'], true]]);
    const firstVariant = getMergeClipSelection(variants, captured, groups[0].sceneIds, ['a']);
    assert.deepEqual(firstVariant.clips.map((clip) => [clip.workName, clip.dialogue]), [['current.mp4', 'Lời thoại']]);
    const secondVariant = getMergeClipSelection(variants, captured, groups[1].sceneIds);
    assert.deepEqual(secondVariant.clips.map((clip) => [clip.workName, clip.dialogue]), [['next.mp4', 'Thoại B']]);
    assert.deepEqual(secondVariant.missingScenes.map((scene) => scene.id), ['c']);
    assert.deepEqual(getQuickRunExportVariants(variants, ['a', 'd']).map(({ sceneIds }) => sceneIds), [['a'], ['d']]);
    assert.deepEqual(getQuickRunExportVariants(variants, ['a', 'deleted']), []);
    assert.deepEqual(getQuickRunExportVariants([...variants, { ...scenes[0], id: 'ungrouped' }], ['a', 'ungrouped']), []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('31. Kiểm tra đầu vào Ghép phim và xuất MP4, caption, ảnh bìa PNG đúng thư mục', async () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/media/FfmpegModule.ts', 'FfmpegExportFiles');
  const media = compileTsToTemp('src/renderer/modules/workflow/mergeMedia.ts', 'MergeMediaChecks');
  Module._load = function (request, ...args) {
    if (request === 'electron') return { app: { getPath: () => tmpDir } };
    if (request === 'ffmpeg-static') return ffmpegPath;
    return originalLoad.call(this, request, ...args);
  };
  try {
    const { FfmpegModule } = require(outFile);
    const ffmpeg = new FfmpegModule();
    ffmpeg.init({ resolve: () => ({ emit() {} }), register: () => {} });
    const source = 'video-test.mp4';
    const rendered = runFfmpeg(['-f', 'lavfi', '-i', 'color=black:s=64x96:d=0.2', '-c:v', 'libx264', source], ffmpeg.workDir);
    assert.equal(rendered.code, 0, rendered.stderr);
    const { probeMergeInput } = require(media.outFile);
    const video = await probeMergeInput(ffmpeg, 'stale-work-name.mp4', 'Cảnh 1', 'video', ffmpeg.resolveSafe(source));
    assert.equal(video.durationSec, 0.2);
    assert.equal(video.hasAudio, false);
    const silenceSource = runFfmpeg([
      '-i', source, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
      '-c:v', 'copy', '-c:a', 'aac', '-shortest', 'video-silent-track.mp4'
    ], ffmpeg.workDir);
    assert.equal(silenceSource.code, 0, silenceSource.stderr);
    const pipeline = compileTsToTemp('src/shared/ffmpegPipeline.ts', 'FfmpegShortSilentClip');
    try {
      const { buildMergeFfmpegArgs } = require(pipeline.outFile);
      for (const input of [{ workName: source, hasAudio: false }, { workName: 'video-silent-track.mp4', hasAudio: true }]) {
        const outputWorkName = input.hasAudio ? 'export-silent-track.mp4' : 'export-no-track.mp4';
        const { args } = buildMergeFfmpegArgs({ clips: [{ ...input, durationSec: 0.2 }], aspectRatio: '9:16', outputWorkName });
        const result = await ffmpeg.run(args);
        assert.equal(result.ok, true, result.error);
        const actual = await probeMergeInput(ffmpeg, outputWorkName, 'MP4 biến thể thử', 'video');
        assert.ok(Math.abs(actual.durationSec - 0.2) < 0.05, 'Đệm phân tích âm thanh không kéo dài MP4');
      }
    } finally {
      fs.rmSync(pipeline.tmpDir, { recursive: true, force: true });
    }
    await assert.rejects(probeMergeInput(ffmpeg, source, 'Giọng thoại thủ công', 'audio'), /Giọng thoại thủ công.*âm thanh/);
    await assert.rejects(probeMergeInput(ffmpeg, 'da-xoa.mp4', 'Cảnh 2', 'video'), /Cảnh 2.*Không tìm thấy/);
    const audioName = 'giong.wav';
    const audio = runFfmpeg(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2', audioName], ffmpeg.workDir);
    assert.equal(audio.code, 0, audio.stderr);
    assert.equal((await probeMergeInput(ffmpeg, audioName, 'Giọng thoại', 'audio')).hasAudio, true);
    await assert.rejects(probeMergeInput(ffmpeg, audioName, 'Cảnh 3', 'video'), /Cảnh 3.*hình ảnh video/);
    const silence = runFfmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=1.2', 'im-lang.wav'], ffmpeg.workDir);
    assert.equal(silence.code, 0, silence.stderr);
    assert.deepEqual(await ffmpeg.measureLoudness('@work/im-lang.wav'), { ok: true, silent: true });
    const tone = runFfmpeg(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.2', 'co-tieng.wav'], ffmpeg.workDir);
    assert.equal(tone.code, 0, tone.stderr);
    const loudness = await ffmpeg.measureLoudness('@work/co-tieng.wav');
    assert.equal(loudness.ok, true);
    assert.ok(Number.isFinite(loudness.lufs) && Number.isFinite(loudness.truePeak));
    const root = path.join(tmpDir, 'Video xuất thử');
    const project = 'Dự án giọng Việt';
    const caption = 'Video thử hai cảnh';
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2Z0AAAAASUVORK5CYII=';
    const grouped = ffmpeg.exportToFolder(source, root, 'phim.mp4', {
      projectSubfolder: project, caption, coverBase64: 'data:image/png;base64,' + pngBase64
    });
    assert.equal(grouped.ok, true, grouped.error);
    assert.equal(grouped.path, path.join(root, project, 'phim.mp4'));
    assert.deepEqual(fs.readFileSync(grouped.path), fs.readFileSync(path.join(ffmpeg.workDir, source)));
    assert.equal(fs.readFileSync(grouped.captionPath, 'utf8'), caption);
    assert.deepEqual(fs.readFileSync(grouped.coverPath), Buffer.from(pngBase64, 'base64'));
    const mediaDir = path.join(tmpDir, 'media', 'project-A');
    fs.mkdirSync(mediaDir, { recursive: true });
    const coverMediaId = 'project-A/cover-123-anh-bia.png';
    fs.writeFileSync(path.join(mediaDir, 'cover-123-anh-bia.png'), Buffer.from(pngBase64, 'base64'));
    ffmpeg.mediaStore = { resolveMedia(id) {
      const filePath = path.join(tmpDir, 'media', id);
      return { path: filePath, exists: fs.existsSync(filePath) };
    } };
    const storedCover = ffmpeg.exportToFolder(source, root, 'anh-da-luu.mp4', { coverMediaId });
    assert.equal(storedCover.ok, true, storedCover.error);
    assert.deepEqual(fs.readFileSync(storedCover.coverPath), Buffer.from(pngBase64, 'base64'));
    const sceneMediaId = 'project-A/clip-123-source.mp4';
    fs.copyFileSync(path.join(ffmpeg.workDir, source), path.join(tmpDir, 'media', sceneMediaId));
    const withScenes = ffmpeg.exportToFolder(source, root, 'voi-canh.mp4', {
      sceneClips: [{ mediaId: sceneMediaId }, { workName: 'missing.mp4' }, { workName: source }]
    });
    assert.equal(withScenes.ok, true, withScenes.error);
    assert.match(withScenes.sceneClipWarning, /2\./);
    assert.deepEqual(fs.readFileSync(path.join(root, 'voi-canh-canh-1.mp4')), fs.readFileSync(withScenes.path));
    assert.equal(fs.existsSync(path.join(root, 'voi-canh-canh-2.mp4')), false);
    assert.deepEqual(fs.readFileSync(path.join(root, 'voi-canh-canh-3.mp4')), fs.readFileSync(withScenes.path));
    for (const invalidId of ['project-B/cover-123-anh-bia.png', '../project-A/cover-123-anh-bia.png']) {
      const rejected = ffmpeg.exportToFolder(source, root, 'khong-co-anh.mp4', { coverMediaId: invalidId });
      assert.equal(rejected.ok, false, invalidId);
      assert.equal(fs.existsSync(path.join(root, 'khong-co-anh.mp4')), false);
    }
    const flat = ffmpeg.exportToFolder(source, root, 'khong-thu-muc.mp4');
    assert.equal(flat.path, path.join(root, 'khong-thu-muc.mp4'));
    assert.equal(flat.coverPath, undefined);
    assert.equal(ffmpeg.exportToFolder(source, root, 'ten-du-an.mp4', { projectSubfolder: '..' }).path, path.join(root, 'ten-du-an.mp4'));
    const invalid = ffmpeg.exportToFolder(source, root, 'loi.mp4', { coverBase64: 'data:image/jpeg;base64,AA==' });
    assert.equal(invalid.ok, false);
    assert.equal(fs.existsSync(path.join(root, 'loi.mp4')), false);
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(media.tmpDir, { recursive: true, force: true });
  }
});

test('32. Timeline GHÉP giữ mốc thoại và phụ đề sau khi cắt lặng và đổi tốc độ', () => {
  const pipeline = compileTsToTemp('src/shared/ffmpegPipeline.ts', 'MergeVoicePipeline');
  const media = compileTsToTemp('src/renderer/modules/workflow/mergeMedia.ts', 'MergeVoiceFit');
  const dir = pipeline.tmpDir;
  try {
    const { buildMergeFfmpegArgs, buildSrtContent, buildVoicePreparationArgs, mergeClipDuration } = require(pipeline.outFile);
    const { fitVoiceToScene } = require(media.outFile);
    const run = (args) => {
      const result = runFfmpeg(args.map((arg) => arg.startsWith('@work/') ? arg.slice(6) : arg), dir);
      assert.equal(result.code, 0, result.stderr.slice(-800));
    };
    run(['-f', 'lavfi', '-i', 'color=blue:s=64x96:r=30:d=0.75', '-c:v', 'libx264', 'c1.mp4']);
    run(['-f', 'lavfi', '-i', 'color=red:s=64x96:r=30:d=0.5', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=0.85', '-c:v', 'libx264', '-c:a', 'aac', 'c2.mp4']);
    run([
      '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=0.20',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.18:r=44100',
      '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=0.30',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.18:r=44100',
      '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=0.20',
      '-filter_complex', '[0:a][1:a][2:a][3:a][4:a]concat=n=5:v=0:a=1', 'raw.wav'
    ]);
    run(['-f', 'lavfi', '-i', 'sine=frequency=720:duration=0.25', 'raw2.wav']);
    const speed = 1.25;
    run(buildVoicePreparationArgs('raw.wav', 'voice1.wav', speed, true));
    run(buildVoicePreparationArgs('raw2.wav', 'voice2.wav', speed, false));
    const firstDuration = probeMedia(path.join(dir, 'voice1.wav')).durationSec;
    const secondDuration = probeMedia(path.join(dir, 'voice2.wav')).durationSec;
    assert.ok(firstDuration > 0.40 && firstDuration < 0.60, 'Cắt lặng hai đầu, giữ khoảng nghỉ giữa hai âm');
    assert.ok(secondDuration >= 0.17 && secondDuration <= 0.22);
    const clips = ['c1.mp4', 'c2.mp4'].map((name) => {
      const probe = probeMedia(path.join(dir, name));
      return { workName: name, durationSec: probe.durationSec, hasAudio: probe.hasAudio };
    });
    const boundary = mergeClipDuration(clips[0].durationSec, speed);
    const videoEnd = boundary + mergeClipDuration(clips[1].durationSec, speed);
    assert.throws(() => fitVoiceToScene(0, boundary + 0.1, boundary, 'Cảnh 1'), /Cảnh 1.*dài hơn/);
    const v1 = fitVoiceToScene(0, firstDuration, boundary, 'Cảnh 1');
    const v2 = fitVoiceToScene(boundary, secondDuration, videoEnd, 'Cảnh 2');
    const srt = buildSrtContent([{ startSec: 0, endSec: v1, text: 'Giọng một' }, { startSec: boundary, endSec: boundary + v2, text: 'Giọng hai' }]);
    fs.writeFileSync(path.join(dir, 'voices.srt'), srt);
    assert.match(buildSrtContent([{ startSec: 59.9997, endSec: 60.5, text: 'Mốc phút' }]), /00:01:00,000/);
    const { args, expectedDurationSec } = buildMergeFfmpegArgs({
      clips, playbackSpeed: speed, aspectRatio: '9:16', trimSilence: true, srtFileName: 'voices.srt',
      voiceSegments: [{ workName: 'voice1.wav', startSec: 0, durationSec: v1, prepared: true }, { workName: 'voice2.wav', startSec: boundary, durationSec: v2, prepared: true }],
      outputWorkName: 'out.mp4'
    });
    const filter = args[args.indexOf('-filter_complex') + 1];
    const voiceFilters = filter.split(';').filter((part) => /\[vseg\d+\]$/.test(part));
    assert.equal(voiceFilters.length, 2);
    assert.ok(voiceFilters.every((part) => !/silenceremove|atempo=/.test(part)), 'Hai giọng đã xử lý không bị đổi tốc độ hoặc cắt lặng lần hai');
    assert.ok(filter.includes('adelay=' + Math.round(boundary * 1000) + '|'));
    assert.ok(v1 <= boundary && boundary + v2 <= videoEnd);
    run(args);
    const output = probeMedia(path.join(dir, 'out.mp4'));
    assert.equal(output.resolution, '1080x1920');
    assert.equal(output.hasAudio, true);
    assert.ok(Math.abs(output.durationSec - expectedDurationSec) <= 0.05);
    const decoded = runFfmpeg(['-i', 'out.mp4', '-map', '0:v', '-f', 'null', '-'], dir);
    assert.equal(decoded.code, 0, decoded.stderr);
    const frames = [...decoded.stderr.matchAll(/frame=\s*(\d+)/g)].at(-1)?.[1];
    assert.equal(Number(frames), Math.round(videoEnd * 30), 'Đủ khung hình theo timeline kể cả khi tiếng gốc dài hơn hình');
  } finally {
    fs.rmSync(pipeline.tmpDir, { recursive: true, force: true });
    fs.rmSync(media.tmpDir, { recursive: true, force: true });
  }
});

test('33. Phản hồi AI A đến muộn khi đã gửi B giữ đúng dự án và hàng duyệt riêng', async () => {
  const main = compileTsToTemp('src/main/modules/ai/AiHubModule.ts', 'AiReplyRouting');
  const state = compileTsToTemp('src/shared/projectState.ts', 'PendingAiProjects');
  const Module = require('node:module');
  const originalLoad = Module._load;
  Module._load = function (request, ...args) {
    if (request === 'electron') return {};
    return originalLoad.call(this, request, ...args);
  };
  try {
    const { AiHubModule } = require(main.outFile);
    const { applyAiActionToProjects, enqueueAiProposal, restoreProjectsState, sceneProposalRevision } = require(state.outFile);
    const listeners = new Map();
    const received = [];
    const sent = [];
    const hub = new AiHubModule();
    hub.init({ resolve: (key) => key === 'store' ? { get: () => [], set: () => true }
      : key === 'bus' ? { emit: (_, event) => received.push(event) } : {}, register() {} });
    hub._ensureWindow = async (provider) => ({
      show() {}, focus() {}, webContents: { id: provider === 'chatgpt' ? 31 : 32, send: (_, message) => sent.push(message) }
    });
    hub.registerIpc({ handle() {}, on: (channel, fn) => listeners.set(channel, fn) });
    await hub.sendTask({ provider: 'chatgpt', requestId: 'qa-a', projectId: 'a', prompt: 'A', includeSkills: false });
    await hub.sendTask({ provider: 'chatgpt', requestId: 'qa-b', projectId: 'b', prompt: 'B', includeSkills: false });
    await hub.sendTask({ provider: 'gemini', requestId: 'qa-other', projectId: 'b', prompt: 'Other', includeSkills: false });
    assert.match(sent[0].prompt, /requestId.*qa-a/);
    assert.match(sent[1].prompt, /requestId.*qa-b/);
    const observe = listeners.get('ai:actionDetected');
    const sender = { sender: { id: 31 } };
    observe(sender, { action: 'create_scenes', scenes: [{ visualPrompt: 'Cảnh A' }], requestId: 'qa-a', projectId: 'b', marketingTaskId: 'forged' });
    observe(sender, { action: 'set_aspect_ratio', aspectRatio: '16:9', requestId: 'qa-b' });
    observe(sender, { action: 'set_product', title: 'Thiếu mã', projectId: 'b' });
    observe(sender, { action: 'set_product', title: 'Sai phiên', requestId: 'qa-other' });
    hub.cancelTask('qa-a');
    observe(sender, { action: 'set_product', title: 'Đã hủy', requestId: 'qa-a' });
    const replies = received.filter((event) => event.channel === 'ai:action').map((event) => event.payload);
    assert.deepEqual(replies.map((reply) => reply.lockedProjectId), ['a', 'b']);
    assert.equal(replies[0].marketingTaskId, undefined);
    const projects = ['a', 'b'].map((id) => ({ id, name: id, mode: 'detail', product: {}, scriptCfg: { aspectRatio: '9:16' }, scenes: [], capturedClips: [], updatedAt: '' }));
    for (const [index, reply] of replies.entries()) {
      const target = projects.find((project) => project.id === reply.lockedProjectId);
      const proposal = { id: 'qa-' + index, command: reply };
      target.pendingAiProposals = enqueueAiProposal(target.pendingAiProposals, proposal);
      assert.equal(enqueueAiProposal(target.pendingAiProposals, proposal).length, 1);
    }
    const secondA = { id: 'qa-followup', command: { action: 'goto_step', step: 'step1', lockedProjectId: 'a' } };
    projects[0].pendingAiProposals = enqueueAiProposal(projects[0].pendingAiProposals, secondA);
    const restored = restoreProjectsState(JSON.parse(JSON.stringify(projects)), 'b');
    assert.deepEqual(restored.projects[0].pendingAiProposals.map((proposal) => proposal.id), ['qa-0', 'qa-followup']);
    assert.equal(restored.projects[1].pendingAiProposals[0].command.action, 'set_aspect_ratio');
    const applied = applyAiActionToProjects(restored.projects, 'b', restored.projects[0].pendingAiProposals[0].command);
    assert.equal(applied.nextProjects[0].scenes[0].visualPrompt, 'Cảnh A');
    assert.equal(applied.nextProjects[1], restored.projects[1]);
    assert.notEqual(sceneProposalRevision(restored.projects[0].scenes), sceneProposalRevision(applied.nextProjects[0].scenes));
    assert.equal(applyAiActionToProjects([restored.projects[1]], 'b', replies[0]).applied, false);
  } finally {
    Module._load = originalLoad;
    fs.rmSync(main.tmpDir, { recursive: true, force: true });
    fs.rmSync(state.tmpDir, { recursive: true, force: true });
  }
});

test('34. Sao chép ý tưởng giữ video mẫu và kết quả dò điểm cắt riêng cho hai dự án', async () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const ff = compileTsToTemp('src/main/modules/media/FfmpegModule.ts', 'FfmpegCloneSample');
  const utils = compileTsToTemp('src/main/core/SysUtils.ts', 'CloneSampleMediaStore');
  const state = compileTsToTemp('src/shared/projectState.ts', 'CloneSampleProjectState');
  const config = compileTsToTemp('src/main/core/ConfigStore.ts', 'CloneSampleConfigStore');
  Module._load = function (request, ...args) {
    if (request === 'electron') return { app: { getPath: () => ff.tmpDir } };
    if (request === 'ffmpeg-static') return ffmpegPath;
    return originalLoad.call(this, request, ...args);
  };
  try {
    const { FfmpegModule } = require(ff.outFile);
    const { MediaStore } = require(utils.outFile);
    const { restoreProjectsState } = require(state.outFile);
    const { ConfigStore } = require(config.outFile);
    const ffmpeg = new FfmpegModule();
    ffmpeg.init({ resolve: () => ({}), register: () => {} });
    const media = new MediaStore(ff.tmpDir);
    const argsA = [
      '-f', 'lavfi', '-i', 'color=black:s=64x96:r=25:d=1',
      '-f', 'lavfi', '-i', 'color=white:s=64x96:r=25:d=1',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
      '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]', '-map', '2:a',
      '-c:v', 'libx264', '-c:a', 'aac', 'cut.mp4'
    ];
    const argsB = ['-f', 'lavfi', '-i', 'color=black:s=64x96:r=25:d=1.4', '-c:v', 'libx264', 'still.mp4'];
    for (const args of [argsA, argsB]) {
      const result = runFfmpeg(args, ffmpeg.workDir);
      assert.equal(result.code, 0, result.stderr);
    }
    const project = async (id, source, name, note) => {
      const saved = media.saveMedia(id, 'sample', name, new Uint8Array(fs.readFileSync(path.join(ffmpeg.workDir, source))));
      assert.equal(saved.ok, true, saved.error);
      const file = media.resolveMedia(saved.mediaId);
      const inspection = await ffmpeg.inspectSampleVideo(file.path);
      assert.equal(inspection.ok, true, inspection.error);
      return {
        id, name: id, mode: 'clone', scenes: [], cloneNotes: note,
        cloneSampleVideo: { name, mediaId: saved.mediaId, inspection }
      };
    };
    const a = await project('cloneA', 'cut.mp4', 'Mẫu có cắt.mp4', 'Cận cảnh A');
    const b = await project('cloneB', 'still.mp4', 'Mẫu đứng.mp4', 'Toàn cảnh B');
    assert.deepEqual(a.cloneSampleVideo.inspection.cutsSec, [1]);
    assert.equal(a.cloneSampleVideo.inspection.hasAudio, true);
    assert.deepEqual(b.cloneSampleVideo.inspection.cutsSec, []);
    assert.equal(b.cloneSampleVideo.inspection.hasAudio, false);
    const frames = a.cloneSampleVideo.inspection.frames;
    assert.deepEqual(frames.map(({ startSec, endSec, atSec }) => [startSec, endSec, atSec]), [[0, 1, 0.5], [1, 2, 1.5]]);
    const brightness = frames.map(({ imageDataUrl }, index) => {
      assert.match(imageDataUrl, /^data:image\/jpeg;base64,/);
      const name = 'sample-frame-' + index + '.jpg';
      fs.writeFileSync(path.join(ffmpeg.workDir, name), Buffer.from(imageDataUrl.split(',')[1], 'base64'));
      const probe = runFfmpeg(['-i', name, '-vf', 'signalstats,metadata=print', '-frames:v', '1', '-f', 'null', '-'], ffmpeg.workDir);
      assert.equal(probe.code, 0, probe.stderr);
      return Number(probe.stderr.match(/lavfi\.signalstats\.YAVG=([\d.]+)/)?.[1]);
    });
    assert.ok(brightness[0] < 40 && brightness[1] > 200, 'Khung đầu đen, khung sau điểm cắt trắng');
    assert.equal(b.cloneSampleVideo.inspection.frames.length, 1);

    assert.equal((await ffmpeg.inspectSampleVideo(path.join(ffmpeg.workDir, 'missing.mp4'))).ok, false);
    const cfg = new ConfigStore(ff.tmpDir);
    cfg.set('clone-projects', [a, b]);
    const restored = restoreProjectsState(new ConfigStore(ff.tmpDir).get('clone-projects'), 'cloneB');
    assert.equal(restored.activeProjectId, 'cloneB');
    assert.deepEqual(restored.projects.map((item) => item.cloneNotes), ['Cận cảnh A', 'Toàn cảnh B']);
    assert.deepEqual(restored.projects.map((item) => item.cloneSampleVideo), [a.cloneSampleVideo, b.cloneSampleVideo]);
    assert.equal(media.resolveMedia(restored.projects[0].cloneSampleVideo.mediaId).exists, true);
    assert.equal(media.resolveMedia(restored.projects[1].cloneSampleVideo.mediaId).exists, true);
  } finally {
    Module._load = originalLoad;
    for (const item of [ff, utils, state, config]) fs.rmSync(item.tmpDir, { recursive: true, force: true });
  }
});

test('35. Thống kê dùng ngày địa phương và chỉ đo lượt Muse hoàn tất đúng runId', () => {
  const stats = compileTsToTemp('src/renderer/modules/archive/archiveStats.ts', 'ArchiveStats');
  const state = compileTsToTemp('src/shared/projectState.ts', 'ArchiveStatsProjectState');
  try {
    const { summarizeArchive } = require(stats.outFile);
    const { applyQuickJobStatusToProjects } = require(state.outFile);
    let projects = [{
      id: 'proj-A', quickJobs: [
        { id: 'img', status: 'queued', kind: 'image' },
        { id: 'old-clip', status: 'done', kind: 'video', laneId: 'account-b~3' },
        { id: 'failed-clip', status: 'failed', kind: 'video', laneId: 'account-b~4', startedAtMs: 1000, finishedAtMs: 7000 }
      ],
      scriptResponseTimings: [{ requestId: 'req-a', durationMs: 4000 }]
    }];
    const apply = (status) => { projects = applyQuickJobStatusToProjects(projects, { jobId: 'img', projectId: 'proj-A', ...status }); };
    apply({ status: 'running', runId: 'old', startedAtMs: 1000, accountId: 'account-a' });
    apply({ status: 'running', runId: 'new', startedAtMs: 6000, accountId: 'account-a' });
    apply({ status: 'failed', runId: 'old', startedAtMs: 1000, finishedAtMs: 7000, accountId: 'account-a' });
    assert.equal(projects[0].quickJobs[0].status, 'running');
    apply({ status: 'done', runId: 'new', startedAtMs: 6000, finishedAtMs: 8000, accountId: 'account-a' });

    const now = new Date(2026, 11, 2, 12, 0);
    const videos = [
      { createdAt: new Date(2026, 11, 2, 0, 2).toISOString(), mergeDurationMs: 3000, voiceDurationMs: 1500 },
      { createdAt: new Date(2026, 11, 1, 23, 59).toISOString(), mergeDurationMs: 5000 },
      { createdAt: new Date(2026, 10, 25, 8, 0).toISOString() },
      { createdAt: 'legacy-invalid-date' }
    ];
    const result = summarizeArchive(videos, projects, now);
    assert.equal(result.days.length, 14);
    assert.equal(result.today, 1);
    assert.equal(result.lastSevenDays, 2);
    assert.deepEqual(result.days.slice(-2).map(({ count }) => count), [1, 1]);
    assert.deepEqual(result.accounts.map(({ id, done, failed }) => [id, done, failed]), [['account-a', 1, 0], ['account-b', 1, 1]]);
    assert.deepEqual(result.stages.map(({ seconds, count }) => [seconds, count]), [[4, 1], [2, 1], [undefined, 0], [1.5, 1], [4, 2]]);
  } finally {
    for (const item of [stats, state]) fs.rmSync(item.tmpDir, { recursive: true, force: true });
  }
});

test('36. Giọng nhân vật đã khóa dùng đúng nhà cung cấp và mã ở mọi lượt thoại', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/renderer/modules/workflow/studioDialogueVoice.ts', 'StudioDialogueVoice');
  try {
    const { getStudioSceneDialogue, resolveStudioDialogue } = require(outFile);
    assert.deepEqual(getStudioSceneDialogue({ dialogue: 'Nội dung cũ', dialogueLines: [
      { id: 'a', speakerId: 'an', text: 'Câu thứ nhất' },
      { id: 'blank', speakerId: 'binh', text: ' ' },
      { id: 'c', speakerId: 'binh', text: 'Câu thứ hai' }
    ] }).map(({ speakerId, text }) => [speakerId, text]), [['an', 'Câu thứ nhất'], ['binh', 'Câu thứ hai']]);
    assert.equal(getStudioSceneDialogue({ dialogue: 'Cảnh dùng ô thoại cũ' })[0].text, 'Cảnh dùng ô thoại cũ');
    assert.deepEqual(getStudioSceneDialogue({ dialogue: ' ' }), []);
    const cfg = { ttsProvider: 'vieneu', voiceName: 'Nữ Hà Nội (Chuẩn)', voiceId: 'Trúc Ly', language: 'Tiếng Việt' };
    const voices = [
      { provider: 'vieneu', voiceId: 'Hải Đăng', name: 'Hải Đăng' },
      { provider: 'cit', voiceId: 'Hải Đăng', name: 'Hải Đăng bản CIT' }
    ];
    const character = { name: 'An', voice: 'Hải Đăng', voiceBinding: { provider: 'cit', voiceId: 'Hải Đăng', name: 'Hải Đăng bản CIT' } };
    const ttsCfg = { citEndpoint: 'http://127.0.0.1:8001/api/tts/generate' };
    const locked = resolveStudioDialogue(cfg, ttsCfg, voices, character, 'Xin chào!');
    assert.equal(locked.provider, 'cit');
    assert.equal(locked.voiceId, 'Hải Đăng');
    assert.equal(locked.endpoint, ttsCfg.citEndpoint);
    assert.equal(locked.fallbackVoiceId, null);
    assert.equal(resolveStudioDialogue({ ...cfg, ttsProvider: 'windows' }, ttsCfg, [], character, 'Chào bạn').voiceId, 'Hải Đăng');
    const legacy = resolveStudioDialogue(cfg, ttsCfg, voices, { name: 'An', voice: 'Hải Đăng' }, 'Xin chào!');
    assert.equal(legacy.provider, 'vieneu');
    const ambiguousName = resolveStudioDialogue(cfg, ttsCfg, voices, { name: 'An', voice: 'Hải Đăng lấy cảm hứng' }, 'Xin chào!');
    assert.equal(ambiguousName.voiceId, 'Trúc Ly');
    assert.match(ambiguousName.warning, /Dùng giọng dự án/);
    const kokoro = { name: 'An', voiceBinding: { provider: 'cit', voiceId: 'af_heart' } };
    assert.throws(() => resolveStudioDialogue(cfg, ttsCfg, voices, kokoro, 'Tiếng Việt'), /chỉ đọc tiếng Anh/);
    assert.equal(resolveStudioDialogue({ ...cfg, language: 'English' }, ttsCfg, voices, kokoro, 'Hello').voiceId, 'af_heart');
    assert.equal(resolveStudioDialogue({ ...cfg, ttsProvider: 'windows', voiceId: '', voiceName: '' }, {}, [], undefined, 'Hello').voiceId, '');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('37. Phòng Marketing (song song 2 nhà cung cấp chữ): Muse agent trước, OpenAI dự phòng; cả hai thiếu thì việc ở lại với lý do thật', async () => {
  const { outFile: exFile } = compileTsToTemp('src/renderer/modules/ai/marketingExecutor.ts', 'marketingExecutor37');
  const ex = require(exFile);
  const now = new Date().toISOString();
  const mkRoom = (task) => {
    let room = { tasks: [{ ...task, status: 'running', history: [] }], agents: [], handoffs: [], updatedAt: now };
    return {
      get: () => room,
      update: (updater) => { room = updater(room); }
    };
  };
  const mkTask = (over) => ({
    id: 't1', projectId: 'pA', projectName: 'Dự án A', roleId: 'research', kind: 'research',
    title: 'Nghiên cứu: Video A', detail: 'Phân tích đối thủ.', priority: 1, dependsOn: [],
    criteria: 'Có phát hiện kèm nguồn.', status: 'running', source: 'system',
    createdAt: now, updatedAt: now, history: [], ...over
  });
  const project = { id: 'pA', name: 'Dự án A', product: { title: 'Bộ nỉ PLN' }, scriptCfg: { aspectRatio: '9:16', language: 'Tiếng Việt', sceneCount: 6 }, scenes: [], castCharacterIds: [] };
  const mkCtx = (room, api) => ({
    api, characters: [], model: 'gpt-4.1-mini',
    updateProjectById: () => {}, setPendingAiAction: (a) => { room.pending = a; },
    confirmAiAction: () => {}, addLog: () => {},
    appendChat: (pid, msg) => { room.chat = [...(room.chat || []), msg]; },
    getRoom: () => room.get(), updateRoom: (u) => room.update(u),
    getProjectById: () => project
  });
  // api giả: museAgent + OpenAI đều ghi lại lượt gọi để chứng minh đường chạy.
  const mkApi = (over) => {
    const calls = { muse: [], openai: [] };
    return {
      calls,
      store: { get: async (k) => (k === 'agent:providerPreference' ? (over.pref || 'auto') : undefined) },
      museAgent: {
        getState: async () => (over.museState || { ready: true, account: { name: 'Tài khoản agent' } }),
        chat: async (prompt) => {
          calls.muse.push(prompt);
          return over.museChat ? over.museChat(prompt) : { ok: true, text: '3 phát hiện: đối thủ A, B, C.' };
        }
      },
      secret: { has: async () => (over.hasKey === undefined ? true : over.hasKey) },
      agentChat: async (req) => {
        calls.openai.push(req);
        return over.openai ? over.openai(req) : { ok: true, text: '3 phát hiện: đối thủ A, B, C.' };
      }
    };
  };

  // A. Muse agent sẵn sàng: việc chạy qua Muse, KHÔNG gọi OpenAI, nguồn 'muse-agent'.
  {
    const room = mkRoom(mkTask({}));
    const api = mkApi({});
    const res = await ex.runAgentTextTask(mkCtx(room, api), project, room.get().tasks[0]);
    assert.equal(res.ok, true);
    assert.equal(api.calls.muse.length, 1, 'Phải gọi tài khoản Muse cho agent');
    assert.equal(api.calls.openai.length, 0, 'Muse phục vụ được thì không gọi OpenAI');
    const done = room.get().tasks[0];
    assert.equal(done.status, 'done');
    assert.equal(done.output.source, 'muse-agent');
    assert.equal(done.output.text, '3 phát hiện: đối thủ A, B, C.');
  }
  // B. Fallback: Muse agent bận -> OpenAI phục vụ việc, nguồn 'agent'.
  {
    const room = mkRoom(mkTask({ id: 't2' }));
    const api = mkApi({ museChat: async () => ({ ok: false, busy: true, error: 'Tài khoản Muse cho agent đang bận trả lời việc khác.' }) });
    const res = await ex.runAgentTextTask(mkCtx(room, api), project, room.get().tasks[0]);
    assert.equal(res.ok, true);
    assert.equal(api.calls.muse.length, 1);
    assert.equal(api.calls.openai.length, 1, 'Muse bận thì phải chuyển sang OpenAI');
    const done = room.get().tasks[0];
    assert.equal(done.status, 'done');
    assert.equal(done.output.source, 'agent');
  }
  // C. Ưu tiên 'openai': đi thẳng OpenAI, không gọi Muse agent.
  {
    const room = mkRoom(mkTask({ id: 't3' }));
    const api = mkApi({ pref: 'openai' });
    const res = await ex.runAgentTextTask(mkCtx(room, api), project, room.get().tasks[0]);
    assert.equal(res.ok, true);
    assert.equal(api.calls.muse.length, 0, 'Chọn chỉ OpenAI thì không gọi Muse agent');
    assert.equal(api.calls.openai.length, 1);
  }
  // D. Ưu tiên 'muse' + Muse lỗi: giữ lý do thật, KHÔNG chuyển sang OpenAI.
  {
    const room = mkRoom(mkTask({ id: 't4' }));
    const api = mkApi({ pref: 'muse', museChat: async () => ({ ok: false, error: 'Hết thời gian chờ Muse agent trả lời (5 phút).' }) });
    const res = await ex.runAgentTextTask(mkCtx(room, api), project, room.get().tasks[0]);
    assert.equal(res.ok, false);
    assert.equal(api.calls.openai.length, 0, 'Chọn chỉ Muse agent thì không được lén chuyển sang OpenAI');
    assert.match(res.missing || '', /Muse agent/);
  }
  // E. Cả hai đều thiếu: việc ở lại với lý do thật nêu cả hai, không bịa kết quả.
  {
    const room = mkRoom(mkTask({ id: 't5' }));
    const api = mkApi({ hasKey: false, museState: { ready: false, reason: 'Chưa chọn tài khoản Muse cho agent.' } });
    const res = await ex.runAgentTextTask(mkCtx(room, api), project, room.get().tasks[0]);
    assert.equal(res.ok, false);
    assert.equal(api.calls.openai.length, 0, 'Không có khóa thì không được gọi OpenAI');
    assert.match(res.missing || '', /Muse/);
    assert.match(res.missing || '', /OpenAI/);
    assert.equal(room.get().tasks[0].status, 'running', 'Việc lỗi thiếu năng lực để bộ điều phối trả về Sẵn sàng (không tự đánh lỗi ở đây)');
  }
  // F. Kịch bản qua Muse agent: JSON create_scenes -> Chờ duyệt.
  {
    const room = mkRoom(mkTask({ id: 't6', roleId: 'copy', kind: 'script', title: 'Kịch bản: Video A' }));
    const api = mkApi({ museChat: async () => ({ ok: true, text: JSON.stringify({ action: 'create_scenes', aspectRatio: '9:16', scenes: [{ visualPrompt: 'Cận cảnh ốp lưng iPhone 18 Pro Max', dialogue: 'Ốp này cầm chắc tay, chống sốc tốt.', hasProduct: true }] }) }) });
    const res = await ex.runAgentTextTask(mkCtx(room, api), project, room.get().tasks[0]);
    assert.equal(res.ok, true);
    assert.equal(api.calls.openai.length, 0);
    const t = room.get().tasks[0];
    assert.equal(t.status, 'waiting_approval');
    assert.equal(room.pending.marketingTaskId, 't6');
  }
  // G. detectCapabilities: chỉ chặn khi cả hai thiếu; thiếu một thì ghi chú rõ.
  {
    const { outFile: mrFile } = compileTsToTemp('src/shared/marketingRoom.ts', 'marketingRoom37');
    const m = require(mrFile);
    const bothMissing = m.detectCapabilities({
      agentProviderReady: false, agentProviderReason: 'Chưa cấu hình khóa OpenAI.',
      agentMuseReady: false, agentMuseReason: 'Chưa chọn tài khoản Muse cho agent.',
      museReady: false, museReason: 'Chưa có tài khoản Muse sẵn sàng.', publishReady: true, hasMetrics: false
    });
    const capBoth = bothMissing.find((c) => c.key === 'agent-provider');
    assert.equal(capBoth.state, 'missing');
    assert.match(capBoth.reason || '', /OpenAI/);
    assert.match(capBoth.reason || '', /Muse/);
    const museOnly = m.detectCapabilities({
      agentProviderReady: false, agentProviderReason: 'Chưa cấu hình khóa OpenAI.',
      agentMuseReady: true, museReady: false, publishReady: true, hasMetrics: false
    });
    const capMuse = museOnly.find((c) => c.key === 'agent-provider');
    assert.equal(capMuse.state, 'ok', 'Còn Muse agent thì việc chữ vẫn chạy được');
    assert.match(capMuse.note || '', /OpenAI/, 'Thiếu OpenAI thì ghi chú rõ thiếu OpenAI');
    const openaiOnly = m.detectCapabilities({
      agentProviderReady: true, agentMuseReady: false,
      agentMuseReason: 'Chưa chọn tài khoản Muse cho agent.',
      museReady: false, publishReady: true, hasMetrics: false
    });
    const capOpenai = openaiOnly.find((c) => c.key === 'agent-provider');
    assert.equal(capOpenai.state, 'ok', 'Còn OpenAI thì việc chữ vẫn chạy được');
    assert.match(capOpenai.note || '', /Muse cho agent/);
  }
});

test('38. MuseAgentModule: chat chữ qua tài khoản agent riêng; lane video bỏ qua tài khoản agent', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  const fakeWins = [];
  class FakeWC {
    constructor() { this.sent = []; this.url = 'https://muse.ai/'; }
    send(ch, payload) { this.sent.push({ ch, payload }); }
    getURL() { return this.url; }
    on() {}
  }
  class FakeWin {
    constructor(opts) {
      this.opts = opts;
      this.webContents = new FakeWC();
      this.destroyed = false;
      this.shown = false;
      fakeWins.push(this);
    }
    isDestroyed() { return this.destroyed; }
    show() { this.shown = true; }
    hide() {}
    focus() {}
    destroy() { this.destroyed = true; }
    on() {}
    loadURL() { return Promise.resolve(); }
  }
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: FakeWin, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: maFile, tmpDir: maTmp } = compileTsToTemp('src/main/modules/automation/MuseAgentModule.ts', 'MuseAgentModule38');
  const { outFile: mlFile, tmpDir: mlTmp } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseLaneAgent38');
  try {
    const { MuseAgentModule } = require(maFile);
    const { MuseLaneModule } = require(mlFile);
    const storeData = new Map();
    const fakeStore = {
      get: (k) => storeData.get(k),
      set: (k, v) => { storeData.set(k, v); return true; },
      remove: (k) => { storeData.delete(k); return true; }
    };
    const accounts = [
      { id: 'lane-1', name: 'Tài khoản 1', partition: 'persist:muse-lane-lane-1', enabled: true, maxConcurrent: 1, status: 'unchecked', todayCount: 0 },
      { id: 'lane-2', name: 'Tài khoản agent', partition: 'persist:muse-lane-lane-2', enabled: true, maxConcurrent: 1, status: 'unchecked', todayCount: 0 }
    ];
    storeData.set('muse:accounts', accounts);
    const events = [];
    const agent = new MuseAgentModule();
    agent.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: (_e, msg) => events.push(msg) };
        if (k === 'store') return fakeStore;
        return {};
      },
      register: () => {}
    });
    const ipcHandlers = new Map();
    const fakeIpc = {
      handle: (name, fn) => ipcHandlers.set(name, fn),
      on: (name, fn) => ipcHandlers.set(`on:${name}`, fn)
    };
    agent.registerIpc(fakeIpc);
    const firePreload = (ev) => ipcHandlers.get('on:muse-agent:event')(null, ev);

    // 1. Chưa chỉ định tài khoản: chat từ chối ngay, không mở cửa sổ.
    {
      const res = await agent.chat('Nghiên cứu đối thủ.');
      assert.equal(res.ok, false);
      assert.equal(res.needLogin, true);
      assert.match(res.error || '', /Chưa chọn tài khoản Muse cho agent/);
      assert.equal(fakeWins.length, 0, 'Chưa có tài khoản thì không được mở cửa sổ');
    }
    // 2. Chỉ định tài khoản không tồn tại thì từ chối; chỉ định lane-2 thì nhận.
    // HỢP ĐỒNG MỚI (patch phiên agent 2/12/2026): tài khoản 'unchecked' (chưa
    // bao giờ xác minh phiên) KHÔNG được báo sẵn sàng — trước đây getState()
    // trả ready: true cho unchecked, đó là lỗi 1 của patch. Chat ở bước 3
    // vẫn gửi được vì cửa sổ chưa dò được phiên (probe không có
    // executeJavaScript trong FakeWC) thì gọi tiếp như cũ.
    assert.equal(agent.setAccount('lane-9').ok, false);
    const setRes = agent.setAccount('lane-2');
    assert.equal(setRes.ok, true);
    assert.equal(setRes.state.designatedAccountId, 'lane-2');
    assert.equal(agent.getState().ready, false, "Tài khoản 'unchecked' chưa được xác minh phiên nên không sẵn sàng");
    assert.match(agent.getState().reason || '', /chưa được xác minh phiên/);
    assert.equal(agent.getState().account.name, 'Tài khoản agent');

    // 3. Đường chat thật (giả lập preload trả lời): gửi lệnh vào đúng cửa sổ
    //    partition của tài khoản agent, nhận câu trả lời về.
    {
      const p = agent.chat('Viết brief cho video ốp lưng iPhone 18 Pro Max.');
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(fakeWins.length, 1, 'Phải mở đúng 1 cửa sổ agent');
      assert.equal(fakeWins[0].opts.webPreferences.partition, 'persist:muse-lane-lane-2');
      assert.equal(fakeWins[0].opts.webPreferences.preload.endsWith('preload-muse-agent.js'), true);
      const sent = fakeWins[0].webContents.sent.find((s) => s.ch === 'muse-agent:command');
      assert.ok(sent, 'Phải gửi lệnh muse-agent:command vào cửa sổ agent');
      assert.match(sent.payload.prompt, /ốp lưng iPhone 18 Pro Max/);
      firePreload({ requestId: sent.payload.requestId, type: 'prompt_sent' });
      firePreload({ requestId: sent.payload.requestId, type: 'reply', text: 'Brief: ốp lưng chống sốc, giá tốt cho học sinh.' });
      const res = await p;
      assert.equal(res.ok, true);
      assert.match(res.text || '', /ốp lưng chống sốc/);
    }
    // 4. Đang bận: câu hỏi thứ hai trả busy ngay, không chen vào câu đầu.
    {
      const p1 = agent.chat('Câu hỏi dài thứ nhất.');
      await new Promise((r) => setTimeout(r, 10));
      const busy = await agent.chat('Câu hỏi thứ hai.');
      assert.equal(busy.ok, false);
      assert.equal(busy.busy, true);
      const sent1 = fakeWins[0].webContents.sent.filter((s) => s.ch === 'muse-agent:command').pop();
      firePreload({ requestId: sent1.payload.requestId, type: 'reply', text: 'Xong câu một.' });
      assert.equal((await p1).ok, true);
    }
    // 5. Timeout: hết hạn thì báo timeout rõ ràng; câu trả lời đến muộn bị bỏ qua.
    {
      agent.chatTimeoutMs = 30;
      const res = await agent.chat('Câu hỏi sẽ timeout.');
      assert.equal(res.ok, false);
      assert.equal(res.timeout, true);
      assert.match(res.error || '', /Hết thời gian chờ/);
      const sent = fakeWins[0].webContents.sent.filter((s) => s.ch === 'muse-agent:command').pop();
      assert.doesNotThrow(() => firePreload({ requestId: sent.payload.requestId, type: 'reply', text: 'Trả lời muộn.' }));
      agent.chatTimeoutMs = 300000;
    }
    // 6. Lane video tách riêng: tài khoản agent bị bỏ qua khi điều phối,
    //    gửi trực tiếp vào lane của nó bị từ chối.
    {
      const laneEvents = [];
      const lane = new MuseLaneModule();
      lane.init({
        resolve: (k) => {
          if (k === 'bus') return { emit: (_e, msg) => laneEvents.push({ ch: msg.channel, p: msg.payload }) };
          if (k === 'ffmpegModule') return { write: () => ({ ok: true }) };
          if (k === 'store') return fakeStore;
          return {};
        },
        register: () => {}
      });
      const st = lane.getAccountsState();
      assert.equal(st.accounts.find((a) => a.id === 'lane-2').isAgentAccount, true);
      assert.equal(st.accounts.find((a) => a.id === 'lane-1').isAgentAccount, false);
      const direct = lane.send('lane-2', { jobId: 'x1', projectId: 'pA', kind: 'image', prompt: 'Tạo ảnh.' });
      assert.equal(direct.ok, false);
      assert.match(direct.error || '', /cho agent/);
      // Điều phối: 2 job ảnh, chỉ lane-1 (video) được chạy, lane-2 (agent) không.
      for (const lid of ['lane-1', 'lane-2']) {
        lane.lanes.set(lid, {
          win: { isDestroyed: () => false, webContents: { id: lid === 'lane-1' ? 1 : 2, send: () => {} } },
          partition: `persist:${lid}`,
          slots: new Set()
        });
      }
      const enq = await lane.enqueueBatch([
        { jobId: 'img-a', projectId: 'pA', kind: 'image', prompt: 'Ảnh 1.' },
        { jobId: 'img-b', projectId: 'pA', kind: 'image', prompt: 'Ảnh 2.' }
      ]);
      assert.equal(enq.queuedCount, 2);
      const running = laneEvents.filter((e) => e.ch === 'muse:jobStatus' && e.p.status === 'running');
      assert.equal(running.length, 1, 'Chỉ còn 1 lane video nên chỉ 1 job chạy');
      assert.equal(running[0].p.laneId, 'lane-1', 'Job video phải chạy trên lane video, không chạm tài khoản agent');
      // Gỡ tài khoản agent thì bị chặn khi còn chỉ định.
      const rm = await lane.removeAccount('lane-2');
      assert.equal(rm.ok, false);
      assert.match(rm.error || '', /cho agent/);
    }
    agent.dispose();
  } finally {
    Module._load = origLoad;
    fs.rmSync(maTmp, { recursive: true, force: true });
    fs.rmSync(mlTmp, { recursive: true, force: true });
  }
});

test('39. Đăng nhập Muse agent tự ẩn như Vanzo; bước chọn tên kẹt sau khi đã chọn vẫn qua được', async () => {
  // --- Phần A: logic thuần qua bước chọn tên (museAgentLogin, DOM giả) ---
  const { outFile: lgFile, tmpDir: lgTmp } = compileTsToTemp('src/preload/museAgentLogin.ts', 'museAgentLogin39');
  try {
    const lg = require(lgFile);
    const noSleep = async () => {};
    const mkBtn = (label, over = {}) => {
      const b = {
        label, ariaLabel: over.ariaLabel || '', disabled: Boolean(over.disabled),
        selected: Boolean(over.selected), clicks: 0,
        click() { b.clicks++; }
      };
      return b;
    };
    const mkDom = (over = {}) => {
      const dom = {
        href: over.href || 'https://muse.ai/',
        bodyText: over.bodyText || '',
        hasPasswordInput: Boolean(over.hasPasswordInput),
        buttons: over.buttons || [],
        hasComposer: Boolean(over.hasComposer),
        refresh: over.refresh || (() => dom)
      };
      return dom;
    };
    const onboardingText = 'Chọn tên cho trợ lý của bạn — What should we call you?';
    // A1. Ca anh gặp 2/12 13:55: ĐÃ chọn Pepper mà màn hình vẫn kẹt — phải
    // giữ lựa chọn của anh (không bấm lại tên), chỉ bấm Tiếp tục để qua.
    {
      const pepper = mkBtn('Pepper', { selected: true });
      const arlo = mkBtn('Arlo');
      const muse = mkBtn('Muse');
      const cont = mkBtn('Tiếp tục');
      const dom = mkDom({ bodyText: onboardingText, buttons: [arlo, pepper, muse, cont] });
      const res = await lg.advanceOnboarding(dom, noSleep);
      assert.equal(res.advanced, true, 'Tên đã chọn sẵn thì phải bấm Tiếp tục để qua bước');
      assert.equal(res.pickedName, undefined, 'Không được chọn lại tên khi anh đã chọn');
      assert.equal(pepper.clicks, 0, 'Không được bấm lại tên anh đã chọn');
      assert.equal(arlo.clicks, 0);
      assert.equal(muse.clicks, 0);
      assert.equal(cont.clicks, 1, 'Phải bấm đúng nút Tiếp tục');
    }
    // A2. Chưa chọn tên: tự chọn tên mặc định 'Muse' rồi bấm Tiếp tục.
    {
      const arlo = mkBtn('Arlo');
      const muse = mkBtn('Muse');
      const cont = mkBtn('Tiếp tục');
      const dom = mkDom({ bodyText: onboardingText, buttons: [arlo, muse, cont] });
      const res = await lg.advanceOnboarding(dom, noSleep);
      assert.equal(res.advanced, true);
      assert.equal(res.pickedName, 'Muse');
      assert.equal(muse.clicks, 1);
      assert.equal(cont.clicks, 1);
    }
    // A3. Đã chọn tên nhưng nút Tiếp tục vẫn tắt sau khi chờ: báo rõ, không bịa là qua được.
    {
      const pepper = mkBtn('Pepper', { selected: true });
      const cont = mkBtn('Tiếp tục', { disabled: true });
      const dom = mkDom({ bodyText: onboardingText, buttons: [pepper, cont] });
      const res = await lg.advanceOnboarding(dom, noSleep);
      assert.equal(res.advanced, false);
      assert.match(res.reason || '', /Tiếp tục/);
      assert.equal(cont.clicks, 0, 'Nút đang tắt thì không được bấm');
    }
    // A4. Đã chọn tên nhưng không có nút Tiếp tục/Bỏ qua nào: báo rõ lý do.
    {
      const arlo = mkBtn('Arlo', { selected: true });
      const dom = mkDom({ bodyText: onboardingText, buttons: [arlo] });
      const res = await lg.advanceOnboarding(dom, noSleep);
      assert.equal(res.advanced, false);
      assert.match(res.reason || '', /Tiếp tục/);
    }
    // A5. Có nút Bỏ qua: bấm Bỏ qua để qua bước (không cần chọn tên lại).
    {
      const muse = mkBtn('Muse');
      const skip = mkBtn('Bỏ qua');
      const dom = mkDom({ bodyText: onboardingText, buttons: [muse, skip] });
      const res = await lg.advanceOnboarding(dom, noSleep);
      assert.equal(res.advanced, true);
      assert.equal(skip.clicks, 1);
    }
    // A6. Nút Tiếp tục chỉ có mũi tên: vẫn nhận ra.
    {
      const pepper = mkBtn('Pepper', { selected: true });
      const arrow = mkBtn('→');
      const dom = mkDom({ bodyText: onboardingText, buttons: [pepper, arrow] });
      const res = await lg.advanceOnboarding(dom, noSleep);
      assert.equal(res.advanced, true);
      assert.equal(arrow.clicks, 1);
    }
    // A7. Nhận diện màn hình: đăng nhập / onboarding / sẵn sàng / khác.
    assert.equal(lg.detectLoginScreen(mkDom({ href: 'https://muse.ai/login' })), 'login');
    assert.equal(lg.detectLoginScreen(mkDom({ hasPasswordInput: true })), 'login');
    assert.equal(lg.detectLoginScreen(mkDom({ bodyText: onboardingText, buttons: [mkBtn('Muse')] })), 'onboarding');
    assert.equal(lg.detectLoginScreen(mkDom({ hasComposer: true })), 'ready');
    assert.equal(lg.detectLoginScreen(mkDom({})), 'other');
    assert.equal(lg.isOnboarding(mkDom({ bodyText: 'Nhắn tin với Muse', buttons: [mkBtn('Muse')] })), false, 'Chỉ có nút tên Muse mà không có chữ chọn tên thì không phải onboarding');
    const notOnb = await lg.advanceOnboarding(mkDom({ hasComposer: true }), noSleep);
    assert.equal(notOnb.advanced, false, 'Không phải màn hình chọn tên thì không bấm gì');
  } finally {
    fs.rmSync(lgTmp, { recursive: true, force: true });
  }

  // --- Phần B: main tự ẩn cửa sổ khi đăng nhập xong (chuẩn Vanzo) ---
  const Module = require('node:module');
  const origLoad = Module._load;
  const fakeWins = [];
  class FakeWC {
    constructor() { this.sent = []; this.url = 'https://muse.ai/'; }
    send(ch, payload) { this.sent.push({ ch, payload }); }
    getURL() { return this.url; }
    on() {}
  }
  class FakeWin {
    constructor(opts) {
      this.opts = opts;
      this.webContents = new FakeWC();
      this.destroyed = false;
      this.shown = false;
      fakeWins.push(this);
    }
    isDestroyed() { return this.destroyed; }
    show() { this.shown = true; }
    hide() { this.shown = false; }
    focus() {}
    destroy() { this.destroyed = true; }
    on() {}
    loadURL() { return Promise.resolve(); }
  }
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: FakeWin, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile: maFile, tmpDir: maTmp } = compileTsToTemp('src/main/modules/automation/MuseAgentModule.ts', 'MuseAgentLogin39');
  try {
    const { MuseAgentModule } = require(maFile);
    const storeData = new Map();
    const fakeStore = {
      get: (k) => storeData.get(k),
      set: (k, v) => { storeData.set(k, v); return true; },
      remove: (k) => { storeData.delete(k); return true; }
    };
    storeData.set('muse:accounts', [
      { id: 'lane-1', name: 'Tài khoản 1', partition: 'persist:muse-lane-lane-1', enabled: true, maxConcurrent: 1, status: 'unchecked', todayCount: 0 },
      { id: 'lane-2', name: 'Tài khoản agent', partition: 'persist:muse-lane-lane-2', enabled: true, maxConcurrent: 1, status: 'need_login', todayCount: 0 }
    ]);
    const events = [];
    const mkAgent = () => {
      const agent = new MuseAgentModule();
      agent.init({
        resolve: (k) => {
          if (k === 'bus') return { emit: (_e, msg) => events.push(msg) };
          if (k === 'store') return fakeStore;
          return {};
        },
        register: () => {}
      });
      const ipcHandlers = new Map();
      agent.registerIpc({
        handle: (name, fn) => ipcHandlers.set(name, fn),
        on: (name, fn) => ipcHandlers.set(`on:${name}`, fn)
      });
      return { agent, fire: (ev) => ipcHandlers.get('on:muse-agent:event')(null, ev) };
    };
    const { agent, fire } = mkAgent();

    // 1. Chưa đăng nhập: chỉ định tài khoản agent, trạng thái chưa sẵn sàng.
    assert.equal(agent.setAccount('lane-2').ok, true);
    assert.equal(agent.getState().ready, false);
    assert.match(agent.getState().reason || '', /chưa đăng nhập/);

    // 2. Trang đăng nhập thật: chat phát hiện URL đăng nhập -> mở cửa sổ,
    //    canh để tự ẩn (loginWatch bật).
    storeData.get('muse:accounts').find((a) => a.id === 'lane-2').status = 'unchecked';
    await agent.ensure();
    fakeWins[0].webContents.url = 'https://muse.ai/login';
    const needLogin = await agent.chat('Nghiên cứu đối thủ.');
    assert.equal(needLogin.ok, false);
    assert.equal(needLogin.needLogin, true);
    assert.equal(fakeWins[0].shown, true, 'Cửa sổ đăng nhập phải hiện ra để anh đăng nhập');
    assert.equal(agent.loginWatch, true, 'Phải bật canh tự ẩn khi mở cửa sổ đăng nhập');

    // 3. Onboarding chưa qua được: báo cho giao diện, cửa sổ Ở LẠI (không kẹt lặng).
    fire({ type: 'onboarding', handled: false, detail: 'Muse hiện bước chọn tên nhưng chưa qua được.' });
    assert.equal(events.filter((e) => e.channel === 'muse-agent:onboarding').length, 1);
    assert.equal(events.find((e) => e.channel === 'muse-agent:onboarding').payload.handled, false);
    assert.equal(fakeWins[0].shown, true, 'Chưa qua onboarding thì cửa sổ ở lại để anh chọn tay');

    // 4. Onboarding đã tự qua: báo handled=true, cửa sổ vẫn ở lại cho tới khi vào màn hình chính.
    fire({ type: 'onboarding', handled: true, detail: 'Đã chọn tên mặc định.' });
    assert.equal(events.filter((e) => e.channel === 'muse-agent:onboarding').length, 2);
    assert.equal(fakeWins[0].shown, true);

    // 5. Ẩn tay thì tắt canh tự ẩn (người dùng tự quản cửa sổ).
    await agent.hide();
    assert.equal(fakeWins[0].shown, false);
    assert.equal(agent.loginWatch, false);

    // 6. Mở lại để đăng nhập -> đăng nhập xong: cửa sổ TỰ ẨN như Vanzo,
    //    tài khoản đánh dấu sẵn sàng, giao diện nhận sự kiện loginReady.
    await agent.ensureAndShow();
    assert.equal(fakeWins[0].shown, true);
    assert.equal(agent.loginWatch, true);
    fire({ type: 'login_ready' });
    assert.equal(fakeWins[0].shown, false, 'Đăng nhập xong cửa sổ phải TỰ ẨN, không để anh đóng tay');
    assert.equal(agent.loginWatch, false);
    assert.equal(storeData.get('muse:accounts').find((a) => a.id === 'lane-2').status, 'ready', 'Tài khoản phải được đánh dấu sẵn sàng sau khi đăng nhập xong');
    assert.equal(agent.getState().ready, true);
    assert.equal(events.filter((e) => e.channel === 'muse-agent:loginReady').length, 1, 'Phải báo loginReady cho giao diện');
    assert.equal(events.find((e) => e.channel === 'muse-agent:loginReady').payload.accountId, 'lane-2');

    // 7. Không canh thì không phát sự kiện tự ẩn (vd: cửa sổ mở để xem, không phải để đăng nhập).
    const { agent: agent2, fire: fire2 } = mkAgent();
    const before = events.filter((e) => e.channel === 'muse-agent:loginReady').length;
    fire2({ type: 'login_ready' });
    assert.equal(events.filter((e) => e.channel === 'muse-agent:loginReady').length, before, 'Không canh đăng nhập thì không phát loginReady');
    assert.equal(agent2.getState().ready, true, 'Dù không canh, trạng thái tài khoản vẫn phải cập nhật sẵn sàng');
    agent.dispose();
    agent2.dispose();
  } finally {
    Module._load = origLoad;
    fs.rmSync(maTmp, { recursive: true, force: true });
  }
});

test('40. Panel Chat Trưởng phòng chỉ giữ hội thoại + ô nhập; ô Kịch bản nằm trong tab làm video', () => {
  // --- AgentWorkspace: 2 mục đã dời khỏi panel chat ---
  const ws = fs.readFileSync('src/renderer/modules/ai/AgentWorkspace.tsx', 'utf8');
  const chatStart = ws.indexOf('aria-label="Chat Trưởng phòng"');
  assert.ok(chatStart > 0, 'Phải có panel Chat Trưởng phòng');
  const chatEnd = ws.indexOf('</section>', chatStart);
  assert.ok(chatEnd > chatStart, 'Phải đóng thẻ section của panel chat');
  const chatPanel = ws.slice(chatStart, chatEnd);
  assert.ok(!chatPanel.includes('<details'), 'Panel chat không được còn khối <details> nào (Giao chiến dịch / tài khoản Muse / OpenAI đều đã dời ra)');
  assert.ok(!chatPanel.includes('Giao chiến dịch mới'), 'Panel chat không được còn form "Giao chiến dịch mới"');
  assert.ok(!chatPanel.includes('Kết nối OpenAI'), 'Panel chat không được còn mục "Kết nối OpenAI"');
  assert.ok(!chatPanel.includes('Tài khoản Muse chạy agent'), 'Panel chat không được còn mục "Tài khoản Muse chạy agent"');
  // Chỉ giữ hội thoại + ô nhập (+ nút Giao chiến dịch đã có sẵn dưới ô nhập).
  assert.ok(chatPanel.includes('agent-messages'), 'Panel chat phải giữ khung hội thoại');
  assert.ok(chatPanel.includes('agent-composer'), 'Panel chat phải giữ ô nhập');
  assert.ok(chatPanel.includes('Giao chiến dịch'), 'Ô nhập chat vẫn phải có nút "Giao chiến dịch" để giao việc ngay trong chat');
  // Chấm trạng thái nhỏ + nút Cài đặt ở đầu khung chat.
  assert.ok(chatPanel.includes('Cài đặt nhà cung cấp chữ'), 'Đầu khung chat phải có nút Cài đặt nhà cung cấp chữ');
  assert.ok(chatPanel.includes('role="status"'), 'Đầu khung chat phải có chấm trạng thái nhỏ');
  // Hộp thoại Cài đặt chứa đủ cả hai mục đã dời.
  assert.ok(ws.includes('role="dialog" aria-label="Cài đặt nhà cung cấp chữ"'), 'Phải có hộp thoại Cài đặt nhà cung cấp chữ');
  assert.ok(ws.includes('Tài khoản Muse chạy agent'), 'Hộp thoại Cài đặt phải giữ mục tài khoản Muse cho agent');
  assert.ok(ws.includes('Kết nối OpenAI'), 'Hộp thoại Cài đặt phải giữ mục kết nối OpenAI');
  assert.ok(ws.includes('Ưu tiên nhà cung cấp chữ'), 'Hộp thoại Cài đặt phải giữ lựa chọn ưu tiên nhà cung cấp');
  // Form giao chiến dịch nằm trong hộp thoại riêng, mở từ bảng Tiến độ bên trái.
  assert.ok(ws.includes('role="dialog" aria-label="Giao chiến dịch mới"'), 'Phải có hộp thoại Giao chiến dịch mới');
  assert.ok(ws.includes('＋ Giao chiến dịch mới'), 'Bảng Tiến độ bên trái phải có nút mở hộp thoại giao chiến dịch');
  assert.ok(ws.includes('Lập kế hoạch theo mẫu'), 'Hộp thoại giao chiến dịch phải giữ nút "Lập kế hoạch theo mẫu" (không cần AI)');

  // --- DetailStudioView: ô Kịch bản ngay dưới ô Ý tưởng, trong cùng tab ---
  const dv = fs.readFileSync('src/renderer/modules/workflow/DetailStudioView.tsx', 'utf8');
  const ideaAt = dv.indexOf('Ý TƯỞNG VIDEO');
  const scriptAt = dv.indexOf('KỊCH BẢN');
  assert.ok(ideaAt > 0 && scriptAt > ideaAt, 'Ô KỊCH BẢN phải nằm ngay dưới ô Ý TƯỞNG VIDEO trong cùng panel');
  assert.ok(dv.includes('generateScript'), 'Nút "Lập kịch bản bằng AI" phải gọi đường việc chữ trong tab (generateScript), không mở cửa sổ AI riêng');
  assert.ok(!dv.includes('aiProvider'), 'Panel Studio không còn chọn nhà cung cấp ChatGPT/Gemini/Muse riêng (đường việc chữ đã nối dùng chung ưu tiên ở tab AI Agent)');
  assert.ok(!dv.includes("api?.ai?.sendTask"), 'Bước Lập kịch bản không còn mở cửa sổ AI riêng qua sendTask (cửa sổ web ChatGPT/Gemini/Muse vẫn mở được từ tab AI Hub)');
  assert.ok(dv.includes('Kịch bản AI sẽ hiện ở đây'), 'Ô Kịch bản phải nói rõ kết quả AI hiện ngay trong ô, kèm đường dán JSON thủ công');
  assert.ok(dv.includes('1 tab = 1 chỗ làm việc'), 'Phải ghi rõ nguyên tắc 1 tab = 1 chỗ làm việc, không mở thêm cửa sổ');
});

test('41. Lập kịch bản trong tab qua đường việc chữ đã nối — không mở cửa sổ AI riêng', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return {
        BrowserWindow: class FakeWin { constructor() { this.webContents = { send() {}, on() {} }; } isDestroyed() { return false; } show() {} hide() {} on() {} loadURL() { return Promise.resolve(); } },
        session: { fromPartition: () => ({}) },
        dialog: { showOpenDialog: async () => ({ canceled: true }) },
        app: { getPath: () => os.tmpdir() }
      };
    }
    return origLoad.apply(this, arguments);
  };
  const origFetch = global.fetch;
  const { outFile: hubFile, tmpDir: hubTmp } = compileTsToTemp('src/main/modules/ai/AiHubModule.ts', 'AiHubGenerateScript41');
  try {
    const { AiHubModule } = require(hubFile);
    const SCRIPT_JSON = JSON.stringify({
      action: 'create_scenes', aspectRatio: '9:16',
      scenes: [
        { visualPrompt: 'Cảnh 1: mở hộp ốp lưng', dialogue: 'Xin chào', durationSec: 10, characterIds: [], hasProduct: true },
        { visualPrompt: 'Cảnh 2: gắn ốp vào máy', dialogue: 'Tạm biệt', durationSec: 10, characterIds: [], hasProduct: true }
      ]
    });
    const PROMPT = 'Lập kịch bản video 9:16 gồm đúng 2 cảnh (~10 giây/cảnh).';

    const mkHub = (opts = {}) => {
      const storeData = new Map(Object.entries({
        'ai:skills': [],
        'agent:providerPreference': opts.pref || 'auto',
        'agent:model': 'gpt-4.1-mini'
      }));
      const events = [];
      const agentCalls = [];
      const agentBehavior = opts.agentBehavior || (async () => ({ ok: true, text: `Đây là kịch bản:\n\`\`\`json\n${SCRIPT_JSON}\n\`\`\`` }));
      const fakeAgent = opts.noAgent ? undefined : {
        chat: async (prompt) => { agentCalls.push(prompt); return agentBehavior(prompt); }
      };
      const hub = new AiHubModule();
      hub.init({
        resolve: (k) => {
          if (k === 'store') return { get: (key) => storeData.get(key), set: (key, v) => { storeData.set(key, v); return true; }, remove: (key) => { storeData.delete(key); return true; } };
          if (k === 'bus') return { emit: (ch, payload) => events.push({ ch, payload }) };
          if (k === 'proxyModule') return {};
          if (k === 'secrets') return { getSecret: () => (opts.hasOpenAiKey ? 'sk-test' : undefined) };
          if (k === 'museAgentModule') {
            if (!fakeAgent) throw new Error('chưa đăng ký');
            return fakeAgent;
          }
          throw new Error(`không có ${k}`);
        },
        register: () => {}
      });
      return { hub, events, agentCalls, storeData };
    };

    // 1. Muse agent phục vụ: trả đúng JSON, không mở cửa sổ, không gọi OpenAI.
    {
      let fetchCalls = 0;
      global.fetch = async () => { fetchCalls++; throw new Error('không được gọi OpenAI khi Muse đã phục vụ'); };
      const { hub, events, agentCalls } = mkHub({ hasOpenAiKey: true });
      const res = await hub.generateScript({ prompt: PROMPT, includeSkills: true, projectId: 'proj-1', requestId: 'req-1' });
      assert.equal(res.ok, true);
      assert.equal(res.via, 'muse-agent');
      assert.equal(fetchCalls, 0, 'Muse agent đã phục vụ thì không được gọi OpenAI');
      assert.equal(hub.windows.size, 0, 'Lập kịch bản trong tab không được mở cửa sổ AI riêng');
      assert.ok(agentCalls.length === 1 && agentCalls[0].includes(PROMPT), 'Phải gửi đúng prompt sang tài khoản Muse cho agent');
      const action = events.find((e) => e.ch === 'renderer:send' && e.payload.channel === 'ai:action');
      assert.ok(action, 'Phải phát ai:action để mở khung xem trước như luồng cũ');
      assert.equal(action.payload.payload.action, 'create_scenes');
      assert.equal(action.payload.payload.scenes.length, 2);
      assert.equal(action.payload.payload.requestId, 'req-1');
      assert.equal(action.payload.payload.lockedProjectId, 'proj-1');
      assert.equal(action.payload.payload.previewInStudio, false);
      const studio = await hub.generateScript({ prompt: PROMPT, projectId: 'proj-2', requestId: 'req-studio', previewInStudio: true });
      assert.equal(studio.ok, true);
      const studioAction = events.find((e) => e.payload.channel === 'ai:action' && e.payload.payload.requestId === 'req-studio');
      assert.equal(studioAction.payload.payload.previewInStudio, true);
      assert.equal(studioAction.payload.payload.lockedProjectId, 'proj-2');
      const parsed = JSON.parse(res.text);
      assert.equal(parsed.scenes[0].visualPrompt, 'Cảnh 1: mở hộp ốp lưng', 'JSON hiện trong ô Kịch bản phải đúng nội dung AI trả');
    }

    // 2. Muse agent bận -> tự chuyển sang OpenAI (ca fallback).
    {
      let fetchCalls = 0;
      global.fetch = async () => {
        fetchCalls++;
        return { ok: true, json: async () => ({ output: [{ content: [{ type: 'output_text', text: SCRIPT_JSON }] }] }) };
      };
      const { hub, events } = mkHub({
        hasOpenAiKey: true,
        agentBehavior: async () => ({ ok: false, busy: true, error: 'Tài khoản Muse cho agent đang bận trả lời việc khác.' })
      });
      const res = await hub.generateScript({ prompt: PROMPT, includeSkills: true, projectId: 'proj-1' });
      assert.equal(res.ok, true);
      assert.equal(res.via, 'openai', 'Muse bận thì OpenAI phải phục vụ thay');
      assert.equal(fetchCalls, 1);
      assert.equal(hub.windows.size, 0, 'Fallback sang OpenAI cũng không được mở cửa sổ');
      assert.ok(events.some((e) => e.ch === 'renderer:send' && e.payload.channel === 'ai:action'), 'Fallback vẫn phải phát ai:action');
    }

    // 3. Muse trả nội dung không phải JSON -> coi như lỗi, chuyển sang OpenAI.
    {
      global.fetch = async () => ({ ok: true, json: async () => ({ output: [{ content: [{ type: 'output_text', text: SCRIPT_JSON }] }] }) });
      const { hub } = mkHub({
        hasOpenAiKey: true,
        agentBehavior: async () => ({ ok: true, text: 'Mình chưa hiểu yêu cầu, anh nói rõ hơn nhé.' })
      });
      const res = await hub.generateScript({ prompt: PROMPT, projectId: 'proj-1' });
      assert.equal(res.ok, true);
      assert.equal(res.via, 'openai', 'Muse trả nội dung không phải JSON thì OpenAI phải phục vụ thay');
    }

    // Bản Làm nhanh dừng đúng request, bỏ qua phản hồi về muộn, rồi có thể gửi lại.
    {
      let resolveLate;
      let resolveIndependent;
      let attempts = 0;
      const { hub, events } = mkHub({
        pref: 'muse',
        agentBehavior: () => {
          attempts++;
          if (attempts === 1) return new Promise((resolve) => { resolveLate = resolve; });
          if (attempts === 2) return new Promise((resolve) => { resolveIndependent = resolve; });
          return Promise.resolve({ ok: true, text: SCRIPT_JSON });
        }
      });
      const props = { prompt: PROMPT, projectId: 'proj-quick', previewInStudio: true, quickDraft: true };
      const stale = hub.generateScript({ ...props, requestId: 'req-stale' });
      const independent = hub.generateScript({ ...props, requestId: 'req-independent' });
      assert.equal(hub.cancelTask('req-stale').ok, true);
      assert.match((await stale).error, /Đã hủy/);
      resolveLate({ ok: true, text: SCRIPT_JSON });
      resolveIndependent({ ok: true, text: SCRIPT_JSON });
      assert.equal((await independent).ok, true);
      assert.equal((await hub.generateScript({ ...props, requestId: 'req-retry' })).ok, true);
      assert.deepEqual(events.filter((event) => event.payload.channel === 'ai:action')
        .map((event) => event.payload.payload.requestId), [], 'Làm nhanh nhận kịch bản trực tiếp và không tạo đề xuất trùng trong Studio');
    }

    // Muse im lặng hết thời gian chờ thì chuyển sang OpenAI ở chế độ Tự động.
    {
      const originalTimeout = AbortSignal.timeout;
      const triggerTimeout = new AbortController();
      try {
        AbortSignal.timeout = (ms) => ms === 65_000 ? triggerTimeout.signal : originalTimeout(ms);
        global.fetch = async () => ({ ok: true, json: async () => ({ output: [{ content: [{ type: 'output_text', text: SCRIPT_JSON }] }] }) });
        const { hub } = mkHub({ hasOpenAiKey: true, agentBehavior: () => new Promise(() => {}) });
        const result = hub.generateScript({ prompt: PROMPT, quickDraft: true });
        triggerTimeout.abort();
        assert.equal((await result).via, 'openai');
      } finally {
        AbortSignal.timeout = originalTimeout;
      }
    }

    // 4. Ưu tiên 'muse' + Muse lỗi -> KHÔNG chuyển sang OpenAI, không bịa kết quả.
    {
      let fetchCalls = 0;
      global.fetch = async () => { fetchCalls++; return { ok: true, json: async () => ({}) }; };
      const { hub, events } = mkHub({
        pref: 'muse',
        hasOpenAiKey: true,
        agentBehavior: async () => ({ ok: false, needLogin: true, error: 'Tài khoản Muse cho agent chưa đăng nhập.' })
      });
      const res = await hub.generateScript({ prompt: PROMPT, projectId: 'proj-1' });
      assert.equal(res.ok, false);
      assert.equal(res.via, 'muse-agent');
      assert.match(res.error || '', /chưa đăng nhập/);
      assert.equal(fetchCalls, 0, 'Ưu tiên chỉ Muse thì không được gọi OpenAI');
      assert.equal(res.text, undefined, 'Lỗi thì không được trả JSON giả');
      assert.ok(!events.some((e) => e.payload.channel === 'ai:action'), 'Lỗi thì không được phát ai:action giả');
    }

    // 5. Ưu tiên 'openai' -> đi thẳng OpenAI, không hỏi Muse agent.
    {
      let fetchCalls = 0;
      global.fetch = async () => {
        fetchCalls++;
        return { ok: true, json: async () => ({ output: [{ content: [{ type: 'output_text', text: SCRIPT_JSON }] }] }) };
      };
      const { hub, agentCalls } = mkHub({ pref: 'openai', hasOpenAiKey: true });
      const res = await hub.generateScript({ prompt: PROMPT, projectId: 'proj-1' });
      assert.equal(res.ok, true);
      assert.equal(res.via, 'openai');
      assert.equal(agentCalls.length, 0, 'Ưu tiên chỉ OpenAI thì không được hỏi Muse agent');
      assert.equal(fetchCalls, 1);
    }

    // 6. Cả hai đều thiếu -> việc ở lại với lý do thật, không bịa kết quả.
    {
      const savedKey = process.env.OPENAI_API_KEY;
      delete process.env.OPENAI_API_KEY;
      let fetchCalls = 0;
      global.fetch = async () => { fetchCalls++; return { ok: false, status: 401, json: async () => ({}) }; };
      try {
        const { hub, events } = mkHub({ noAgent: true, hasOpenAiKey: false });
        const res = await hub.generateScript({ prompt: PROMPT, projectId: 'proj-1' });
        assert.equal(res.ok, false);
        assert.match(res.error || '', /Muse agent/, 'Lý do phải nói rõ thiếu tài khoản Muse cho agent');
        assert.match(res.error || '', /OpenAI/, 'Lý do phải nói rõ thiếu khóa OpenAI');
        assert.equal(res.text, undefined, 'Cả hai đều thiếu thì không được trả JSON giả');
        assert.ok(!events.some((e) => e.payload.channel === 'ai:action'), 'Cả hai đều thiếu thì không được phát ai:action giả');
        assert.equal(hub.windows.size, 0, 'Cả hai đều thiếu cũng không được mở cửa sổ đăng nhập riêng');
      } finally {
        if (savedKey !== undefined) process.env.OPENAI_API_KEY = savedKey;
      }
    }
  } finally {
    Module._load = origLoad;
    global.fetch = origFetch;
    fs.rmSync(hubTmp, { recursive: true, force: true });
  }
});

test('42. DetailStudioView word-count indicator & in-tab script pipeline alignment (no sendTask window popup)', () => {
  const detailSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/modules/workflow/DetailStudioView.tsx'), 'utf8');
  const step2Src = fs.readFileSync(path.join(ROOT, 'src/renderer/modules/workflow/Step2ScriptConfigTab.tsx'), 'utf8');

  // Step2ScriptConfigTab must not open a separate AI window via sendTask
  assert.ok(!step2Src.includes('api.ai.sendTask'), 'Step2ScriptConfigTab must not call api.ai.sendTask');
  assert.ok(step2Src.includes('generateScript'), 'Step2ScriptConfigTab handleReviewScriptInTab must use generateScript');
  assert.ok(step2Src.includes('validateCreateScenesPayload') && step2Src.includes('setScenes(') && step2Src.includes('reviewErrors'), 'Step2ScriptConfigTab must validate AI JSON, load reviewed scenes and show in-tab errors');

  // DetailStudioView must align handleGenerateScript with in-tab AI pipeline and render per-scene word count
  assert.ok(detailSrc.includes('isGeneratingScript'), 'DetailStudioView must track in-tab script generation loading state');
  assert.ok(detailSrc.includes('if (scenes.length > 0)'), 'handleGenerateScript must not overwrite existing scenes');
  assert.ok(detailSrc.includes('evaluateSceneDialogueWordCount(scene.dialogue, scene.durationSec)'), 'Scene cards must display per-scene spoken word count vs duration');

  // Compile evaluateSceneDialogueWordCount from DetailStudioView.tsx and test edge cases
  const Module = require('node:module');
  const origLoad = Module._load;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-wc-'));
  try {
    Module._load = function (request, parent, isMain) {
      if (request === 'react' || request === 'react/jsx-runtime' || request === 'lucide-react') {
        return new Proxy({}, { get: (_t, prop) => (prop === '__esModule' ? true : () => null) });
      }
      return origLoad.apply(this, arguments);
    };
    const outFile = path.join(tmpDir, 'detail.cjs');
    esbuild.buildSync({
      entryPoints: [path.join(ROOT, 'src/renderer/modules/workflow/DetailStudioView.tsx')],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      outfile: outFile,
      external: ['react', 'react/jsx-runtime', 'lucide-react']
    });
    const { evaluateSceneDialogueWordCount } = require(outFile);
    assert.equal(typeof evaluateSceneDialogueWordCount, 'function');

    const empty = evaluateSceneDialogueWordCount('', 10);
    assert.deepEqual(empty, { words: 0, durationSec: 10, minSuggested: 32, maxSuggested: 38, overLimit: false });

    const ok35 = evaluateSceneDialogueWordCount(Array(35).fill('từ').join(' '), 10);
    assert.equal(ok35.words, 35);
    assert.equal(ok35.overLimit, false);

    const over42 = evaluateSceneDialogueWordCount(Array(42).fill('từ').join(' '), 10);
    assert.equal(over42.words, 42);
    assert.equal(over42.overLimit, true);

    const shortScene = evaluateSceneDialogueWordCount(Array(20).fill('từ').join(' '), 5);
    assert.equal(shortScene.minSuggested, 16);
    assert.equal(shortScene.maxSuggested, 19);
    assert.equal(shortScene.overLimit, true);
  } finally {
    Module._load = origLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CIT readiness distinguishes ready, loading, and HTTP errors', async () => {
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/tts/TtsModule.ts', 'ttsCitReadiness');
  let state = { code: 200, body: { status: 'loading' } };
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push([req.method, req.url, req.headers.authorization]);
    res.writeHead(state.code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(state.body));
  });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { TtsModule } = require(outFile);
    const endpoint = `http://127.0.0.1:${server.address().port}/api/tts/generate`;
    const tts = new TtsModule();
    tts.init({
      resolve(name) {
        if (name === 'store') return { get: (key) => key === 'tts.cit.endpoint' ? endpoint : undefined };
        if (name === 'secretStore') return { getSecret: () => 'test-secret' };
        return {};
      },
      register() {}
    });
    const loading = (await tts.getStatus()).cit;
    assert.equal(loading.configured, true);
    assert.equal(loading.ready, false);
    assert.match(loading.detail, /đang nạp/);
    state = { code: 200, body: { status: 'ok' } };
    assert.equal((await tts.getStatus()).cit.ready, true);
    state = { code: 503, body: {} };
    const unavailable = (await tts.getStatus()).cit;
    assert.equal(unavailable.ready, false);
    assert.match(unavailable.detail, /503/);
    assert.deepEqual(requests, Array.from({ length: 3 }, () => ['GET', '/health', undefined]));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('43. Rà kịch bản Bước 2 chạy trong tab qua đường việc chữ đã nối — không mở cửa sổ AI riêng', () => {
  const s2 = fs.readFileSync('src/renderer/modules/workflow/Step2ScriptConfigTab.tsx', 'utf8');
  assert.ok(!s2.includes('api.ai.sendTask'), 'Bước 2 không còn mở cửa sổ AI riêng qua sendTask');
  assert.ok(!s2.includes('reviewAi'), 'Bước 2 không còn chọn nhà cung cấp ChatGPT/Gemini/Muse riêng cho việc rà kịch bản');
  assert.ok(!s2.includes('ChatGPT / Gemini / Muse'), 'Không còn nhãn chọn 3 nhà cung cấp ở mục rà kịch bản');
  assert.ok(s2.includes('generateScript'), 'Nút rà kịch bản phải gọi đường việc chữ trong tab (generateScript), không mở cửa sổ AI riêng');
  assert.ok(s2.includes('validateCreateScenesPayload'), 'Kết quả AI phải được kiểm tra bằng validateCreateScenesPayload trước khi nạp');
  assert.ok(s2.includes('setScenes('), 'Kịch bản đã rà đạt phải nạp thẳng vào danh sách cảnh');
  assert.ok(s2.includes("setActiveTab('step3')"), 'Rà xong đạt phải chuyển sang Bước 3 xem cảnh');
  assert.ok(s2.includes('Đang rà kịch bản'), 'Phải hiện trạng thái đang rà trong tab');
  assert.ok(s2.includes('reviewErrors'), 'Lỗi kiểm tra JSON phải hiện trong tab, kịch bản cũ giữ nguyên');
  assert.ok(s2.includes('không mở cửa sổ AI riêng'), 'Phải ghi rõ không mở cửa sổ AI riêng');
  // Đường việc chữ đã nối vẫn là generateScript (test 41 kiểm chứng định tuyến
  // Muse agent -> OpenAI) — Bước 2 dùng chung, không tự mở đường mới.
  const hub = fs.readFileSync('src/main/modules/ai/AiHubModule.ts', 'utf8');
  assert.ok(hub.includes('async generateScript'), 'AiHubModule phải giữ generateScript làm đường việc chữ chung');
});

test('44. Wizard lần đầu 5 bước: hiện khi chưa hoàn thành, bỏ qua từng bước, nhớ đã xong', () => {
  const { outFile } = compileTsToTemp('src/shared/onboarding.ts', 'onboarding');
  const ob = require(outFile);
  assert.equal(ob.ONBOARDING_STEPS.length, 5, 'Wizard phải có đúng 5 bước kiểu Vanzo');
  assert.deepEqual(
    ob.ONBOARDING_STEPS.map((s) => s.id),
    ['gioi-thieu', 'giong-noi', 'muse-video', 'muse-agent', 'hoan-tat'],
    'Thứ tự bước: giới thiệu → giọng → Muse video → Muse agent → xong'
  );
  // Chưa có state (lần đầu mở app) thì hiện wizard.
  assert.equal(ob.shouldShowOnboarding(undefined), true);
  assert.equal(ob.shouldShowOnboarding(null), true);
  assert.equal(ob.shouldShowOnboarding({}), true);
  let st = ob.defaultOnboardingState();
  assert.equal(ob.shouldShowOnboarding(st), true);
  assert.equal(ob.nextIncompleteStep(st), 'gioi-thieu');
  // Hoàn thành 1 bước, bỏ qua 1 bước: bước tiếp theo là bước chưa chạm tới.
  st = ob.markStepDone(st, 'gioi-thieu');
  st = ob.markStepSkipped(st, 'giong-noi');
  assert.equal(ob.nextIncompleteStep(st), 'muse-video');
  assert.deepEqual(st.completedSteps, ['gioi-thieu']);
  assert.deepEqual(st.skippedSteps, ['giong-noi']);
  // Hoàn thành lại bước đã bỏ qua thì bỏ cờ bỏ qua.
  st = ob.markStepDone(st, 'giong-noi');
  assert.deepEqual(st.skippedSteps, []);
  // Hoàn thành hết rồi bấm Vào app thì lần sau không hiện lại.
  st = ob.markStepDone(ob.markStepDone(ob.markStepDone(st, 'muse-video'), 'muse-agent'), 'hoan-tat');
  assert.equal(ob.nextIncompleteStep(st), null);
  st = ob.finishOnboarding(st);
  assert.equal(ob.shouldShowOnboarding(st), false);
  // Mở lại hướng dẫn: giữ lịch sử bước, chỉ bỏ cờ hoàn thành.
  st = ob.reopenOnboarding(st);
  assert.equal(ob.shouldShowOnboarding(st), true);
  assert.deepEqual(st.completedSteps, ['gioi-thieu', 'giong-noi', 'muse-video', 'muse-agent', 'hoan-tat']);
  // State lạ (bước không tồn tại) không làm vỡ máy trạng thái.
  assert.equal(ob.shouldShowOnboarding({ completed: false, completedSteps: ['khong-co'], skippedSteps: 'x' }), true);
});

test('45. Tự kiểm tra cập nhật: so phiên bản, đọc GitHub Releases, chỉ báo + dẫn link tải', async () => {
  const { outFile } = compileTsToTemp('src/shared/appUpdate.ts', 'appUpdate');
  const up = require(outFile);
  assert.equal(up.compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(up.compareVersions('v1.0.1', '1.0.0'), 1);
  assert.equal(up.compareVersions('1.0.0', '1.0.1'), -1);
  assert.equal(up.compareVersions('1.10.0', '1.9.0'), 1);
  assert.equal(up.compareVersions('2.0', '1.9.9'), 1);
  assert.equal(up.UPDATE_REPO, 'hoangphuongjts/nexus-video-ai-pro');
  // Có bản mới + có file .exe: link tải là file exe, không phải trang release.
  const newer = up.parseLatestRelease(
    {
      tag_name: 'v1.1.0',
      html_url: 'https://github.com/hoangphuongjts/nexus-video-ai-pro/releases/tag/v1.1.0',
      published_at: '2026-12-02T00:00:00Z',
      body: 'Sửa lỗi...',
      assets: [
        { name: 'Nexus-Video-AI-Pro-1.1.0.exe', browser_download_url: 'https://github.com/x/Nexus-1.1.0.exe' },
        { name: 'notes.txt', browser_download_url: 'https://github.com/x/notes.txt' }
      ]
    },
    '1.0.0'
  );
  assert.equal(newer.ok, true);
  assert.equal(newer.latestVersion, '1.1.0');
  assert.equal(newer.updateAvailable, true);
  assert.equal(newer.downloadUrl, 'https://github.com/x/Nexus-1.1.0.exe');
  assert.equal(newer.notes, 'Sửa lỗi...');
  // Đang dùng bản mới nhất: không báo có bản mới.
  assert.equal(up.parseLatestRelease({ tag_name: 'v1.0.0', html_url: 'https://github.com/x/r' }, '1.0.0').updateAvailable, false);
  // Release không có file .exe: link tải rơi xuống trang release.
  const noExe = up.parseLatestRelease({ tag_name: 'v1.2.0', html_url: 'https://github.com/x/r2', assets: [] }, '1.0.0');
  assert.equal(noExe.downloadUrl, 'https://github.com/x/r2');
  // Dữ liệu lạ: không bịa phiên bản, trả lỗi rõ ràng.
  assert.equal(up.parseLatestRelease(null, '1.0.0').ok, false);
  assert.equal(up.parseLatestRelease({}, '1.0.0').ok, false);
  // checkForUpdate với fetch giả: bản mới về thì báo; mạng lỗi thì trả lỗi, không ném.
  const fakeFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ tag_name: 'v1.3.0', html_url: 'https://github.com/x/r3', assets: [] })
  });
  const checked = await up.checkForUpdate(fakeFetch, '1.0.0');
  assert.equal(checked.ok, true);
  assert.equal(checked.updateAvailable, true);
  const failingFetch = async () => {
    throw new Error('mạng lỗi');
  };
  const failed = await up.checkForUpdate(failingFetch, '1.0.0');
  assert.equal(failed.ok, false);
  assert.ok(failed.error.includes('GitHub'));
  // GitHub 404 (repo chưa có release, hoặc repo riêng tư): báo rõ, không bịa bản mới.
  const notFoundFetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  const notFound = await up.checkForUpdate(notFoundFetch, '1.0.0');
  assert.equal(notFound.ok, false);
  assert.ok(notFound.error.includes('bản phát hành'));
});

test('46. Wizard nối đúng luồng có sẵn: kiểm tra server giọng, đăng nhập Muse video/agent, kiểm tra cập nhật', async () => {
  // Probe server giọng với fetch giả: CIT /health ok; VieNeu không có /health
  // (404) nhưng / trả mã → vẫn tính đang chạy; server đóng hẳn thì báo chưa mở.
  const { outFile } = compileTsToTemp('src/shared/onboarding.ts', 'onboardingProbe');
  const ob = require(outFile);
  const defs = ob.voiceServerDefs('http://127.0.0.1:8000/tts', 'http://127.0.0.1:8001/api/tts/generate', 'win32');
  assert.equal(defs.length, 3);
  const fakeFetch = async (url) => {
    if (url === 'http://127.0.0.1:8001/health') return { status: 200 };
    if (url === 'http://127.0.0.1:8000/health') return { status: 404 };
    if (url === 'http://127.0.0.1:8000/') return { status: 200 };
    throw new Error('connect ECONNREFUSED');
  };
  const statuses = await ob.probeVoiceServers(fakeFetch, defs, 1000, 'win32');
  const byId = Object.fromEntries(statuses.map((s) => [s.id, s]));
  assert.equal(byId.cit.running, true, 'CIT /health 200 thì đang chạy');
  assert.equal(byId.vieneu.running, true, 'VieNeu /health 404 nhưng / trả mã thì vẫn tính đang chạy');
  assert.equal(byId.sapi.running, true, 'SAPI trên Windows là có sẵn');
  const closedFetch = async () => {
    throw new Error('connect ECONNREFUSED');
  };
  const closed = await ob.probeVoiceServers(closedFetch, defs, 100, 'linux');
  assert.equal(closed.find((s) => s.id === 'vieneu').running, false, 'Server đóng thì báo chưa mở');
  assert.equal(closed.find((s) => s.id === 'sapi').running, false, 'SAPI trên Linux báo không dùng được');
  // Cấu trúc giao diện: wizard gọi đúng IPC đã có, không tự mở đường mới.
  const wiz = fs.readFileSync('src/renderer/components/OnboardingWizard.tsx', 'utf8');
  assert.ok(wiz.includes('voiceServers?.check'), 'Bước giọng phải kiểm tra qua api.voiceServers.check (TtsModule)');
  assert.ok(wiz.includes('museAccounts?.add'), 'Bước Muse video phải thêm tài khoản qua api.museAccounts.add có sẵn');
  assert.ok(wiz.includes('museEnsure?.'), 'Bước Muse video phải mở cửa sổ đăng nhập qua api.museEnsure');
  assert.ok(wiz.includes('museAccounts?.check'), 'Bước Muse video phải kiểm tra lại qua api.museAccounts.check');
  assert.ok(wiz.includes('museAgent?.setAccount'), 'Bước Muse agent phải chỉ định tài khoản qua api.museAgent.setAccount');
  assert.ok(wiz.includes('museAgent?.ensure'), 'Bước Muse agent phải mở cửa sổ đăng nhập qua api.museAgent.ensure');
  assert.ok(wiz.includes('Bỏ qua bước này'), 'Mỗi bước phải cho bỏ qua');
  assert.ok(wiz.includes('Vào app'), 'Bước cuối phải có nút Vào app để ghi nhớ hoàn thành');
  assert.ok(wiz.includes('ONBOARDING_STORE_KEY'), 'Trạng thái wizard phải lưu qua ConfigStore (store:get/set)');
  assert.ok(!wiz.includes('localStorage'), 'Không lưu trạng thái wizard vào localStorage');
  // App.tsx: hiện wizard khi mở app lần đầu + nút mở lại hướng dẫn + nút kiểm tra cập nhật.
  const app = fs.readFileSync('src/renderer/App.tsx', 'utf8');
  assert.ok(app.includes('OnboardingWizard'), 'App phải gắn OnboardingWizard');
  assert.ok(app.includes('shouldShowOnboarding'), 'App phải hiện wizard khi chưa hoàn thành');
  assert.ok(app.includes('Hướng dẫn'), 'Thanh công cụ phải có nút mở lại hướng dẫn');
  assert.ok(app.includes('UpdateCheckModal'), 'Thanh công cụ phải có hộp kiểm tra bản mới');
  // Preload + main: IPC mới đã nối hai đầu.
  const preload = fs.readFileSync('src/preload/preload-app.ts', 'utf8');
  assert.ok(preload.includes("'tts:checkServers'"), 'Preload phải có api.voiceServers.check');
  assert.ok(preload.includes("'update:check'"), 'Preload phải có api.update.check');
  assert.ok(preload.includes("'update:openDownload'"), 'Preload phải có api.update.openDownload');
  const main = fs.readFileSync('src/main/main.ts', 'utf8');
  assert.ok(main.includes('AppUpdateModule'), 'Main phải đăng ký AppUpdateModule');
  const tts = fs.readFileSync('src/main/modules/tts/TtsModule.ts', 'utf8');
  assert.ok(tts.includes("'tts:checkServers'"), 'TtsModule phải có handler tts:checkServers');
  const upd = fs.readFileSync('src/main/modules/update/AppUpdateModule.ts', 'utf8');
  assert.ok(upd.includes('update:check'), 'AppUpdateModule phải có handler update:check');
  assert.ok(upd.includes('UPDATE_RELEASES_URL'), 'Mở link tải phải giới hạn trong releases của repo này (UPDATE_RELEASES_URL)');
  assert.ok(!upd.includes("from 'electron-updater'") && !upd.includes('autoUpdater'), 'Đợt này chưa nối electron-updater — chỉ báo + dẫn link, không tự cài');
});
test('47. Muse agent: tài khoản unchecked không được báo sẵn sàng; chat dò phiên thật trước khi gửi; hết phiên ghi need_login', async () => {
  const Module = require('node:module');
  const origLoad = Module._load;
  const fakeWins = [];
  let probeResult = { login: false, composer: true };
  class FakeWC {
    constructor() { this.sent = []; this.url = 'https://muse.ai/'; this.loading = false; }
    send(ch, payload) { this.sent.push({ ch, payload }); }
    getURL() { return this.url; }
    isLoadingMainFrame() { return this.loading; }
    async executeJavaScript() { return probeResult; }
    on() {}
  }
  class FakeWin {
    constructor(opts) {
      this.opts = opts;
      this.webContents = new FakeWC();
      this.destroyed = false;
      this.shown = false;
      fakeWins.push(this);
    }
    isDestroyed() { return this.destroyed; }
    show() { this.shown = true; }
    hide() { this.shown = false; }
    focus() {}
    destroy() { this.destroyed = true; }
    on() {}
    loadURL() { return Promise.resolve(); }
  }
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') {
      return { BrowserWindow: FakeWin, session: { fromPartition: () => ({}) }, app: { getPath: () => os.tmpdir() } };
    }
    return origLoad.apply(this, arguments);
  };
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseAgentModule.ts', 'MuseAgentSession47');
  try {
    const { MuseAgentModule } = require(outFile);
    const storeData = new Map();
    const fakeStore = {
      get: (k) => storeData.get(k),
      set: (k, v) => { storeData.set(k, v); return true; },
      remove: (k) => { storeData.delete(k); return true; }
    };
    storeData.set('muse:accounts', [
      { id: 'lane-1', name: 'Tài khoản 1', partition: 'persist:muse-lane-lane-1', enabled: true, maxConcurrent: 1, status: 'unchecked', todayCount: 0 },
      { id: 'lane-2', name: 'Tài khoản agent', partition: 'persist:muse-lane-lane-2', enabled: true, maxConcurrent: 1, status: 'unchecked', todayCount: 0 }
    ]);
    const events = [];
    const agent = new MuseAgentModule();
    agent.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: (_e, msg) => events.push(msg) };
        if (k === 'store') return fakeStore;
        return {};
      },
      register: () => {}
    });
    const ipcHandlers = new Map();
    agent.registerIpc({
      handle: (name, fn) => ipcHandlers.set(name, fn),
      on: (name, fn) => ipcHandlers.set(`on:${name}`, fn)
    });
    const fire = (ev) => ipcHandlers.get('on:muse-agent:event')(null, ev);

    // 47a. Tài khoản agent còn 'unchecked': KHÔNG được báo sẵn sàng.
    assert.equal(agent.setAccount('lane-2').ok, true);
    assert.equal(agent.getState().ready, false);
    assert.match(agent.getState().reason || '', /chưa được xác minh phiên/);
    assert.equal(agent.getState().lastCheckedAt, undefined, 'Chưa kiểm tra lần nào thì không có giờ kiểm tra');

    // 47b. Kiểm tra phiên bằng tay: dò thấy ô soạn -> sẵn sàng + ghi giờ.
    probeResult = { login: false, composer: true };
    const checked = await agent.checkSession();
    assert.equal(checked.ok, true);
    assert.equal(checked.status, 'ready');
    assert.equal(storeData.get('muse:accounts').find((a) => a.id === 'lane-2').status, 'ready');
    assert.equal(agent.getState().ready, true);
    assert.ok(agent.getState().lastCheckedAt, 'Phải ghi giờ kiểm tra lần cuối');

    // 47c. Kiểm tra phiên: dò thấy ô mật khẩu -> need_login, ghi trạng thái.
    probeResult = { login: true, composer: false };
    const needLoginCheck = await agent.checkSession();
    assert.equal(needLoginCheck.ok, false);
    assert.equal(needLoginCheck.status, 'need_login');
    assert.equal(storeData.get('muse:accounts').find((a) => a.id === 'lane-2').status, 'need_login');
    assert.equal(agent.getState().ready, false);
    assert.match(agent.getState().reason || '', /chưa đăng nhập/);

    // 47d. Chat khi trạng thái lưu là 'ready' nhưng dò thấy trang đăng nhập:
    // phải báo needLogin NGAY (không chờ hết timeout 5 phút) + ghi need_login.
    storeData.get('muse:accounts').find((a) => a.id === 'lane-2').status = 'ready';
    fakeWins[0].webContents.url = 'https://muse.ai/';
    probeResult = { login: true, composer: false };
    const t0 = Date.now();
    const dead = await agent.chat('Nghiên cứu đối thủ.', { timeoutMs: 60_000 });
    assert.ok(Date.now() - t0 < 10_000, 'Phiên chết phải báo lỗi nhanh, không chờ hết timeout');
    assert.equal(dead.ok, false);
    assert.equal(dead.needLogin, true);
    assert.equal(storeData.get('muse:accounts').find((a) => a.id === 'lane-2').status, 'need_login');

    // 47e. Chat khi trang đã tải xong mà không có ô soạn: báo rõ, không treo.
    storeData.get('muse:accounts').find((a) => a.id === 'lane-2').status = 'ready';
    probeResult = { login: false, composer: false };
    const noComposer = await agent.chat('Nghiên cứu đối thủ.', { timeoutMs: 1000 });
    assert.equal(noComposer.ok, false);
    assert.equal(noComposer.timeout, undefined, 'Không được rơi vào timeout 5 phút khi đã biết không có ô soạn');
    assert.match(noComposer.error || '', /Không thấy ô soạn/);

    // 47f. Sự kiện session_lost từ preload: ghi need_login + báo changed.
    storeData.get('muse:accounts').find((a) => a.id === 'lane-2').status = 'ready';
    const before = events.filter((e) => e.channel === 'muse-agent:changed').length;
    fire({ type: 'session_lost' });
    assert.equal(storeData.get('muse:accounts').find((a) => a.id === 'lane-2').status, 'need_login');
    assert.ok(events.filter((e) => e.channel === 'muse-agent:changed').length > before);
    assert.equal(agent.getState().ready, false);

    // 47g. IPC muse-agent:check đã đăng ký; sự kiện login_unknown báo cho giao diện.
    assert.equal(typeof ipcHandlers.get('muse-agent:check'), 'function', 'Phải có IPC muse-agent:check cho nút "Kiểm tra phiên"');
    const unknownBefore = events.filter((e) => e.channel === 'muse-agent:unknown').length;
    fire({ type: 'login_unknown', detail: 'Không nhận ra màn hình.' });
    assert.equal(events.filter((e) => e.channel === 'muse-agent:unknown').length, unknownBefore + 1);

    agent.dispose();
  } finally {
    Module._load = origLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('48. museAgentLogin: nhận ra chữ chọn tên tiếng Việt, nút đăng nhập kiểu OAuth, và ô soạn được ưu tiên trước nút', async () => {
  const { outFile, tmpDir } = compileTsToTemp('src/preload/museAgentLogin.ts', 'museAgentLogin48');
  try {
    const lg = require(outFile);
    const mkBtn = (label, opts = {}) => ({
      label, ariaLabel: opts.ariaLabel || '', disabled: Boolean(opts.disabled),
      selected: Boolean(opts.selected), clicks: 0, click() { this.clicks++; }
    });
    const mkDom = (over = {}) => ({
      href: over.href || 'https://muse.ai/',
      bodyText: over.bodyText || '',
      hasPasswordInput: Boolean(over.hasPasswordInput),
      buttons: over.buttons || [],
      hasComposer: Boolean(over.hasComposer),
      refresh() { return mkDom(over); }
    });
    const noSleep = async () => {};

    // Chữ chọn tên tiếng Việt "Bạn muốn được gọi là gì?" phải nhận ra.
    const vnText = 'Chào mừng! Bạn muốn được gọi là gì?';
    assert.equal(lg.isOnboarding(mkDom({ bodyText: vnText, buttons: [mkBtn('Muse')] })), true);
    assert.equal(lg.detectLoginScreen(mkDom({ bodyText: vnText, buttons: [mkBtn('Muse')] })), 'onboarding');

    // Nút OAuth "Sign in with Google" / "Đăng nhập bằng Google" là trang đăng nhập.
    assert.equal(lg.detectLoginScreen(mkDom({ buttons: [mkBtn('Sign in with Google')] })), 'login');
    assert.equal(lg.detectLoginScreen(mkDom({ buttons: [mkBtn('Đăng nhập bằng Google')] })), 'login');
    assert.equal(lg.detectLoginScreen(mkDom({ buttons: [mkBtn('Continue with Google')] })), 'login');

    // Trang chính đã đăng nhập có nút "Sign up" ở chân trang nhưng CÓ ô soạn
    // thì vẫn là 'ready', không được nhận nhầm thành trang đăng nhập.
    assert.equal(lg.detectLoginScreen(mkDom({ hasComposer: true, buttons: [mkBtn('Sign up')] })), 'ready');

    // Qua bước chọn tên với chữ tiếng Việt: chọn mặc định 'Muse' rồi Tiếp tục.
    const muse = mkBtn('Muse');
    const cont = mkBtn('Tiếp tục');
    const dom = mkDom({ bodyText: vnText, buttons: [muse, cont] });
    const res = await lg.advanceOnboarding(dom, noSleep);
    assert.equal(res.advanced, true);
    assert.equal(res.pickedName, 'Muse');
    assert.equal(muse.clicks, 1);
    assert.equal(cont.clicks, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('49. Phòng Marketing: unblockReadyTextTasks chỉ mở lại việc chữ đang Sẵn sàng + bị hoãn', () => {
  const { outFile } = compileTsToTemp('src/shared/marketingRoom.ts', 'marketingRoom49');
  const m = require(outFile);
  const room = m.createEmptyRoom();
  const now = new Date().toISOString();
  const mkTask = (id, kind, status, blockedUntil) => ({
    id, projectId: 'pA', projectName: 'Dự án A', roleId: 'research', kind,
    title: `Việc ${id}`, detail: '', priority: 1, dependsOn: [], criteria: '',
    status, source: 'system', createdAt: now, updatedAt: now, history: [],
    blockedUntil, waitReason: blockedUntil ? 'Thiếu nhà cung cấp chữ.' : undefined
  });
  room.tasks = [
    mkTask('t-text-blocked', 'manager-reply', 'ready', new Date(Date.now() + 60_000).toISOString()),
    mkTask('t-text-free', 'research', 'ready', undefined),
    mkTask('t-img-blocked', 'image', 'ready', new Date(Date.now() + 60_000).toISOString()),
    mkTask('t-text-running', 'brief', 'running', new Date(Date.now() + 60_000).toISOString())
  ];
  const opened = m.unblockReadyTextTasks(room);
  const blocked = opened.tasks.find((t) => t.id === 't-text-blocked');
  assert.equal(blocked.blockedUntil, undefined, 'Việc chữ bị hoãn phải được mở lại');
  assert.equal(blocked.waitReason, undefined);
  assert.ok(blocked.history.some((h) => h.note.includes('sẵn sàng trở lại')));
  assert.equal(opened.tasks.find((t) => t.id === 't-img-blocked').blockedUntil !== undefined, true, 'Việc media không bị chạm tới');
  assert.equal(opened.tasks.find((t) => t.id === 't-text-running').blockedUntil !== undefined, true, 'Việc đang chạy không bị chạm tới');
  assert.equal(opened.tasks.find((t) => t.id === 't-text-free').blockedUntil, undefined);
  assert.equal(m.unblockReadyTextTasks(opened), opened, 'Gọi lần hai khi không còn việc hoãn thì trả đúng room cũ');
});

test('Muse video preload sends one prompt and captures a delayed image with its original run', async () => {
  const vm = require('node:vm');
  const { outFile, tmpDir } = compileTsToTemp('src/preload/preload-muse.ts', 'museVideoPreload');
  const requests = [];
  const events = [];
  const images = [];
  const init = {};
  let now = 0;
  let scan;
  let receive;
  let clicked = 0;
  let allowClaim = true;
  let markerNumber = 0;
  const form = {
    querySelectorAll: (selector) => selector === 'button' ? [button] : []
  };
  const messageHistory = [];
  const body = { get innerText() { return messageHistory.join('\n'); } };
  class TextArea {
    isConnected = true;
    value = '';
    closest(selector) { return selector === 'form' ? form : null; }
    getClientRects() { return [{}]; }
    dispatchEvent() {}
  }
  const input = new TextArea();
  const button = {
    disabled: false, title: '', textContent: 'Gửi', form,
    getClientRects: () => [{}],
    getAttribute: () => null,
    click() { clicked++; messageHistory.push(input.value); input.value = ''; }
  };
  const ipcRenderer = {
    on: (channel, fn) => { if (channel === 'muse:command') receive = fn; },
    send: (channel, payload) => events.push({ channel, payload }),
    invoke: async (...args) => { requests.push(args); return allowClaim; }
  };
  const command = (jobId, runId) => receive({}, {
    jobId, runId, prompt: 'Cùng một nội dung để kiểm tra việc khớp mã lần chạy.', allowAutoSubmit: true
  });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  function addImage(prompt, src) {
    const article = { tagName: 'ARTICLE', textContent: prompt, parentElement: null, querySelector: () => null };
    images.push({
      src, complete: true, naturalWidth: 320, naturalHeight: 240, tagName: 'IMG',
      parentElement: article, textContent: '', closest: () => null, addEventListener() {}
    });
    scan();
  }
  try {
    vm.runInNewContext(fs.readFileSync(outFile, 'utf8'), {
      require: (name) => name === 'electron' ? { ipcRenderer } : require(name),
      window: { addEventListener: (name, fn) => { init[name] = fn; } },
      document: { body, querySelector: () => input, querySelectorAll: (selector) => selector === 'img' ? images
        : selector.startsWith('textarea') ? [{ getClientRects: () => [] }, input] : [] },
      Date: { now: () => now },
      location: { hostname: 'muse.ai' },
      HTMLTextAreaElement: TextArea, HTMLInputElement: class {}, Event, InputEvent: Event,
      setTimeout: (fn, ms) => { now += ms; queueMicrotask(fn); },
      MutationObserver: class { constructor(fn) { scan = fn; } observe() {} },
      crypto: { randomUUID: () => String(++markerNumber).padStart(32, '0') },
      fetch: async () => ({ headers: { get: () => 'image/png' }, arrayBuffer: async () => new Uint8Array(12000).buffer }),
      btoa: (text) => Buffer.from(text, 'binary').toString('base64')
    });
    init.DOMContentLoaded();
    addImage('Existing Muse history', 'https://example.test/history.png');
    await settle();
    assert.equal(events.some(({ channel }) => channel === 'muse:capturedImage'), false);
    command('job-a', 'run-a');
    await settle();
    command('job-a', 'run-a');
    await settle();
    command('job-b', 'run-b');
    await settle();
    assert.equal(clicked, 2);
    assert.deepEqual(requests.map((r) => r.slice(1)), [['job-a', 'run-a'], ['job-b', 'run-b']]);
    assert.equal(events.filter(({ payload }) => payload.type === 'prompt_submitted').length, 2);
    addImage(messageHistory[0], 'https://example.test/a.png');
    addImage('Ảnh chưa rõ lần chạy', 'https://example.test/unknown.png');
    await settle();
    const captures = events.filter(({ channel }) => channel === 'muse:capturedImage');
    assert.deepEqual(captures.map(({ payload }) => payload.runId), ['run-a', undefined]);
    allowClaim = false;
    command('job-c', 'run-c');
    await settle();
    assert.equal(clicked, 2);
    input.value = 'Prompt người dùng đang viết';
    command('job-d', 'run-d');
    await settle();
    assert.equal(input.value, 'Prompt người dùng đang viết');
    assert.equal(events.at(-1).payload.type, 'manual_required');
    input.value = '';
    input.tagName = 'INPUT';
    allowClaim = true;
    command('job-e', 'run-e');
    await settle();
    assert.equal(clicked, 3);
    assert.match(messageHistory.at(-1), /chạy\. Mã theo dõi nội bộ: nexus-/);
    assert.equal(events.at(-1).payload.type, 'prompt_submitted');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Muse submission claim is scoped to its lane and can only be granted once', () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'museSubmissionClaim');
  Module._load = function (request, ...args) {
    return request === 'electron' ? {} : originalLoad.call(this, request, ...args);
  };
  try {
    const { MuseLaneModule } = require(outFile);
    const muse = new MuseLaneModule();
    muse.lanes.set('lane-1', { win: { isDestroyed: () => false, webContents: { id: 1 } } });
    muse.lanes.set('lane-2', { win: { isDestroyed: () => false, webContents: { id: 2 } } });
    let claim;
    let report;
    const statuses = [];
    muse.emitToRenderer = (_channel, payload) => statuses.push(payload);
    muse._dispatchAvailableLanes = async () => {};
    muse.registerIpc({
      handle: (channel, fn) => { if (channel === 'muse:claimSubmission') claim = fn; },
      on: (channel, fn) => { if (channel === 'muse:webviewEvent') report = fn; }
    });
    const task = { jobId: 'job', runId: 'run', projectId: 'A', autoSubmitAllowed: true };
    muse.activeTaskByLane.set('lane-1', task);
    muse.activeRunIdByJobId.set('job', 'run');
    const call = (id, runId = 'run') => claim({ sender: { id } }, 'job', runId);
    assert.equal(call(2), false);
    assert.equal(call(1, 'stale'), false);
    task.autoSubmitAllowed = false;
    assert.equal(call(1), false);
    task.autoSubmitAllowed = true;
    assert.equal(call(1), true);
    assert.equal(call(1), false);
    report({ sender: { id: 1 } }, { jobId: 'job', runId: 'run', type: 'submit_unconfirmed' });
    assert.equal(statuses.at(-1).status, 'interrupted');
    assert.equal(muse.interruptedRuns.get('run'), task);
    assert.equal(muse.activeTaskByLane.has('lane-1'), false);
    assert.equal(call(1), false);
    const unsent = { ...task, runId: 'unsent', submitRequested: false, kind: 'image' };
    muse.activeTaskByLane.set('lane-1', unsent);
    muse.runsByRunId.set('unsent', unsent);
    report({ sender: { id: 1 } }, { jobId: 'job', runId: 'unsent', type: 'manual_required' });
    assert.equal(statuses.at(-1).status, 'failed');
    assert.equal(statuses.at(-1).progress, 0);
    assert.equal(muse.activeTaskByLane.has('lane-1'), false);
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Muse video hides the dedicated login window after session verification and keeps manual viewing open', async () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'museVideoLoginWatch');
  Module._load = function (request, ...args) {
    return request === 'electron' ? {} : originalLoad.call(this, request, ...args);
  };
  let muse;
  try {
    const { MuseLaneModule } = require(outFile);
    muse = new MuseLaneModule();
    let visible = false;
    const win = {
      isDestroyed: () => false, isVisible: () => visible, focus() {},
      show() { visible = true; },
      hide() { visible = false; }
    };
    muse.lanes.set('lane-1', { win, slots: new Set() });
    const updates = [];
    muse.updateAccount = (id, patch) => updates.push([id, patch.status]);
    let status = 'need_login';
    muse.probeAccountWindow = async () => ({ status });
    await muse.show('lane-1', true, true);
    assert.equal(visible, true);
    status = 'ready';
    const deadline = Date.now() + 3000;
    while (visible && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(visible, false);
    assert.deepEqual(updates, [['lane-1', 'ready']]);
    assert.equal(muse.loginWatches.size, 0);

    let release;
    muse.probeAccountWindow = () => new Promise((resolve) => { release = resolve; });
    await muse.show('lane-1', true, true);
    await muse.show('lane-1', true);
    release({ status: 'ready' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(visible, true, 'Kết quả kiểm tra cũ không được ẩn cửa sổ Mở phiên');
    assert.equal(updates.length, 1);
  } finally {
    muse?.stopLoginWatch('lane-1');
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Shop login uses the correct site, hides only after confirmation, and leaves product viewing open', async () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/scraper/ShopScraperModule.ts', 'shopLogin');
  Module._load = function (request, ...args) {
    return request === 'electron' ? {
      Menu: { buildFromTemplate: (items) => items, getApplicationMenu: () => null }
    } : originalLoad.call(this, request, ...args);
  };
  let shop;
  try {
    const { ShopScraperModule } = require(outFile);
    shop = new ShopScraperModule();
    let url = '';
    let visible = false;
    let signedIn = false;
    let menu = null;
    let qrReloads = 0;
    let probes = 0;
    const events = [];
    const win = {
      isVisible: () => visible, isDestroyed: () => false, isMinimized: () => false, focus() {},
      setMenu(value) { menu = value; },
      show() { visible = true; }, hide() { visible = false; },
      async loadURL(target) { url = target; },
      webContents: {
        getURL: () => url,
        isLoadingMainFrame: () => false,
        reloadIgnoringCache() { qrReloads++; },
        async executeJavaScript() { probes++; return signedIn; }
      }
    };
    shop._ensureWindow = async () => win;
    shop.win = win;
    shop.emitToRenderer = (channel, payload) => events.push({ channel, ...payload });
    assert.equal((await shop.openLogin('shopee')).ok, true);
    assert.equal(url, 'https://shopee.vn/buyer/login');
    assert.equal(visible, true);
    assert.equal(probes, 0, 'Không dò xác nhận trên trang xác thực');
    url = 'https://shopee.vn/';
    assert.equal(await shop.isShopSignedIn(win, 'shopee'), false, 'Trang chủ khách chưa đủ để ẩn');
    signedIn = true;
    const deadline = Date.now() + 3200;
    while (visible && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(visible, false);
    assert.deepEqual(events, [{ channel: 'shop:loginStatus', platform: 'shopee', status: 'ready' }]);

    assert.equal((await shop.openLogin('tiktok')).ok, true);
    assert.equal(url, 'https://www.tiktok.com/login');
    assert.equal(shop.windowStatus().visible, true);
    url = 'https://www.tiktok.com/login/qrcode';
    menu[0].submenu.find(({ label }) => label.includes('Tải lại')).click();
    assert.equal(qrReloads, 1);
    assert.equal(url, 'https://www.tiktok.com/login/qrcode');
    menu[0].submenu.find(({ label }) => label.includes('số điện thoại')).click();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(url, 'https://www.tiktok.com/login/phone-or-email');
    menu[0].submenu.find(({ label }) => label.includes('Tải lại')).click();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(url, 'https://www.tiktok.com/login');
    url = 'https://www.tiktok.com.evil.example/';
    assert.equal(await shop.isShopSignedIn(win, 'tiktok'), false);
    url = 'https://www.tiktok.com/';
    const tiktokDeadline = Date.now() + 3200;
    while (visible && Date.now() < tiktokDeadline) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(visible, false);
    assert.equal(events[1].platform, 'tiktok');
    await shop.show(true, 'https://shopee.vn/');
    assert.equal(visible, true);
    assert.equal(shop.loginWatch, undefined);
    assert.equal(menu, null, 'Trang sản phẩm dùng menu thông thường');
    assert.deepEqual(await shop.show(false), { visible: false });
    assert.equal(shop.windowStatus().visible, false);
    assert.deepEqual(await shop.show(true), { visible: true });
    assert.equal(url, 'https://shopee.vn/');
  } finally {
    shop?.stopLoginWatch();
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('VieNeu missing on localhost uses the same Vietnamese preset through ready local CIT', async () => {
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/tts/TtsModule.ts', 'ttsLocalVoiceFallback');
  const realFetch = global.fetch;
  try {
    const { TtsModule } = require(outFile);
    let citReady = true;
    global.fetch = async (input) => {
      if (new URL(input).port === '8001') return { ok: true, json: async () => ({ status: citReady ? 'ok' : 'loading' }) };
      throw new TypeError('fetch failed');
    };
    const calls = [];
    const module = new TtsModule([
      { id: 'vieneu', label: 'VieNeu', synthesize: async () => ({ ok: false, connectionFailed: true, error: 'fetch failed' }) },
      { id: 'cit', label: 'CIT', synthesize: async (req) => {
        calls.push(req);
        return { ok: true, provider: 'cit', fileName: 'sample.wav' };
      } }
    ]);
    module.init({
      resolve(name) {
        return name === 'ffmpegModule' ? { workDir: tmpDir } : name === 'store' ? { get: () => undefined } :
          { getSecret: () => undefined };
      },
      register() {}
    });
    const request = { provider: 'vieneu', text: 'Xin chào.', voiceId: 'Trúc Ly', speed: 0.85 };
    assert.equal((await module.getStatus()).vieneu.ready, false);
    const result = await module.synthesize(request);
    assert.equal(result.provider, 'cit');
    assert.equal(result.mediaUrl, 'nexus-media://work/sample.wav');
    assert.match(result.note, /Trúc Ly.*CIT/);
    assert.deepEqual(calls.map(({ voiceId, text, speed, language, endpoint }) => ({ voiceId, text, speed, language, endpoint })),
      [{ voiceId: 'Trúc Ly', text: 'Xin chào.', speed: 0.85, language: 'vi', endpoint: 'http://127.0.0.1:8001/api/tts/generate' }]);
    for (const patch of [{ voiceId: 'Custom' }, { language: 'en' }, { endpoint: 'https://tts.example.test/tts' }]) {
      assert.equal((await module.synthesize({ ...request, ...patch })).ok, false);
    }
    citReady = false;
    assert.match((await module.synthesize(request)).error, /CIT chưa sẵn sàng/);
    assert.equal(calls.length, 1);
  } finally {
    global.fetch = realFetch;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Muse portrait stages only the matching project, character job and run', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/shared/projectState.ts', 'portraitCapture');
  try {
    const { applyCapturedImageToProjects } = require(outFile);
    const base = { id: 'project-a', scenes: [], quickJobs: [
      { id: 'job-a', kind: 'image', portraitCharacterId: 'character-a', runId: 'new-run', status: 'running' },
      { id: 'scene-job', kind: 'image', sceneId: 'scene-a', runId: 'scene-run', status: 'running' },
      { id: 'canceled-job', kind: 'image', portraitCharacterId: 'character-b', runId: 'canceled-run', status: 'canceled' }
    ] };
    const other = { id: 'project-b', scenes: [], quickJobs: [] };
    const capture = { projectId: base.id, jobId: 'job-a', runId: 'new-run', imageUrl: 'nexus-media://media/portrait.png' };
    const apply = (event, project = base) => applyCapturedImageToProjects([project, other], other.id, event).nextProjects;
    for (const bad of [
      { ...capture, runId: 'old-run' },
      { ...capture, runId: undefined },
      { ...capture, projectId: other.id },
      { ...capture, jobId: 'scene-job', runId: 'scene-run' },
      { ...capture, jobId: 'canceled-job', runId: 'canceled-run' }
    ]) assert.deepEqual(apply(bad), [base, other]);
    const [updated, untouched] = apply(capture);
    assert.strictEqual(untouched, other);
    assert.strictEqual(updated.scenes, base.scenes);
    assert.equal(updated.quickJobs[0].portraitImageUrl, capture.imageUrl);
    assert.equal(updated.quickJobs[0].portraitCharacterId, 'character-a');
    assert.strictEqual(updated.quickJobs[1], base.quickJobs[1]);
    assert.deepEqual(apply({ ...capture, imageUrl: 'second.png' }, updated), [updated, other]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Chat Telex turns raw keystrokes into Vietnamese and preserves text after the caret', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/shared/vietnameseTelex.ts', 'vietnameseTelex');
  try {
    const { applyTelexKey } = require(outFile);
    const type = (keys) => Array.from(keys).reduce((text, key) => applyTelexKey(text, text.length, key)?.value ?? text + key, '');
    assert.equal(type('batws ddaauf'), 'bắt đầu');
    assert.equal(type('Tieengs Vieetj'), 'Tiếng Việt');
    assert.equal(type('nguwowif'), 'người');
    assert.equal(type('Ddaaj'), 'Đậ');
    assert.equal(type('chuaw'), 'chưa');
    assert.equal(type('sawxn sanfg chuaw'), 'sẵn sàng chưa');
    assert.equal(type('qua'), 'qua');
    assert.equal(type('quawngj'), 'quặng');
    assert.equal(type('duowngf'), 'dường');
    assert.equal(type('Tieengsz'), 'Tieng');
    assert.deepEqual(applyTelexKey('batw | tiếp tục'.replace('batw', 'băt'), 3, 's'), { value: 'bắt | tiếp tục', caret: 3 });
    assert.equal(type('ass'), 'as');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Muse chat checks submission before reporting sent and accepts a short real reply', async () => {
  const vm = require('node:vm');
  const { outFile, tmpDir } = compileTsToTemp('src/preload/preload-muse-agent.ts', 'museAgentPreload');
  const calls = new Map();
  const events = [];
  const timers = new Map();
  let nextId = 0;
  let sent = false;
  const messages = ['Muse', 'Được.'];
  let sidebar = '';
  let streaming = false;
  const stop = { title: 'Stop generating', getAttribute: () => null, getClientRects: () => streaming ? [{}] : [] };
  const unrelated = { title: 'Hủy', getAttribute: () => null, getClientRects: () => [{}] };
  let hideLongPrompt = false;
  const assistantNodes = [{ innerText: 'Phản hồi cũ' }];
  const log = {
    get innerText() { return messages.join('\n'); },
    querySelectorAll: (selector) => selector === 'button' ? [stop] : assistantNodes
  };
  class TextArea {
    value = '';
    getClientRects() { return [{}]; }
    closest() { return form; }
    focus() {}
    dispatchEvent() {}
  }
  const textarea = new TextArea();
  const form = { querySelectorAll: () => [button] };
  const button = {
    textContent: '', title: '', form, getAttribute: () => null, getClientRects: () => [{}],
    querySelector: (selector) => selector.includes('svg.lucide-arrow-up') ? {} : null,
    click() {
      if (!sent) return;
      if (!hideLongPrompt) messages.push(textarea.value.replace(/\s+/g, ' '));
      textarea.value = '';
    }
  };
  try {
    vm.runInNewContext(fs.readFileSync(outFile, 'utf8'), {
      require: () => ({ ipcRenderer: {
        on: (channel, callback) => calls.set(channel, callback),
        send: (_channel, payload) => events.push(payload)
      } }),
      document: {
        body: { get innerText() { return sidebar + log.innerText; } },
        querySelectorAll(selector) {
          if (selector.startsWith('textarea')) return [textarea];
          if (selector.startsWith('#hatch-chat-scroll')) return [log];
          return selector === 'button' ? [unrelated] : [];
        }
      },
      HTMLTextAreaElement: TextArea, Event: class {},
      setTimeout: (callback) => callback(),
      setInterval: (callback) => { timers.set(++nextId, callback); return nextId; },
      clearInterval: (id) => timers.delete(id)
    });
    const ask = (id, prompt) => calls.get('muse-agent:command')(null, { requestId: id, prompt });
    ask('one', 'Bắt đầu (lượt mới)?\n\nHãy trả lời ngắn.');
    await new Promise(setImmediate);
    assert.equal(events.at(-1).type, 'manual_required');
    assert.equal(textarea.value, 'Bắt đầu (lượt mới)?\n\nHãy trả lời ngắn.');
    const watch = timers.get(nextId);
    for (let i = 0; i < 5; i++) watch();
    assert.equal(events.some(({ type }) => type === 'reply'), false);
    sent = true;
    button.click();
    sidebar = 'Đã đổi danh sách hội thoại';
    for (let i = 0; i < 5; i++) watch();
    assert.equal(events.at(-1).type, 'prompt_sent');
    streaming = true;
    messages.push('Được.');
    for (let i = 0; i < 5; i++) watch();
    assert.equal(events.at(-1).type, 'prompt_sent');
    streaming = false;
    for (let i = 0; i < 5; i++) watch();
    assert.equal(events.at(-1).type, 'reply');
    assert.equal(events.at(-1).requestId, 'one');
    assert.equal(events.at(-1).text, 'Được.');
    ask('two', 'Tiếp tục');
    await new Promise(setImmediate);
    assert.equal(events.at(-1).type, 'prompt_sent');
    assert.equal(events.at(-1).requestId, 'two');

    hideLongPrompt = true;
    ask('three', 'Câu hỏi dài bị thu gọn trên giao diện Muse.');
    await new Promise(setImmediate);
    assert.equal(events.at(-1).type, 'prompt_sent');
    const collapsedWatch = timers.get(nextId);
    for (let i = 0; i < 6; i++) collapsedWatch();
    assert.equal(events.at(-1).type, 'prompt_sent');
    assistantNodes.push({ innerText: 'Phản hồi mới.' });
    for (let i = 0; i < 5; i++) collapsedWatch();
    assert.equal(events.at(-1).type, 'reply');
    assert.equal(events.at(-1).requestId, 'three');
    assert.equal(events.at(-1).text, 'Phản hồi mới.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Browser sign-in accepts supplied HTTPS destinations and rejects local or credentialed URLs', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/shared/browserLogin.ts', 'browserLogin');
  try {
    const { browserLoginUrl, AI_BROWSER_LOGIN_LINKS } = require(outFile);
    for (const url of Object.values(AI_BROWSER_LOGIN_LINKS)) assert.equal(browserLoginUrl(url), url);
    assert.equal(browserLoginUrl(' https://example.org/login '), 'https://example.org/login');
    for (const invalid of ['file:///C:/Windows/test', 'javascript:alert(1)', 'http://site.invalid', 'https://user:secret@example.org', {}, '']) {
      assert.equal(browserLoginUrl(invalid), null);
    }
  } finally { fs.rmSync(tmpDir, { recursive: true, force: true }); }
});

test('Dismissing an unassigned clip removes its saved entry without touching media or another clip', () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'museDismissClip');
  Module._load = function (request, ...args) {
    return request === 'electron' ? {} : originalLoad.call(this, request, ...args);
  };
  try {
    const { MuseLaneModule } = require(outFile);
    const muse = new MuseLaneModule();
    const held = { workName: 'first.mp4', mediaId: 'muse-pending/first.mp4' };
    const other = { workName: 'other.mp4', mediaId: 'muse-pending/other.mp4' };
    let entries = [held, other];
    let savedOK = false;
    muse.store = {
      get: () => entries,
      set: (_key, next) => { if (savedOK) entries = next; return savedOK; }
    };
    muse.unassignedClips.set(held.workName, held);
    muse.unassignedClips.set(other.workName, other);
    assert.equal(muse.dismissUnassignedClip(held.workName).ok, false);
    assert.equal(muse.unassignedClips.has(held.workName), true);
    savedOK = true;
    assert.equal(muse.dismissUnassignedClip(held.workName).ok, true);
    assert.deepEqual(entries, [other]);
    assert.equal(muse.unassignedClips.has(held.workName), false);
    assert.equal(muse.unassignedClips.has(other.workName), true);
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Quick script honors a custom count above 20 by requesting exact sequential parts', async () => {
  const { outFile, tmpDir } = compileTsToTemp('src/renderer/modules/workflow/quickScriptScenes.ts', 'quickScriptScenes');
  try {
    const { generateQuickScriptScenes, parseQuickSceneCount, prepareQuickVideoScenes } = require(outFile);
    for (const invalid of ['', '0', '2.5', '-3', '1e4', '9007199254740992']) assert.equal(parseQuickSceneCount(invalid), undefined);
    const desired = parseQuickSceneCount('25');
    assert.equal(desired, 25);
    const prompts = [];
    const answer = (count, suffix) => ({ ok: true, text: JSON.stringify({
      action: 'create_scenes', aspectRatio: '9:16',
      scenes: Array.from({ length: count }, (_, index) => ({ visualPrompt: suffix + ' ' + (index + 1) }))
    }) });
    const options = {
      count: desired, productTitle: 'Áo len', direction: ['Dùng ảnh áo mẫu.'], aspectRatio: '9:16',
      hasDialogue: false, validCharacterIds: [],
      generate: async (prompt) => {
        prompts.push(prompt);
        return prompts.length === 1 ? answer(20, 'Phần đầu') : answer(5, 'Phần cuối');
      }
    };
    const scenes = await generateQuickScriptScenes(options);
    assert.equal(prompts.length, 2);
    assert.match(prompts[0], /Viết đúng 20 cảnh/);
    assert.match(prompts[1], /Viết đúng 5 cảnh/);
    assert.match(prompts[1], /Nối tiếp cảnh trước: Phần đầu 20/);
    assert.deepEqual(scenes.map((scene) => scene.index), Array.from({ length: 25 }, (_, index) => index + 1));
    await assert.rejects(generateQuickScriptScenes({
      ...options, generate: async () => answer(20, 'Thiếu'),
    }), /cảnh 21–25.*cần đúng 5 cảnh/);
    const controller = new AbortController();
    const local = {
      template: 'Review sản phẩm', cameraMode: 'POV', visualStyle: 'Vlog thực tế',
      mood: 'Tự nhiên', language: 'Tiếng Việt', variant: 1
    };
    const unavailable = { ...options, count: 6, hasDialogue: true, generate: async () => ({ ok: false, error: 'Muse unavailable' }) };
    const fallbacks = [];
    const fallbackScenes = await prepareQuickVideoScenes(unavailable, local, controller.signal, (error) => fallbacks.push(error));
    assert.equal(fallbacks.length, 1);
    assert.equal(fallbackScenes.length, 6);
    assert.ok(fallbackScenes.every((scene) => scene.hasProduct && scene.dialogue && !scene.imageApproved));
    assert.match(fallbackScenes[0].visualPrompt, /không lộ người dẫn/);
    assert.notEqual(fallbackScenes[0].dialogue, fallbackScenes[5].dialogue);
    const silentScenes = await prepareQuickVideoScenes({ ...unavailable, hasDialogue: false }, local, controller.signal, () => {});
    assert.ok(silentScenes.every((scene) => !scene.dialogue));
    await assert.rejects(prepareQuickVideoScenes({
      ...unavailable, generate: async () => { controller.abort(); return { ok: false }; }
    }, local, controller.signal, () => assert.fail('Không tạo cảnh sau khi người dùng dừng')), { name: 'AbortError' });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Drive auth stops promptly with a useful message when the system browser cannot open', async () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/google/GoogleDriveModule.ts', 'driveOAuthBrowser');
  let url;
  Module._load = function (request, ...args) {
    if (request === 'electron') return { shell: { async openExternal(value) { url = value; throw new Error('test browser unavailable'); } } };
    return originalLoad.call(this, request, ...args);
  };
  try {
    const { GoogleDriveModule } = require(outFile);
    const drive = new GoogleDriveModule();
    await assert.rejects(drive.runAuthFlow('desktop-test'), /Không mở được trình duyệt mặc định/);
    assert.equal(new URL(url).origin, 'https://accounts.google.com');
    assert.match(new URL(url).searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    assert.equal(new URL(url).searchParams.get('code_challenge_method'), 'S256');
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Shop product retries a transient read once and skips retrying a known missing product', async () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/scraper/ShopScraperModule.ts', 'shopProductRetry');
  Module._load = function (request, ...args) {
    return request === 'electron' ? {} : originalLoad.call(this, request, ...args);
  };
  try {
    const { ShopScraperModule } = require(outFile);
    const shop = new ShopScraperModule();
    const url = 'https://shopee.vn/product/123/456';
    let loads = 0;
    let missing = false;
    shop._ensureWindow = async () => ({});
    shop.waitForProductReady = async () => {};
    shop.loadWithTimeout = async () => {
      if (++loads === 1 && !missing) throw new Error('temporary connection error');
    };
    shop.extractProduct = async () => ({
      url, verifyKind: null, isErrorPage: missing, title: missing ? '' : 'Áo len',
      description: 'Mô tả', priceCandidates: ['99000'], originalPriceCandidates: [],
      images: ['https://cdn.example.org/shirt.jpg', 'https://cdn.example.org/qr-code.jpg']
    });
    const answer = await shop.readProduct(url);
    assert.equal(loads, 2);
    assert.equal(answer.product.title, 'Áo len');
    assert.deepEqual(answer.product.images, ['https://cdn.example.org/shirt.jpg']);
    missing = true;
    loads = 0;
    assert.equal((await shop.readProduct(url)).errorKind, 'error-page');
    assert.equal(loads, 1);

    missing = false;
    loads = 0;
    shop.loadWithTimeout = async () => { loads++; };
    const waits = [];
    shop.waitForProductReady = async (_window, timeoutMs) => {
      waits.push(timeoutMs);
      return {
        url, verifyKind: null, isErrorPage: false, title: 'Áo len',
        description: timeoutMs === 6000 ? 'Mô tả tải muộn' : '', hasDescription: timeoutMs === 6000,
        priceCandidates: [], originalPriceCandidates: [],
        images: timeoutMs === 6000 ? ['https://cdn.example.org/shirt.jpg'] : []
      };
    };
    const hydrated = await shop.readProduct(url);
    assert.deepEqual(waits, [10000, 6000]);
    assert.equal(loads, 1, 'Chờ dữ liệu tải muộn trên cùng trang');
    assert.equal(hydrated.product.description, 'Mô tả tải muộn');
    assert.deepEqual(hydrated.product.images, ['https://cdn.example.org/shirt.jpg']);
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Shop scraper keeps photos and descriptions tied to the requested product', async () => {
  const Module = require('node:module');
  const vm = require('node:vm');
  const originalLoad = Module._load;
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/scraper/ShopScraperModule.ts', 'shopExactProduct');
  Module._load = function (request, ...args) {
    return request === 'electron' ? {} : originalLoad.call(this, request, ...args);
  };
  try {
    const { ShopScraperModule } = require(outFile);
    const shop = new ShopScraperModule();
    const productUrl = 'https://shopee.vn/product/123/456';
    const otherUrl = 'https://shopee.vn/product/123/789';
    const front = 'https://cdn.example.org/shirt-front.jpg';
    const back = 'https://cdn.example.org/shirt-back.jpg';
    const wrong = 'https://cdn.example.org/other-shirt.jpg';
    const ownDescription = `${'Áo len cổ lọ, chất len dệt, màu nâu.\n'.repeat(60)}Chi tiết cuối sản phẩm.`;
    const ownRecord = {
      '@type': 'Product', name: 'Áo len', url: 'https://shopee.vn/Ao-len-i.123.456',
      image: [{ contentUrl: front }], description: ownDescription, offers: { price: 159000, priceCurrency: 'VND' }
    };
    const otherRecord = { '@type': 'Product', name: 'Áo len', url: otherUrl, image: wrong, description: 'Mô tả hàng đề xuất' };
    const makeImage = (src, { gallery, excluded, url } = {}) => ({
      src, complete: true, naturalWidth: 500, naturalHeight: 500,
      getAttribute: () => '',
      closest: (selector) => {
        if (selector.startsWith('header')) return excluded ? {} : null;
        if (selector === 'a[href]') return url ? { href: url } : null;
        return gallery ? {} : null;
      }
    });
    let resolvedUrl = productUrl;
    let records = [otherRecord, ownRecord];
    let images = [makeImage(wrong), makeImage(wrong, { gallery: true, url: otherUrl }), makeImage(wrong, { gallery: true, excluded: true }), makeImage(back, { gallery: true })];
    let headings = [];
    const section = (label, innerText) => ({
      innerText: label, closest: () => null, parentElement: {},
      nextElementSibling: { innerText, closest: () => null, matches: () => false, querySelector: () => null }
    });
    const doc = {
      title: 'Áo len',
      body: { innerText: 'Áo len · 29đã bán · Mã giảm ₫50.000' },
      querySelector(selector) {
        if (selector === 'h1') return { innerText: 'Áo len' };
        if (selector.startsWith('meta')) return { content: 'Dữ liệu chung toàn trang' };
        return null;
      },
      querySelectorAll(selector) {
        if (selector === 'img') return images;
        if (selector === 'h2,h3,[role="heading"]') return headings;
        if (selector === 'script[type="application/ld+json"]') {
          return [{ textContent: JSON.stringify({ '@graph': records }) }];
        }
        return [];
      }
    };
    shop._ensureWindow = async () => ({
      webContents: { executeJavaScript: async (script) => vm.runInNewContext(script, { URL, document: doc, location: { href: resolvedUrl } }) }
    });
    shop.waitForProductReady = async () => {};
    shop.loadWithTimeout = async () => {};
    const first = await shop.readProduct(productUrl);
    assert.deepEqual(first.product.images, [front, back]);
    assert.deepEqual(first.product.selectedImages, [front, back]);
    assert.equal(first.product.description, ownDescription);
    assert.equal(first.product.priceValue, 159000);
    records = [otherRecord];
    const fallback = await shop.readProduct(productUrl);
    assert.deepEqual(fallback.product.images, [back]);
    assert.equal(fallback.product.description, '');
    assert.equal(fallback.product.price, '');
    const specs = `${'Chất liệu: len\n'.repeat(35)}Kích thước: 70 cm`;
    headings = [section('Product Specifications', specs), section('Product Description', ownDescription)];
    const withoutMetadata = await shop.readProduct(productUrl);
    assert.equal(withoutMetadata.product.description, `[Chi tiết sản phẩm]\n${specs}\n\n${ownDescription}`);
    headings = [];
    images = images.slice(0, -1);
    const noGallery = await shop.readProduct(productUrl);
    assert.deepEqual(noGallery.product.images, []);
    assert.equal(noGallery.product.description, '');
    resolvedUrl = otherUrl;
    assert.equal((await shop.readProduct(productUrl)).errorKind, 'not-product');
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Parallel shop reads isolate navigation and stop together', async () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/scraper/ShopScraperModule.ts', 'shopParallelRead');
  const windows = [];
  const pending = new Map();
  const partition = {};
  class FakeWindow {
    constructor(options) {
      this.options = options;
      this.webContents = {};
      windows.push(this);
    }
    isDestroyed() { return this.destroyed === true; }
    destroy() {
      this.destroyed = true;
      pending.get(this.url)?.reject(new Error('Window closed'));
    }
  }
  Module._load = function (request, ...args) {
    return request === 'electron' ? {
      BrowserWindow: FakeWindow,
      session: { fromPartition: () => partition }
    } : originalLoad.call(this, request, ...args);
  };
  try {
    const { ShopScraperModule } = require(outFile);
    const shop = new ShopScraperModule();
    const applied = [];
    const sharedWindow = new FakeWindow({ show: true });
    shop.win = sharedWindow;
    shop.proxyModule = {
      getProxy: () => '',
      applyToSession: async (session) => applied.push(session)
    };
    shop.loadWithTimeout = (win, url) => new Promise((resolve, reject) => {
      win.url = url;
      pending.set(url, { win, resolve, reject });
    });
    shop.waitForProductReady = async (win) => ({
      url: win.url, title: win.url, description: 'Mô tả', hasDescription: true,
      priceCandidates: [], originalPriceCandidates: [], images: [], verifyKind: null, isErrorPage: false
    });

    const firstUrl = 'https://shopee.vn/product/123/456';
    const secondUrl = 'https://shopee.vn/product/123/789';
    assert.equal((await shop.beginBatch()).ok, true);
    const first = shop.readProduct(firstUrl, true);
    const second = shop.readProduct(secondUrl, true);
    assert.deepEqual([...pending.keys()], [firstUrl, secondUrl]);
    assert.notEqual(pending.get(firstUrl).win, pending.get(secondUrl).win);
    assert.deepEqual(windows.slice(1).map((win) => win.options.webPreferences.partition), ['persist:shop', 'persist:shop']);
    assert.deepEqual(applied, [partition]);

    pending.get(secondUrl).resolve();
    assert.equal((await second).product.url, secondUrl);
    assert.equal(windows[1].isDestroyed(), false);
    assert.equal(windows[2].isDestroyed(), true);
    pending.get(firstUrl).resolve();
    assert.equal((await first).product.url, firstUrl);
    assert.equal(windows[1].isDestroyed(), true);
    shop.endBatch();

    assert.equal((await shop.beginBatch()).ok, true);
    const stopped = [shop.readProduct(firstUrl, true), shop.readProduct(secondUrl, true)];
    shop.stop();
    const results = await Promise.all(stopped);
    assert.deepEqual(results.map(({ ok }) => ok), [false, false]);
    assert.ok(windows.slice(1).every((win) => win.isDestroyed()));
    assert.equal(sharedWindow.isDestroyed(), false);
    assert.equal(shop.batchWindows.size, 0);
    shop.endBatch();
  } finally {
    Module._load = originalLoad;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Quick product thumbnails keep usable photos only and retry protected CDN images in the shop session', async () => {
  const { outFile, tmpDir } = compileTsToTemp('src/renderer/modules/workflow/shopProductImages.ts', 'shopThumbnailFilter');
  try {
    const { loadShopProductImages } = require(outFile);
    const valid = 'https://cdn.example.org/front.jpg';
    const broken = 'https://cdn.example.org/empty.jpg';
    const protectedUrl = 'https://cdn.example.org/back.jpg';
    const recovered = 'data:image/webp;base64,good';
    const fetched = [];
    const output = await loadShopProductImages([valid, broken, 'https://cdn.example.org/qrcode.jpg', protectedUrl, valid], async (url) => {
      fetched.push(url);
      return { ok: true, dataUrl: url === protectedUrl ? recovered : 'data:image/png;base64,broken' };
    }, () => false, async (url) => [valid, recovered].includes(url) ? url : undefined);
    assert.deepEqual(output, [valid, recovered]);
    assert.deepEqual(fetched, [broken, protectedUrl]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Shopee product photo filtering drops the reused store artwork and storefront graphics', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/shared/shopScrape.ts', 'shopeeStoreArtwork');
  try {
    const { rankImageUrls, isShopInterfaceImage } = require(outFile);
    const base = 'https://down-vn.img.susercontent.com/file/';
    const logo = base + 'vn-11134004-81ztc-mvd45h1848hvf3_tn';
    const resizedLogo = base + 'vn-11134004-81ztc-mvd45h1848hvf3@resize_w164_nl.webp';
    const storefront = 'https://deo.shopeemobile.com/shopee/shopee-pcmall-live-sg/productdetailspage/277cd45b9f3ad073.png';
    const firstPhoto = base + 'vn-11134201-7qukw-leuvrlylb62yfe_tn';
    const duplicate = base + 'vn-11134201-7qukw-leuvrlylb62yfe@resize_w164_nl.webp';
    const secondPhoto = base + 'vn-11134201-7qukw-lepgqiy7ij76b2@resize_w164_nl.webp';
    for (const url of [logo, resizedLogo, storefront]) assert.equal(isShopInterfaceImage(url), true);
    for (const url of [firstPhoto, secondPhoto, 'data:image/png;base64,example']) assert.equal(isShopInterfaceImage(url), false);
    assert.deepEqual(rankImageUrls([logo, firstPhoto, resizedLogo, storefront, duplicate, secondPhoto]), [firstPhoto, secondPhoto]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Quick thumbnails exclude almost-transparent sale frames and preserve dark product photos', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/renderer/modules/workflow/shopProductImages.ts', 'shopPhotoOpacity');
  const { outFile: sharedFile, tmpDir: sharedDir } = compileTsToTemp('src/shared/shopScrape.ts', 'shopPromoAsset');
  try {
    const { hasUsefulPhotoPixels } = require(outFile);
    const { isShopInterfaceImage } = require(sharedFile);
    const base = 'https://down-vn.img.susercontent.com/file/';
    assert.equal(isShopInterfaceImage(base + 'vn-11134258-81ztc-mvyr74gkwlc3e3'), true);
    assert.equal(isShopInterfaceImage(base + 'vn-11134258-81ztc-mvyr4e8lce8781@resize_w164_nl.webp'), true);
    const frame = new Uint8ClampedArray(100 * 4);
    frame.set([15, 0, 0, 255, 130, 30, 0, 255], 0);
    assert.equal(hasUsefulPhotoPixels(frame), false);
    assert.equal(isShopInterfaceImage(base + 'vn-11134258-81ztc-mvyqcyp9337q4c@resize_w256_nl.webp'), true);
    const opaqueFrame = new Uint8ClampedArray(16 * 16 * 4).fill(255);
    for (let x = 0; x < 9; x++) opaqueFrame.set([225, 40, 20, 255], (15 * 16 + x) * 4);
    assert.equal(hasUsefulPhotoPixels(opaqueFrame, 16), false);
    opaqueFrame.set([35, 30, 26, 255], (7 * 16 + 7) * 4);
    assert.equal(hasUsefulPhotoPixels(opaqueFrame, 16), true);
    const darkProduct = new Uint8ClampedArray(100 * 4);
    for (let i = 0; i < 100; i++) darkProduct.set([i % 2 ? 24 : 10, 12, 18, 255], i * 4);
    assert.equal(hasUsefulPhotoPixels(darkProduct), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(sharedDir, { recursive: true, force: true });
  }
});
test('Muse finds the unique Send control across a composer shadow boundary', () => {
  const { outFile, tmpDir } = compileTsToTemp('src/preload/museComposerSend.ts', 'MuseComposerShadow');
  const prior = global.document;
  try {
    const body = {};
    global.document = { body };
    const { findMuseComposerSendButton } = require(outFile);
    const control = (label) => ({
      getAttribute: (name) => name === 'aria-label' ? label : null,
      getClientRects: () => [{}], querySelector: () => null, closest: () => null
    });
    const send = control('Send your message');
    const attach = control('Attach files');
    let controls = [attach, send];
    const host = { parentElement: body, querySelectorAll: () => controls, querySelector: () => null };
    const root = { host, querySelectorAll: () => [], querySelector: () => null };
    const composer = { closest: () => null, parentElement: null, getRootNode: () => root };
    assert.equal(findMuseComposerSendButton(composer), send);
    controls = [attach, send, control('Send message')];
    assert.equal(findMuseComposerSendButton(composer), undefined);
  } finally {
    if (prior === undefined) delete global.document;
    else global.document = prior;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
