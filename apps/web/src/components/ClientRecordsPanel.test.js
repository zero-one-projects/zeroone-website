import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ClientRecordsPanel from './ClientRecordsPanel';
jest.mock('./BillingPanel',()=>function Billing({client}){return <section>Client billing for {client.clientName}</section>});
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });
const client = { registered:true, type:'subscription', id: 'record-id', clientName: 'Example Client', clientEmail: 'client@example.test', quotationCount: 1, acceptedCount: 1, signedCount: 1, latestProject: 'Custom platform' };
test('combined client directory opens linked quotations and billing without category tabs', async () => {
  global.fetch = jest.fn(async (url) => ({ ok: true, json: async () => url.includes('/record-id?') ? { client: { ...client, quotations: [{ id: 7, reference: 'ZO-2026-00007', title: 'Custom platform', total: 5000, recurringTotal: 1500, currency: 'PHP', response: { action: 'accept', current: true, signedAt: '2026-10-27' } }] }, projectSummary: [
      { id: 'confirmed', title: 'Custom platform', group: 'subscription', currency: 'PHP',
        activeProjectPayment: { name: 'Setup fee', amount: '5000.00' }, confirmedAgreement: { method: 'online', quotationId: 7, reference: 'ZO-2026-00007' } },
      { id: 'unsigned', title: 'Unsigned project', activeProjectPayment: { name: 'Setup fee', amount: '1000.00' } },
      { id: 'unpaid', title: 'Unpaid project', confirmedAgreement: { method: 'online', quotationId: 8, reference: 'ZO-2026-00008' } }
    ], statements: [{ id: 1, reference: 'BILL-2026-00001', period: '2026-10', document: { total: 1500, currency: 'PHP', dueOn: '2026-10-31' } }] } : { clients: [client], total: 1 } }));
  render(<ClientRecordsPanel token="test-admin" />);
  expect(screen.queryByRole('tablist', { name: 'Client payment type' })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'View record for Example Client' }));
  expect(await screen.findByText('Contract signed')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'View Agreement' })).toBeInTheDocument();
  expect(screen.queryByText('Unsigned project')).not.toBeInTheDocument();
  expect(screen.queryByText('Unpaid project')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Quotations & contracts' })).not.toBeInTheDocument();
  expect(screen.getByText('Client billing for Example Client')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Back to clients/ }));
  await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('type=all'), expect.anything()));
  expect(screen.queryByText('Billing history')).not.toBeInTheDocument();
});
test('empty client records explain where records come from and search is supported', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ clients: [], total: 0 }) }));
  render(<ClientRecordsPanel token="test-admin" />);
  expect(await screen.findByText(/No client records found/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Search clients'), { target: { value: 'Example' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('search=Example'), expect.anything()));
});

test('mixed client types appear together with solution descriptions and status updates use the selected client type', async () => {
  const projectClient = { ...client, id: 'project-record', type: 'project', clientName: 'Project Company', solutionTypes: ['project', 'hybrid'], isActive: true };
  global.fetch = jest.fn(async (url, options = {}) => ({ ok: true, json: async () => options.method === 'PATCH' ? { client: { ...projectClient, isActive: false }, message: 'Client marked Inactive.' } : { clients: [client, projectClient], total: 2 } }));
  render(<ClientRecordsPanel token="test-admin" />);
  expect(await screen.findByText('Solutions: Custom Development · Hybrid Solutions')).toBeInTheDocument();
  expect(screen.getByText('Solutions: Custom Subscription System')).toBeInTheDocument();
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Project Company' }));
  await screen.findByText('Client marked Inactive.');
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/clients/project-record/status'), expect.objectContaining({ body: JSON.stringify({ type: 'project', isActive: false }) }));
});
test('expired session requests login instead of displaying an empty directory', async () => {
  global.fetch = jest.fn(async () => ({ ok: false, status: 401, json: async () => ({}) }));
  render(<ClientRecordsPanel token="expired" />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Your admin session has expired');
  expect(screen.getByRole('link', { name: 'Sign in again' })).toBeInTheDocument();
  expect(screen.queryByText(/No client records/)).not.toBeInTheDocument();
});

test('Add Client saves only company and contact details and opens the saved record', async () => {
  HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); });
  HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); });
  let saved;
  global.fetch = jest.fn(async (url, options = {}) => {
    if (options.method === 'POST') {
      saved = { ...JSON.parse(options.body), type: 'client', id: 'new-client', registered: true, quotations: [] };
      return { ok: true, json: async () => ({ client: saved, message: 'Client added successfully.' }) };
    }
    return { ok: true, json: async () => url.includes('/new-client?') ? { client: saved, statements: [] } : { clients: [], total: 0 } };
  });
  render(<ClientRecordsPanel token="test-admin" initialAdd />);
  const dialog = screen.getByRole('dialog', { name: 'Add Client' });
  expect(within(dialog).getAllByRole('textbox')).toHaveLength(4);
  expect(within(dialog).queryByLabelText('Payment type')).not.toBeInTheDocument();
  expect(within(dialog).queryByLabelText(/Contract start date/)).not.toBeInTheDocument();
  expect(within(dialog).queryByLabelText('Date signed in person')).not.toBeInTheDocument();
  expect(within(dialog).queryByLabelText(/Signed contract PDF/)).not.toBeInTheDocument();
  expect(within(dialog).queryByLabelText('System / project title')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Client / company name'), { target: { value: 'New company' } });
  fireEvent.change(screen.getByLabelText('Client email'), { target: { value: 'client@example.com' } });
  fireEvent.change(screen.getByLabelText('Contact person (optional)'), { target: { value: 'Client Person' } });
  fireEvent.change(screen.getByLabelText('Client address (optional)'), { target: { value: 'Makati City' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Client' }));
  expect(await screen.findByRole('heading', { name: 'New company' })).toBeInTheDocument();
  expect(screen.getByText('Client added successfully.')).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/admin\/clients$/), expect.objectContaining({ method: 'POST', body: JSON.stringify({ clientName: 'New company', clientEmail: 'client@example.com', contactPerson: 'Client Person', clientAddress: 'Makati City', isActive: true }) }));
  expect(screen.queryByText('Contract start date')).not.toBeInTheDocument();
});

test('duplicate client errors keep the add form and entered details available', async () => {
  HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); });
  HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); });
  global.fetch = jest.fn(async (url, options = {}) => options.method === 'POST' ? { ok: false, status: 409, json: async () => ({ message: 'This client already exists for the selected payment type.' }) } : { ok: true, json: async () => ({ clients: [], total: 0 }) });
  render(<ClientRecordsPanel token="test-admin" initialAdd />);
  fireEvent.change(screen.getByLabelText('Client / company name'), { target: { value: 'Existing company' } });
  fireEvent.change(screen.getByLabelText('Client email'), { target: { value: 'client@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Client' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This client already exists');
  expect(screen.getByLabelText('Client / company name')).toHaveValue('Existing company');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('Client Records searches and filters by status without an Add Client button', async () => {
  let active = true;
  const record = () => ({ ...client, isActive: active, quotations: [] });
  global.fetch = jest.fn(async (url, options = {}) => {
    if (options.method === 'PATCH') { active = JSON.parse(options.body).isActive; return { ok: true, json: async () => ({ client: record(), message: 'Client marked Inactive.' }) }; }
    if (url.includes('/record-id?')) return { ok: true, json: async () => ({ client: record(), statements: [] }) };
    const status = new URL(url, 'http://localhost').searchParams.get('status');
    const matches = status === 'all' || (status === 'active') === active;
    return { ok: true, json: async () => ({ clients: matches ? [record()] : [], total: matches ? 1 : 0 }) };
  });
  render(<ClientRecordsPanel token="test-admin" />);
  expect(screen.queryByRole('button', { name: /Add Client/ })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Client status')).toHaveValue('active');
  fireEvent.click(await screen.findByRole('button', { name: 'View record for Example Client' }));
  expect(await screen.findByRole('button', { name: 'Deactivate Client' })).toBeInTheDocument();
  expect(screen.getByLabelText('Search clients')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate Client' }));
  await screen.findByRole('button', { name: 'Reactivate Client' });
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/clients/record-id/status'), expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ type: 'subscription', isActive: false }) }));
  fireEvent.change(screen.getByLabelText('Client status'), { target: { value: 'inactive' } });
  await screen.findByRole('button', { name: 'View record for Example Client' });
  expect(screen.getByText('Inactive', { selector: 'span' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Search clients'), { target: { value: 'Example' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('search=Example&status=inactive'), expect.anything()));
});

test('clients can be deactivated and reactivated directly from the directory', async () => {
  let active = true;
  global.fetch = jest.fn(async (url, options = {}) => {
    if (options.method === 'PATCH') {
      active = JSON.parse(options.body).isActive;
      return { ok: true, json: async () => ({ client: { ...client, isActive: active }, message: active ? 'Client reactivated.' : 'Client deactivated.' }) };
    }
    const status = new URL(url, 'http://localhost').searchParams.get('status');
    const matches = status === 'all' || (status === 'active') === active;
    return { ok: true, json: async () => ({ clients: matches ? [{ ...client, isActive: active }] : [], total: matches ? 1 : 0 }) };
  });
  render(<ClientRecordsPanel token="test-admin" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Deactivate Example Client' }));
  await screen.findByText('Client deactivated.');
  await screen.findByText(/No client records found/);
  expect(screen.queryByRole('button', { name: 'View record for Example Client' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Client status'), { target: { value: 'inactive' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Reactivate Example Client' }));
  await screen.findByText('Client reactivated.');
  fireEvent.change(screen.getByLabelText('Client status'), { target: { value: 'active' } });
  expect(await screen.findByRole('button', { name: 'Deactivate Example Client' })).toBeInTheDocument();
});

test('manually added clients upload only from the record header without duplicate upload sections', async () => {
 HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 let attached=false;
 const manual={...client,quotationCount:0,acceptedCount:0,signedCount:0,registration:{method:'existing_agreement'}};
 global.fetch=jest.fn(async(url,options={})=>{
  if(options.method==='POST'){attached=true;return {ok:true,json:async()=>({message:'Contract uploaded to the client record.'})};}
  if(url.includes('/subscription-systems'))return {ok:true,json:async()=>({systems:[]})};
  if(url.includes('/payment-reminders'))return {ok:true,json:async()=>({count:0,statements:[]})};
  const saved={...manual,registration:{...manual.registration,...(attached?{contractFileId:'uploaded-file'}:{})}};
  if(url.includes('/record-id?'))return {ok:true,json:async()=>({client:{...saved,quotations:[]},documents:[],statements:[]})};
  return {ok:true,json:async()=>({clients:[saved],total:1})};
 });
 render(<ClientRecordsPanel token="test-admin"/>);
 expect(await screen.findByText('Manually added · Existing agreement')).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:/Transfer Section/i})).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:/Upload Contract/i})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'View record for Example Client'}));
 const headerUpload=await screen.findByRole('button',{name:'Upload Contract',exact:true});
 expect(screen.queryByRole('heading',{name:'Contract for manually added client'})).not.toBeInTheDocument();
 fireEvent.click(headerUpload);
 const dialog=screen.getByRole('dialog',{name:'Upload contract for Example Client'});
 const pdf=new File(['%PDF-test'],'existing-contract.pdf',{type:'application/pdf'});
 fireEvent.change(within(dialog).getByLabelText('Contract PDF (maximum 2 MB)'),{target:{files:[pdf]}});
 fireEvent.click(within(dialog).getByRole('button',{name:'Upload Contract'}));
 await screen.findByText('Contract uploaded to the client record.');
 await waitFor(()=>expect(screen.queryByRole('button',{name:'Upload Contract',exact:true})).not.toBeInTheDocument());
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 const [url,options]=fetch.mock.calls.find(([,o])=>o.method==='POST');
 expect(url).toContain('/clients/record-id/contract');
 expect(options.body.get('contract')).toBe(pdf);
 expect(options.headers.Authorization).toBe('Bearer test-admin');
 expect(options.headers['Content-Type']).toBeUndefined();
});

test('manual client details offer contract upload and have no transfer action', async () => {
 const manual={...client,registration:{method:'existing_agreement'},quotations:[]};
 global.fetch=jest.fn(async url=>({ok:true,json:async()=>url.includes('/record-id?')?{client:manual,documents:[],statements:[]}:{clients:[manual],total:1}}));
 render(<ClientRecordsPanel token="test-admin"/>);
 fireEvent.click(await screen.findByRole('button',{name:'View record for Example Client'}));
 expect(await screen.findByText('Manually added client · Existing agreement recorded by an administrator.')).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:/Transfer Section/i})).not.toBeInTheDocument();
 expect(screen.getAllByRole('button',{name:'Upload Contract',exact:true})).toHaveLength(1);
 expect(screen.queryByRole('heading',{name:'Contract for manually added client'})).not.toBeInTheDocument();
});

test('a client record saves the billing date on the selected project and shows linked Finance payments', async () => {
 const schedule = { projectId: 'assist', title: 'Assist Vertical', canEnable: true, enabled: false, firstSendOn: '', paused: false };
 const other = { ...schedule, projectId: 'portal', title: 'Second Portal' };
 global.fetch = jest.fn(async (url, options = {}) => {
  if (options.method === 'PATCH') {
   return { ok: true, json: async () => ({ schedule: { ...schedule, ...JSON.parse(options.body) }, message: 'Automatic billing schedule saved.' }) };
  }
  return { ok: true, json: async () => url.includes('/record-id?') ? {
   client: { ...client, quotations: [] }, canManageFinance: true, billingSchedules: [schedule, other],
   projectSummary: [schedule, other].map(row => ({ id: row.projectId, title: row.title, projectBillingEligible: true })),
   finance: { receipts: [{ id: 'finance-payment', date: '2026-11-20', currency: 'PHP', amount: '4500.00', description: 'Assist Vertical', reference: 'Bill #82' }] }
  } : { clients: [client], total: 1 } };
 });
 render(<ClientRecordsPanel token="test-admin" />);
 fireEvent.click(await screen.findByRole('button', { name: 'View record for Example Client' }));
 fireEvent.click(await screen.findByRole('button', { name: 'Client payments received (1)' }));
 const payments = within(screen.getByRole('table', { name: 'Client payments received' }));
 expect(payments.getByRole('row', { name: /2026-11-20 Assist Vertical Bill #82 ₱4,500.00/ })).toBeVisible();
 const projectList = within(screen.getByRole('region', { name: 'Project billing' }));
 const table = within(projectList.getByRole('table', { name: 'Projects and billing status' }));
 expect(table.getByRole('columnheader', { name: 'Automatic monthly billing' })).toBeInTheDocument();
 const assist = within(table.getByRole('row', { name: /Assist Vertical/ }));
 expect(assist.getByRole('rowheader', { name: 'Assist Vertical' })).toBeVisible();
 const toggle = assist.getByRole('switch', { name: 'Automatic billing for Assist Vertical' });
 fireEvent.click(toggle);
 fireEvent.change(assist.getByLabelText('First send date'), { target: { value: '2099-01-31' } });
 fireEvent.click(assist.getByRole('button', { name: 'Turn on' }));
 await screen.findByText('Automatic billing schedule saved.');
 expect(toggle).toBeChecked();
 expect(screen.getByRole('switch', { name: 'Automatic billing for Second Portal' })).not.toBeChecked();
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/clients/record-id/billing-schedule/assist'), expect.objectContaining({
  method: 'PATCH', body: JSON.stringify({ enabled: true, firstSendOn: '2099-01-31' })
 }));
 fireEvent.click(toggle);
 await waitFor(() => expect(toggle).not.toBeChecked());
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/clients/record-id/billing-schedule/assist'), expect.objectContaining({
  method: 'PATCH', body: JSON.stringify({ enabled: false })
 }));
});

test('client records list billed and unbilled projects and refresh when a statement is issued', async () => {
 const company = { ...client, type: 'client', quotations: [] };
 const setup = { name: 'Setup fee', stageKey: 'setup', amount: '5000.00' };
 const statement = { id: 22, reference: 'BILL-22', stageKey: 'setup', amount: '5000.00', currency: 'PHP' };
 let newBill = false;
 global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.includes('/record-id?') ? {
  client: company, projectSummary: [
   { id: 'fully-billed', projectBillingEligible: true, title: 'Existing system', currency: 'PHP', milestones: [setup], billingStatements: [statement] },
   { id: 'mixed', projectBillingEligible: true, title: 'Subscription system', currency: 'PHP', milestones: [setup, {
     name: 'Implementation fee', stageKey: 'milestone:implementation', amount: '60000.00', received: '60000.00'
   }], billingStatements: [statement],
     monthlyPeriods: [{ period: '2026-11', amount: '1500.00', paid: '750.00', billed: false }],
     receipts: [{ billingId: 22, amount: '5000.00', currency: 'PHP' }] },
   { id: 'unbilled', projectBillingEligible: true, title: 'New system', currency: 'PHP', milestones: [setup], billingStatements: newBill ? [statement] : [] },
   { id: 'partial-payment', projectBillingEligible: false, title: 'Partially paid setup' },
   { id: 'external-pos', projectBillingEligible: false, title: 'Cloud-Based POS System', group: 'solutions', currency: 'PHP',
     activeProjectPayment: { name: 'Setup fee', amount: '35000.00' }, confirmedAgreement: { method: 'online', quotationId: 295, reference: 'ZO-2026-00295' } },
   { id: 'upfront-paid', projectBillingEligible: false, title: 'Custom Client Portal', group: 'project', currency: 'PHP',
     activeProjectPayment: { name: 'Upfront Payment', amount: '30000.00' }, confirmedAgreement: { method: 'in_person' } }
  ]
 } : { clients: [company], total: 1 } }));
 render(<ClientRecordsPanel token="test-admin" />);
 fireEvent.click(await screen.findByRole('button', { name: 'View record for Example Client' }));
 const projects = within(await screen.findByRole('region', { name: 'Project billing' }));
 expect(screen.queryByText(/Manage project agreements and payment terms/)).not.toBeInTheDocument();
 expect(projects.getByText('Existing system').closest('tr')).toHaveTextContent('Billed');
 expect(projects.getByText('Subscription system').closest('tr')).toHaveTextContent('Partially billed');
 expect(projects.getByText('New system').closest('tr')).toHaveTextContent('Not yet billed');
 expect(projects.getAllByRole('table')).toHaveLength(1);
 expect(projects.queryByText('Partially paid setup')).not.toBeInTheDocument();
 expect(projects.queryByText('Cloud-Based POS System')).not.toBeInTheDocument();
 const active = within(screen.getByRole('region', { name: 'Active projects' }));
 expect(active.getByRole('row', { name: /Cloud-Based POS System Subscription-Based Solutions Setup fee ₱35,000.00/ })).toBeVisible();
 expect(active.getByRole('row', { name: /Custom Client Portal Custom Development Upfront Payment ₱30,000.00 Recorded in person/ })).toBeVisible();
 expect(active.queryByText('Partially paid setup')).not.toBeInTheDocument();
 expect(projects.queryByRole('button', { name: 'Subscription system' })).not.toBeInTheDocument();
 expect(projects.queryByText('BILL-22')).not.toBeInTheDocument();
 newBill = true;
 act(() => window.dispatchEvent(new Event('billing-payment-updated')));
 await waitFor(() => expect(within(projects.getByText('New system').closest('tr')).getByText('Billed', { exact: true })).toBeInTheDocument());
});

test('Edit Client validates and saves contact details on the same client record', async () => {
 HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
 HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
 let record = { ...client, contactPerson: 'Current contact', clientAddress: 'Makati', quotations: [] };
 let reject = true;
 let entries = [];
 global.fetch = jest.fn(async (url, options = {}) => {
  if (options.method === 'PATCH') {
   if (reject) return { ok: false, status: 409, json: async () => ({ message: 'This client is already registered.' }) };
   const changes = JSON.parse(options.body);
   entries = [{ id: 1, changedAt: '2026-11-22T00:00:00.000Z', changedBy: 'Billing Admin',
    changes: [{ field: 'clientAddress', before: record.clientAddress, after: changes.clientAddress }] }];
   record = { ...record, ...changes };
   return { ok: true, json: async () => ({ client: { id: record.id, ...changes }, message: 'Client details updated.' }) };
  }
  if (url.includes('/details/history?')) return { ok: true, json: async () => ({ entries, page: 1, pageSize: 10, total: entries.length }) };
  return { ok: true, json: async () => url.includes('/record-id?') ? { client: record } : { clients: [record], total: 1 } };
 });
 render(<ClientRecordsPanel token="test-admin" />);
 fireEvent.click(await screen.findByRole('button', { name: 'View record for Example Client' }));
 const history = await screen.findByRole('button', { name: 'Client details history' });
 expect(history).toHaveAttribute('aria-expanded', 'false');
 fireEvent.click(history);
 expect(await screen.findByText('No client activity yet.')).toBeVisible();
 fireEvent.click(await screen.findByRole('button', { name: 'Edit Client' }));
 const dialog = within(screen.getByRole('dialog', { name: 'Edit Client' }));
 expect(dialog.getByLabelText('Client / company name')).toHaveValue('Example Client');
 expect(dialog.getByLabelText('Client email')).toHaveValue('client@example.test');
 expect(dialog.getByLabelText('Contact person (optional)')).toHaveValue('Current contact');
 expect(dialog.getByLabelText('Client address (optional)')).toHaveValue('Makati');
 fireEvent.change(dialog.getByLabelText('Client / company name'), { target: { value: 'Updated Client' } });
 fireEvent.change(dialog.getByLabelText('Client email'), { target: { value: 'updated@example.test' } });
 fireEvent.change(dialog.getByLabelText('Contact person (optional)'), { target: { value: 'New contact' } });
 fireEvent.change(dialog.getByLabelText('Client address (optional)'), { target: { value: 'New address' } });
 fireEvent.click(dialog.getByRole('button', { name: 'Save Changes' }));
 expect(await dialog.findByRole('alert')).toHaveTextContent('This client is already registered.');
 expect(dialog.getByLabelText('Client address (optional)')).toHaveValue('New address');
 reject = false;
 fireEvent.click(dialog.getByRole('button', { name: 'Save Changes' }));
 await screen.findByText('Client details updated.');
 expect(screen.getByRole('heading', { name: 'Updated Client' })).toBeInTheDocument();
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 expect(screen.getByText('updated@example.test')).toBeInTheDocument();
 const changes = within(await screen.findByRole('region', { name: 'Client activity' }));
 expect(await changes.findByText('Billing Admin')).toBeVisible();
 expect(changes.getByText('Makati')).toBeVisible();
 expect(changes.getByText('New address')).toBeVisible();
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/clients/record-id/details'), expect.objectContaining({
  method: 'PATCH', body: JSON.stringify({ clientName: 'Updated Client', clientEmail: 'updated@example.test', contactPerson: 'New contact', clientAddress: 'New address' })
 }));
});

test('the client activity feed keeps existing field changes and posts internal work notes', async () => {
 const record = { ...client, quotations: [] };
 const timestamp = '2026-11-22T00:00:00.000Z';
 const entries = [{ id: 1, type: 'field_changes', changedBy: 'Billing Admin', changedAt: timestamp,
  changes: [{ field: 'clientAddress', before: 'Old address', after: 'New address' }] }];
 let reject = true;
 global.fetch = jest.fn(async (url, options = {}) => {
  if (options.method === 'POST') {
   if (reject) return { ok: false, status: 503, json: async () => ({ message: 'Unable to post work note.' }) };
   entries.unshift({ id: 2, type: 'work_note', changedBy: 'Account Manager', changedAt: timestamp, note: JSON.parse(options.body).note });
   return { ok: true, json: async () => ({ message: 'Work note posted.' }) };
  }
  if (url.includes('/details/history?')) return { ok: true, json: async () => ({ entries: [...entries], page: 1, pageSize: 10, total: entries.length }) };
  return { ok: true, json: async () => url.includes('/record-id?') ? { client: record } : { clients: [record], total: 1 } };
 });
 render(<ClientRecordsPanel token="test-admin" />);
 fireEvent.click(await screen.findByRole('button', { name: 'View record for Example Client' }));
 fireEvent.click(await screen.findByRole('button', { name: 'Client details history' }));
 const activity = within(screen.getByRole('region', { name: 'Client activity' }));
 expect(await activity.findByText('Field changes')).toBeVisible();
 const note = screen.getByLabelText('Work notes');
 const post = screen.getByRole('button', { name: 'Post note' });
 expect(post).toBeDisabled();
 fireEvent.change(note, { target: { value: '  Confirmed billing contact.  ' } });
 fireEvent.click(post);
 expect(await screen.findByRole('alert')).toHaveTextContent('Unable to post work note.');
 expect(note).toHaveValue('  Confirmed billing contact.  ');
 reject = false;
 fireEvent.click(post);
 expect(await activity.findByText('Confirmed billing contact.')).toBeVisible();
 expect(note).toHaveValue('');
 const [latest, previous] = activity.getAllByRole('article');
 expect(within(latest).getByText('Work note')).toBeVisible();
 expect(within(previous).getByText('Field changes')).toBeVisible();
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/clients/record-id/details/notes'), expect.objectContaining({
  method: 'POST', body: JSON.stringify({ note: 'Confirmed billing contact.' })
 }));
});

test('client deletion requires confirmation and refreshes the client directory', async () => {
  let deleted = false;
  global.fetch = jest.fn(async (url, options = {}) => {
    if (options.method === 'DELETE') {
      deleted = true;
      return { ok: true, json: async () => ({ message: 'Client deleted.' }) };
    }
    const payload = url.includes('/record-id?')
      ? { client: { ...client, quotations: [] }, canDeleteClient: true, statements: [] }
      : { clients: deleted ? [] : [client], total: deleted ? 0 : 1 };
    return { ok: true, json: async () => payload };
  });
  render(<ClientRecordsPanel token="test-owner" />);
  fireEvent.click(await screen.findByRole('button', { name: 'View record for Example Client' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Delete Client' }));
  const dialog = screen.getByRole('dialog', { name: 'Delete client?' });
  expect(dialog).toHaveTextContent('Example Client and their linked unpaid bills');
  expect(deleted).toBe(false);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete Client' }));
  expect(await screen.findByText('Client deleted.')).toBeInTheDocument();
  expect(await screen.findByText(/No client records found/)).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/clients/record-id'), expect.objectContaining({
    method: 'DELETE', body: JSON.stringify({ confirmed: true })
  }));
});

test('client history shows deleted statements with the deletion reason and follow-up remarks', async () => {
 const record = { ...client, quotations: [] };
 const actor = { changedBy: 'Billing Admin', changedAt: '2026-11-22T00:00:00.000Z' };
 const entries = [{ id: '7', ...actor, type: 'record_action', label: 'Billing statement deleted',
  details: [{ label: 'Statement', value: 'BILL-TEST-7' }],
  remarks: [{ id: '7', ...actor, text: 'Duplicate charge' }, { id: '8', ...actor, text: 'Confirmed by accounting' }] }];
 global.fetch = jest.fn(async url => ({ ok: true, json: async () => url.endsWith('/billing/deletion-history/7/remarks')
  ? { remark: { id: '9', ...actor, text: 'Replacement sent' } }
  : url.includes('/details/history?')
  ? { entries, page: 1, pageSize: 5, total: 1 }
  : url.includes('/record-id?') ? { client: record } : { clients: [record], total: 1 } }));
 render(<ClientRecordsPanel token="test-admin" />);
 fireEvent.click(await screen.findByRole('button', { name: 'View record for Example Client' }));
 fireEvent.click(await screen.findByRole('button', { name: 'Client details history' }));
 const activity = within(screen.getByRole('region', { name: 'Client activity' }));
 expect(await activity.findByText('Billing statement deleted')).toBeVisible();
 expect(activity.getByText('BILL-TEST-7')).toBeVisible();
 expect(activity.getByText('Duplicate charge')).toBeVisible();
 expect(activity.getByText('Confirmed by accounting')).toBeVisible();
 fireEvent.click(activity.getByRole('button', { name: 'Add Remark' }));
 fireEvent.change(activity.getByLabelText('Remark'), { target: { value: 'Replacement sent' } });
 fireEvent.click(activity.getByRole('button', { name: 'Save Remark' }));
 expect(await activity.findByText('Replacement sent')).toBeVisible();
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/admin/billing/deletion-history/7/remarks'),
  expect.objectContaining({ method: 'POST', body: JSON.stringify({ remark: 'Replacement sent' }) }));
});
