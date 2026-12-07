const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');

function compileTsToTemp(entryRelPath, outName) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-antispam-'));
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

function createMuseHarness() {
  const origLoad = Module._load;
  const ipcHandlers = new Map();
  Module._load = function (request) {
    if (request === 'electron') {
      return {
        BrowserWindow: class {},
        WebContentsView: class {},
        ipcMain: {
          handle: (ch, fn) => ipcHandlers.set(ch, fn),
          on: () => {}
        },
        session: { fromPartition: () => ({}) },
        app: { getPath: () => os.tmpdir() }
      };
    }
    return origLoad.apply(this, arguments);
  };

  const { outFile, tmpDir } = compileTsToTemp('src/main/modules/automation/MuseLaneModule.ts', 'MuseLaneModule');
  const storeData = new Map();
  const events = [];
  const { MuseLaneModule } = require(outFile);
  const mod = new MuseLaneModule();
  mod.init({
    resolve: (k) => {
      if (k === 'bus') return { emit: (_evt, msg) => events.push({ ch: msg.channel, p: msg.payload }) };
      if (k === 'ffmpegModule') return { write: () => ({ ok: true }) };
      if (k === 'store') {
        return {
          get: (key) => storeData.get(key),
          set: (key, val) => {
            storeData.set(key, val);
            return true;
          }
        };
      }
      return {};
    },
    register: () => {}
  });

  for (const lid of ['lane-1', 'lane-2']) {
    mod.lanes.set(lid, {
      win: { isDestroyed: () => false, destroy: () => {}, webContents: { id: lid === 'lane-1' ? 1 : 2, send: () => {} } },
      partition: `persist:${lid}`,
      slots: new Set()
    });
  }

  return {
    mod,
    events,
    storeData,
    ipcHandlers,
    cleanup() {
      mod.dispose();
      Module._load = origLoad;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  };
}

test('Anti-spam: config persistence, cooldown skip & timer re-dispatch, autoRotate, and maxAutoRetries', async () => {
  const h = createMuseHarness();
  try {
    // 1. Config persistence & clamping
    const res = h.mod.setAntiSpamConfig({
      cooldownMinSec: 1,
      cooldownMaxSec: 1,
      autoRotate: false,
      maxAutoRetries: 1
    });
    assert.equal(res.ok, true);
    assert.deepEqual(res.antiSpam, {
      cooldownMinSec: 1,
      cooldownMaxSec: 1,
      autoRotate: false,
      maxAutoRetries: 1
    });
    assert.deepEqual(h.storeData.get('muse:antiSpam'), res.antiSpam);
    h.mod.registerIpc({ handle: (ch, fn) => h.ipcHandlers.set(ch, fn), on: () => {} });
    assert.equal(typeof h.ipcHandlers.get('muse:accounts:setAntiSpam'), 'function');

    // 2. With autoRotate=false and lane-2 disabled, job 1 runs on lane-1, completes -> lane-1 enters 1s cooldown
    h.mod.updateAccount('lane-2', { enabled: false });
    await h.mod.enqueueBatch([
      { jobId: 'cd-1', projectId: 'p1', productId: 'prod1', variantIndex: 1, prompt: 'Prompt 1' },
      { jobId: 'cd-2', projectId: 'p1', productId: 'prod1', variantIndex: 2, prompt: 'Prompt 2' }
    ]);

    let running = h.events.filter((e) => e.ch === 'muse:jobStatus' && e.p.status === 'running').map((e) => e.p);
    assert.equal(running.length, 1);
    assert.equal(running[0].jobId, 'cd-1');
    assert.equal(running[0].laneId, 'lane-1');

    // Finish cd-1 -> lane-1 enters cooldown, so cd-2 must wait instead of dispatching immediately
    const cap = h.mod.handleCapturedVideo('lane-1', { base64: 'AA==', width: 1080, height: 1920, jobId: 'cd-1' });
    assert.equal(cap.ok, true);
    await new Promise((r) => setTimeout(r, 30));

    const stateDuringCooldown = h.mod.getAccountsState();
    const acc1 = stateDuringCooldown.accounts.find((a) => a.id === 'lane-1');
    assert.ok(acc1.cooldownUntil && acc1.cooldownUntil > Date.now(), 'lane-1 should expose cooldownUntil');
    assert.equal(stateDuringCooldown.waitingJobs[0]?.reason, 'Tài khoản đang nghỉ chống spam (Cooldown)');

    running = h.events.filter((e) => e.ch === 'muse:jobStatus' && e.p.status === 'running').map((e) => e.p);
    assert.equal(running.length, 1, 'cd-2 must not start while lane-1 is in cooldown');

    // Wait for 1s cooldown timer to fire and auto-dispatch cd-2
    await new Promise((r) => setTimeout(r, 1150));
    running = h.events.filter((e) => e.ch === 'muse:jobStatus' && e.p.status === 'running').map((e) => e.p);
    assert.equal(running.length, 2, 'cd-2 should auto-dispatch after cooldown expires');
    assert.equal(running[1].jobId, 'cd-2');

    // 3. Auto-retry on error (maxAutoRetries = 1): 1st error re-queues cd-2, 2nd error fails it
    h.mod.setAntiSpamConfig({ cooldownMinSec: 0, cooldownMaxSec: 0, maxAutoRetries: 1 });
    h.mod.handleJobError('lane-1', 'cd-2', 'Lỗi mạng tạm thời');
    await new Promise((r) => setTimeout(r, 30));

    const retryEvents = h.events.filter((e) => e.ch === 'muse:jobStatus' && e.p.jobId === 'cd-2' && e.p.status === 'queued' && String(e.p.stepText).includes('Tự thử lại lần 1/1'));
    assert.equal(retryEvents.length, 1, 'first error should auto-requeue cd-2');

    const failedBeforeSecond = h.events.filter((e) => e.ch === 'muse:jobStatus' && e.p.jobId === 'cd-2' && e.p.status === 'failed');
    assert.equal(failedBeforeSecond.length, 0);

    // 2nd error -> exceeds maxAutoRetries=1 -> emits failed
    h.mod.handleJobError('lane-1', 'cd-2', 'Lỗi mạng lần 2');
    const failedAfterSecond = h.events.filter((e) => e.ch === 'muse:jobStatus' && e.p.jobId === 'cd-2' && e.p.status === 'failed');
    assert.equal(failedAfterSecond.length, 1, 'second error should mark cd-2 failed');
  } finally {
    h.cleanup();
  }
});

test('Muse timeout holds sent images and videos for reconciliation without requeueing', () => {
  const { mod, events, cleanup } = createMuseHarness();
  try {
    for (const [kind, workerId] of [['image', 'lane-1'], ['video', 'lane-2']]) {
      const task = { kind, workerId, jobId: kind, projectId: 'project', runId: 'run-' + kind, submitRequested: true };
      mod.activeTaskByLane.set(workerId, task);
      mod.runsByRunId.set(task.runId, task);
      mod.activeRunIdByJobId.set(task.jobId, task.runId);
      mod.jobInputByJobId.set(task.jobId, { jobId: task.jobId });
      mod.onImageWatchTimeout(task.runId);
      assert.equal(task.awaitingReconcile, true);
      assert.equal(mod.activeTaskByLane.get(workerId), task);
      assert.equal(mod.batchQueue.length, 0);
      assert.equal(events.findLast((event) => event.ch === 'muse:jobStatus').p.awaitingReconcile, true);
    }
  } finally {
    cleanup();
  }
});
