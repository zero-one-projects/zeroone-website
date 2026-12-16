import userEvent from '@testing-library/user-event';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import SimpleFinanceWorkspace from './SimpleFinanceWorkspace';
import FinanceProjectsPanel from './FinanceProjectsPanel';
import { Installments } from './WorkflowFields';
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; window.history.replaceState({}, '', '/'); });
const project = { id: 'project-one', client_id: 'client-one', clientName: 'Sample POS client', title: 'POS system', group: 'solutions', currency: 'PHP', origin: 'in_person', active: true, total: '5000.00', received: '0.00', remaining: '5000.00', monthlyOutstanding: '1699.00', monthlyFee: '1699.00', monthlyMethod: 'external', monthlyAllowed: false, goLiveOn: '2026-11-01', milestones: [{ id: 'setup', stageKey: 'setup', name: 'Setup fee', amount: '5000.00', received: '0.00', remaining: '5000.00' }], receipts: [], bills: [], monthlyPeriods: [{ period: '2026-11', amount: '1699.00', paid: '0.00', remaining: '1699.00' }], otherCurrencyReceipts: [] };
const payload = { projects: [project], income: { gross: '1699.00', fees: '8.49', net: '1690.51', groups: [{ key: 'monthly_solutions', label: 'Monthly ready-made subscriptions', amount: '1699.00', fee: '8.49', net: '1690.51' }], collections: [] }, filters: { from: '2026-01-01', to: '2026-12-31' }, settings: { reviewed: true }, expenses: [], distributions: [], payments: [], cardPayments: [], selectedExpenses: [], accounts: [{ id: 'bank', name: 'Practice AUB', kind: 'bank', currency: 'PHP', is_active: 1 }], owners: [], chart: [], funds: { reserve: '0', monthly: '0', recovered: '0', pendingRecovery: [] }, moneyFlow: [], cashFlow: [] };
test('externally billed systems still collect setup fees while monthly actions only record external receipts', () => {
  const openForm = jest.fn();
  const eligibleReceipt = { key: 'PR:receipt', stageKey: 'setup', date: '2026-11-01', currency: 'PHP', amount: '100.00', allocated: true, eligibleForPayout: true };
  render(<FinanceProjectsPanel data={{ ...payload, projects: [{ ...project, receipts: [eligibleReceipt] }] }} openForm={openForm} download={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Open Project' }));
  expect(screen.getByRole('button', { name: 'Project Completed' })).toBeDisabled();
  fireEvent.click(within(screen.getByRole('heading', { name: 'Setup fee / development milestones' }).closest('section')).getByRole('button', { name: 'Record Payment', exact: true }));
  expect(openForm).toHaveBeenLastCalledWith('Confirm client payment', '/projects/project-one/payments', expect.any(Array), expect.objectContaining({ stageKey: 'setup', amount: '5000.00' }));
  expect(screen.queryByRole('button', { name: 'Generate / Open Monthly Bill' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Billing month'), { target: { value: '2026-11' } });
  fireEvent.click(screen.getByRole('button', { name: 'Record External Monthly Payment' }));
  expect(openForm).toHaveBeenLastCalledWith('Confirm client payment', '/projects/project-one/payments', expect.any(Array), expect.objectContaining({ stageKey: 'monthly:2026-11' }));
  expect(screen.queryByRole('button', { name: 'Calculate Payout' })).not.toBeInTheDocument();
});
test('a paid project can be completed and record its first support ticket', async () => {
 const paid = { ...project, received: '5000.00', remaining: '0.00', canComplete: true,
  milestones: [{ ...project.milestones[0], received: '5000.00', remaining: '0.00' }] };
 let completion = null;
 global.fetch = jest.fn(async (url, options = {}) => {
  if (url.includes('/projects/project-one/complete') && options.method === 'POST') {
   completion = { completedOn: '2026-12-07', from: '2026-01-01', through: '2099-12-31', tickets: [] };
   return { ok: true, json: async () => ({ message: 'Project completed.' }) };
  }
  if (url.includes('/projects/project-one/support-tickets') && options.method === 'POST') {
   const entry = JSON.parse(options.body);
   completion.tickets = [{ ...entry, id: 1, number: 'SUP-00001' }];
   return { ok: true, json: async () => ({ message: 'Support ticket SUP-00001 recorded.' }) };
  }
  const data = url.includes('/history?') ? { entries: [], total: 0 }
   : { ...payload, projects: [{ ...paid, completion, canComplete: !completion }] };
  return { ok: true, json: async () => data };
 });
 render(<SimpleFinanceWorkspace token="finance" section="projects" />);
 fireEvent.click(await screen.findByRole('button', { name: 'Open Project' }));
 expect(screen.queryByRole('heading', { name: 'Free support tickets' })).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button', { name: 'Project Completed' }));
 fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark Project Completed' }));
 const support = within(await screen.findByRole('region', { name: 'Three months of free support' }));
 fireEvent.click(support.getByRole('button', { name: 'Add Support Ticket' }));
 const dialog = within(screen.getByRole('dialog'));
 fireEvent.change(dialog.getByLabelText('Ticket support'), { target: { value: 'Display issue' } });
 fireEvent.change(dialog.getByLabelText('Issue'), { target: { value: 'Check the portal display' } });
 fireEvent.click(dialog.getByRole('button', { name: 'Save Ticket' }));
 expect(await support.findByRole('row', { name: /Display issue SUP-00001 Check the portal display/ })).toBeInTheDocument();
});

test('monthly actions are disabled until official Go-Live is configured', () => {
  render(<FinanceProjectsPanel data={{ ...payload, projects: [{ ...project, monthlyAllowed: true, goLiveOn: '' }] }} openForm={jest.fn()} download={jest.fn()} clientId="client-one" />);
  fireEvent.click(screen.getByRole('button', { name: 'Open Project' }));
  expect(screen.getByRole('button', { name: 'Generate / Open Monthly Bill' })).toBeDisabled();
});
test('income filters request the selected quarter and keep fees separate from gross collections', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => payload }));
  render(<SimpleFinanceWorkspace token="finance" />);
  expect(await screen.findByRole('heading', { name: 'Income by payment category' })).toBeInTheDocument();
  expect(screen.getByText('Monthly ready-made subscriptions')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Report by'), { target: { value: 'quarter' } });
  fireEvent.change(screen.getByLabelText('Quarter'), { target: { value: '2' } });
  await waitFor(() => expect(fetch.mock.calls.some(([url]) => url.includes('period=quarter') && url.includes('quarter=2'))).toBe(true));
  expect(screen.getByText('Processing fees')).toBeInTheDocument();
});
test('installments preserve total cents and month-end dates when split into three payments', () => {
  const onChange = jest.fn(); render(<Installments total="10000.00" value={[]} onChange={onChange} title="Company schedule" />);
  fireEvent.change(screen.getByLabelText('Company schedule first due date'), { target: { value: '2026-01-31' } });
  fireEvent.click(screen.getByRole('button', { name: 'Build company schedule' }));
  const rows = onChange.mock.calls[0][0];
  expect(rows.reduce((n, r) => n + Math.round(Number(r.amount) * 100), 0)).toBe(1000000);
  expect(rows.map(r => r.dueOn)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
});

test('expense reference is required while the attachment is optional without an exception reason', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => payload }));
  render(<SimpleFinanceWorkspace token="finance" section="expenses" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Expense' }));
  expect(screen.getByLabelText('Receipt number')).toBeRequired();
  const attachment = screen.getByLabelText(/Supporting receipt \/ document \(optional\)/);
  expect(attachment).toHaveAttribute('type', 'file');
  expect(attachment).not.toBeRequired();
  expect(screen.queryByLabelText(/Receipt exception reason/)).not.toBeInTheDocument();
});

test('Add Project saves independent payment terms and returns to the main project list', async () => {
  let saved = false;
  const created = { ...project, id: 'in-person-new', title: 'New development agreement', group: 'project', origin: 'in_person', monthlyFee: '0.00', goLiveOn: '2026-12-01' };
  global.fetch = jest.fn(async (url, init) => {
    if (url.endsWith('/project-options')) return { ok: true, json: async () => ({ clients: [{ id: 'client-one', name: 'Saved client', email: 'saved@example.com' }], systems: [{ id: 'pos', name: 'Cloud POS', category: 'subscription' }] }) };
    if (url.endsWith('/workspace/projects') && init.method === 'POST') { saved = true; return { ok: true, json: async () => ({ project: { id: created.id }, message: 'In-person project added to the client record.' }) }; }
    return { ok: true, json: async () => ({ ...payload, projects: saved ? [project, created] : [project] }) };
  });
  render(<SimpleFinanceWorkspace token="finance" section="projects" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Project' }));
  expect(screen.getByRole('dialog', { name: 'Add Project' })).toBeInTheDocument();
  fireEvent.change(await screen.findByLabelText('Client name'), { target: { value: 'client-one' } });
  expect(screen.getByLabelText('Client email')).toHaveValue('saved@example.com');
  expect(within(screen.getByRole('dialog', { name: 'Add Project' })).queryByLabelText('Receiving bank account')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Client email')).toHaveAttribute('readonly');
  expect(screen.getByRole('option', { name: 'Saved client' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Application Included'), { target: { value: 'included' } });
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: created.title } });
  expect(screen.getByLabelText('Official Go-Live date (optional)')).not.toBeRequired();
  fireEvent.change(screen.getByLabelText('Official Go-Live date (optional)'), { target: { value: '2026-12-01' } });
  expect(screen.getByText(/Three months of free support: 2026-12-01 through 2027-02-28/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Agreed development / purchase price'), { target: { value: '10000.00' } });
  expect(screen.getByLabelText('Rush fee (optional)')).not.toBeRequired();
  expect(screen.getByLabelText('Additional features (optional)')).toHaveValue('none');
  fireEvent.change(screen.getByLabelText('Rush fee (optional)'), { target: { value: '500.00' } });
  fireEvent.change(screen.getByLabelText('Additional features (optional)'), { target: { value: 'medium_features_server_upgrade' } });
  userEvent.upload(screen.getByLabelText('Contract PDF (required, maximum 2 MB)'), new File(['%PDF-fixture'], 'agreement.pdf', { type: 'application/pdf' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add Project' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const [, init] = fetch.mock.calls.find(([url, config]) => url.endsWith('/workspace/projects') && config.method === 'POST');
  expect(JSON.parse(init.body.get('payload'))).toEqual(expect.objectContaining({ clientId: 'client-one', title: created.title, type: 'project', mobileApp: 'included', developmentFee: '10000.00', rushFee: '500.00', additionalFeatures: 'medium_features_server_upgrade', monthlyFee: 0, goLiveOn: '2026-12-01', upfrontPercentage: 30, developmentPercentage: 50, go_livePercentage: 20 }));
  expect(await screen.findByRole('heading', { name: 'Client projects and systems' })).toBeInTheDocument();
  expect(await screen.findByText(created.title)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Back to projects' })).not.toBeInTheDocument();
});

test('Add Project shows a save error and keeps the entered deal available to retry', async () => {
  global.fetch = jest.fn(async (url, init) => {
    if (url.endsWith('/project-options')) return { ok: true, json: async () => ({ clients: [{ id: 'client-one', name: 'Saved client', email: 'saved@example.com' }], systems: [] }) };
    if (init.method === 'POST') return { ok: false, json: async () => ({ message: 'Choose an active client saved in Client Records.' }) };
    return { ok: true, json: async () => payload };
  });
  render(<SimpleFinanceWorkspace token="finance" section="projects" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Project' }));
  fireEvent.change(await screen.findByLabelText('Client name'), { target: { value: 'client-one' } });
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Keep this deal' } });
  userEvent.upload(screen.getByLabelText('Contract PDF (required, maximum 2 MB)'), new File(['%PDF-fixture'], 'agreement.pdf', { type: 'application/pdf' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add Project' }));
  expect(await screen.findByText('Choose an active client saved in Client Records.')).toBeInTheDocument();
  expect(screen.getByLabelText('Project name')).toHaveValue('Keep this deal');
});

test('manual projects require a contract and submit it as multipart data', async () => {
  global.fetch = jest.fn(async (url, init) => {
    if (url.endsWith('/project-options')) return { ok: true, json: async () => ({ clients: [{ id: 'client-one', name: 'Saved client', email: 'saved@example.com' }] }) };
    if (url.endsWith('/workspace/projects') && init.method === 'POST') return { ok: true, json: async () => ({ project: { id: project.id }, message: 'Project saved with contract.' }) };
    return { ok: true, json: async () => payload };
  });
  render(<SimpleFinanceWorkspace token="finance" section="projects" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Project' }));
  fireEvent.change(await screen.findByLabelText('Client name'), { target: { value: 'client-one' } });
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Contract project' } });
  const input = screen.getByLabelText('Contract PDF (required, maximum 2 MB)');
  expect(input).toBeRequired();
  expect(input.checkValidity()).toBe(false);
  fireEvent.submit(input.closest('form'));
  expect(await screen.findByText('Upload a contract PDF to add this project.')).toBeInTheDocument();
  expect(fetch.mock.calls.some(([, config]) => config?.method === 'POST')).toBe(false);
  const file = new File(['%PDF-fixture'], 'agreement.pdf', { type: 'application/pdf' });
  userEvent.upload(input, file);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add Project' }));
  await screen.findByText('Project saved with contract.');
  const [, init] = fetch.mock.calls.find(([url, config]) => url.endsWith('/workspace/projects') && config.method === 'POST');
  expect(init.body).toBeInstanceOf(FormData);
  expect(init.body.get('contract')).toBe(file);
  expect(JSON.parse(init.body.get('payload'))).toMatchObject({ title: 'Contract project', clientId: 'client-one' });
  expect(init.headers['Content-Type']).toBeUndefined();
});

test('ready-made type replaces Project name with a catalog dropdown and saves the selected solution', async () => {
  global.fetch = jest.fn(async (url, init) => {
    if (url.endsWith('/project-options')) return { ok: true, json: async () => ({ clients: [{ id: 'client-one', name: 'Saved client', email: 'saved@example.com' }], systems: [{ id: 'pos', name: 'Cloud-Based POS System', category: 'subscription' }, { id: 'custom', name: 'Client-specific custom portal', category: 'custom' }] }) };
    if (url.endsWith('/workspace/projects') && init.method === 'POST') return { ok: true, json: async () => ({ project: { id: project.id }, message: 'Ready-made project saved.' }) };
    return { ok: true, json: async () => payload };
  });
  render(<SimpleFinanceWorkspace token="finance" section="projects" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Project' }));
  fireEvent.change(await screen.findByLabelText('Client name'), { target: { value: 'client-one' } });
  fireEvent.change(screen.getByLabelText('Solution type'), { target: { value: 'solutions' } });
  expect(screen.queryByLabelText('Project name')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Subscription-Based Solution')).toBeRequired();
  expect(screen.getByRole('option', { name: 'Cloud-Based POS System' })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: 'Client-specific custom portal' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Subscription-Based Solution'), { target: { value: 'pos' } });
  fireEvent.change(screen.getByLabelText('Monthly subscription fee'), { target: { value: '1500.00' } });
  userEvent.upload(screen.getByLabelText('Contract PDF (required, maximum 2 MB)'), new File(['%PDF-fixture'], 'agreement.pdf', { type: 'application/pdf' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add Project' }));
  await screen.findByText('Ready-made project saved.');
  const [, init] = fetch.mock.calls.find(([url, config]) => url.endsWith('/workspace/projects') && config.method === 'POST');
  expect(JSON.parse(init.body.get('payload'))).toMatchObject({ type: 'solutions', systemId: 'pos', monthlyFee: '1500.00' });
});

test('project fields and save stay locked until a client is selected and relock when cleared', async () => {
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.endsWith('/project-options') ? { clients: [{ id: 'client-one', name: 'Saved company', email: 'saved@example.com' }] } : payload }));
  render(<SimpleFinanceWorkspace token="finance" section="projects" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Project' }));
  const dialog = screen.getByRole('dialog');
  const clientName = await within(dialog).findByLabelText('Client name');
  const save = within(dialog).getByRole('button', { name: 'Add Project' });
  const projectFields = Array.from(dialog.querySelectorAll('input, select, textarea')).filter(control => control !== clientName);
  expect(clientName).not.toBeDisabled();
  expect(save).toBeDisabled();
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).not.toBeDisabled();
  for (const field of projectFields) expect(field).toBeDisabled();
  fireEvent.submit(save.closest('form'));
  expect(fetch.mock.calls.some(([, config]) => config?.method === 'POST')).toBe(false);
  fireEvent.change(clientName, { target: { value: 'client-one' } });
  for (const field of projectFields) expect(field).not.toBeDisabled();
  expect(save).not.toBeDisabled();
  expect(within(dialog).getByLabelText('Client email')).toHaveValue('saved@example.com');
  expect(within(dialog).getByLabelText('Client email')).toHaveAttribute('readonly');
  fireEvent.change(clientName, { target: { value: '' } });
  for (const field of projectFields) expect(field).toBeDisabled();
  expect(save).toBeDisabled();
});

test('Open Project shows the overview before Edit Project opens the saved form', async () => {
 const entries = [];
 let current = { ...project, group: 'subscription', basePrice: '5000.00', rushFee: '250.00', total: '5250.00', mobileApp: 'included', additionalFeatures: 'minor_features', document_hash: 'original-project-hash', notes: 'Existing remarks', configuration: { notes: 'Existing remarks' } };
 global.fetch = jest.fn(async (url, init) => {
  if (url.endsWith('/project-options')) return { ok: true, json: async () => ({ clients: [{ id: 'client-one', name: current.clientName, email: 'saved@example.com' }], systems: [] }) };
  if (url.includes('/history?')) return { ok: true, json: async () => ({ entries: [...entries], page: 1, pageSize: 5, total: entries.length }) };
  if (url.endsWith('/projects/project-one') && init.method === 'PATCH') {
   const body = JSON.parse(init.body);
   entries.unshift({ id: 1, type: 'field_changes', changedBy: 'Project Admin', changedAt: '2026-11-22T00:00:00Z',
    changes: [{ field: 'title', label: 'Project name', before: current.title, after: body.title }] });
   current = { ...current, title: body.title, basePrice: body.developmentFee };
   return { ok: true, json: async () => ({ project: { id: current.id }, message: 'Project changes saved.' }) };
  }
  return { ok: true, json: async () => ({ ...payload, projects: [current] }) };
 });
 render(<SimpleFinanceWorkspace token="finance" section="projects" />);
 fireEvent.click(await screen.findByRole('button', { name: 'Open Project' }));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 expect(screen.getByRole('heading', { name: 'Setup fee / development milestones' })).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button', { name: 'Edit Project' }));
 const dialog = screen.getByRole('dialog', { name: 'Edit Project' });
 expect(await within(dialog).findByLabelText('Project name')).toHaveValue('POS system');
 expect(within(dialog).getByLabelText('Solution type')).toHaveValue('subscription');
 expect(within(dialog).getByLabelText('Client name')).toHaveValue('client-one');
 expect(within(dialog).getByLabelText('Agreed setup / development fee')).toHaveValue('5,000.00');
 expect(within(dialog).getByLabelText('Rush fee (optional)')).toHaveValue('250.00');
 expect(within(dialog).queryByLabelText('Remarks')).not.toBeInTheDocument();
 expect(within(dialog).getByLabelText('Contract PDF (optional, maximum 2 MB)')).not.toBeRequired();
 fireEvent.change(within(dialog).getByLabelText('Project name'), { target: { value: 'Updated project name' } });
 fireEvent.click(within(dialog).getByRole('button', { name: 'Save Changes' }));
 await screen.findByText('Project changes saved.');
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 const historyPanel = within(screen.getByRole('region', { name: 'Project edit history' }));
 expect(await historyPanel.findByText('Updated project name')).toBeVisible();
 expect(historyPanel.getByRole('heading', { name: 'Project edit history' })).toHaveFocus();
 expect(screen.getByRole('heading', { name: 'Setup fee / development milestones' })).toBeInTheDocument();
 const [, init] = fetch.mock.calls.find(([, config]) => config?.method === 'PATCH');
 expect(JSON.parse(init.body)).toMatchObject({ title: 'Updated project name', expectedHash: 'original-project-hash', developmentFee: '5000.00', rushFee: '250.00', notes: 'Existing remarks' });
});

test('editing errors keep the saved form open and Payments & Billing remains available', async () => {
 const current = { ...project, group: 'subscription', basePrice: '5000.00', document_hash: 'original-project-hash' };
 global.fetch = jest.fn(async (url, init) => {
  if (url.endsWith('/project-options')) return { ok: true, json: async () => ({ clients: [{ id: current.client_id, name: current.clientName }], systems: [] }) };
  if (init.method === 'PATCH') return { ok: false, json: async () => ({ message: 'This project has changed. Reopen it before saving your edits.' }) };
  return { ok: true, json: async () => ({ ...payload, projects: [current] }) };
 });
 render(<SimpleFinanceWorkspace token="finance" section="projects" />);
 fireEvent.click(await screen.findByRole('button', { name: 'Open Project' }));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 expect(screen.getByRole('heading', { name: 'Setup fee / development milestones' })).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button', { name: 'Edit Project' }));
 const dialog = screen.getByRole('dialog', { name: 'Edit Project' });
 fireEvent.change(await within(dialog).findByLabelText('Project name'), { target: { value: 'Pending edit' } });
 fireEvent.click(within(dialog).getByRole('button', { name: 'Save Changes' }));
 expect(await within(dialog).findByRole('alert')).toHaveTextContent('This project has changed');
 expect(within(dialog).getByLabelText('Project name')).toHaveValue('Pending edit');
 fireEvent.click(within(dialog).getByRole('button', { name: 'Payments & Billing' }));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 expect(screen.getByRole('heading', { name: 'Setup fee / development milestones' })).toBeInTheDocument();
});

test('Generate Bill navigates to Billing with the selected project and purpose', () => {
 const openForm = jest.fn();
 render(<FinanceProjectsPanel data={payload} openForm={openForm} download={jest.fn()} />);
 fireEvent.click(screen.getByRole('button', { name: 'Open Project' }));
 fireEvent.click(screen.getByRole('button', { name: 'Generate / Open Bill' }));
 expect(window.location.pathname).toBe('/admin/billing');
 expect(new URLSearchParams(window.location.search).get('project')).toBe(project.id);
 expect(new URLSearchParams(window.location.search).get('stage')).toBe('setup');
 expect(openForm).not.toHaveBeenCalled();
});

test('monthly bill navigation preserves the selected billing month', () => {
 render(<FinanceProjectsPanel data={{ ...payload, projects: [{ ...project, monthlyAllowed: true }] }} openForm={jest.fn()} download={jest.fn()} />);
 fireEvent.click(screen.getByRole('button', { name: 'Open Project' }));
 fireEvent.change(screen.getByLabelText('Billing month'), { target: { value: '2026-12' } });
 fireEvent.click(screen.getByRole('button', { name: 'Generate / Open Monthly Bill' }));
 const query = new URLSearchParams(window.location.search);
 expect(window.location.pathname).toBe('/admin/billing');
 expect(query.get('stage')).toBe('monthly:2026-12');
 expect(query.get('period')).toBe('2026-12');
});

test('due unpaid monthly rows offer Record Payment and future or paid rows do not', () => {
 const openForm = jest.fn();
 const rows = [
  { period: '2000-01', serviceFrom: '2000-01-01', serviceThrough: '2000-01-31', amount: '4500.00', paid: '0.00', remaining: '4500.00' },
  { period: '2000-02', serviceFrom: '2000-02-01', serviceThrough: '2000-02-29', amount: '4500.00', paid: '4500.00', remaining: '0.00' },
  { period: '2999-01', serviceFrom: '2999-01-01', serviceThrough: '2999-01-31', amount: '4500.00', paid: '0.00', remaining: '4500.00' }
 ];
 render(<FinanceProjectsPanel data={{ ...payload, projects: [{ ...project, goLiveOn: '1999-01-01', monthlyAllowed: true, monthlyPeriods: rows }] }} openForm={openForm} download={jest.fn()} />);
 fireEvent.click(screen.getByRole('button', { name: 'Open Project' }));
 const section = screen.getByRole('heading', { name: 'Monthly payment periods' }).closest('section');
 expect(within(section).getAllByRole('button', { name: 'Record Payment' })).toHaveLength(1);
 fireEvent.click(within(section).getByRole('button', { name: 'Record Payment' }));
 expect(openForm).toHaveBeenLastCalledWith('Confirm client payment', '/projects/project-one/payments', expect.any(Array), expect.objectContaining({ stageKey: 'monthly:2000-01', amount: '4500.00', createMonthlyBill: true }));
 expect(within(section).getAllByRole('button', { name: 'Generate / Open Bill' })).toHaveLength(1);
 fireEvent.click(within(section).getByRole('button', { name: 'Generate / Open Bill' }));
 expect(window.location.pathname).toBe('/admin/billing');
 expect(new URLSearchParams(window.location.search).get('stage')).toBe('monthly:2000-01');
 expect(new URLSearchParams(window.location.search).get('period')).toBe('2000-01');
});

test('setup Record Payment opens a focused dialog and refreshes the project balance after saving', async () => {
 const setup = project.milestones[0];
 let paid = false;
 global.fetch = jest.fn(async (url, init = {}) => {
  if (init.method === 'POST') {
   paid = true;
   return { ok: true, json: async () => ({ message: 'Payment confirmed.' }) };
  }
  const updated = paid ? { ...project, received: setup.amount, remaining: '0.00', milestones: [{ ...setup, received: setup.amount, remaining: '0.00' }] } : project;
  return { ok: true, json: async () => ({ ...payload, bankDestinations: [{ currency: 'PHP', account_id: 'bank' }], projects: [updated] }) };
 });
 render(<SimpleFinanceWorkspace token="finance" section="projects" />);
 fireEvent.click(await screen.findByRole('button', { name: 'Open Project' }));
 const milestones = within(screen.getByRole('heading', { name: 'Setup fee / development milestones' }).closest('section'));
 expect(milestones.queryByText('recorded')).not.toBeInTheDocument();
 fireEvent.click(milestones.getByRole('button', { name: 'Record Payment' }));
 const dialog = screen.getByRole('dialog', { name: 'Record setup payment' });
 expect(dialog).toHaveFocus();
 expect(within(dialog).getByLabelText('Client payment amount')).toHaveValue(5000);
 expect(within(dialog).getByLabelText('Receiving bank account')).toHaveDisplayValue('Practice AUB');
 fireEvent.change(within(dialog).getByLabelText('Payment reference'), { target: { value: 'SETUP-RECEIPT' } });
 fireEvent.click(within(dialog).getByRole('button', { name: 'Save record' }));
 await screen.findByText('Payment confirmed.');
 await waitFor(() => expect(milestones.queryByRole('button', { name: 'Record Payment' })).not.toBeInTheDocument());
 expect(milestones.getByText('recorded')).toHaveClass('finance-status-recorded');
 expect(screen.queryByRole('dialog', { name: 'Record setup payment' })).not.toBeInTheDocument();
 const [url, request] = fetch.mock.calls.find(([, init]) => init.method === 'POST');
 expect(url).toContain('/projects/project-one/payments');
 expect(JSON.parse(request.body)).toMatchObject({ stageKey: 'setup', amount: '5000.00', accountId: 'bank', reference: 'SETUP-RECEIPT' });
});

test('monthly Record Payment opens a focused dialog for that row and refreshes its balance after saving', async () => {
 const period = { period: '2000-01', serviceFrom: '2000-01-01', amount: '4500.00', paid: '0.00', remaining: '4500.00' };
 let paid = false;
 global.fetch = jest.fn(async (url, init = {}) => {
  if (init.method === 'POST') {
   paid = true;
   return { ok: true, json: async () => ({ message: 'Payment confirmed.' }) };
  }
  return { ok: true, json: async () => ({
   ...payload,
   bankDestinations: [{ currency: 'PHP', account_id: 'bank' }],
   projects: [{ ...project, goLiveOn: '2000-01-01', monthlyAllowed: true, monthlyPeriods: [
    paid ? { ...period, paid: '4500.00', remaining: '0.00' } : period
   ] }]
  }) };
 });
 render(<SimpleFinanceWorkspace token="finance" section="projects" />);
 fireEvent.click(await screen.findByRole('button', { name: 'Open Project' }));
 const periods = within(screen.getByRole('heading', { name: 'Monthly payment periods' }).closest('section'));
 fireEvent.click(periods.getByRole('button', { name: 'Record Payment' }));
 const dialog = screen.getByRole('dialog', { name: 'Record monthly payment' });
 expect(dialog).toHaveFocus();
 expect(within(dialog).getByRole('heading', { name: 'Record monthly payment · 2000-01' })).toBeInTheDocument();
 expect(within(dialog).getByLabelText('Client payment amount')).toHaveValue(4500);
 fireEvent.change(within(dialog).getByLabelText('Payment reference'), { target: { value: 'JAN-PAYMENT' } });
 fireEvent.click(within(dialog).getByRole('button', { name: 'Save record' }));
 await screen.findByText('Payment confirmed.');
 await waitFor(() => expect(periods.queryByRole('button', { name: 'Record Payment' })).not.toBeInTheDocument());
 expect(screen.queryByRole('dialog', { name: 'Record monthly payment' })).not.toBeInTheDocument();
 const [url, request] = fetch.mock.calls.find(([, init]) => init.method === 'POST');
 expect(url).toContain('/projects/project-one/payments');
 expect(JSON.parse(request.body)).toMatchObject({ stageKey: 'monthly:2000-01', amount: '4500.00', accountId: 'bank', createMonthlyBill: true, reference: 'JAN-PAYMENT' });
});

test('a fully paid monthly period shows its status and downloads the existing bill', () => {
 const download = jest.fn();
 const bill = { id: 84, reference: 'BILL-84', document: { currency: 'PHP' }, stageKey: 'monthly:2000-01', remaining: '0.00', amount: '4500.00', paid: '4500.00' };
 const receipt = { key: 'BI:paid', date: '2000-01-05', stageKey: bill.stageKey, currency: 'PHP',
  amount: '4500.00', net: '4500.00', reference: 'RECORDED-MONTH', allocated: true, accountId: 'bank' };
 const paid = { ...project, monthlyAllowed: true, bills: [bill], receipts: [receipt],
  monthlyPeriods: [{ period: '2000-01', paid: '4500.00', amount: '4500.00', remaining: '0.00' }] };
 render(<FinanceProjectsPanel data={{ ...payload, projects: [paid] }} openForm={jest.fn()} download={download} />);
 fireEvent.click(screen.getByRole('button', { name: 'Open Project' }));
 const periods = within(screen.getByRole('heading', { name: 'Monthly payment periods' }).closest('section'));
 expect(periods.getByText('paid', { selector: '.finance-status' })).toBeInTheDocument();
 expect(periods.queryByRole('button', { name: 'Record Payment' })).not.toBeInTheDocument();
 fireEvent.click(periods.getByRole('button', { name: 'Download Bill' }));
 expect(download).toHaveBeenCalledWith('/api/admin/billing/84/pdf', 'BILL-84.pdf');
 const receipts = within(screen.getByRole('heading', { name: 'Confirmed client payments' }).closest('section'));
 expect(receipts.getByText('recorded')).toBeInTheDocument();
});

test('monthly Record Payment uses an existing bill and its outstanding balance', () => {
 const openForm = jest.fn();
 const bill = { id: 42, reference: 'BILL-42', document: { currency: 'PHP' }, stageKey: 'monthly:2000-01', remaining: '1500.00', amount: '4500.00', paid: '3000.00' };
 render(<FinanceProjectsPanel data={{ ...payload, projects: [{ ...project, goLiveOn: '1999-01-01', monthlyAllowed: true, bills: [bill], monthlyPeriods: [{ period: '2000-01', serviceFrom: '2000-01-01', remaining: '1500.00', amount: '4500.00', paid: '3000.00' }] }] }} openForm={openForm} download={jest.fn()} />);
 fireEvent.click(screen.getByRole('button', { name: 'Open Project' }));
 const section = screen.getByRole('heading', { name: 'Monthly payment periods' }).closest('section');
 fireEvent.click(within(section).getByRole('button', { name: 'Record Payment' }));
 expect(openForm).toHaveBeenLastCalledWith('Confirm client payment', '/projects/project-one/payments', expect.any(Array), expect.objectContaining({ stageKey: 'monthly:2000-01', amount: '1500', billingId: 42, createMonthlyBill: false }));
});

test('Add Expense captures request and receipt details before payment planning', async () => {
 const employee = { id: 7, name: 'Alriza' };
 global.fetch = jest.fn(async (url, init = {}) => ({ ok: true, json: async () => init.method === 'POST'
   ? { message: 'Expense submitted.' } : { ...payload, employees: [employee], owners: [employee] } }));
 render(<SimpleFinanceWorkspace token="finance" section="expenses" />);
 fireEvent.click(await screen.findByRole('button', { name: 'Add Expense' }));
 const request = screen.getByRole('region', { name: 'Add Expense' });
 expect(request).toHaveFocus();
 const records = screen.getByRole('heading', { name: 'Recorded expenses' }).closest('section');
 expect(request.compareDocumentPosition(records) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 const fields = within(request);
 fireEvent.change(fields.getByLabelText('Employee Name'), { target: { value: '7' } });
 fireEvent.change(fields.getByLabelText('Reporting Period'), { target: { value: '2026-02' } });
 fireEvent.change(fields.getByLabelText('Date'), { target: { value: '2026-01-01' } });
 fireEvent.change(fields.getByLabelText('Expense category'), { target: { value: 'hosting' } });
 userEvent.type(fields.getByLabelText('Total Requested'), '1000.25');
 userEvent.tab();
 fireEvent.change(fields.getByLabelText('Receipt number'), { target: { value: 'SERVER-001' } });
 fireEvent.change(fields.getByLabelText('Short description'), { target: { value: 'Server renewal' } });
 expect(fields.getByLabelText('Payment method')).toHaveValue('cash');
 expect(fields.getByLabelText('Total Requested')).toHaveValue('1,000.25');
 const detailAmount = fields.getByLabelText('Amount', { exact: true });
 expect(detailAmount).toHaveValue('1,000.25');
 userEvent.clear(detailAmount);
 userEvent.type(detailAmount, '1250.75');
 userEvent.tab();
 expect(fields.getByLabelText('Total Requested')).toHaveValue('1,250.75');
 expect(fields.getByLabelText('Total Approved')).toHaveTextContent('₱0.00');
 for (const label of ['Charge this expense to', 'Bank account for payment', 'Project to charge', 'Installment']) {
   expect(fields.queryByLabelText(label)).not.toBeInTheDocument();
 }
 fireEvent.change(fields.getByLabelText('Supplier / person the company must pay'), { target: { value: 'Hosting supplier' } });
 fireEvent.click(fields.getByRole('button', { name: 'Save record' }));
 await screen.findByText('Expense submitted.');
 const body = JSON.parse(fetch.mock.calls.find(([, init]) => init.method === 'POST')[1].body);
 expect(body).toMatchObject({ deferPaymentPlan: true, employeeId: '7', reportingPeriod: '2026-02', reference: 'SERVER-001', amount: '1250.75' });
 expect(body).not.toHaveProperty('paymentAccountId');
});

test.each(['PHP', 'USD'])('Record Payment automatically selects the designated %s corporate bank', currency => {
 const accounts = [{ id: 'peso-bank', name: 'AUB Peso', kind: 'bank', currency: 'PHP', is_active: 1 }, { id: 'dollar-bank', name: 'Dollar Savings', kind: 'bank', currency: 'USD', is_active: 1 }];
 const openForm = jest.fn();
 render(<FinanceProjectsPanel data={{ ...payload, accounts, bankDestinations: [{ currency: 'PHP', account_id: 'peso-bank' }, { currency: 'USD', account_id: 'dollar-bank' }], projects: [{ ...project, currency }] }} openForm={openForm} download={jest.fn()} />);
 fireEvent.click(screen.getByRole('button', { name: 'Open Project' }));
 fireEvent.click(within(screen.getByRole('heading', { name: 'Setup fee / development milestones' }).closest('section')).getByRole('button', { name: 'Record Payment' }));
 const [, ,fields, initial] = openForm.mock.calls[0];
 expect(initial.accountId).toBe(currency === 'PHP' ? 'peso-bank' : 'dollar-bank');
 const [field] = fields.find(f => f.name === 'accountId').render().props.children;
 expect(field.props.readOnly).toBe(true);
 expect(field.props.value).toBe(currency === 'PHP' ? 'AUB Peso' : 'Dollar Savings');
});

test('project payment posts to the USD savings account without bank selection', async () => {
 const accounts = [
  { id: 'dollar-bank', name: 'Dollar Savings Account', kind: 'bank', currency: 'USD', is_active: 1 },
  ...payload.accounts
 ];
 global.fetch = jest.fn(async (url, init) => ({ ok: true, json: async () => init.method === 'POST'
  ? { message: 'Payment confirmed.' }
  : { ...payload, accounts, bankDestinations: [{ currency: 'USD', account_id: 'dollar-bank' }],
      projects: [{ ...project, currency: 'USD', receivingAccountId: 'old-project-bank' }] } }));
 render(<SimpleFinanceWorkspace token="finance" section="projects" />);
 fireEvent.click(await screen.findByRole('button', { name: 'Open Project' }));
 const milestones = within(screen.getByRole('heading', { name: 'Setup fee / development milestones' }).closest('section'));
 fireEvent.click(milestones.getByRole('button', { name: 'Record Payment' }));
 const dialog = within(screen.getByRole('dialog', { name: 'Record setup payment' }));
 expect(dialog.getByLabelText('Receiving bank account')).toHaveValue('Dollar Savings Account');
 fireEvent.change(dialog.getByLabelText('Payment reference'), { target: { value: 'USD-RECEIPT' } });
 fireEvent.click(dialog.getByRole('button', { name: 'Save record' }));
 await screen.findByText('Payment confirmed.');
 expect(JSON.parse(fetch.mock.calls.find(([, init]) => init.method === 'POST')[1].body)).toMatchObject({ accountId: 'dollar-bank', reference: 'USD-RECEIPT' });
});

test('the combined expenses page links to the payout workflow before expense entry', async () => {
 global.fetch = jest.fn(async () => ({ ok: true, json: async () => payload }));
 render(<SimpleFinanceWorkspace token="finance" section="expenses" />);
 const payout = await screen.findByRole('link', { name: 'Process Payout' });
 const heading = screen.getByRole('heading', { name: 'Disbursements' });
 const toolbar = screen.getByRole('group', { name: 'Expense actions' });
 expect(heading.nextElementSibling).toBe(toolbar);
 expect(toolbar).toContainElement(payout);
 expect(within(toolbar).getByRole('button', { name: 'Refresh expenses' })).toBeInTheDocument();
 expect(payout).toHaveAttribute('href', '/admin/finance/payouts');
 expect(payout.nextElementSibling).toBe(screen.getByRole('button', { name: 'Add Expense' }));
 expect(screen.queryByRole('button', { name: 'Add Reimbursement' })).not.toBeInTheDocument();
});

test('the expenses refresh button reloads records across dates and currencies', async () => {
 const expense = { id: 'older-expense', expense_date: '2025-12-01', status: 'submitted',
   currency: 'USD', description: 'Dollar hosting', amount: '10.00' };
 global.fetch = jest.fn()
   .mockResolvedValueOnce({ ok: true, json: async () => payload })
   .mockResolvedValueOnce({ ok: true, json: async () => ({ ...payload, expenses: [expense] }) });
 render(<SimpleFinanceWorkspace token="finance" section="expenses" />);
 const refresh = await screen.findByRole('button', { name: 'Refresh expenses' });
 for (const label of ['Report by', 'Year', 'Currency', 'Project']) {
   expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
 }
 expect(screen.queryByText('Dollar hosting')).not.toBeInTheDocument();
 fireEvent.click(refresh);
 expect(await screen.findByText('Dollar hosting')).toBeInTheDocument();
 expect(fetch.mock.calls.map(([url]) => url)).toEqual([
   expect.stringMatching(/\/finance\/workspace$/),
   expect.stringMatching(/\/finance\/workspace$/)
 ]);
});

test('recorded expenses color approval text according to status', async () => {
 const expenses = ['approved', 'rejected', 'submitted', 'under_review'].map(status => ({
   id: status, description: `Expense ${status}`, status, currency: 'PHP'
 }));
 global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ ...payload, expenses }) }));
 render(<SimpleFinanceWorkspace token="finance" section="expenses" />);
 const table = within((await screen.findByRole('heading', { name: 'Recorded expenses' })).closest('section'));
 expect(table.getByText('approved')).toHaveClass('expense-approval--approved');
 expect(table.getByText('rejected')).toHaveClass('expense-approval--declined');
 expect(table.getByText('submitted')).toHaveClass('expense-approval--review');
 expect(table.getByText('under review')).toHaveClass('expense-approval--review');
});

test('expense actions keep payment and receipt accessible and open the plan in a dialog', async () => {
 const expense = { id: 'expense-history', status: 'approved', currency: 'PHP', description: 'Office hosting', amount: '60.00', remaining: '60.00',
  receipt_id: 'expense-receipt', reason: 'Team tools', arrangement: 'full', schedule: [{ amount: '60.00', dueOn: '2026-11-30' }] };
 global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ ...payload, expenses: [expense] }) }));
 render(<SimpleFinanceWorkspace token="finance" section="expenses" />);
 const expenseRow = within(await screen.findByRole('row', { name: /Office hosting/ }));
 const payment = expenseRow.getByRole('button', { name: 'Record Company Payment' });
 expect(payment).toBeVisible();
 expect(payment.querySelector('svg')).toBeInTheDocument();
 expect(screen.queryByText('Record Company Payment')).not.toBeInTheDocument();
 fireEvent.mouseEnter(payment);
 expect(screen.getByText('Record Company Payment')).toBeVisible();
 fireEvent.mouseLeave(payment);
 expect(screen.queryByText('Record Company Payment')).not.toBeInTheDocument();
 expect(expenseRow.getByRole('button', { name: 'Receipt' })).toBeVisible();
 const history = expenseRow.getByRole('button', { name: 'Plan & History' });
 userEvent.click(history);
 const dialog = screen.getByRole('dialog', { name: 'Expense Plan & History' });
 expect(within(dialog).getByText('Office hosting')).toBeVisible();
 expect(within(dialog).getByText(/Full payment.*Due 2026-11-30/)).toBeVisible();
 fireEvent.keyDown(dialog, { key: 'Escape' });
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 expect(history).toHaveFocus();
 expect(screen.getByText('Plan & History')).toBeVisible();
});

test('the company installment table includes installment plans and excludes one-time payments', async () => {
 const oneTime = { id: 'full', arrangement: 'full', status: 'approved', currency: 'PHP', description: 'One-time expense', paid: '0.00',
   schedule: [{ amount: '3000.00', dueOn: '2026-12-02' }] };
 const split = { ...oneTime, id: 'split', arrangement: 'installment', description: 'Split expense', paid: '20.00',
   schedule: [{ amount: '50.00', dueOn: '2026-11-30' }, { amount: '50.00', dueOn: '2026-12-02' }] };
 const awaitingReview = { ...split, id: 'pending', description: 'Pending installment', status: 'submitted', paid: '0.00' };
 global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ ...payload, expenses: [oneTime, split, awaitingReview] }) }));
 render(<SimpleFinanceWorkspace token="finance" section="expenses" />);
 const table = within((await screen.findByRole('heading', { name: 'Company installments' })).closest('section'));
 expect(table.queryByText('One-time expense')).not.toBeInTheDocument();
 const first = within(table.getByRole('row', { name: /Split expense.*2026-11-30/ }));
 expect(first.getByText('₱50.00')).toBeInTheDocument();
 expect(first.getByText('₱30.00')).toBeInTheDocument();
 expect(first.getByRole('button', { name: 'Record Payment' })).toBeInTheDocument();
 expect(table.getByRole('row', { name: /Split expense.*2026-12-02/ })).toBeInTheDocument();
 const pending = within(table.getByRole('row', { name: /Pending installment.*2026-11-30/ }));
 expect(pending.queryByRole('button', { name: 'Record Payment' })).not.toBeInTheDocument();
 fireEvent.click(pending.getByRole('button', { name: 'Review' }));
 expect(screen.getByRole('dialog', { name: 'Review expense or reimbursement' })).toBeInTheDocument();
});

test('expense review shows the company plan only for approval and filters eligible projects', async () => {
 const expense = { id: 'expense-one', status: 'submitted', arrangement: 'pending', currency: 'PHP',
   description: 'Hosting', amount: '60.00', remaining: '60.00', expense_date: '2026-01-01', reporting_period: '2026-02', employee_name: 'Alriza' };
 const funded = { ...project, payoutBalance: { expenseFundingAvailable: '1000.00' } };
 const projects = [funded, { ...funded, id: 'subscription', title: 'Custom subscription', group: 'subscription' },
   { ...funded, id: 'custom', title: 'Custom portal', group: 'project' },
   { ...funded, id: 'hybrid', title: 'Hybrid portal', group: 'hybrid' },
   { ...funded, id: 'allocated', title: 'Allocated POS', payoutBalance: { expenseFundingAvailable: '0.00' } },
   { ...funded, id: 'closed', title: 'Closed POS', active: false },
   { ...funded, id: 'usd', title: 'Dollar POS', currency: 'USD' }];
 global.fetch = jest.fn(async (url, init = {}) => ({ ok: true, json: async () => init.method === 'POST'
   ? { message: 'Review saved.' } : { ...payload, expenses: [expense], projects } }));
 render(<SimpleFinanceWorkspace token="finance" section="expenses" />);
 fireEvent.click(await screen.findByRole('button', { name: 'Review' }));
 const dialog = within(screen.getByRole('dialog', { name: 'Review expense or reimbursement' }));
 const decision = dialog.getByLabelText('Status');
 expect(dialog.getByLabelText('Employee Name')).toHaveValue('Alriza');
 expect(dialog.getByLabelText('Reporting Period')).toHaveValue('2026-02');
 for (const label of ['Approve', 'Decline', 'Under Review']) expect(dialog.getByRole('option', { name: label })).toBeInTheDocument();
 fireEvent.change(decision, { target: { value: 'under_review' } });
 expect(dialog.queryByLabelText('Source of funds')).not.toBeInTheDocument();
 expect(dialog.getByLabelText('Total Approved')).toHaveTextContent('₱0.00');
 fireEvent.change(decision, { target: { value: 'approved' } });
 expect(dialog.getByLabelText('Total Approved')).toHaveTextContent('₱60.00');
 const source = dialog.getByLabelText('Source of funds');
 expect(Array.from(source.options).map(option => option.text)).toEqual([
   'Select…', 'ZeroOne Funds', 'Custom Software', 'SaaS Software', 'Hybrid Software', 'SaaS Monthly Income'
 ]);
 fireEvent.change(source, { target: { value: 'saas_software' } });
 const projectPicker = dialog.getByLabelText('Project to charge');
 expect(Array.from(projectPicker.options).map(option => option.value)).toEqual(['', project.id, 'subscription']);
 expect(within(projectPicker).getByRole('option', { name: /POS system.*₱1,000.00 available/ })).toBeInTheDocument();
 fireEvent.change(projectPicker, { target: { value: project.id } });
 fireEvent.change(source, { target: { value: 'custom_software' } });
 expect(projectPicker).toHaveValue('');
 expect(Array.from(projectPicker.options).map(option => option.value)).toEqual(['', 'custom']);
 fireEvent.change(source, { target: { value: 'hybrid_software' } });
 expect(Array.from(projectPicker.options).map(option => option.value)).toEqual(['', 'hybrid']);
 fireEvent.change(source, { target: { value: 'zeroone_funds' } });
 expect(dialog.queryByLabelText('Project to charge')).not.toBeInTheDocument();
 fireEvent.change(source, { target: { value: 'saas_monthly_income' } });
 expect(dialog.queryByLabelText('Project to charge')).not.toBeInTheDocument();
 expect(dialog.queryByRole('heading', { name: 'Review decision' })).not.toBeInTheDocument();
 const remarks = dialog.getByLabelText('Remarks');
 const dueDate = dialog.getByLabelText('Company payment due date');
 expect(dueDate.compareDocumentPosition(remarks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 fireEvent.change(remarks, { target: { value: 'Office hosting' } });
 expect(dialog.getByLabelText('Bank account for payment')).toHaveValue('bank');
 fireEvent.click(dialog.getByRole('checkbox', { name: 'Installment' }));
 expect(dialog.queryByLabelText('Company payment due date')).not.toBeInTheDocument();
 fireEvent.change(dialog.getByRole('combobox', { name: 'Company schedule number of months' }), { target: { value: '2' } });
 fireEvent.change(dialog.getByLabelText('Company schedule first due date'), { target: { value: '2026-12-01' } });
 fireEvent.click(dialog.getByRole('button', { name: 'Build company schedule' }));
 fireEvent.click(dialog.getByRole('button', { name: 'Save Review' }));
 await screen.findByText('Review saved.');
 const [, request] = fetch.mock.calls.find(([url]) => url.endsWith('/expenses/expense-one/review'));
 const body = JSON.parse(request.body);
 expect(body).toMatchObject({ status: 'approved', reason: 'Office hosting', paymentPlan: {
   fundingSource: 'saas_monthly_income', paymentAccountId: 'bank', arrangement: 'installment',
   schedule: [{ amount: '30.00', dueOn: '2026-12-01' }, { amount: '30.00', dueOn: '2027-01-01' }]
 } });
 expect(body).not.toHaveProperty('projectId');
});

test.each(['funds', 'reserve', 'flow'])('%s displays the consolidated Money Flow & Reports page with one bank monitoring view', async section => {
 global.fetch = jest.fn(async () => ({ ok: true, json: async () => payload }));
 render(<SimpleFinanceWorkspace token="finance" section={section} />);
 await screen.findByRole('region', { name: 'Corporate bank monitoring' });
 expect(screen.getByRole('heading', { name: 'Money Flow & Reports', level: 1 })).toBeInTheDocument();
 expect(screen.getAllByRole('region', { name: 'Corporate bank monitoring' })).toHaveLength(1);
 expect(screen.queryByRole('region', { name: 'Savings overview' })).not.toBeInTheDocument();
 expect(screen.queryByRole('heading', { name: 'Company Reserve', level: 1 })).not.toBeInTheDocument();
 expect(screen.getByRole('button', { name: 'Add Savings Account' })).toBeInTheDocument();
 expect(screen.getByRole('heading', { name: 'Account money flow for selected period' })).toBeInTheDocument();
});

test('Money Flow requires a full account number when adding a savings account', async () => {
 global.fetch = jest.fn(async () => ({ ok: true, json: async () => payload }));
 render(<SimpleFinanceWorkspace token="finance" section="flow" />);
 fireEvent.click(await screen.findByRole('button', { name: 'Add Savings Account' }));
 const form = within(screen.getByRole('heading', { name: 'Add savings account' }).closest('form'));
 fireEvent.change(form.getByLabelText('Account name'), { target: { value: 'Example bank account' } });
 const accountNumber = form.getByLabelText('Account number');
 expect(accountNumber).toBeRequired();
 expect(accountNumber.checkValidity()).toBe(false);
 fireEvent.change(accountNumber, { target: { value: '000-11-123789-0' } });
 fireEvent.click(form.getByRole('button', { name: 'Save record' }));
 await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/finance/workspace/savings-accounts'), expect.objectContaining({
  method: 'POST', body: expect.stringContaining('"accountNumber":"000-11-123789-0"')
 })));
});

test('Money Flow groups pending and allocated receipts by project', async () => {
 const other = { ...project, id: 'already-allocated', title: 'Completed project' };
 const receipt = { projectId: project.id, currency: 'PHP', amount: '1000.25', net: '990.25', allocated: false };
 global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({
  ...payload,
  projects: [project, other],
  distributions: [{ status: 'approved', sources: [{ key: 'approved-receipt' }] }],
  income: { ...payload.income, collections: [
   receipt,
   { ...receipt, amount: '499.75' },
   { ...receipt, allocated: true, eligibleForPayout: true, net: '850.50' },
   { ...receipt, key: 'approved-receipt', projectId: other.id, allocated: true, eligibleForPayout: false },
   { ...receipt, projectId: 'missing-project' }
  ] }
 }) }));
 render(<SimpleFinanceWorkspace token="finance" section="flow" />);
 const heading = await screen.findByRole('heading', { name: 'Project payment allocations' });
 const allocations = heading.closest('section');
 const bankSummary = screen.getByRole('heading', { name: 'Bank balance summary' }).closest('section');
 expect(allocations.nextElementSibling.firstElementChild).toBe(bankSummary);
 const table = within(allocations);
 const row = within(table.getByRole('row', { name: /₱1,500.00 ₱1,000.25 ₱850.50/ }));
 expect(row.getByText(project.title)).toBeInTheDocument();
 expect(row.getByRole('link', { name: 'Open Project' })).toHaveAttribute('href', `/admin/projects?project=${project.id}`);
 const allocated = within(table.getByRole('row', { name: /Completed project.*₱1,000.25.*₱990.25/ }));
 expect(allocated.getByRole('link', { name: 'Open Project' })).toHaveAttribute('href', `/admin/projects?project=${other.id}`);
});

test('Money Flow omits the payout summary when owner payments exist', async () => {
 const payout = { kind: 'earnings', payment_date: '2026-11-15', currency: 'PHP', project_id: project.id, amount: '125.25' };
 global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ ...payload, payments: [payout] }) }));
 render(<SimpleFinanceWorkspace token="finance" section="flow" />);
 await screen.findByRole('heading', { name: 'Project payment allocations' });
 expect(screen.queryByText('Total payouts')).not.toBeInTheDocument();
});

test('paid setup milestones offer account allocation for the existing confirmed receipt', () => {
 const receipt = { key: 'QP:verified', stageKey: 'setup', amount: '35000.00', currency: 'PHP',
  fee: '0.00', reference: 'VERIFIED-SETUP', date: '2026-11-23', allocated: false };
 const paid = { ...project, received: '35000.00', remaining: '0.00', receipts: [receipt],
  milestones: [{ id: 'setup', name: 'Setup fee', stageKey: 'setup', amount: '35000.00', received: '35000.00', remaining: '0.00' }] };
 const openForm = jest.fn();
 render(<FinanceProjectsPanel data={{ ...payload, projects: [paid] }} openForm={openForm} download={jest.fn()} />);
 fireEvent.click(screen.getByRole('button', { name: 'Open Project' }));
 const milestones = within(screen.getByRole('heading', { name: 'Setup fee / development milestones' }).closest('section'));
 expect(milestones.queryByRole('button', { name: 'Record Payment' })).not.toBeInTheDocument();
 fireEvent.click(milestones.getByRole('button', { name: 'Allocate Account' }));
 expect(openForm).toHaveBeenCalledWith('Allocate confirmed payment to an account', `/projects/${paid.id}/payments`,
  expect.any(Array), expect.objectContaining({ sourceKey: receipt.key, stageKey: 'setup', amount: '35000.00' }));
});

test('project details show only their own payout transactions and explain an empty history', () => {
 const anotherProject = { ...project, id: 'another-project', title: 'Second system' };
 const payout = { id: 'payout', project_id: project.id, kind: 'earnings', payment_date: '2026-11-15', recipient: 'Owner A', amount: '250.00', currency: 'PHP', account: 'Practice AUB', reference: 'OWNER-250' };
 const data = {
  ...payload,
  projects: [project, anotherProject],
  payments: [
   payout,
   { ...payout, id: 'second-payout', amount: '50.25', reference: 'OWNER-50' },
   { ...payout, id: 'usd-payout', amount: '10.00', currency: 'USD', reference: 'OWNER-USD' },
   { ...payout, id: 'reimbursement', kind: 'reimbursement', reference: 'REIMBURSE-250' }
  ]
 };
 render(<FinanceProjectsPanel data={data} openForm={jest.fn()} download={jest.fn()} />);
 fireEvent.click(screen.getAllByRole('button', { name: 'Open Project' })[0]);
 const heading = screen.getByRole('heading', { name: 'Payout transactions' });
 const history = within(heading.closest('section'));
 expect(history.getByRole('row', { name: /2026-11-15 Owner A ₱250.00 Practice AUB OWNER-250/ })).toBeInTheDocument();
 expect(within(screen.getByText('Total payouts').closest('article')).getByText('₱300.25 · $10.00')).toBeInTheDocument();
 expect(history.queryByText('REIMBURSE-250')).not.toBeInTheDocument();
 const milestones = screen.getByRole('heading', { name: 'Setup fee / development milestones' }).closest('section');
 expect(milestones.nextElementSibling).toBe(heading.closest('section'));
 fireEvent.click(screen.getByRole('button', { name: 'Back to projects' }));
 fireEvent.click(screen.getAllByRole('button', { name: 'Open Project' })[1]);
 const emptyHistory = within(screen.getByRole('heading', { name: 'Payout transactions' }).closest('section'));
 expect(emptyHistory.getByText('No payouts recorded for this project.')).toBeInTheDocument();
 expect(within(screen.getByText('Total payouts').closest('article')).getByText('₱0.00')).toBeInTheDocument();
 expect(emptyHistory.queryByText('OWNER-250')).not.toBeInTheDocument();
 expect(emptyHistory.queryByText('REIMBURSE-250')).not.toBeInTheDocument();
});

test('the project summary shows its total approved company reserve', () => {
 const allocation = { project_id: project.id, stage_key: 'setup', status: 'approved',
  snapshot: { amounts: { reserve: '12000.00' }, percentages: { reserve: 20 }, owners: [] } };
 render(<FinanceProjectsPanel data={{ ...payload, distributions: [
  { ...allocation, id: 'approved-setup' },
  { ...allocation, id: 'approved-milestone', snapshot: { ...allocation.snapshot, amounts: { reserve: '100.25' } } },
  { ...allocation, id: 'pending', status: 'for_review' },
  { ...allocation, id: 'other-project', project_id: 'another-project' }
 ] }} openForm={jest.fn()} download={jest.fn()} />);
 fireEvent.click(screen.getByRole('button', { name: 'Open Project' }));
 const reserve = screen.getByText('Total company reserve').closest('article');
 expect(within(reserve).getByText('₱12,100.25')).toBeInTheDocument();
 expect(screen.queryByText('Agreed one-time price')).not.toBeInTheDocument();
});

test('project deletion history appears below the projects list and shows who deleted the project', async () => {
 const entry = { id: '1', label: 'Project deleted', changedBy: 'Project Admin', changedAt: '2026-11-22T00:00:00Z',
  details: [{ label: 'Project', value: 'Retired portal' }, { label: 'Client', value: 'Previous client' }] };
 global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.endsWith('/projects/deletion-history?page=1')
  ? { entries: [entry], pageSize: 10, page: 1, total: 1 } : payload }));
 render(<SimpleFinanceWorkspace token="finance" section="projects" />);
 const table = await screen.findByRole('heading', { name: 'Client projects and systems' });
 const history = screen.getByRole('region', { name: 'Project deletion history' });
 expect(table.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(await within(history).findByText('Retired portal')).toBeVisible();
 expect(within(history).getByText('Project Admin')).toBeVisible();
 expect(within(history).getByText('Nov 22, 2026, 8:00 AM Manila time')).toBeVisible();
 expect(within(history).queryByRole('button', { name: 'Post note' })).not.toBeInTheDocument();
 expect(within(table.closest('section')).queryByText('Retired portal')).not.toBeInTheDocument();
});

test('project edit history follows payout allocations and supports work notes', async () => {
 const history = [{ id: 1, type: 'field_changes', changedBy: 'Project Admin', changedAt: '2026-11-22T00:00:00Z',
  changes: [{ field: 'title', label: 'Project name', before: 'Old project name', after: project.title }] }];
 global.fetch = jest.fn(async (url, options = {}) => {
  if (options.method === 'POST' && url.endsWith('/notes')) {
   history.unshift({ id: 2, type: 'work_note', changedBy: 'Project Admin', changedAt: '2026-11-22T00:01:00Z', note: JSON.parse(options.body).note });
   return { ok: true, json: async () => ({ message: 'Work note posted.' }) };
  }
  return { ok: true, json: async () => url.includes('/history?')
   ? { entries: [...history], pageSize: 5, page: 1, total: history.length } : payload };
 });
 render(<SimpleFinanceWorkspace token="finance" section="projects" />);
 fireEvent.click(await screen.findByRole('button', { name: 'Open Project' }));
 expect(screen.queryByRole('button', { name: 'Edit History' })).not.toBeInTheDocument();
 const section = screen.getByRole('region', { name: 'Project edit history' });
 const allocations = screen.getByRole('heading', { name: 'Milestone & setup payout allocations' }).closest('section');
 expect(allocations.nextElementSibling).toBe(section);
 const panel = within(section);
 const activity = within(panel.getByRole('region', { name: 'Project activity' }));
 expect(await activity.findByText('Old project name')).toBeVisible();
 expect(activity.getByText('Project name')).toBeVisible();
 fireEvent.change(panel.getByLabelText('Work notes'), { target: { value: 'Reviewed project scope.' } });
 fireEvent.click(panel.getByRole('button', { name: 'Post note' }));
 expect(await activity.findByText('Reviewed project scope.')).toBeVisible();
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/projects/project-one/notes'), expect.objectContaining({ method: 'POST' }));

});

test('returning from project billing restores report filters, scroll position and billing action focus', async () => {
 const filters = { period: 'month', year: '2026', month: '11', quarter: '4', currency: 'PHP', projectId: '' };
 window.history.replaceState({
  projectBillingReturn: { projectId: project.id, stageKey: 'setup', filters, scrollY: 640 }
 }, '', '/admin/projects?project=project-one');
 global.fetch = jest.fn(async url => ({
  ok: true, json: async () => url.includes('/history?') ? { entries: [], total: 0 } : payload
 }));
 render(<SimpleFinanceWorkspace token="finance" section="projects" />);
 const button = await screen.findByRole('button', { name: 'Generate / Open Bill' });
 await waitFor(() => expect(button).toHaveFocus());
 expect(window.scrollTo).toHaveBeenCalledWith({ top: 640, behavior: 'instant' });
 expect(screen.getByLabelText('Report by')).toHaveValue('month');
 expect(window.history.state.projectBillingReturn).toBeUndefined();
});
