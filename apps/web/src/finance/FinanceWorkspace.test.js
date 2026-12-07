import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import AdminDashboardPage from '../pages/AdminDashboardPage';
import FinanceWorkspace from './FinanceWorkspace';
import { WorkspaceNavigation } from './navigation';
const response = payload => ({
  ok: true,
  json: async () => payload
});
const finance = {
  income: { gross: '0.00', fees: '0.00', net: '0.00', groups: [], collections: [] },
  filters: { from: '2026-01-01', to: '2026-12-31' },
  projects: [],
  projectOptions: [],
  expenses: [],
  payments: [],
  accounts: [],
  movements: [],
  distributions: [],
  journals: [],
  chart: [],
  settings: {
    reviewed: false
  },
  owners: [],
  eligibleQuotations: [],
  receivables: [],
  collections: [],
  reserveMovements: [],
  periods: [],
  reconciliations: [],
  pendingAccounting: [],
  charts: {
    PHP: {}
  },
  metrics: {
    PHP: {
      recognizedRevenue: '0.00'
    }
  },
  reports: {},
  clients: []
};
const owner = {
  profile: {
    id: 2,
    name: 'Paul',
    email: 'ceo@example.test',
    corporateTitle: 'CEO',
    projectRole: 'Programmer 1'
  },
  projects: [{
    id: 'project-a',
    title: 'Assigned project',
    currency: 'PHP',
    contractValue: '300000.00',
    approvedExpenses: '40000.00',
    deductibleExpenses: '40000.00',
    netDistributable: '260000.00',
    sharingPercentage: 35,
    projectedAllocation: '91000.00',
    approvedAllocation: '91000.00',
    alreadyPaid: '30000.00',
    remaining: '61000.00'
  }],
  expenses: [],
  payments: []
};
const originalFetch = global.fetch;
beforeEach(() => {
  window.localStorage.setItem('zerooneAdminToken', 'test');
});
afterEach(() => {
  global.fetch = originalFetch;
  window.localStorage.clear();
});
test('workspace menus follow capabilities without granting finance to the CEO', () => {
  const view = render(<WorkspaceNavigation permissions={{
    workspace: true,
    finance: false
  }} page="owner" section="earnings" />);
  expect(screen.queryByText('Finance & Bookkeeping')).not.toBeInTheDocument();
  expect(screen.getByRole('link', {
    name: 'My Earnings'
  })).toHaveAttribute('aria-current', 'page');
  view.rerender(<WorkspaceNavigation permissions={{
    workspace: true,
    finance: true
  }} page="finance" section="settings" />);
  expect(screen.getByRole('link', {
    name: 'Money Flow & Reports'
  })).toBeInTheDocument();
});
test('finance content renders in the main panel and never inside the navigation link', async () => {
  global.fetch = jest.fn(async url => response(String(url).includes('/auth/me') ? {
    user: {
      id: 1,
      name: 'Alriza'
    },
    permissions: {
      finance: true,
      workspace: true,
      sales: true,
      companyDashboard: true,
      mail: true
    }
  } : String(url).includes('/admin/finance') ? finance : {
    notifications: [],
    unreadCount: 0
  }));
  render(<AdminDashboardPage page="finance" workspaceSection="dashboard" />);
  const heading = await screen.findByRole('heading', {
    name: 'Overview & Income'
  });
  expect(heading.closest('nav')).toBeNull();
  expect(heading.closest('a')).toBeNull();
  expect(await screen.findByRole('heading', {
    name: 'Income by payment category'
  })).toBeInTheDocument();
});
test('direct finance route rejects a current owner without finance capability', async () => {
  global.fetch = jest.fn(async url => response(String(url).includes('/auth/me') ? {
    user: {
      id: 2,
      name: 'Paul'
    },
    permissions: {
      finance: false,
      workspace: true,
      sales: true,
      companyDashboard: true,
      mail: true
    }
  } : {
    notifications: [],
    unreadCount: 0
  }));
  render(<AdminDashboardPage page="finance" />);
  expect(await screen.findByText('You do not have access to this module.')).toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/api/admin/finance'))).toBe(false);
});
test('owner sees own unpaid earnings and reimbursement form targets owner endpoint', async () => {
  global.fetch = jest.fn(async () => response(owner));
  render(<FinanceWorkspace token="owner" personal section="earnings" />);
  expect(await screen.findByRole('heading', {
    name: 'My Project Earnings'
  })).toBeInTheDocument();
  expect(within(screen.getByRole('heading',{name:'My Project Earnings'}).closest('section')).getByText('₱61,000.00')).toBeInTheDocument();
  expect(screen.queryByText('Company Reserve')).not.toBeInTheDocument();
});
test('reimbursement submissions preserve the request key and entered details after a server rejection', async () => {
  global.fetch = jest.fn(async (url, options) => options?.method === 'POST' ? {
    ok: false,
    json: async () => ({
      message: 'Please attach evidence'
    })
  } : response(owner));
  render(<FinanceWorkspace token="owner" personal section="reimbursements" />);
  fireEvent.click(await screen.findByRole('button', {
    name: 'Submit Reimbursement Request'
  }));
  fireEvent.change(screen.getByLabelText('Project'), {
    target: {
      value: 'project-a'
    }
  });
  fireEvent.change(screen.getByLabelText('Expense category'), {
    target: {
      value: 'hosting'
    }
  });
  fireEvent.change(screen.getByLabelText('Amount'), {
    target: {
      value: '500'
    }
  });
  fireEvent.change(screen.getByLabelText('Payment method used'), {
    target: {
      value: 'bank'
    }
  });
  fireEvent.change(screen.getByLabelText('Reference number (required)'), {
    target: {
      value: 'OWNER-TEST'
    }
  });
  fireEvent.change(screen.getByLabelText('Description / purpose'), {
    target: {
      value: 'Project hosting'
    }
  });
  expect(screen.queryByLabelText('Receipt exception reason (if permitted)')).not.toBeInTheDocument();
  const form = screen.getByRole('heading', {
    name: 'Submit reimbursement'
  }).closest('form');
  fireEvent.submit(form);
  await screen.findByText('Please attach evidence');
  fireEvent.submit(form);
  await waitFor(() => expect(global.fetch.mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(2));
  const calls = global.fetch.mock.calls.filter(([, o]) => o?.method === 'POST');
  expect(calls[0][0]).toContain('/api/owner/expenses');
  expect(JSON.parse(calls[0][1].body).requestKey).toEqual(JSON.parse(calls[1][1].body).requestKey);
  expect(within(form).getByLabelText('Amount')).toHaveValue(500);
});

test.each(['dashboard','income','expenses','projects','project-expenses','reimbursements','earnings','reserve','accounts','bookkeeping','reports','settings'])('%s follows the title, summary, controls, and content arrangement',async section=>{
 global.fetch=jest.fn(async()=>response(finance));
 const {container}=render(<FinanceWorkspace token="finance" section={section}/>);
 const summary=await screen.findByRole('region',{name:'Page summary'}),controls=screen.getByRole('region',{name:'Search and filters'}),header=container.querySelector('.finance-workspace>header');
 expect(header.compareDocumentPosition(summary)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect(summary.compareDocumentPosition(controls)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect(header.querySelector('.finance-page-actions')).not.toBeNull();expect(header.querySelector('h1').nextElementSibling.textContent.length).toBeGreaterThan(15);
 if(section==='expenses')expect(within(header).getByRole('button',{name:'Add Expense'})).toBeInTheDocument();
 if(section==='settings')expect(within(header).getByRole('button',{name:'Save Settings'})).toHaveAttribute('form','finance-settings-form');
});
test('Projects is separate from Finance and advanced accounting stays under money flow',()=>{
 render(<WorkspaceNavigation permissions={{finance:true,workspace:true}} page="finance" section="general-ledger"/>);
 expect(screen.getByRole('link',{name:'Money Flow & Reports'})).toHaveAttribute('aria-current','page');
 for(const label of ['Projects','Disbursements'])expect(screen.getByRole('link',{name:label})).toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'Payouts'})).not.toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'Overview & Income'})).not.toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'General Ledger'})).not.toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'Company Reserve'})).not.toBeInTheDocument();
});
test('general ledger subpage loads posted data and places exports in the page header',async()=>{
 global.fetch=jest.fn(async url=>response(String(url).includes('/reports/')?{name:'general_ledger',title:'General Ledger',note:'Posted entries',records:[{reference:'JV-001',debit:'100.00',credit:'0.00',currency:'PHP'}]}:finance));
 const {container}=render(<FinanceWorkspace token="finance" section="general-ledger"/>);expect(await screen.findByText('JV-001')).toBeInTheDocument();expect(within(container.querySelector('.finance-workspace>header')).getByRole('button',{name:'Export PDF'})).toBeInTheDocument();expect(global.fetch.mock.calls.some(([url])=>url.includes('/reports/general_ledger?'))).toBe(true);
});
test('search and status controls filter records without changing the underlying data',async()=>{
 const payload={...finance,expenses:[{id:'expense-one',requester_id:2,requester_name:'Paul',description:'Server hosting',amount:'500.00',paid:'0.00',currency:'PHP',status:'submitted',deductible:'not_selected'},{id:'expense-two',requester_id:3,requester_name:'Khalid',description:'Testing tools',amount:'300.00',paid:'0.00',currency:'PHP',status:'approved',deductible:'excluded'}]};
 global.fetch=jest.fn(async()=>response(payload));render(<FinanceWorkspace token="finance" section="expenses"/>);await screen.findByText('Server hosting');fireEvent.change(screen.getByLabelText('Search records'),{target:{value:'testing'}});expect(screen.queryByText('Server hosting')).not.toBeInTheDocument();expect(screen.getByText('Testing tools')).toBeInTheDocument();fireEvent.change(screen.getByLabelText('Search records'),{target:{value:''}});fireEvent.change(screen.getByLabelText('Status'),{target:{value:'submitted'}});expect(screen.getByText('Server hosting')).toBeInTheDocument();expect(screen.queryByText('Testing tools')).not.toBeInTheDocument();expect(payload.expenses).toHaveLength(2);
});

test('the existing cash transaction form accepts actual 2026 dates and supporting documents',async()=>{
 const payload={...finance,accounts:[{id:'bank-2026',name:'Corporate Bank',kind:'bank',currency:'PHP',balance:'0.00'}],chart:[{code:'4900',name:'Service Revenue',category:'income'}]};
 global.fetch=jest.fn(async(url,options)=>response(options?.method==='POST'?{message:'Recorded'}:payload));
 render(<FinanceWorkspace token="finance" section="accounts"/>);
 fireEvent.click(await screen.findByRole('button',{name:'Receipt / Disbursement / Transfer'}));
 expect(screen.getByLabelText('Actual transaction date')).not.toHaveAttribute('min');
 expect(screen.getByLabelText(/^Supporting receipt or document/)).toHaveAttribute('type','file');
 fireEvent.change(screen.getByLabelText('Transaction type'),{target:{value:'receipt'}});fireEvent.change(screen.getByLabelText('Cash / bank account'),{target:{value:'bank-2026'}});fireEvent.change(screen.getByLabelText('Reviewed counter-account'),{target:{value:'4900'}});fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'1000'}});fireEvent.change(screen.getByLabelText('Actual transaction date'),{target:{value:'2026-02-10'}});fireEvent.change(screen.getByLabelText('Transaction / document reference'),{target:{value:'OLD-2026'}});fireEvent.change(screen.getByLabelText('Description and supporting document reference'),{target:{value:'Actual February company receipt'}});
 fireEvent.submit(screen.getByRole('heading',{name:'Record cash movement'}).closest('form'));
 await waitFor(()=>expect(global.fetch.mock.calls.some(([,o])=>o?.method==='POST')).toBe(true));const [,request]=global.fetch.mock.calls.find(([,o])=>o?.method==='POST');expect(JSON.parse(request.body)).toMatchObject({date:'2026-02-10',reference:'OLD-2026',amount:'1000'});
});
test('posting an existing source preserves its original date and requests an adjustment reason for a different accounting date',async()=>{
 global.fetch=jest.fn(async()=>response({...finance,pendingAccounting:[{id:'source-2026',source_key:'CASH:source-2026',transaction_date:'2026-01-15',currency:'PHP',amount:'1000.00',kind:'receipt'}]}));
 render(<FinanceWorkspace token="finance" section="bookkeeping"/>);fireEvent.click(await screen.findByRole('button',{name:'Review & Post'}));
 expect(screen.getByLabelText('Accounting date')).toHaveValue('2026-01-15');expect(screen.getByLabelText('Original transaction date')).toHaveValue('2026-01-15');expect(screen.getByLabelText('Original transaction date')).toHaveAttribute('readonly');
 expect(screen.queryByLabelText('Authorized adjustment reason')).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('Accounting date'),{target:{value:'2026-04-01'}});expect(screen.getByLabelText('Authorized adjustment reason')).toBeRequired();expect(screen.getByLabelText('Original transaction date')).toHaveValue('2026-01-15');
});

test('billing confirmations appear in Finance and allocate the remaining amount through the existing payment flow', async () => {
  const collection = { id: 'confirmation-test', billing_id: 15, reference: 'BILL-PAID-15', client: 'Paid billing client', currency: 'PHP', amount: '700.00', allocated: '0.00', unallocated: '700.00', payment_date: '2026-11-13' };
  global.fetch = jest.fn(async () => response({ ...finance, billingCollections: [collection], accounts: [{ id: 'bank-test', name: 'Receiving bank', currency: 'PHP' }], receivables: [{ id: 15, reference: collection.reference, client: collection.client, currency: 'PHP', total: '900.00', paid: '900.00', outstanding: '0.00', due_on: '2026-11-13' }] }));
  render(<FinanceWorkspace token="finance-admin" section="income" />);
  const table = await screen.findByRole('heading', { name: 'Confirmed Billing Payments — Account Allocation' });
  expect(table.closest('section')).toHaveTextContent('Paid billing client');
  fireEvent.click(within(table.closest('section')).getByRole('button', { name: 'Allocate account' }));
  expect(screen.getByRole('heading', { name: 'Allocate confirmed billing payment' })).toBeInTheDocument();
  expect(screen.getByLabelText('Amount')).toHaveValue(700);
  expect(screen.getByLabelText('Actual transaction date')).toHaveValue('2026-11-13');
  fireEvent.change(screen.getByLabelText('Cash / bank account'), { target: { value: 'bank-test' } });
  fireEvent.change(screen.getByLabelText('Transaction / document reference'), { target: { value: 'BANK-TRANSFER-15' } });
  fireEvent.submit(screen.getByRole('heading', { name: 'Allocate confirmed billing payment' }).closest('form'));
  await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/admin/finance/invoice-payments'), expect.objectContaining({ method: 'POST', body: expect.stringContaining('"billingId":15') })));
});
