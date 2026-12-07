import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import MasterDataPanel from './MasterDataPanel';
const original=global.fetch;
const users=[{id:1,name:'Alriza',email:'admin@zeroone.test',isActive:true,ownerKey:'alriza',access:'Treasurer / Finance Admin',corporateTitle:'Treasurer',projectRole:'Admin'},{id:2,name:'Paul',email:'ceo@zeroone.test',isActive:false,ownerKey:'paul',access:'CEO / Sales & My Workspace'},{id:3,name:'Khalid',email:'khalid@zeroone.test',isActive:false,ownerKey:'khalid',access:'My Workspace'}];
const systems=[{id:'pos',name:'Cloud-Based POS',description:'Existing system',showInBilling:true}];
const ok=payload=>({ok:true,json:async()=>payload});
afterEach(()=>{global.fetch=original;jest.restoreAllMocks();});
function setup(handler,section="users"){global.fetch=jest.fn(async(url,options={})=>handler?.(url,options)||ok(url.endsWith('/users')?{users}:{systems}));return render(<MasterDataPanel token="test-admin" currentUserId={1} section={section}/>);}
test('shows existing owner users and creates an inactive user without collecting passwords',async()=>{
 setup((url,options)=>options.method==='POST'?ok({user:{id:4,name:'New User',email:'new@zeroone.test',isActive:false,access:'Sales Admin'},message:'User added.'}):null);
 await screen.findByText('Paul');expect(screen.getByText('Khalid')).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Add User'}));
 expect(screen.getByRole('option',{name:/CEO/})).toBeDisabled();
 fireEvent.change(screen.getByLabelText('Full name'),{target:{value:'New User'}});fireEvent.change(screen.getByLabelText('Login email'),{target:{value:'new@zeroone.test'}});
 expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Save'}));await screen.findByText('User added.');
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/master-data/users'),expect.objectContaining({method:'POST',body:JSON.stringify({name:'New User',email:'new@zeroone.test',access:'admin'})}));
 expect(screen.getByText('New User')).toBeInTheDocument();
});
test('payout shares can add a shareholder and rebalance the ZeroOne reserve', async () => {
 const employee = { id: 4, name: 'Employee One', email: 'one@example.test', position: 'Product Lead' };
 const recipients = [{ key: 'alriza', percentage: 10 }, { key: 'paul', percentage: 30 },
  { key: 'khalid', percentage: 30 }, { key: 'reserve', percentage: 30 }];
 setup((url, options) => {
  if (url.endsWith('/users')) return ok({ users: [...users, employee], payoutSettings: { revision: 0, recipients } });
  if (options.method === 'PUT') return ok({ message: 'Payout shares updated.', payoutSettings: {
   revision: 1, recipients: recipients.map(row => row.key === 'reserve' ? { ...row, percentage: 25 } : row)
    .concat({ key: 'user_4', percentage: 5 })
  } });
  return null;
 });
 const directory = within(await screen.findByRole('region', { name: 'User directory' }));
 await directory.findByText('Product Lead');
 const table = within(directory.getByRole('table'));
 expect(screen.getAllByRole('table')).toHaveLength(1);
 expect(table.getByRole('columnheader', { name: 'User type' })).toBeInTheDocument();
 expect(table.getByRole('columnheader', { name: 'Payout share' })).toBeInTheDocument();
 fireEvent.click(directory.getByRole('button', { name: 'Edit Payout Shares' }));
 const reserve = within(table.getByRole('row', { name: /ZeroOne reserve/ }));
 expect(reserve.queryByRole('combobox')).not.toBeInTheDocument();
 const employeeRow = within(table.getByRole('row', { name: /Employee One/ }));
 fireEvent.change(employeeRow.getByLabelText('User type for Employee One'), { target: { value: 'shareholder' } });
 fireEvent.change(employeeRow.getByLabelText('Payout percentage for Employee One'), { target: { value: '5' } });
 expect(directory.getByRole('button', { name: 'Save Payout Shares' })).toBeDisabled();
 fireEvent.change(screen.getByRole('searchbox', { name: 'Search users' }), { target: { value: 'Paul' } });
 expect(table.queryByRole('row', { name: /Employee One/ })).not.toBeInTheDocument();
 fireEvent.change(reserve.getByLabelText('Payout percentage for ZeroOne reserve'), { target: { value: '25' } });
 fireEvent.click(directory.getByRole('button', { name: 'Save Payout Shares' }));
 await screen.findByText('Payout shares updated.');
 const request = fetch.mock.calls.find(([, options]) => options.method === 'PUT');
 expect(JSON.parse(request[1].body)).toEqual({ revision: 0, shares: { alriza: 10, paul: 30, khalid: 30, reserve: '25', user_4: '5' } });
});
test('subscription systems show only the name and billing switch', async () => {
 setup(null, 'systems');
 const directory = within(await screen.findByRole('region', { name: 'Subscription system directory' }));
 await directory.findByText('Cloud-Based POS');
 expect(directory.getAllByRole('columnheader').map(header => header.textContent)).toEqual(['Subscription System', 'Appear in Billing']);
 expect(directory.getByRole('switch', { name: 'Appear in Billing for Cloud-Based POS' })).toBeChecked();
 expect(directory.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button', { name: 'Add Subscription System' }));
 expect(screen.getByLabelText('System name')).toBeInTheDocument();
 expect(screen.queryByLabelText(/description/i)).not.toBeInTheDocument();
});
test('private setup links require an explicit action and do not appear in the user table',async()=>{
 setup((url,options)=>url.endsWith('/setup-link')?ok({setupLink:'http://localhost/owner-setup#private-test-token',expiresInHours:24}):null);
 await screen.findByText('Paul');expect(screen.queryByLabelText('Password setup link')).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Create setup link for Alriza'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Create setup link for Paul'}));
 expect(await screen.findByLabelText('Password setup link')).toHaveValue('http://localhost/owner-setup#private-test-token');
 fireEvent.click(screen.getByRole('button',{name:'Hide Link'}));expect(screen.queryByLabelText('Password setup link')).not.toBeInTheDocument();
});
test('access errors do not display company users',async()=>{
 global.fetch=jest.fn(async()=>({ok:false,json:async()=>({message:'Master Data is restricted to Alriza.'})}));render(<MasterDataPanel token="other-user"/>);
 expect(await screen.findByRole('alert')).toHaveTextContent('restricted to Alriza');await waitFor(()=>expect(screen.queryByText('Loading Master Data…')).not.toBeInTheDocument());expect(screen.queryByText('Paul')).not.toBeInTheDocument();
});


test('custom subscription solutions use their own catalog and can be hidden from Billing', async () => {
 global.fetch = jest.fn(async (url, options = {}) => {
  if (options.method === 'POST') return ok({ system: { id: 'custom-test', ...JSON.parse(options.body) }, message: 'Custom system saved.' });
  return ok(url.endsWith('/users') ? { users } : { systems });
 });
 render(<MasterDataPanel token="test-admin" currentUserId={1} section="custom-systems" />);
 await waitFor(() => expect(screen.queryByText('Loading Master Data…')).not.toBeInTheDocument());
 expect(screen.getByRole('heading', { name: 'Custom Subscription Systems' })).toBeInTheDocument();
 expect(screen.queryByText('Cloud-Based POS')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button', { name: 'Add Custom Subscription System' }));
 fireEvent.change(screen.getByLabelText('System name'), { target: { value: 'Client Portal' } });
 fireEvent.click(screen.getByLabelText('Appear in Billing'));
 fireEvent.click(screen.getByRole('button', { name: 'Save' }));
 await screen.findByText('Custom system saved.');
 expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/master-data/systems'), expect.objectContaining({ method: 'POST', body: expect.stringContaining('"category":"custom"') }));
 expect(screen.getByText('Client Portal')).toBeInTheDocument();
 expect(screen.getByRole('switch', { name: 'Appear in Billing for Client Portal' })).not.toBeChecked();
});


test('user access descriptions match operational roles and distinguish accounting authority', async () => {
 setup();
 await screen.findByText('Paul');
 const paul = screen.getByText('Paul').closest('tr');
 const khalid = screen.getByText('Khalid').closest('tr');
 const alriza = screen.getByText('Alriza').closest('tr');
 expect(within(paul).getByText('CEO / Operational Finance')).toBeInTheDocument();
 expect(paul).toHaveTextContent('management of cash/bank monitoring, reimbursements, and owner-funded purchases');
 expect(paul).toHaveTextContent('Official accounting approval and posting are restricted');
 expect(within(khalid).getByText('Corporate Secretary / View-only Finance')).toBeInTheDocument();
 expect(within(khalid).getByText('Inactive')).toBeInTheDocument();
 expect(alriza).toHaveTextContent('official accounting approval and posting');
 expect(screen.getByText('Active Users').parentElement).toHaveTextContent('1');
 expect(screen.getByText('Inactive Users').parentElement).toHaveTextContent('2');
 expect(fetch.mock.calls.every(([,options={}]) => !options.method)).toBe(true);
});

test('sidebar-selected catalogs show matching summaries without duplicate navigation', async () => {
 global.fetch=jest.fn(async url=>ok(url.endsWith('/users')?{users}:{systems:[...systems,{id:'custom',name:'Custom Portal',category:'custom',showInBilling:false}]}));
 render(<MasterDataPanel token="test-admin" currentUserId={1} section="custom-systems"/>);
 await screen.findByText('Custom Portal');
 expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
 expect(screen.getByText('Visible in Billing').parentElement).toHaveTextContent('0');
 expect(screen.getByText('Hidden from Billing').parentElement).toHaveTextContent('1');
 expect(screen.getByRole('region', {name:'Subscription system directory'})).toHaveTextContent('Custom Portal');
 expect(screen.queryByText('Cloud-Based POS')).not.toBeInTheDocument();
});

test.each([['systems', 'subscription'], ['custom-systems', 'custom']])('billing switch saves immediately in %s and updates the summary', async (section, category) => {
 const system = { ...systems[0], category, showInBilling: false };
 let finishSave;
 setup((url, options) => {
  if (options.method === 'PATCH') return new Promise(resolve => { finishSave = () => resolve(ok({ system: { ...system, showInBilling: true }, message: 'Billing visibility updated.' })); });
  if (url.endsWith('/systems')) return ok({ systems: [system] });
  return null;
 }, section);
 const toggle = await screen.findByRole('switch', { name: 'Appear in Billing for Cloud-Based POS' });
 expect(toggle).not.toBeChecked();
 fireEvent.click(toggle);
 expect(toggle).toBeDisabled();
 expect(toggle).not.toBeChecked();
 await waitFor(() => expect(finishSave).toBeDefined());
 finishSave();
 await screen.findByText('Billing visibility updated.');
 expect(toggle).toBeChecked();
 expect(toggle).not.toBeDisabled();
 expect(screen.getByText('Visible in Billing').parentElement).toHaveTextContent('1');
 expect(screen.getByText('Hidden from Billing').parentElement).toHaveTextContent('0');
 const request = fetch.mock.calls.find(([, options]) => options.method === 'PATCH');
 expect(request[0]).toContain('/master-data/systems/pos');
 expect(JSON.parse(request[1].body)).toEqual({ ...system, showInBilling: true });
});

test('failed billing switch save preserves the saved state and allows retry', async () => {
 setup((url, options) => options.method === 'PATCH' ? { ok: false, json: async () => ({ message: 'Unable to save billing visibility.' }) } : null, 'systems');
 const toggle = await screen.findByRole('switch', { name: 'Appear in Billing for Cloud-Based POS' });
 fireEvent.click(toggle);
 expect(await screen.findByRole('alert')).toHaveTextContent('Unable to save billing visibility.');
 expect(toggle).toBeChecked();
 expect(toggle).not.toBeDisabled();
 expect(screen.getByText('Visible in Billing').parentElement).toHaveTextContent('1');
});

test('custom systems show and search linked clients without billing schedule controls', async () => {
 const system = { id: 'assist', name: 'Assist Vertical', category: 'custom', description: '', showInBilling: true,
  clients: ['Example Client'] };
 setup(url => url.endsWith('/systems') ? ok({ systems: [system] }) : null, 'custom-systems');
 const row = within((await screen.findByText('Example Client')).closest('tr'));
 fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'example' } });
 expect(row.getByText('Assist Vertical')).toBeInTheDocument();
 expect(row.getByRole('switch', { name: 'Appear in Billing for Assist Vertical' })).toBeChecked();
 expect(row.queryByRole('switch', { name: /automatic billing/i })).not.toBeInTheDocument();
});
