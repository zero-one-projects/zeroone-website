const { test } = require('node:test');
const assert = require('node:assert/strict');
const { revisionPolicy } = require('./quotation-revisions');

test('revision allowance counts only successful requotes, including pre-history responses once', async () => {
  const first = { action: 'requote', documentHash: 'first' };
  const second = { action: 'requote', documentHash: 'second' };
  const records = [];
  const transaction = {};
  const History = { async findAll(options) {
    assert.deepEqual(options.where, { quotationId: 42 });
    assert.equal(options.transaction, transaction);
    return records;
  } };
  const row = { id: 42, clientResponse: null };
  const policy = () => revisionPolicy(History, row, transaction);
  assert.equal((await policy()).revisionRequestsRemaining, 2);
  row.clientResponse = first;
  assert.equal((await policy()).revisionRequestsRemaining, 1);
  records.push({ response: first });
  assert.equal((await policy()).revisionRequestsUsed, 1);
  row.clientResponse = second;
  assert.equal((await policy()).revisionRequestsRemaining, 0);
  records.push({ response: second });
  row.clientResponse = { action: 'accept', documentHash: 'third' };
  assert.equal((await policy()).revisionRequestsUsed, 2);
  records.push({ response: { action: 'requote', documentHash: 'legacy-third' } });
  assert.equal((await policy()).revisionRequestsRemaining, 0);
});
