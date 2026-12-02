const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');

async function loadStep4Exports() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-caption-test-'));
  const outFile = path.join(tmpDir, 'Step4MergeExportTab.cjs');
  const stubPlugin = {
    name: 'stub-ui-externals',
    setup(build) {
      build.onResolve({ filter: /^(react|react-dom|lucide-react)$/ }, (args) => ({
        path: args.path,
        namespace: 'stub-ui'
      }));
      build.onLoad({ filter: /.*/, namespace: 'stub-ui' }, () => ({
        contents: `
          const noop = () => null;
          const reactStub = {
            createElement: noop,
            Fragment: 'Fragment',
            createContext: () => ({ Provider: noop, Consumer: noop }),
            useContext: () => ({}),
            useState: (v) => [typeof v === 'function' ? v() : v, noop],
            useEffect: noop,
            useRef: (v) => ({ current: v }),
            useCallback: (fn) => fn,
            useMemo: (fn) => fn()
          };
          module.exports = new Proxy(reactStub, {
            get: (target, prop) => (prop in target ? target[prop] : prop === '__esModule' ? true : prop === 'default' ? reactStub : noop)
          });
        `,
        loader: 'js'
      }));
    }
  };
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/renderer/modules/workflow/Step4MergeExportTab.tsx')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: outFile,
    external: ['electron', 'ffmpeg-static'],
    plugins: [stubPlugin]
  });
  const mod = require(outFile);
  return { mod, tmpDir };
}

let step4;
let tmpDir;
test.before(async () => {
  const loaded = await loadStep4Exports();
  step4 = loaded.mod;
  tmpDir = loaded.tmpDir;
});
test.after(() => {
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('buildCaptionPrompt includes product, style, and scene dialogues', () => {
  const prompt = step4.buildCaptionPrompt({
    projectName: 'Chiến dịch Tết',
    productTitle: 'Serum Vitamin C',
    productPrice: '299.000đ',
    productDescription: 'Dưỡng sáng da, mờ thâm sau 7 ngày.',
    visualStyle: 'Review sản phẩm',
    mood: 'Năng lượng',
    aspectRatio: '9:16',
    ctaType: 'Mua ngay tại giỏ hàng',
    sceneDialogues: [
      'Da xỉn màu khiến bạn mất tự tin?',
      'Chỉ 2 giọt Serum Vitamin C mỗi sáng là đủ rạng rỡ!'
    ]
  });

  assert.match(prompt, /Serum Vitamin C/);
  assert.match(prompt, /299\.000đ/);
  assert.match(prompt, /Dưỡng sáng da/);
  assert.match(prompt, /Review sản phẩm/);
  assert.match(prompt, /Năng lượng/);
  assert.match(prompt, /Da xỉn màu khiến bạn mất tự tin\?/);
  assert.match(prompt, /hashtag/i);
});

test('buildLocalCaptionFallback produces deterministic local template', () => {
  const full = step4.buildLocalCaptionFallback({
    productTitle: 'Tai nghe ANC',
    productPrice: '450k',
    productDescription: 'Chống ồn chủ động 40dB'
  });
  assert.equal(full, 'Tai nghe ANC - Giá 450k\nChống ồn chủ động 40dB\n#review #sanphamhot #xuhuong');

  const minimal = step4.buildLocalCaptionFallback({});
  assert.equal(minimal, 'Sản phẩm\n\n#review #sanphamhot #xuhuong');
});

test('cleanGeneratedCaption strips markdown fences and whitespace', () => {
  assert.equal(
    step4.cleanGeneratedCaption('```text\nHook cực cháy!\n#review #xuhuong\n```'),
    'Hook cực cháy!\n#review #xuhuong'
  );
});

test('generateSocialCaption uses muse-agent first in auto mode without calling OpenAI', async () => {
  let openAiCalled = false;
  let musePrompt = '';
  const api = {
    store: { get: async () => 'auto' },
    museAgent: {
      getState: async () => ({ ready: true, account: { name: 'Muse 1' } }),
      chat: async (prompt) => {
        musePrompt = prompt;
        return { ok: true, text: 'Sáng da đón Tết ngay hôm nay!\n\n#serum #skincare #xuhuong' };
      }
    },
    secret: { has: async () => true },
    agentChat: async () => {
      openAiCalled = true;
      return { ok: true, text: 'should not be used' };
    }
  };

  const res = await step4.generateSocialCaption(api, {
    productTitle: 'Serum Vitamin C',
    sceneDialogues: ['Cảnh 1 thoại mẫu']
  });

  assert.equal(res.ok, true);
  assert.equal(res.via, 'muse-agent');
  assert.match(res.text, /#serum/);
  assert.match(musePrompt, /Serum Vitamin C/);
  assert.equal(openAiCalled, false);
});

test('generateSocialCaption falls back to OpenAI when muse-agent fails in auto mode', async () => {
  let capturedReq = null;
  const api = {
    store: {
      get: async (key) => (key === 'agent:providerPreference' ? 'auto' : key === 'agent:model' ? 'gpt-4.1-mini' : undefined)
    },
    museAgent: {
      getState: async () => ({ ready: true }),
      chat: async () => ({ ok: false, error: 'Muse timeout' })
    },
    secret: { has: async (k) => k === 'ai.openai.apiKey' },
    agentChat: async (req) => {
      capturedReq = req;
      return { ok: true, text: 'Bí quyết giữ da mịn màng!\n#lamdep #review #tiktokshop' };
    }
  };

  const res = await step4.generateSocialCaption(api, { productTitle: 'Kem dưỡng ẩm' });

  assert.equal(res.ok, true);
  assert.equal(res.via, 'openai');
  assert.equal(capturedReq.model, 'gpt-4.1-mini');
  assert.equal(capturedReq.role, 'coordinator');
  assert.match(res.text, /#lamdep/);
});

test('generateSocialCaption respects muse-only preference and falls back to local template', async () => {
  let openAiCalled = false;
  const api = {
    store: { get: async () => 'muse' },
    museAgent: {
      getState: async () => ({ ready: false, reason: 'Chưa đăng nhập Muse agent' }),
      chat: async () => ({ ok: false })
    },
    secret: { has: async () => true },
    agentChat: async () => {
      openAiCalled = true;
      return { ok: true, text: 'should not call' };
    }
  };

  const res = await step4.generateSocialCaption(api, {
    productTitle: 'Son lì',
    productPrice: '199k',
    productDescription: 'Màu đỏ cam'
  });

  assert.equal(openAiCalled, false);
  assert.equal(res.ok, false);
  assert.equal(res.via, 'fallback');
  assert.equal(res.text, 'Son lì - Giá 199k\nMàu đỏ cam\n#review #sanphamhot #xuhuong');
  assert.match(res.reason || '', /Chưa đăng nhập Muse agent/);
});

test('generateSocialCaption respects openai-only preference and falls back gracefully when unconfigured', async () => {
  let museCalled = false;
  const api = {
    store: { get: async () => 'openai' },
    museAgent: {
      getState: async () => {
        museCalled = true;
        return { ready: true };
      },
      chat: async () => ({ ok: true, text: 'should not call' })
    },
    secret: { has: async () => false }
  };

  const res = await step4.generateSocialCaption(api, {
    productTitle: 'Bình giữ nhiệt'
  });

  assert.equal(museCalled, false);
  assert.equal(res.ok, false);
  assert.equal(res.via, 'fallback');
  assert.match(res.text, /^Bình giữ nhiệt/);
  assert.match(res.text, /#review #sanphamhot #xuhuong$/);
});

test('Step4MergeExportTab wires loading state and status feedback for handleGenerateCaption', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/renderer/modules/workflow/Step4MergeExportTab.tsx'), 'utf8');
  assert.match(src, /const \[generatingCaption, setGeneratingCaption\] = useState\(false\)/);
  assert.match(src, /disabled=\{generatingCaption\}/);
  assert.match(src, /generatingCaption \? 'Đang tạo\.\.\.' : 'Tạo Caption \+ Hashtag'/);
  assert.match(src, /await generateSocialCaption\(/);
});
