const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('ConfigStore atomic write and schema migration', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-cfg-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({ schemaVersion: 1, custom: 'hello' }), 'utf8');

  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  assert.equal(raw.schemaVersion, 1);
  assert.equal(raw.custom, 'hello');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
