import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import BillingPanel from './BillingPanel';
const originalFetch = global.fetch;
afterEach(() => { global.fetch = originalFetch; jest.restoreAllMocks(); });
const client = { id: 'a'.repeat(64), type:'hybrid', clientName:'Example Client', clientEmail:'client@example.test', billingProfile:{ title:'Existing system', currency:'PHP',monthlyFee:1500,developmentFee:10000,goLiveOn:'2026-01-01' } };
const respond = payload => ({ok:true,json:async()=>payload});
test('Billing is a monthly list and opens registered client records instead of a free-form generator',async()=>{
 global.fetch=jest.fn(async url=>respond(url.endsWith('/clients')?{clients:[{...client,recordPath:'/admin/clients?type=hybrid&client='+client.id}]}:{statements:[],total:0}));
 render(<BillingPanel token="test-admin"/>);
 await screen.findByText('No billing statements found.');
 expect(screen.queryByRole('button',{name:'Generate Billing'})).not.toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Add Client'})).toHaveAttribute('href','/admin/clients/add');
 fireEvent.change(screen.getByLabelText('Registered client'),{target:{value:client.id}});
 expect(screen.getByRole('link',{name:'Open Client Billing'})).toHaveAttribute('href',expect.stringContaining(client.id));
 fireEvent.change(screen.getByLabelText('Billing month'),{target:{value:'2026-10'}});
 await waitFor(()=>expect(fetch).toHaveBeenCalledWith(expect.stringContaining('period=2026-10&clientId='+client.id),expect.anything()));
});
test('a client record creates a monthly maintenance statement using its saved identity',async()=>{
 let body;
 global.fetch=jest.fn(async(url,options={})=>{
  if(options.method==='POST'){body=JSON.parse(options.body);return respond({statement:{id:1,reference:'BILL-1',period:body.period,document:{...client,total:1500,currency:'PHP'}},message:'Statement saved.'});}
  return respond(url.endsWith('/clients')?{clients:[client]}:{statements:[],total:0});
 });
 render(<BillingPanel token="test-admin" client={client}/>);
 await screen.findByText('No billing statements found.');
 expect(screen.getByLabelText('Billing purpose')).toHaveValue('monthly');
 fireEvent.click(screen.getByRole('button',{name:'Edit billing setup'}));
 expect(screen.getByLabelText('Monthly Maintenance Fee')).toHaveValue(1500);
 fireEvent.click(screen.getByRole('button',{name:'Generate Billing'}));
 await screen.findByText('Statement saved.');
 expect(body).toMatchObject({clientId:client.id,billingKind:'monthly',goLiveOn:'2026-01-01'});
 expect(body).not.toHaveProperty('clientName');
});
test('duplicate billing errors are shown without claiming a successful save',async()=>{
 global.fetch=jest.fn(async(url,options={})=>options.method==='POST'?{ok:false,json:async()=>({message:'A statement already exists for this client and month.'})}:respond(url.endsWith('/clients')?{clients:[client]}:{statements:[],total:0}));
 render(<BillingPanel token="test-admin" client={client}/>);
 fireEvent.click(screen.getByRole('button',{name:'Generate Billing'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
 expect(screen.queryByText('Download Latest Bill')).not.toBeInTheDocument();
});
test('custom development offers milestone reminders and external monthly billing still permits milestone billing',async()=>{
 global.fetch=jest.fn(async()=>respond({clients:[],statements:[],total:0}));
 const {unmount}=render(<BillingPanel token="test-admin" client={{...client,type:'project'}}/>);
 expect(screen.getByLabelText('Billing purpose')).toHaveValue('milestone');
 expect(screen.getByLabelText('Payment milestone')).toHaveValue('upfront');
 expect(screen.queryByRole('option',{name:'Monthly Subscription Fee'})).not.toBeInTheDocument();
 unmount();render(<BillingPanel token="test-admin" client={{...client,billingProfile:{...client.billingProfile,channel:'website'}}}/>);
 await screen.findByText('No billing statements found.');
 expect(screen.getByRole('button',{name:'Generate Billing'})).toBeEnabled();
 expect(screen.getByLabelText('Billing purpose')).toHaveValue('milestone');
 expect(screen.queryByRole('option',{name:'Monthly Maintenance Fee'})).not.toBeInTheDocument();
});

test('sending a saved statement reviews the client email and submits only on Send Email', async () => {
  const bill = { id: 9, canEdit: true, editVersion: 'v1', reference: 'BILL-2026-00009', period: '2026-10', document: { clientName: 'Example client', clientEmail: 'client@example.com', title: 'Website', total: 100, currency: 'PHP', issuedOn: '2026-10-01', dueOn: '2099-11-06' } };
  HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); }); HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); });
  URL.createObjectURL = jest.fn(() => 'blob:review'); URL.revokeObjectURL = jest.fn();
  let current = bill;
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/preview')) return { ok: true, blob: async () => new Blob(['%PDF']) };
    if (options.method === 'PATCH') {
      const { title } = JSON.parse(options.body);
      current = { ...current, document: { ...current.document, title }, editVersion: 'v2' };
      return respond({ statement: current, message: 'Billing statement updated.' });
    }
    if (options.method === 'POST') return { ok: true, json: async () => ({ statement: { ...current, editVersion: 'sent-v1', emailSentAt: '2026-10-30T08:00:00.000Z', emailSentTo: 'client@example.com' }, message: 'Billing statement submitted to Microsoft 365.' }) };
    return { ok: true, json: async () => url.endsWith('/subscriptions') ? { subscriptions: [] } : { statements: [current], total: 1 } };
  });
  render(<BillingPanel token="test-admin" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit BILL-2026-00009' }));
  const editor = within(screen.getByRole('dialog', { name: 'Edit Bill' }));
  fireEvent.change(editor.getByLabelText('Billing title'), { target: { value: 'Revised website' } });
  fireEvent.click(editor.getByRole('button', { name: 'Review Bill' }));
  fireEvent.click(await editor.findByRole('button', { name: 'Save Changes' }));
  expect(await screen.findByText('Revised website')).toBeVisible();
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/billing/9'), expect.objectContaining({
    method: 'PATCH', body: JSON.stringify({ version: 'v1', title: 'Revised website' })
  }));
  fireEvent.click(await screen.findByRole('button', { name: 'Send to Client' }));
  expect(screen.getByRole('dialog', { name: 'Send billing statement' })).toHaveTextContent('billing@zerooneitinc.com');
  expect(screen.getByLabelText('Client email')).toHaveValue('client@example.com');
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/send'))).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('Additional CC (optional)'), { target: { value: 'accounts@example.com, manager@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send Email' }));
  await screen.findByText('Billing statement submitted to Microsoft 365.');
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/billing/9/send'), expect.objectContaining({ method: 'POST', body: JSON.stringify({ recipient: 'client@example.com', cc: 'accounts@example.com, manager@example.com', note: '', previousSentAt: null }) }));
  expect(screen.queryByRole('dialog', { name: 'Send billing statement' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit BILL-2026-00009' }));
  const sentEditor = within(screen.getByRole('dialog', { name: 'Edit Bill' }));
  expect(sentEditor.getByText(/already sent/)).toBeVisible();
  fireEvent.change(sentEditor.getByLabelText('Billing title'), { target: { value: 'Final website' } });
  fireEvent.click(sentEditor.getByRole('button', { name: 'Review Bill' }));
  fireEvent.click(await sentEditor.findByRole('button', { name: 'Save Changes' }));
  expect(await screen.findByText('Final website')).toBeVisible();
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/billing/9'), expect.objectContaining({
    method: 'PATCH', body: JSON.stringify({ version: 'sent-v1', title: 'Final website' })
  }));
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/send'))).toHaveLength(1);
});

test('bulk billing deletion confirms the selection and records remarks in history', async () => {
  HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); });
  HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); });
  let rows = [1, 2, 3].map(id => ({ id, reference: `BILL-TEST-${id}`, period: '2026-10', document: { clientName: `Client ${id}`, title: `Project ${id}`, total: 100, currency: 'PHP', dueOn: '2099-11-06' } }));
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/delete')) {
      const body = JSON.parse(options.body);
      rows = rows.filter(row => !body.ids.includes(row.id));
      return respond({ deletedIds: body.ids, message: '2 billing statements deleted.' });
    }
    return respond(url.endsWith('/subscriptions') ? { subscriptions: [] } : { statements: rows, total: rows.length });
  });
  render(<BillingPanel token="test-admin" />);
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Select BILL-TEST-1' }));
  expect(screen.getByRole('checkbox', { name: 'Select all billing statements on this page' }).indeterminate).toBe(true);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select BILL-TEST-2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete Selected (2)' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Delete 2 billing statements?' }));
  expect(dialog.queryByLabelText('Deletion verification code')).not.toBeInTheDocument();
  expect(fetch.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(0);
  fireEvent.change(dialog.getByLabelText('Deletion remarks (optional)'), { target: { value: 'Duplicate request' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Confirm Delete' }));
  await screen.findByText('2 billing statements deleted.');
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/billing/delete'), expect.objectContaining({
    body: JSON.stringify({ ids: [1, 2], confirmed: true, remarks: 'Duplicate request' })
  }));
  await screen.findByRole('checkbox', { name: 'Select BILL-TEST-3' });
  expect(screen.queryByRole('checkbox', { name: 'Select BILL-TEST-1' })).not.toBeInTheDocument();
  expect(screen.queryByRole('checkbox', { name: 'Select BILL-TEST-2' })).not.toBeInTheDocument();
  expect(screen.queryByText('Billing deletion history')).not.toBeInTheDocument();
  expect(fetch.mock.calls.some(([url]) => url.includes('/deletion-history'))).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Delete BILL-TEST-3' }));
  expect(screen.getByRole('dialog', { name: 'Delete billing statement?' })).toHaveTextContent('BILL-TEST-3');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('PDF preview offers copying the saved payment details and individual account number', async () => {
  const instructions = 'Account number: 310-19-000104-1\nSwift code: AUBKPHMM';
  const bill = { id: 10, reference: 'BILL-COPY', period: '2026-11', document: { clientName: 'Client', title: 'Website', currency: 'USD', total: 100, paymentInstructions: instructions } };
  const originalClipboard = navigator.clipboard;
  const writeText = jest.fn().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  HTMLDialogElement.prototype.showModal = jest.fn(function () { this.setAttribute('open', ''); });
  HTMLDialogElement.prototype.close = jest.fn(function () { this.removeAttribute('open'); });
  URL.createObjectURL = jest.fn(() => 'blob:bill'); URL.revokeObjectURL = jest.fn();
  global.fetch = jest.fn(async url => url.endsWith('/pdf') ? { ok: true, blob: async () => new Blob(['%PDF']) } : { ok: true, json: async () => url.endsWith('/subscriptions') ? { subscriptions: [] } : { statements: [bill], total: 1 } });
  try {
    render(<BillingPanel token="test-admin" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Payment details' }));
    const copyAll = await screen.findByRole('button', { name: 'Copy payment details' });
    fireEvent.click(copyAll);
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(instructions));
    fireEvent.click(screen.getByRole('button', { name: 'Copy account number' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('310-19-000104-1'));
    expect(await screen.findByText('Account number copied.')).toBeInTheDocument();
  } finally { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: originalClipboard }); }
});

test('unmatched legacy statement links to a saved client only after confirmation',async()=>{
 const bill={id:18,reference:'BILL-LEGACY',period:'2026-11',document:{clientName:'Legacy client',title:'Existing system',currency:'PHP',total:500}};
 global.fetch=jest.fn(async(url,options={})=>respond(options.method==='PATCH'?{statement:{...bill,clientId:client.id},message:'Existing statement linked to the client record.'}:url.endsWith('/clients')?{clients:[client]}:{statements:[bill],total:1}));
 render(<BillingPanel token="test-admin"/>);
 fireEvent.change(await screen.findByLabelText('Client for BILL-LEGACY'),{target:{value:client.id}});
 fireEvent.click(screen.getByRole('button',{name:'Link to Selected Client'}));
 expect(fetch.mock.calls.some(([,options])=>options.method==='PATCH')).toBe(false);
 expect(screen.getByRole('dialog')).toHaveTextContent('Example Client');
 fireEvent.click(screen.getByRole('button',{name:'Link Statement'}));
 await screen.findByText('Existing statement linked to the client record.');
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/billing/18/client'),expect.objectContaining({method:'PATCH',body:JSON.stringify({clientId:client.id,confirmed:true})}));
});

test('Create Billing requires selecting a registered company and loads its saved billing settings',async()=>{
 let sent;
 global.fetch=jest.fn(async(url,options={})=>{
  if(options.method==='POST'){sent=JSON.parse(options.body);return respond({statement:{id:22,reference:'BILL-22',clientId:client.id,period:sent.period,document:{clientName:client.clientName,title:'Existing system',total:1500,currency:'PHP'}},message:'Client bill saved.'});}
  if(url.endsWith('/manual/options'))return respond({clients:[client],types:[]});
  if(url.includes(`/clients/${client.id}?`))return respond({client:{...client,registered:true},billingSources:[]});
  return respond(url.endsWith('/clients')?{clients:[client]}:{statements:[],total:0});
 });
 render(<BillingPanel token="test-admin"/>);
 await screen.findByText('No billing statements found.');
 fireEvent.click(screen.getByRole('button',{name:'Create Billing'}));
 expect(screen.getByLabelText('Client / Company')).toHaveValue('');
 expect(screen.queryByRole('button',{name:'Generate Billing'})).not.toBeInTheDocument();
 expect(screen.queryByLabelText('Client name')).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Client / Company'),{target:{value:client.id}});
 fireEvent.click(await screen.findByRole('button',{name:'Generate Billing'}));
 await screen.findByText('Client bill saved.');
 expect(sent).toMatchObject({clientId:client.id,billingKind:'monthly'});
 expect(sent).not.toHaveProperty('clientName');
});

test.each([false, true])('Create Billing saves a manual bill with standard billing eligibility %s', async (standardEligible) => {
  const types = [
    { id: 'upgrade_project', label: 'Custom Development - Upgrade Existing', model: 'project', requiresProject: true },
    { id: 'manual', label: 'Manual Billing', model: 'project', requiresProject: false }
  ];
  const contact = { id: client.id, clientName: client.clientName, clientEmail: client.clientEmail, isActive: standardEligible };
  const projectId = '12345678-1234-4234-8234-123456789012';
  const crypto = Object.getOwnPropertyDescriptor(window, 'crypto');
  Object.defineProperty(window, 'crypto', { configurable: true, value: { randomUUID: () => projectId } });
  let submitted, statement;
  global.fetch = jest.fn(async (url, options) => {
    if (url.endsWith('/manual/options')) return respond({ clients: [contact], types });
    if (url.endsWith('/clients')) return respond({ clients: standardEligible ? [client] : [] });
    if (url.includes(`/clients/${contact.id}?`)) return respond({ client: { ...client, registered: true }, billingSources: [] });
    if (url.endsWith('/manual')) {
      submitted = JSON.parse(options.body);
      statement = { id: 44, reference: 'BILL-44', clientId: contact.id, period: '2026-12', document: {
        billingType: submitted.billingType, financeProjectId: projectId, amountDue: 1000, currency: 'PHP'
      } };
      return respond({ statement, projectId, message: 'Manual bill and project saved.' });
    }
    return respond({ clients: [], statements: statement ? [statement] : [], total: statement ? 1 : 0 });
  });
  try {
    render(<BillingPanel token="test-admin" canViewProjects />);
    expect(screen.queryByRole('button', { name: 'Create Manual Bill' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create Billing' }));
    await screen.findByRole('option', { name: new RegExp(contact.clientEmail) });
    fireEvent.change(screen.getByLabelText('Client / Company'), { target: { value: contact.id } });
    if (standardEligible) {
      fireEvent.change(await screen.findByLabelText('Billing method'), { target: { value: 'manual' } });
    }
    expect(screen.getByRole('form', { name: 'Manual bill' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: types[0].label })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Billing type'), { target: { value: types[1].id } });
    fireEvent.change(screen.getByLabelText('Project title'), { target: { value: 'Reporting export' } });
    expect(screen.queryByRole('button', { name: /Terms & Contract/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next: Scope & Features →' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add feature / module' }));
    fireEvent.change(screen.getByLabelText('Sub feature', { exact: true }), { target: { value: 'CSV export' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add sub feature' }));
    fireEvent.change(screen.getByLabelText('Sub feature 2'), { target: { value: 'Date filters' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next: Pricing & Billing →' }));
    fireEvent.change(screen.getByLabelText('Amount due'), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next: Review & Generate →' }));
    expect(screen.getByText('Date filters')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save Bill and Project' }));
    expect(await screen.findByText('Manual bill and project saved.')).toHaveAttribute('role', 'status');
    fireEvent.click(screen.getByRole('button', { name: 'Close notification' }));
    expect(screen.queryByText('Manual bill and project saved.')).not.toBeInTheDocument();
    expect(submitted).toMatchObject({ clientId: contact.id, billingType: types[1].id, title: 'Reporting export', amount: '1000',
      projectFeatures: [{ category: 'Admin Dashboard', title: 'CSV export', subFeatures: ['Date filters'] }]
    });
    expect(await screen.findByRole('link', { name: 'View Project' })).toHaveAttribute('href', `/admin/projects?project=${projectId}`);
    expect(screen.getAllByRole('button', { name: 'Copy Client Link' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Send to Client' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Preview Latest Bill' })).not.toBeInTheDocument();
  } finally {
    if (crypto) Object.defineProperty(window, 'crypto', crypto);
    else delete window.crypto;
  }
});

test('Create Billing directs admins to Add Client when no registered clients exist',async()=>{
 global.fetch=jest.fn(async()=>respond({clients:[],statements:[],total:0}));
 render(<BillingPanel token="test-admin"/>);
 await screen.findByText('No billing statements found.');
 fireEvent.click(screen.getByRole('button',{name:'Create Billing'}));
 expect(await screen.findByText(/No registered clients available/)).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Generate Billing'})).not.toBeInTheDocument();
});


test('overdue client billing allows deletion before payment and keeps delivery disabled', async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  const bill = { id: 902, reference: 'BILL-OVERDUE', clientId: client.id, period: '2026-10', sharePath: '/api/billing/old/pdf', document: { clientName: client.clientName, title: 'Monthly fee', dueOn: '2020-01-01', total: 1500, currency: 'PHP' } };
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/902/paid')) return respond({ statement: { ...bill, paidAt: '2026-11-13T01:00:00Z', sharePath: null }, message: 'Billing statement marked as paid.' });
    return respond(url.endsWith('/clients') ? { clients: [client] } : { statements: [bill], total: 1 });
  });
  render(<BillingPanel token="test-admin" client={client} />);
  await screen.findByText('Overdue — check payment');
  expect(screen.queryByRole('button', { name: 'Copy Client Link' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send to Client' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Delete BILL-OVERDUE' })).toBeEnabled();
  expect(screen.getByRole('checkbox', { name: 'Select BILL-OVERDUE' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Preview' })).toBeEnabled();
  const download = screen.getByRole('button', { name: 'Download PDF' });
  expect(download).toBeEnabled();
  expect(download).toHaveAttribute('title', 'Download PDF');
  expect(download.textContent).toBe('');
  expect(screen.queryByRole('button', { name: 'Disable Link' })).not.toBeInTheDocument();
  expect(screen.getByText('Overdue — check payment')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Mark as Paid' }));
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/902/paid'))).toBe(false);
  expect(screen.getByRole('button', { name: 'Confirm Payment Received' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Payment mode'), { target: { value: 'bank' } });
  fireEvent.change(screen.getByLabelText('Payment date'), { target: { value: '2026-11-03' } });
  fireEvent.change(screen.getByLabelText('Payment reference'), { target: { value: '578355' } });
  fireEvent.click(screen.getByLabelText('I confirm this payment has been received and verified.'));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Payment Received' }));
  await screen.findByText('Paid');
  expect(screen.queryByRole('button', { name: /Delete|Copy Client Link|Send to Client/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/902/paid'), expect.objectContaining({ method: 'POST', body: JSON.stringify({ confirmed: true, paymentDetails: { paymentMode: 'bank', paymentDate: '2026-11-03', reference: '578355', bankName: '', channel: '', notes: '' } }) }));
  expect(screen.queryByRole('button', { name: 'Mark as Paid' })).not.toBeInTheDocument();
});


test('bulk selection includes overdue manual bills and excludes bills with recorded payments', async () => {
 const rows = [
  { id: 1, reference: 'BILL-FUTURE', document: { dueOn: '2099-01-01', clientName: 'Future', total: 100 } },
  { id: 2, reference: 'BILL-EXPIRED', document: { dueOn: '2020-01-01', clientName: 'Expired', total: 100, billingKind: 'manual_project' } },
  { id: 3, reference: 'BILL-PAID', paidAt: '2026-11-13T00:00:00Z', document: { dueOn: '2099-01-01', clientName: 'Paid client', total: 100 } },
  { id: 4, reference: 'BILL-PARTIAL', canDelete: false, document: { dueOn: '2020-01-01', clientName: 'Partially paid client', total: 100 } }
 ];
 global.fetch = jest.fn(async url => respond(url.endsWith('/clients') ? { clients: [client] } : { statements: rows, total: rows.length }));
 render(<BillingPanel token="test-admin" client={client} />);
 fireEvent.click(await screen.findByRole('checkbox', { name: 'Select all billing statements on this page' }));
 expect(screen.getByRole('checkbox', { name: 'Select BILL-FUTURE' })).toBeChecked();
 expect(screen.getByRole('checkbox', { name: 'Select BILL-EXPIRED' })).toBeChecked();
 expect(screen.queryByRole('checkbox', { name: 'Select BILL-PARTIAL' })).not.toBeInTheDocument();
 expect(screen.queryByRole('checkbox', { name: 'Select BILL-PAID' })).not.toBeInTheDocument();
 expect(screen.getByRole('button', { name: 'Delete Selected (2)' })).toBeEnabled();
 expect(screen.getAllByRole('button', { name: 'Copy Client Link' })).toHaveLength(1);
 expect(screen.getAllByRole('button', { name: 'Send to Client' })).toHaveLength(1);
});

test('a previously sent, overdue manual bill opens for editing from the monthly list', async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  const bill = {
    id: 3, reference: 'BILL-TEST-3', clientId: client.id, period: '2020-12', canEdit: true, editVersion: 'sent',
    emailSentAt: '2020-12-16T00:00:00Z', emailSentTo: client.clientEmail,
    document: { clientName: client.clientName, title: 'System enhancements', billingKind: 'manual_project',
      kind: 'manual', issuedOn: '2020-12-15', dueOn: '2020-12-19', total: 78.02, currency: 'USD' }
  };
  global.fetch = jest.fn(async url => respond(url.endsWith('/clients') ? { clients: [client] } : { statements: [bill], total: 1 }));
  render(<BillingPanel token="test-admin" />);
  await screen.findByText('Overdue — check payment');
  const edit = screen.getByRole('button', { name: 'Edit BILL-TEST-3' });
  expect(edit).toBeEnabled();
  fireEvent.click(edit);
  const dialog = within(screen.getByRole('dialog', { name: 'Edit Bill' }));
  expect(dialog.getByLabelText('Due date')).toHaveValue('2020-12-19');
  expect(dialog.getByLabelText('Billing title')).toBeEnabled();
});

test('manual bill review preserves the draft and saves only the last reviewed revision', async () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  URL.createObjectURL = jest.fn(() => 'blob:review'); URL.revokeObjectURL = jest.fn();
  const bill = { id: 5, reference: 'BILL-5', period: '2026-12', canEdit: true, canEditAmount: true,
    canEditCurrency: true, canEditPeriod: true, updatesManualProject: true, editVersion: 'rev',
    document: { title: 'Manual bill', issuedOn: '2026-12-01', dueOn: '2026-12-20', clientName: 'Customer',
      items: [{ description: 'Service', quantity: 1, unitPrice: 100 }], currency: 'PHP', total: 100 } };
  const reviews = [], saves = [];
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/preview')) {
      reviews.push(options.body);
      return { ok: true, blob: async () => new Blob(['%PDF']) };
    }
    if (options.method === 'PATCH') {
      saves.push(options.body);
      return respond({ statement: bill, message: 'Bill revised' });
    }
    return respond(url.endsWith('/clients') ? { clients: [] } : { statements: [bill], total: 1 });
  });
  render(<BillingPanel token="admin" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit BILL-5' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryByText('Save Changes')).toBeNull();
  fireEvent.change(dialog.getByLabelText('Unit price'), { target: { value: '125' } });
  fireEvent.change(dialog.getByLabelText('Client name'), { target: { value: 'New customer' } });
  fireEvent.click(dialog.getByText('Review Bill'));
  expect(await dialog.findByTitle('Revised billing statement')).toHaveAttribute('src', 'blob:review');
  expect(saves).toHaveLength(0);
  fireEvent.click(dialog.getByText('Back to edit'));
  expect(dialog.getByLabelText('Unit price')).toHaveValue(125);
  fireEvent.change(dialog.getByLabelText('Notes'), { target: { value: 'Final changes' } });
  fireEvent.click(dialog.getByText('Review Bill'));
  fireEvent.click(await dialog.findByText('Save Changes'));
  await screen.findByText('Bill revised');
  expect(reviews).toHaveLength(2);
  expect(saves).toEqual([reviews[1]]);
  expect(JSON.parse(saves[0])).toMatchObject({ clientName: 'New customer', notes: 'Final changes', items: [{ unitPrice: '125' }] });
});
