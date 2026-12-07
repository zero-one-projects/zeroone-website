const D = require('./db');
function summarize(project, receipts, expenses, allocations, payments, recoveries = []) {
 const ownReceipts = receipts.filter(r => r.projectId === project.id && r.currency === project.currency && r.allocated && r.accountId && !r.reviewWarning && Number(r.amount) > 0);
 const net = (total, receipt) => total + D.cents(String(receipt.amount)) - D.cents(String(receipt.fee || 0));
 const oneTime = ownReceipts.filter(receipt => !receipt.monthly && !receipt.upgrade);
 const collected = oneTime.reduce(net, 0);
 const costs = expenses.filter(e => e.project_id === project.id && e.currency === project.currency && e.status === 'approved').reduce((n,e) => n + D.cents(String(e.amount)), 0);
 const ownAllocations = allocations.filter(allocation => allocation.project_id === project.id);
 const approved = ownAllocations.filter(allocation => allocation.status === 'approved');
 const reserveRecorded = project.historicalCompanyReserveRecorded || approved.some(allocation => Number(D.json(allocation.snapshot)?.amounts?.reserve) > 0) ||
  receipts.some(receipt => receipt.projectId === project.id && receipt.currency === project.currency && !receipt.monthly && receipt.historical);
 const committed = approved.reduce((n,a) => n + D.cents(String(a.net_amount)), 0);
 const paid = payments.filter(p => p.project_id === project.id && p.currency === project.currency && p.kind === 'earnings').reduce((n,p) => n + D.cents(String(p.amount)), 0);
 const recovered = recoveries.filter(r => r.project_id === project.id).reduce((n,r) => n + D.cents(String(r.amount)), 0);
 const availableForAllocation = Math.max(0, collected - costs - recovered - Math.max(committed, paid));
 const allocated = new Set(approved.flatMap(allocation => (D.json(allocation.sources) || []).map(source => source.key)));
 const legacyCutoff = ownAllocations
  .filter(allocation => allocation.sources == null && ['approved', 'superseded'].includes(allocation.status) && allocation.approved_at)
  .reduce((latest, allocation) => Math.max(latest, new Date(allocation.approved_at).getTime()), 0);
 const unallocated = oneTime.filter(receipt => !receipt.historical && !receipt.stageKey?.startsWith('upgrade:') && !allocated.has(receipt.key) &&
  (!legacyCutoff || new Date(receipt.enteredAt).getTime() > legacyCutoff)).reduce(net, 0);
 return { eligible: ownReceipts.length > 0, collected: D.money(collected), approvedExpenses: D.money(costs), approvedAllocations: D.money(committed), paid: D.money(paid), reserveRecoveries: D.money(recovered), availableForAllocation: D.money(availableForAllocation), availableForPayment: D.money(Math.max(0, collected - costs - recovered - paid)), expenseFundingAvailable: D.money(reserveRecorded ? 0 : Math.max(0, Math.min(availableForAllocation, unallocated))) };
}
async function balance(projectId, tx) {
 const P = require('./workflow-projects');
 const projects = await P.projects(tx), project = projects.find(candidate => candidate.id === projectId);
 if (!project) D.fail('Registered project not found.', 404);
 const receipts = await P.collections(projects, tx);
 const expenses = await D.rows("SELECT project_id,currency,status,amount FROM finance_expenses WHERE project_id=:id", { id: projectId }, tx);
 const allocations = await D.rows('SELECT d.project_id,d.status,d.net_amount,d.approved_at,d.snapshot,s.sources FROM finance_distributions d LEFT JOIN finance_distribution_stages s ON s.distribution_id=d.id WHERE d.project_id=:id', { id: projectId }, tx);
 const payments = await D.rows("SELECT project_id,currency,kind,amount FROM finance_effective_payments WHERE project_id=:id AND kind='earnings'", { id: projectId }, tx);
 const recoveries = await D.rows("SELECT d.project_id,x.amount FROM finance_stage_deductions x JOIN finance_distributions d ON d.id=x.distribution_id WHERE d.project_id=:id AND d.status='approved' AND x.reserve_recovery=1", { id: projectId }, tx);
 return summarize(project, receipts, expenses, allocations, payments, recoveries);
}
async function assertAllocation(projectId, amount, extraRecovery, tx) {
 const current = await balance(projectId, tx);
 if (!current.eligible) D.fail('Record and confirm an actual project payment before calculating payouts.');
 if (D.cents(amount) + extraRecovery > D.cents(current.availableForAllocation)) D.fail(`Payout allocation exceeds the project's available collected balance after approved expenses and previous allocations (${current.availableForAllocation}). Include the remaining approved expense deductions or record another received payment.`, 409);
 return current;
}
module.exports = { summarize, balance, assertAllocation };
