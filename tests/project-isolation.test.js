const test = require('node:test');
const assert = require('node:assert/strict');

test('Per-project state isolation keeps product and scenes separate', () => {
  const projects = [
    { id: 'p1', name: 'Dự án 1', product: { title: 'Áo khoác' }, scenes: [{ id: 's1' }] },
    { id: 'p2', name: 'Dự án 2', product: { title: 'Máy hút bụi' }, scenes: [] }
  ];

  const updateProject = (list, activeId, patch) =>
    list.map((p) => (p.id === activeId ? { ...p, ...patch } : p));

  const next = updateProject(projects, 'p2', { scenes: [{ id: 's2' }, { id: 's3' }] });
  assert.equal(next[0].product.title, 'Áo khoác');
  assert.equal(next[0].scenes.length, 1);
  assert.equal(next[1].product.title, 'Máy hút bụi');
  assert.equal(next[1].scenes.length, 2);
});
