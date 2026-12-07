import { render, screen, within } from '@testing-library/react';
import AdminDashboardPage from './AdminDashboardPage';
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; localStorage.clear(); });
test('Master Data expands into catalogs and Contracts, with a red due bill count on Clients', async () => {
  localStorage.setItem('zerooneAdminToken', 'test-admin');
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => {
    if (url.endsWith('/auth/me')) return { user: { id: 1, name: 'Admin' }, permissions: { sales: true, masterData: true, finance: true, companyDashboard: true } };
    if (url.endsWith('/payment-reminders')) return { count: 2, statements: [] };
    if (url.endsWith('/users')) return { users: [] };
    if (url.endsWith('/systems')) return { systems: [] };
    return { unreadCount: 0, quotations: {}, notifications: [], contents: [], knowledge: [], visits: [], users: [], systems: [] };
  } }));
  render(<AdminDashboardPage page="master-data" workspaceSection="custom-systems" />);
  const customLink = await screen.findByRole('link', { name: 'Custom Subscription-Based Solutions' });
  expect(customLink).toHaveAttribute('href', '/admin/master-data/custom-systems');
  expect(customLink).toHaveAttribute('aria-current', 'page');
  const group = customLink.closest('details');
  expect(group).toHaveAttribute('open');
  expect(within(group).getByRole('link', { name: 'Users' })).toHaveAttribute('href', '/admin/master-data/users');
  expect(within(group).getByRole('link', { name: 'Contracts' })).toHaveAttribute('href', '/admin/contracts');
  expect(screen.getAllByRole('link', { name: 'Contracts' })).toHaveLength(1);
  expect(await screen.findByLabelText('2 bills due for payment review')).toHaveClass('bg-red-600');
});
