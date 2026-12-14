import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import BillingPanel from './BillingPanel';
import { consumeProjectBillingReturn, openProjectBilling } from '../utils/projectBillingNavigation';
const originalFetch = global.fetch;
const context = { project: { id: 'project-one', clientId: 'client-one', clientName: 'Selected company', title: 'Selected system', currency: 'PHP' }, purpose: { stageKey: 'setup', name: 'Setup fee', amount: '1000.00' }, statement: null };
const statement = { id: 91, reference: 'BILL-00091', period: '2026-11', document: { clientName: 'Selected company', clientEmail: 'client@example.com', title: 'Selected system', currency: 'PHP', total: 1000, dueOn: '2099-12-01' } };
const ok = value => ({ ok: true, json: async () => value });
afterEach(() => { global.fetch = originalFetch; window.history.replaceState({}, '', '/'); });
function setup(result = context, fail = false, fromProjects = false) {
 if (fromProjects) {
  window.history.replaceState({}, '', '/admin/projects');
  openProjectBilling('project-one', 'setup');
 } else {
  window.history.replaceState({}, '', '/admin/billing?project=project-one&stage=setup');
 }
 let bills = result.statement ? [result.statement] : [];
 global.fetch = jest.fn(async (url, options = {}) => {
  if (url.includes('/billing-context?')) return fail ? { ok: false, json: async () => ({ message: 'Project not found.' }) } : ok(result);
  if (options.method === 'PATCH') return ok({
   schedule: { ...result.billingSchedule, ...JSON.parse(options.body) }, message: 'Automatic billing schedule saved.'
  });
  if (url.endsWith('/billing/91/send') && options.method === 'POST') return ok({ statement, message: 'Billing statement submitted.' });
  if (options.method === 'POST') {
   bills = [statement];
   return ok({ statement, message: 'Project billing saved.' });
  }
  return ok(url.endsWith('/clients') ? { clients: [] } : { statements: bills, total: bills.length });
 });
 render(<BillingPanel token="finance" />);
}

test('Billing opens the project billing popup and saves using the selected project and purpose', async () => {
 setup();
 const dialog = screen.getByRole('dialog', { name: 'Generate billing statement' });
 expect(await within(dialog).findByText('Selected company')).toBeInTheDocument();
 expect(within(dialog).getByText('Selected system')).toBeInTheDocument();
 expect(within(dialog).getByText('Setup fee')).toBeInTheDocument();
 expect(fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
 fireEvent.change(within(dialog).getByLabelText('Billing notes (optional)'), { target: { value: 'Project setup payment' } });
 fireEvent.click(within(dialog).getByRole('button', { name: 'Generate Billing' }));
 expect(await screen.findByText('Project billing saved.')).toBeInTheDocument();
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 expect(window.location.pathname).toBe('/admin/billing');
 expect(new URLSearchParams(window.location.search).has('project')).toBe(false);
 expect(await screen.findByRole('button', { name: 'Download PDF' })).toBeInTheDocument();
 expect(screen.queryByRole('button', { name: 'Download Latest Bill' })).not.toBeInTheDocument();
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/workspace/projects/project-one/bills'), expect.objectContaining({ method: 'POST', body: expect.stringContaining('"stageKey":"setup"') }));
 await waitFor(() => expect(screen.queryByText('Loading billing…')).not.toBeInTheDocument());
});

test('cancel closes the popup and leaves the Billing section without generating a statement', async () => {
 setup();
 const dialog = screen.getByRole('dialog');
 await within(dialog).findByText('Selected company');
 fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 expect(window.location.pathname).toBe('/admin/billing');
 expect(window.location.search).toBe('');
 expect(fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
 await waitFor(() => expect(screen.queryByText('Loading billing…')).not.toBeInTheDocument());
});

test('an existing project statement is opened without creating another statement', async () => {
 setup({ ...context, statement });
 const dialog = screen.getByRole('dialog');
 fireEvent.click(await within(dialog).findByRole('button', { name: 'Open Existing Statement' }));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 expect(await screen.findByText(statement.reference)).toBeInTheDocument();
 expect(fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
 await waitFor(() => expect(screen.queryByText('Loading billing…')).not.toBeInTheDocument());
});

test('an unavailable project displays an error and never offers a billing submit button', async () => {
 setup(context, true);
 const dialog = screen.getByRole('dialog');
 expect(await within(dialog).findByRole('alert')).toHaveTextContent('Project not found.');
 expect(within(dialog).queryByRole('button', { name: 'Generate Billing' })).not.toBeInTheDocument();
 await waitFor(() => expect(screen.queryByText('Loading billing…')).not.toBeInTheDocument());
});

test('a project bill dialog can save the same automatic billing schedule before generating a bill', async () => {
 setup({ ...context, billingSchedule: { projectId: 'project-one', title: 'Selected system', canEnable: true, enabled: false, firstSendOn: '', paused: false } });
 const dialog = within(screen.getByRole('dialog', { name: 'Generate billing statement' }));
 const schedule = await dialog.findByRole('switch', { name: 'Automatic billing for Selected system' });
 fireEvent.click(schedule);
 fireEvent.change(dialog.getByLabelText('First send date'), { target: { value: '2099-01-31' } });
 fireEvent.click(dialog.getByRole('button', { name: 'Turn on' }));
 await dialog.findByText('Automatic billing schedule saved.');
 expect(schedule).toBeChecked();
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/clients/client-one/billing-schedule/project-one'), expect.objectContaining({
  method: 'PATCH', body: JSON.stringify({ enabled: true, firstSendOn: '2099-01-31' })
 }));
 expect(fetch.mock.calls.some(([, options]) => options.method === 'POST')).toBe(false);
 fireEvent.click(dialog.getByRole('button', { name: 'Generate Billing' }));
 await screen.findByText('Project billing saved.');
});

test('sending a statement opened from Projects closes the dialog and returns to its project', async () => {
 setup({ ...context, statement }, false, true);
 const billingDialog = screen.getByRole('dialog', { name: 'Generate billing statement' });
 fireEvent.click(await within(billingDialog).findByRole('button', { name: 'Open Existing Statement' }));
 expect(window.location.pathname).toBe('/admin/billing');
 fireEvent.click(await screen.findByRole('button', { name: 'Send to Client' }));
 fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send Email' }));
 await waitFor(() => expect(window.location.pathname).toBe('/admin/projects'));
 expect(window.location.search).toBe('?project=project-one');
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 expect(consumeProjectBillingReturn()).toMatchObject({ projectId: 'project-one', stageKey: 'setup', message: 'Billing statement submitted.' });
});

test('canceling project billing returns to the project without generating a statement', async () => {
 setup(context, false, true);
 const dialog = screen.getByRole('dialog', { name: 'Generate billing statement' });
 await within(dialog).findByText('Selected company');
 fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 await waitFor(() => expect(window.location.pathname).toBe('/admin/projects'));
 expect(window.location.search).toBe('?project=project-one');
 expect(fetch.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
});
