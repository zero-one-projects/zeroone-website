const { test } = require('node:test');
const assert = require('node:assert/strict');
const { quotationListStatus } = require('../../../web/src/utils/quotationListStatus.mjs');
test('list badges reflect current responses, changed documents, validity and shared links', () => {
  const now = Date.parse('2026-11-12T00:00:00Z');
  const row = { expiresAt: '2099-01-01T00:00:00Z', sharePath: null };
  assert.equal(quotationListStatus(row, now).key, 'draft');
  assert.equal(quotationListStatus({ ...row, sharePath: '/quotation/token' }, now).key, 'shared');
  assert.equal(quotationListStatus({ ...row, expiresAt: '2020-01-01' }, now).key, 'expired');
  assert.equal(quotationListStatus({ ...row, clientResponse: { action: 'accept', current: true } }, now).key, 'accepted');
  assert.equal(quotationListStatus({ ...row, clientResponse: { action: 'requote', current: true } }, now).key, 'requote');
  assert.equal(quotationListStatus({ ...row, clientResponse: { action: 'accept', current: false } }, now).key, 'changed');
});
