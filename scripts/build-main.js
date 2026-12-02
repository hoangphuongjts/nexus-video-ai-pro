const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

async function buildMain() {
  const root = path.join(__dirname, '..');
  await esbuild.build({
    entryPoints: [
      path.join(root, 'src/main/main.ts'),
      path.join(root, 'src/preload/preload-app.ts'),
      path.join(root, 'src/preload/preload-muse.ts'),
      path.join(root, 'src/preload/preload-muse-agent.ts'),
      path.join(root, 'src/preload/preload-ai.ts')
    ],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outdir: path.join(root, 'dist-main'),
    outbase: path.join(root, 'src'),
    external: ['electron', 'ffmpeg-static'],
    sourcemap: false
  });

  const nestedMain = path.join(root, 'dist-main/main/main.js');
  if (fs.existsSync(nestedMain)) {
    fs.copyFileSync(nestedMain, path.join(root, 'dist-main/main.js'));
  }
  console.log('Built main & preload scripts to dist-main/');
}

buildMain().catch((err) => {
  console.error(err);
  process.exit(1);
});
