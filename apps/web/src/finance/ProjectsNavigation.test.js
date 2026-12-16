import { render, screen, within } from '@testing-library/react';
import { WorkspaceNavigation } from './navigation';
import App from '../App';
jest.mock('../pages/AdminDashboardPage', () => function AdminPage({ page, workspaceSection }) { return <div data-testid="admin-route">{page}:{workspaceSection}</div>; });
afterEach(() => { localStorage.clear(); window.history.replaceState({}, '', '/'); });

test('Projects is its own active sidebar action outside Finance', () => {
 render(<WorkspaceNavigation permissions={{ finance: true, workspace: true }} page="finance" section="projects" />);
 const projects = screen.getByRole('link', { name: 'Projects' });
 expect(projects).toHaveAttribute('href', '/admin/projects');
 expect(projects).toHaveAttribute('aria-current', 'page');
 expect(projects.closest('details')).toBeNull();
 const finance = screen.getByText('Finance & Bookkeeping').closest('details');
 expect(finance).not.toHaveAttribute('open');
 expect(within(finance).queryByText('Projects')).not.toBeInTheDocument();
 expect(within(finance).queryByText('Overview & Income')).not.toBeInTheDocument();
});

test('operational finance access does not gain project access', () => {
 render(<WorkspaceNavigation permissions={{ finance: false, financeOperations: true, workspace: true }} page="owner" section="dashboard" />);
 expect(screen.queryByRole('link', { name: 'Projects' })).not.toBeInTheDocument();
 expect(screen.getByRole('link', { name: 'My Projects' })).toBeInTheDocument();
});

test.each(['/admin/projects', '/admin/projects/', '/admin/finance/projects'])('%s opens the project workspace', path => {
 localStorage.setItem('zerooneAdminToken', 'fixture');
 window.history.replaceState({}, '', path);
 render(<App />);
 expect(screen.getByTestId('admin-route')).toHaveTextContent('finance:projects');
});

test('the Payouts URL opens its dedicated Finance workspace', () => {
 localStorage.setItem('zerooneAdminToken', 'fixture');
 window.history.replaceState({}, '', '/admin/finance/payouts');
 render(<App />);
 expect(screen.getByTestId('admin-route')).toHaveTextContent('finance:payouts');
});

test('the Finance URL opens Money Flow & Reports by default', () => {
 localStorage.setItem('zerooneAdminToken', 'fixture');
 window.history.replaceState({}, '', '/admin/finance');
 render(<App />);
 expect(screen.getByTestId('admin-route')).toHaveTextContent('finance:flow');
});

test('the retired accounts URL redirects to the full Finance workspace', () => {
 localStorage.setItem('zerooneAdminToken', 'fixture');
 window.history.replaceState({}, '', '/admin/finance/accounts?advanced=1');
 render(<App />);
 expect(window.location.pathname).toBe('/admin/finance/flow');
 expect(window.location.search).toBe('');
 expect(screen.getByTestId('admin-route')).toHaveTextContent('finance:flow');
});
