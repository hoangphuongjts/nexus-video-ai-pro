const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const path = require('node:path');

function loadShared(name) {
  const { text } = buildSync({
    entryPoints: [path.join(__dirname, '../src/shared', name + '.ts')],
    bundle: true,
    format: 'cjs',
    write: false
  }).outputFiles[0];
  const target = { exports: {} };
  new Function('module', 'exports', text)(target, target.exports);
  return target.exports;
}

test('prompt batch supports explicit markers, paragraphs and one prompt per line', () => {
  const { parseBatchPrompts } = loadShared('promptBatch');
  assert.deepEqual(parseBatchPrompts('\uFEFFa\r\n\r\na2\r\n === \r\nb === c', 'block'), ['a\n\na2', 'b === c']);
  assert.deepEqual(parseBatchPrompts(' a \n \n b ', 'block'), ['a', 'b']);
  assert.deepEqual(parseBatchPrompts(' a \r\n \r\n b ', 'line'), ['a', 'b']);
});

test('local prompt batch stays queued after restart without appearing in the Muse queue', () => {
  const { restoreProjectsState } = loadShared('projectState');
  const held = { id: 'draft', status: 'queued', heldForStart: true, promptBatch: { images: ['ref.png'] } };
  const submitted = { id: 'submitted', status: 'queued' };
  const { projects } = restoreProjectsState([{ id: 'p', quickJobs: [held, submitted] }], 'p');
  assert.deepEqual(projects[0].quickJobs[0], held);
  assert.equal(projects[0].quickJobs[1].status, 'interrupted');
});
