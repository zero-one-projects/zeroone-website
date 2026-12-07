import { render, screen, within } from '@testing-library/react';
import { defaultPayoutShares, previewShares, PayoutSharePreview, ProjectOwnerShares } from './PayoutShares';

test('share preview assigns every cent and rejects invalid percentages or deductions', () => {
 expect(previewShares(1000, defaultPayoutShares)).toEqual({ paul: 300, khalid: 300, alriza: 100, reserve: 300 });
 expect(previewShares(0.03, defaultPayoutShares)).toEqual({ paul: 0.01, khalid: 0.01, alriza: 0, reserve: 0.01 });
 expect(previewShares(-10, defaultPayoutShares)).toBeNull();
 expect(previewShares(100, { ...defaultPayoutShares, paul: 40 })).toBeNull();
});
test('live preview shows each owner and recalculates changed percentages', () => {
 const { rerender } = render(<PayoutSharePreview net={890} currency="PHP" />);
 expect(screen.getByRole('row', { name: 'Alriza 10% ₱89.00' })).toBeInTheDocument();
 expect(screen.getByText('₱89.00')).toBeInTheDocument();
 expect(screen.getAllByText('₱267.00')).toHaveLength(3);
 rerender(<PayoutSharePreview net={890} shares={{ paul: 50, khalid: 30, alriza: 10, reserve: 10 }} currency="PHP" />);
 expect(screen.getByText('₱445.00')).toBeInTheDocument();
});
test('summary separates review, approved, paid and remaining shares', () => {
 const snapshot = { amounts: { alriza: 100, khalid: 350, paul: 350, reserve: 200 }, owners: [{ id: 1, key: 'alriza' }] };
 render(<ProjectOwnerShares currency="PHP" allocations={[{ id: 'approved', status: 'approved', snapshot }, { id: 'review', status: 'for_review', snapshot }, { id: 'rejected', status: 'rejected', snapshot }]} payments={[{ distribution_id: 'approved', beneficiary_id: 1, kind: 'earnings', currency: 'PHP', amount: 25 }, { distribution_id: 'unrelated', beneficiary_id: 1, kind: 'earnings', currency: 'PHP', amount: 999 }]} />);
 const table = within(screen.getByRole('table', { name: 'Shares for this project' }));
 const alriza = within(table.getByRole('row', { name: /^Alriza/ }));
 expect(alriza.getAllByRole('cell').map(cell => cell.textContent)).toEqual(['₱100.00', '₱25.00', '₱75.00', '₱100.00']);
 expect(table.getByRole('rowheader', { name: 'Khalid' })).toBeInTheDocument();
 expect(table.getByRole('rowheader', { name: 'Paul' })).toBeInTheDocument();
 const reserve = within(table.getByRole('row', { name: /^ZeroOne reserve/ }));
 expect(reserve.getAllByRole('cell').map(cell => cell.textContent)).toEqual(['₱200.00', '—', '—', '₱200.00']);
});
