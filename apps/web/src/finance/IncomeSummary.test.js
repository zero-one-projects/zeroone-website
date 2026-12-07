import { render, screen, within } from '@testing-library/react';
import IncomeSummary from './IncomeSummary';
const income = { gross: '39699.00', fees: '38.49', net: '39660.51', summary: { monthlyGross: '2699.00', monthlyFees: '18.49', monthlyExpenses: '300.00', monthlyActual: '2380.51', customGross: '35000.00', setupGross: '2000.00' }, monthlyExpensePayments: [{ id: 'p', description: 'Hosting', date: '2026-11-05', reference: 'HOST-PAY', expenseReference: 'HOST-EXP', amount: '300.00', currency: 'PHP', account: 'AUB' }] };
test('income cards separate monthly gross, actual after expenses, custom income, setup and all processing fees', () => {
  render(<IncomeSummary income={income} currency="PHP" />);
  for (const [label, amount] of [['Total monthly income', '₱2,699.00'], ['Monthly expenses paid', '₱300.00'], ['Actual monthly income', '₱2,380.51'], ['Custom project income', '₱35,000.00'], ['Setup fee income', '₱2,000.00'], ['Processing fees', '₱38.49']]) {
    expect(within(screen.getByText(label).closest('article')).getByText(amount)).toBeInTheDocument();
  }
  expect(screen.getByText(/After monthly processing fees of ₱18.49/)).toBeInTheDocument();
  expect(screen.getByText('HOST-PAY')).toBeInTheDocument();
  expect(screen.getByText('HOST-EXP')).toBeInTheDocument();
});
test('project-specific view explains why company-wide monthly expenses are excluded', () => {
  render(<IncomeSummary income={income} currency="PHP" projectSelected />);
  expect(screen.getByText(/Choose All projects to see the full monthly operating result/)).toBeInTheDocument();
});
