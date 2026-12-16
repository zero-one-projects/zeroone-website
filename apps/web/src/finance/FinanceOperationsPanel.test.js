import { render,screen,fireEvent,waitFor,within } from '@testing-library/react';
import FinanceOperationsPanel from './FinanceOperationsPanel';
import { WorkspaceNavigation } from './navigation';
const original=global.fetch;
const ok=payload=>({ok:true,json:async()=>payload});
afterEach(()=>{global.fetch=original;});
const bank={id:'bank-test',name:'PHP Savings',kind:'bank',currency:'PHP',current_balance:'62801.18',replenish_target:'22519.12',expected_balance:'85320.30',ledger_balance:'0.00',reported_balance:'62801.18',balance_date:'2026-11-03',updated_at:'2026-11-13T01:00:00Z'};
test('archived personal accounts are absent from monitoring cards and tables',async()=>{
 global.fetch=jest.fn(async()=>ok({accounts:[{...bank,name:'AUB business',is_active:1},{...bank,id:'old-personal',name:'Historical personal account',is_active:0}],canEdit:false,canPost:false}));
 render(<FinanceOperationsPanel token="viewer" section="accounts"/>);
 await screen.findByText('Savings & Account Monitoring');
 expect(screen.getAllByText(/AUB business/).length).toBeGreaterThan(0);
 expect(screen.queryByText(/Historical personal account/)).not.toBeInTheDocument();
});
test('read-only savings monitoring displays current, target and expected balances without write controls',async()=>{
 global.fetch=jest.fn(async()=>ok({accounts:[bank],canEdit:false,canPost:false}));
 render(<FinanceOperationsPanel token="viewer" section="accounts"/>);
 await screen.findByText('Savings & Account Monitoring');
 expect(screen.getByText('₱62,801.18')).toBeInTheDocument();
 expect(screen.getByText('₱85,320.30')).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Edit Monitoring'})).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Add Savings Account'})).not.toBeInTheDocument();
 expect(fetch.mock.calls.every(([url])=>url.includes('/finance-operations/accounts'))).toBe(true);
});
test('operational savings edits submit only monitoring fields through the scoped endpoint',async()=>{
 global.fetch=jest.fn(async(url,options={})=>options.method==='PATCH'?ok({message:'Saved'}):ok({accounts:[bank],canEdit:true,canPost:false}));
 render(<FinanceOperationsPanel token="ceo" section="accounts" officialAccess/>);
 fireEvent.click(await screen.findByRole('button',{name:'Edit Monitoring'}));
 expect(screen.queryByText('Official accounting workflows')).not.toBeInTheDocument();
 const accountNumber=screen.getByLabelText('Account number (leave blank to keep current)');
 expect(accountNumber).toHaveValue('');
 expect(accountNumber).not.toBeRequired();
 fireEvent.change(accountNumber,{target:{value:'000-11-123789-0'}});
 fireEvent.change(screen.getByLabelText('Amount to replenish'),{target:{value:'100.00'}});
 fireEvent.submit(screen.getByRole('heading',{name:'Edit savings monitoring'}).closest('form'));
 await waitFor(()=>expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/finance-operations/accounts/bank-test'),expect.objectContaining({method:'PATCH',body:expect.stringContaining('"replenishTarget":"100.00"')})));
 expect(fetch.mock.calls.some(([, request])=>request.method==='PATCH' && JSON.parse(request.body).accountNumber==='000-11-123789-0')).toBe(true);
 expect(fetch.mock.calls.some(([url])=>url.includes('/movements')||url.includes('/journals'))).toBe(false);
 expect(fetch.mock.calls.every(([url])=>url.includes('/finance-operations/accounts'))).toBe(true);
});
test('reimbursement tracking shows distinct payer, recipient, partial payments, filters and group summaries',async()=>{
 const record={id:'tracking-test',description:'Historical software expense',amount:'1200.00',paid:'300.00',remaining:'900.00',currency:'PHP',expense_date:'2026-02-03',payer_name:'Khalid',recipient_name:'Paul',payer_id:3,recipient_id:2,category:'Software',group_kind:'company',obligation_kind:'reimbursement',payment_status:'partially_paid',status:'approved',payments:[{id:'payment-test',payment_date:'2026-02-04'}]};
 global.fetch=jest.fn(async()=>ok({records:[record],people:[{id:2,name:'Paul'},{id:3,name:'Khalid'}],canEdit:false,canPost:false,accounts:[]}));
 render(<FinanceOperationsPanel token="viewer" section="reimbursements"/>);
 const table=(await screen.findByRole('heading',{name:'Reimbursement Tracking Register'})).closest('section');
 expect(within(table).getByText('Khalid')).toBeInTheDocument();expect(within(table).getByText('Paul')).toBeInTheDocument();
 expect(within(table).getByText('900.00')).toBeInTheDocument();expect(within(table).getByText('partially paid')).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Record Payment'})).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Submit to Accounting'})).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText('From'),{target:{value:'2026-02-01'}});
 await waitFor(()=>expect(fetch).toHaveBeenCalledWith(expect.stringContaining('from=2026-02-01'),expect.anything()));
});
test('owner navigation exposes the existing two finance modules without the rest of Finance',()=>{
 render(<WorkspaceNavigation permissions={{finance:false,financeOperations:true,workspace:true}} page="finance" section="accounts"/>);
 expect(screen.getByRole('link',{name:'Cash & Bank Accounts'})).toHaveAttribute('href','/admin/finance/accounts');
 expect(screen.getByRole('link',{name:'Reimbursements'})).toHaveAttribute('href','/admin/finance/reimbursements');
 expect(screen.queryByRole('link',{name:'Finance Settings'})).not.toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'Bookkeeping'})).not.toBeInTheDocument();
});
