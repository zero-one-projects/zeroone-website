const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolveWorkspace } = require('./workspace');
test('practice uses its own database while explicit disposable schemas remain isolated', () => {
  const saved = { liveDatabase: 'real', practiceDatabase: 'samples', mode: 'practice' };
  assert.deepEqual(resolveWorkspace('real', saved), { mode: 'practice', database: 'samples' });
  assert.deepEqual(resolveWorkspace('integration_test', saved), { mode: 'live', database: 'integration_test' });
  assert.deepEqual(resolveWorkspace('real', { ...saved, mode: 'live' }), { mode: 'live', database: 'real' });
  assert.throws(() => resolveWorkspace('real', { ...saved, practiceDatabase: 'real' }), /separate/);
});
