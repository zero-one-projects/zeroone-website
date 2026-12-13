const D = require('./db');

// Cash basis: only actual company payments reduce the monthly operating pool.
// The original expense, an unpaid installment and a personal card payment do not.
function summarize(collections, payments, expenses, filters) {
  const sum = (rows, field = 'amount') => rows.reduce((n, r) => n + D.cents(r[field] || '0'), 0);
  const recurring = collections.filter(r => r.monthly);
  const monthlyExpensePayments = payments.flatMap(payment => {
    const expense = expenses.find(e => e.id === payment.expense_id && ['monthly', 'saas_monthly'].includes(e.funding_pool));
    const date = D.day(payment.payment_date);
    if (!expense || payment.currency !== filters.currency || date < filters.from || date > filters.to || (filters.projectId && expense.project_id !== filters.projectId)) return [];
    return [{ id: payment.id, expenseId: expense.id, description: expense.description, date, amount: payment.amount, currency: payment.currency, account: payment.account, reference: payment.reference, expenseReference: expense.external_reference }];
  });
  const monthlyGross = sum(recurring), monthlyFees = sum(recurring, 'fee'), monthlyExpenses = sum(monthlyExpensePayments);
  return {
    summary: {
      monthlyGross: D.money(monthlyGross), monthlyFees: D.money(monthlyFees), monthlyNet: D.money(monthlyGross - monthlyFees),
      monthlyExpenses: D.money(monthlyExpenses), monthlyActual: D.money(monthlyGross - monthlyFees - monthlyExpenses),
      customGross: D.money(sum(collections.filter(r => !r.monthly && !r.upgrade && ['project', 'hybrid'].includes(r.model)))),
      setupGross: D.money(sum(collections.filter(r => !r.monthly && !r.upgrade && !r.billingType && ['solutions', 'subscription'].includes(r.model))))
    }, monthlyExpensePayments
  };
}
module.exports = { summarize };
