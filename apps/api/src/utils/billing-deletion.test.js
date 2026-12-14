const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeBillingDeletionIds } = require('./billing-deletion');
test('billing deletion accepts exact selections of up to 100 valid IDs', () => {
  assert.deepEqual(normalizeBillingDeletionIds(['2', 1, 2]), [1, 2]);
  for (const value of [undefined, [], 1, [0], [-1], ['x'], [Number.MAX_SAFE_INTEGER + 1], Array(101).fill(1)]) assert.throws(() => normalizeBillingDeletionIds(value));
});
