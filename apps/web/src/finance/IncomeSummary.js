import { Table } from './Forms';
import { money } from './WorkflowFields';

export default function IncomeSummary({ income, currency, projectSelected }) {
  const summary = income.summary || {};
  return <section className="income-summary" aria-label="Income and monthly expense summary">
    <div className="finance-stats">
      <article><span>Total monthly income</span><strong>{money(summary.monthlyGross, currency)}</strong><small>Subscription and maintenance payments received</small></article>
      <article><span>Monthly expenses paid</span><strong>{money(summary.monthlyExpenses, currency)}</strong><small>Company payments charged to monthly operating funds</small></article>
      <article><span>Actual monthly income</span><strong className={Number(summary.monthlyActual) < 0 ? 'income-negative' : ''}>{money(summary.monthlyActual, currency)}</strong><small>After monthly processing fees of {money(summary.monthlyFees, currency)} and paid monthly expenses</small></article>
      <article><span>Custom project income</span><strong>{money(summary.customGross, currency)}</strong><small>Custom Development and Hybrid development payments</small></article>
      <article><span>Setup fee income</span><strong>{money(summary.setupGross, currency)}</strong><small>Ready-made and Custom Subscription setup payments</small></article>
      <article><span>Processing fees</span><strong>{money(income.fees, currency)}</strong><small>All payment categories in the selected period</small></article>
    </div>
    <p className="finance-attention">Actual monthly income = monthly payments received − monthly processing fees − paid monthly expenses. Dates follow actual receipts and company payments for the selected month, quarter or year. Pending bills and unpaid expenses are excluded.{projectSelected ? ' Project filter active: unassigned company-wide expenses are excluded. Choose All projects to see the full monthly operating result.' : ''}</p>
    <p className="income-summary-total">All client payments: <b>{money(income.gross, currency)}</b> · Net collections after processing fees, before expenses: <b>{money(income.net, currency)}</b></p>
    <details className="finance-card"><summary>View monthly expense deductions ({income.monthlyExpensePayments?.length || 0})</summary><Table title="Monthly expenses deducted in this period" rows={income.monthlyExpensePayments || []} columns={[
      { key: 'date', label: 'Company paid on' }, { key: 'description', label: 'Expense' }, { key: 'expenseReference', label: 'Expense reference' },
      { key: 'reference', label: 'Payment reference' }, { key: 'account', label: 'Paid from' }, { key: 'amount', label: 'Deducted', render: r => money(r.amount, r.currency) }
    ]} /><p>Only payments for expenses charged to Monthly operating funds are deducted here. Project/reserve expenses and owner payouts stay in their own funds.</p></details>
  </section>;
}
