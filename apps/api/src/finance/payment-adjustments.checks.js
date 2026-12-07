const assert = require('node:assert/strict');
module.exports = async ({ D, S, V, actors, today }) => {
  const account = await D.one("SELECT id FROM finance_accounts WHERE currency='PHP' LIMIT 1");
  const payment = { id: D.id(), kind: 'earnings', beneficiary_id: actors.paul.id, account_id: account.id, amount: '100.00', currency: 'PHP', payment_date: today, reference: 'TEST-OWNER-CORRECTION-SOURCE', request_key: D.id(), actor_id: actors.alriza.id };
  await S.insert('finance_payments', payment);
  const adjustment = { id: D.id(), payment_id: payment.id, amount: '-10.00', reference: 'TEST-OWNER-CORRECTION', reason: 'Actual historical payout corrected while retaining original financial history', actor_id: actors.alriza.id };
  await S.insert('finance_payment_adjustments', adjustment);
  assert.equal((await D.one('SELECT amount FROM finance_payments WHERE id=:id', { id: payment.id })).amount, '100.00');
  assert.equal((await D.one('SELECT amount FROM finance_effective_payments WHERE id=:id', { id: payment.id })).amount, '90.00');
  assert.equal((await V.finance(actors.alriza)).payments.find(p => p.id === payment.id).amount, '90.00');
  assert.equal((await V.workspace(actors.paul)).payments.find(p => p.id === payment.id).amount, '90.00');
  await assert.rejects(D.run('DELETE FROM finance_payment_adjustments WHERE id=:id', { id: adjustment.id }), /immutable/i);
  console.log('Payment correction checks passed: original source retained, corrected Finance and owner views, immutable adjustment history.');
};
