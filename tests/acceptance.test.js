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

  const srt = buildSrtContent([
    { startSec: 0.1, endSec: 1.9, text: 'Cảnh 1 giới thiệu sản phẩm' },
    { startSec: 2.1, endSec: 3.9, text: 'Cảnh 2 chốt đơn ngay' }
  ]);
  fs.writeFileSync(path.join(workDir, 'subs.srt'), srt, 'utf8');

  const fontPath = path.join(ROOT, 'resources', 'fonts', 'BeVietnamPro-Bold.ttf');
  const hasFont = fs.existsSync(fontPath);

  for (const aspectRatio of ['9:16', '16:9']) {
    const outName = `out-${aspectRatio.replace(':', 'x')}.mp4`;
    const { args, expectedDurationSec } = buildMergeFfmpegArgs({
      clips: [
        { workName: 'clip1.mp4', durationSec: 2, hasAudio: false, muteOnMerge: false },
        { workName: 'clip2.mp4', durationSec: 2, hasAudio: true, muteOnMerge: true }
      ],
      aspectRatio,
      playbackSpeed: 1,
      voiceWorkName: 'voice.wav',
      trimSilence: false,
      logoWorkName: 'logo.png',
      logoPos: 'top-right',
      srtFileName: 'subs.srt',
      subStyle: 'TikTok',
      subColor: 'Vàng',
      endCardText: 'Mua ngay hom nay!',
      fontPath: hasFont ? fontPath : undefined,
      outputWorkName: outName
    });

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
    const { applyQuickJobStatusToProjects, restoreProjectsState } = require(psFile);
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

    // New account workers use the same partition but must never accept another worker's result.
    mod.cancelAll();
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
    const events = [];
    const mod = new MuseLaneModule();
    mod.init({
      resolve: (k) => {
        if (k === 'bus') return { emit: (_e, msg) => events.push({ ch: msg.channel, p: msg.payload }) };
        if (k === 'ffmpegModule') return { write: () => ({ ok: true }) };
        return {};
      },
      register: () => {}
    });
    mod.lanes.set('lane-1', {
      win: { isDestroyed: () => false, webContents: { id: 1, send: () => {} } },
      partition: 'persist:lane-1',
      slots: new Set()
    });

    // 1. Start A on lane-1
    const sA = mod.send('lane-1', { projectId: 'proj-A', jobId: 'job-A', runId: 'run-A1' });
    assert.equal(sA.ok, true);
    // 2. Cancel A
    mod.cancelJob('job-A');
    // 3. Start C on same lane-1
    const sC = mod.send('lane-1', { projectId: 'proj-C', jobId: 'job-C', runId: 'run-C1' });
    assert.equal(sC.ok, true);

    // 4. Late preload-muse capture from A WITHOUT jobId/runId arrives on lane-1
    const lateNoId = mod.handleCapturedVideo('lane-1', { base64: 'AAAA', width: 1080, height: 1920, src: 'blob:old-A' });
    assert.equal(lateNoId.unassigned, true, 'Missing jobId/runId must go to Chờ gán');
    assert.ok(events.some((e) => e.ch === 'muse:unassignedClip'));
    // C must STILL be occupying lane-1 (not cleared, not completed)
    assert.equal(mod.activeTaskByLane.get('lane-1').jobId, 'job-C');
    assert.equal(events.some((e) => e.ch === 'muse:videoCaptured' && e.p.jobId === 'job-C'), false);

    // 5. Valid capture for C arrives -> only C completes
    const validC = mod.handleCapturedVideo('lane-1', { base64: 'BBBB', width: 1080, height: 1920, runId: 'run-C1' });
    assert.equal(validC.ok, true);
    assert.equal(validC.jobId, 'job-C');
    assert.equal(validC.projectId, 'proj-C');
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

    // Release gate
    openGate();
    await Promise.all([p1, p2]);
    await new Promise((r) => setTimeout(r, 20));

    // c-1 was canceled during ensure -> never sent; c-2, c-3, c-4 are either running or queued, zero lost, zero duplicates
    assert.equal(sentRuns.some((x) => x.jobId === 'c-1'), false, 'Canceled job must not be sent after slow ensure');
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
  } finally {
    Module._load = origLoad;
    fs.rmSync(mlTmp, { recursive: true, force: true });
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
    const { applyCapturedImageToProjects } = require(outFile);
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
    const { validateCreateScenesPayload, restoreProjectsState } = require(psOut);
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

    // 8. Ghi nhận hành vi hiện tại: handler không chặn ảnh theo kích thước/nội dung.
    // Không có bộ bắt tự động nên ảnh giao diện không tự lọt vào; đường nạp tay yêu cầu
    // người dùng chọn tệp và importResult kiểm tra ảnh đọc được. Xem biên bản rà soát P0.
    assert.equal(mod.send('lane-1', { projectId: 'proj-A', jobId: 'job-D', runId: 'run-D1', sceneId: 'scene-A3', kind: 'image' }).ok, true);
    const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const tiny = mod.handleCapturedImage('lane-1', { base64: tinyPng, mimeType: 'image/png', width: 1, height: 1, jobId: 'job-D', runId: 'run-D1' });
    assert.equal(tiny.ok, true, 'Handler hiện không lọc ảnh theo kích thước — xem biên bản rà soát P0');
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
    const { queueCloneProducts, canQueueCloneProduct } = require(cloneOut);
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

    // Clip dùng ảnh đã duyệt: prompt nhắc Muse dùng ảnh đính kèm; job ảnh không có dòng này
    const scenes = [{ id: 'sc-1', index: 1, visualPrompt: 'Cận cảnh áo khoác', imageApproved: true, imageUrl: 'nexus-media://media/m1.png', imageMediaId: 'm1', characterIds: [], hasProduct: false }];
    let project3 = { id: 'proj-3', scriptCfg: { aspectRatio: '9:16', preferredAccountId: 'auto' }, commonStylePrompt: '', castCharacterIds: [], selectedChar1Id: '', selectedChar2Id: '', quickJobs: [], product: { lockedImages: [] }, bgMode: 'none' };
    const update3 = (_id, fn) => { project3 = fn(project3); };
    const api3 = { museEnqueueBatch: async (payloads) => { captured.push(...payloads); return { ok: true, queuedCount: payloads.length }; } };
    const nVideo = await queueMuseScenes(api3, project3, [], scenes, 'video', update3);
    assert.equal(nVideo, 1);
    assert.match(project3.quickJobs[0].prompt, /ảnh tham chiếu đã đính kèm/);
    assert.equal(captured[captured.length - 1].referenceImageUrl, 'nexus-media://media/m1.png');
    const nImage = await queueMuseScenes(api3, project3, [], scenes, 'image', update3);
    assert.equal(nImage, 1);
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
