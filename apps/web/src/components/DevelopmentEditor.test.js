import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import DevelopmentEditor from './DevelopmentEditor';
import DevelopmentSummary from './DevelopmentSummary';
import { newQuotation, quotationTotals } from '../utils/quotation';
import { validateDevelopment } from '../utils/developmentTerms';

test('milestones recalculate from price and agreed features without creating extra installment charges', () => {
  let current;
  function Harness() {
    const [document, setDocument] = useState({ ...newQuotation(), items: [{ description: 'Project', quantity: 1, unitPrice: 10000 }] });
    current = document;
    const total = quotationTotals(document).total;
    return <><DevelopmentEditor document={document} total={total} onChange={changes => setDocument(value => ({ ...value, ...changes }))} /><output aria-label="Total">{total}</output><DevelopmentSummary document={document} /></>;
  }
  render(<Harness />);
  expect(screen.getByLabelText('Milestone 1 amount')).toHaveTextContent('3,000.00');
  const amount = screen.getByLabelText('Project amount (PHP)');
  fireEvent.change(amount, { target: { value: '123.' } });
  expect(amount).toHaveValue('123.');
  fireEvent.change(amount, { target: { value: '123.45' } });
  expect(amount).toHaveValue('123.45');
  for (const value of ['1e5', '-500', '123.456', '123abc', '100000001']) {
    fireEvent.change(amount, { target: { value } });
    expect(amount).toHaveValue('123.45');
  }
  fireEvent.change(screen.getByLabelText('Project amount (PHP)'), { target: { value: '30000' } });
  expect(screen.getByLabelText('Total project cost for milestones')).toHaveTextContent('30,000.00');
  expect(screen.getByLabelText('Milestone 1 amount')).toHaveTextContent('9,000.00');
  expect(screen.getByLabelText('Milestone 2 amount')).toHaveTextContent('15,000.00');
  expect(screen.getByLabelText('Milestone 3 amount')).toHaveTextContent('6,000.00');
  expect(current.items).toHaveLength(1);
  expect(current.items[0].unitPrice).toBe('30000');
  fireEvent.change(screen.getByLabelText('Project amount (PHP)'), { target: { value: '10000' } });
  fireEvent.change(screen.getByLabelText('Milestone 1 percentage'), { target: { value: '40' } });
  expect(screen.getByText(/Milestone total: 110%/)).toBeInTheDocument();
  expect(() => validateDevelopment(current)).toThrow(/100%/);
  fireEvent.change(screen.getByLabelText('Milestone 2 percentage'), { target: { value: '40' } });
  expect(screen.getByLabelText('Milestone 1 amount')).toHaveTextContent('4,000.00');
  fireEvent.click(screen.getByRole('button', { name: 'Add feature / module' }));
  fireEvent.change(screen.getByLabelText('Sub feature', { exact: true }), { target: { value: 'Booking reports' } });
  expect(screen.queryByLabelText('Feature 1 inclusion')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add sub feature' }));
  fireEvent.change(screen.getByLabelText('Sub feature 2'), { target: { value: 'Reports by booking date' } });
  expect(validateDevelopment(current).projectFeatures[0]).toMatchObject({ title: 'Booking reports', status: 'included', subFeatures: ['Reports by booking date'] });
  expect(within(screen.getByRole('region', { name: 'Agreed features and scope of work' })).getByText('Reports by booking date')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add feature / module' }));
  fireEvent.change(screen.getAllByLabelText('Sub feature', { exact: true })[1], { target: { value: 'User roles' } });
  fireEvent.click(screen.getByRole('button', { name: 'Move feature 2 up' }));
  expect(screen.getAllByLabelText('Sub feature', { exact: true })[0]).toHaveValue('User roles');
  fireEvent.click(screen.getByRole('button', { name: 'Remove sub feature 2 from feature 2' }));
  expect(screen.queryByText('Reports by booking date')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove feature 2' }));
  expect(screen.getByLabelText('Total')).toHaveTextContent('10000');
});

test('Custom Development hides add-on controls while retaining agreed pricing', () => {
  const document = { ...newQuotation(),
    items: [{ description: 'Project fee', quantity: 1, unitPrice: 10000 }],
    projectFeatures: [{ id: 'reports', category: 'Reporting', title: 'Booking reports',
      description: '', status: 'optional', selected: true, price: 2000 }] };
  render(<DevelopmentEditor document={document} total={quotationTotals(document).total} onChange={jest.fn()} />);
  expect(screen.getByLabelText('Sub feature', { exact: true })).toHaveValue('Booking reports');
  expect(screen.queryByLabelText('Feature 1 add-on price (PHP)')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Feature 1 add-on agreed — include in project total')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Total project cost for milestones')).toHaveTextContent('12,000.00');
});

test.each(['subscription', 'pos', 'sync_court'])('features in %s quotations require a one-time price', quoteType => {
  function Harness() {
    const [document, setDocument] = useState({ ...newQuotation(), quoteType, paymentMilestones: undefined,
      items: [{ description: 'Subscription fee', chargeType: 'recurring', quantity: 1, unitPrice: 1500 }] });
    const total = quotationTotals(document);
    return <><DevelopmentEditor document={document} scopeOnly onChange={changes => setDocument(previous => ({ ...previous, ...changes }))} />
      <output aria-label="One-time total">{total.total}</output>
      <output aria-label="Recurring total">{total.recurringTotal}</output></>;
  }
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'Add feature / module' }));
  const price = screen.getByLabelText('Feature 1 price (PHP)');
  expect(price).toBeRequired();
  expect(price).toHaveValue(null);
  expect(price.checkValidity()).toBe(false);
  fireEvent.change(price, { target: { value: '0' } });
  expect(price.checkValidity()).toBe(true);
  fireEvent.change(price, { target: { value: '2500.50' } });
  expect(screen.getByLabelText('One-time total')).toHaveTextContent('2500.5');
  expect(screen.getByLabelText('Recurring total')).toHaveTextContent('1500');
});
