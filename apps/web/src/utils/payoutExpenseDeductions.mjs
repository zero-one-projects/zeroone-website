export const isProjectExpenseDeduction = (expense, project) =>
  expense.status === 'approved' && expense.project_id === project.id && expense.currency === project.currency &&
  !(expense.funding_pool === 'reserve' && expense.recoverable);

export function projectExpenseDeductions(expenses, project, collectionCents) {
  const candidates = expenses.filter(expense => isProjectExpenseDeduction(expense, project))
    .sort((a, b) => String(a.expense_date || '').localeCompare(String(b.expense_date || '')) || a.id.localeCompare(b.id));
  let available = Math.max(0, collectionCents);
  const deductions = [];
  for (const expense of candidates) {
    if (available === 0) break;
    const amount = Math.min(available, Math.round(Number(expense.deductibleRemaining) * 100));
    if (!(amount > 0)) continue;
    deductions.push({ id: expense.id, description: expense.description, amount: (amount / 100).toFixed(2), reserveRecovery: false });
    available -= amount;
  }
  return deductions;
}
