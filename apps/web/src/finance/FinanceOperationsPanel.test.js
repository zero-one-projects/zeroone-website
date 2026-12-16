import { render,screen,fireEvent,waitFor,within } from '@testing-library/react';
import FinanceOperationsPanel from './FinanceOperationsPanel';
import { WorkspaceNavigation } from './navigation';
const original=global.fetch;
const ok=payload=>({ok:true,json:async()=>payload});
afterEach(()=>{global.fetch=original;});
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
 expect(screen.queryByRole('link',{name:'Cash & Bank Accounts'})).not.toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Expenses & Payables'})).toHaveAttribute('href','/admin/finance/expenses');
 expect(screen.getByRole('link',{name:'Reimbursements'})).toHaveAttribute('href','/admin/finance/reimbursements');
 expect(screen.queryByRole('link',{name:'Finance Settings'})).not.toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'Bookkeeping'})).not.toBeInTheDocument();
});
