const D = require('./db');
const cents = value => Math.round(Number(value || 0) * 100);
const sum = (rows, get) => D.money(rows.reduce((n, row) => n + cents(get(row)), 0));
const receiptKinds = ['project_collection', 'invoice_collection', 'verified_collection'];
function monitoring({ destinations, accounts, movements, receipts, projects, payments, expenses = [], journals, filters }) {
 return ['PHP', 'USD'].map(currency => {
  const destination = destinations.find(d => d.currency === currency), account = accounts.find(a => a.id === destination?.account_id);
  if (!account) return { currency, account: null, history: [] };
  const all = movements.filter(m => m.account_id === account.id && m.currency === currency);
  const period = all.filter(m => D.day(m.transaction_date) >= filters.from && D.day(m.transaction_date) <= filters.to);
  const history = period.map(m => {
   const receipt = receipts.find(r => r.accountId === account.id && r.reference === m.reference && r.currency === currency);
   const project = projects.find(p => p.id === m.project_id);
   const payment = payments.find(p => `PAY:${p.id}` === m.source_key);
   const expense = expenses.find(e => e.id === payment?.expense_id);
   const journal = journals.find(j => j.source_key === m.source_key);
   return { ...m, date: D.day(m.transaction_date), client: project?.clientName || '', project: project?.title || '', solutionType: project?.group || '', stageKey: receipt?.stageKey || '', billingPeriod: receipt?.monthly ? receipt.stageKey.slice(8) : '', gross: receipt?.amount || null, fee: receipt?.fee || null, expenseId: payment?.expense_id || null, classification: expense?.classification || '', expenseDescription: expense?.description || '', category: expense?.category || '', journalStatus: journal?.status || 'awaiting_classification' };
  });
  return { currency, account, balance: account.ledger_balance, income: sum(period.filter(m => receiptKinds.includes(m.kind) && Number(m.amount) > 0), m => m.amount), expenses: sum(period.filter(m => ['supplier', 'reimbursement'].includes(m.kind)), m => -Number(m.amount)), otherOutflows: sum(period.filter(m => Number(m.amount) < 0 && !['supplier', 'reimbursement'].includes(m.kind)), m => -Number(m.amount)), opening: sum(all.filter(m => D.day(m.transaction_date) < filters.from), m => m.amount), closing: sum(all.filter(m => D.day(m.transaction_date) <= filters.to), m => m.amount), processingFees: sum(history.filter(m => receiptKinds.includes(m.kind)), m => m.fee), pendingPosting: history.filter(m => m.journalStatus !== 'posted').length, history };
 });
}
module.exports = { monitoring };
