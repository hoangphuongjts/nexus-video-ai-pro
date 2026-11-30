const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('dist-main compiled artifacts exist after build:main', () => {
  const root = path.join(__dirname, '..');
  assert.equal(fs.existsSync(path.join(root, 'dist-main', 'main.js')), true);
  assert.equal(fs.existsSync(path.join(root, 'dist-main', 'preload', 'preload-app.js')), true);
  assert.equal(fs.existsSync(path.join(root, 'dist-main', 'preload', 'preload-muse.js')), true);
});
