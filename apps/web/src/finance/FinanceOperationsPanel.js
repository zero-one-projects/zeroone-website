import { HistorySection, LocalActivity } from '../components/ActivityFeed';
import { auditEntry, transactionEntry } from './historyEntries';
import OwnerPurchases from './OwnerPurchases';
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import { RecordForm, Table, today, FinanceTableFilters } from './Forms';
import FinanceWorkspace from './FinanceWorkspace';
import './finance.css';
const F=(name,label,type='text',extra={})=>({name,label,type,...extra});
const money=(value,currency)=>new Intl.NumberFormat('en-PH',{style:'currency',currency:currency||'PHP'}).format(Number(value||0));
const date=value=>value?String(value).slice(0,10):'';
const options=rows=>rows.map(r=>({value:r.id,label:r.name}));
const statuses=['pending','approved','partially_paid','paid','rejected'];
const label=value=>String(value||'').replaceAll('_',' ');
function ReimbursementTrackingPanel({token}) {
 const section='reimbursements';
 const [data,setData]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0),[form,setForm]=useState(null),[history,setHistory]=useState(null),[historyTarget,setHistoryTarget]=useState(null),[groupBy,setGroupBy]=useState('month');
 const [filters,setFilters]=useState({from:'',to:'',person:'',group:'',obligation:'',status:'',search:''});
 const request=useCallback(async(path,body,method)=>{const response=await fetch(getApiBaseUrl()+'/api/admin/finance-operations'+path,{method:method||(body?'POST':'GET'),headers:{Authorization:`Bearer ${token}`,...(!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});if(!response.ok){const payload=await response.json().catch(()=>({}));throw new Error(payload.message||'Unable to load financial tracking.');}return response;},[token]);
 const query=new URLSearchParams(Object.entries(filters).filter(([,v])=>v)).toString();
 useEffect(()=>{let active=true;request('/'+section+'?'+query).then(r=>r.json()).then(value=>{if(active){setData(value);setError('');}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[request,section,query,revision]);
 useEffect(()=>{setForm(null);setHistory(null);setHistoryTarget(null);setData(null);},[section]);
 useEffect(() => {
   if (!historyTarget || historyTarget.section !== section) return undefined;
   let active = true;
   request('/' + section + '/' + historyTarget.id + '/history?' + query).then(response => response.json())
     .then(result => { if (active) setHistory({ ...result, title: historyTarget.title }); })
     .catch(failure => { if (active) setError(failure.message); });
   return () => { active = false; };
 }, [request, section, historyTarget, query, revision]);
 const update=(key,value)=>setFilters(f=>({...f,[key]:value}));
 const choose=(title,path,fields,initial={},method)=>setForm({title,path,fields,initial,method});
 async function action(path,body={}){try{await request(path,body);setNotice('Tracking saved.');setRevision(v=>v+1);}catch(e){setError(e.message);}}
 function showHistory(row) {
   setHistoryTarget({ section, id: row.id, title: row.name || row.description });
 }
 async function download(path,filename){try{const response=await request(path),url=URL.createObjectURL(await response.blob()),link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){setError(e.message);}}
 async function upload(file){const body=new FormData();body.append('file',file);const response=await fetch(getApiBaseUrl()+'/api/owner/receipts',{method:'POST',headers:{Authorization:`Bearer ${token}`},body});const result=await response.json();if(!response.ok)throw new Error(result.message);return result;}
 if(!data)return <section className="finance-workspace"><h1>Reimbursements</h1>{error?<p role="alert">{error}</p>:<p role="status">Loading financial tracking…</p>}</section>;
 const rows=data.records,canEdit=data.canEdit;
 const expenseFields=[F('description','Expense description','textarea'),F('amount','Amount','number'),F('currency','Currency','select',{options:[{value:'PHP',label:'PHP'},{value:'USD',label:'USD'}]}),F('expenseDate','Original expense date','date'),F('payerId','Person who paid','select',{options:options(data.people||[])}),F('recipientId','Reimbursement recipient (owner)','select',{required:false,options:options(data.people||[])}),F('recipientName','Recipient / company name','text',{when:v=>!v.recipientId}),F('category','Expense category'),F('groupKind','Expense group','select',{options:[{value:'company',label:'Company-related'},{value:'owner',label:'Owner-related'}]}),F('obligationKind','Obligation type','select',{options:[{value:'reimbursement',label:'Reimbursement obligation'},{value:'bank_replenishment',label:'Bank replenishment tracking'}]}),F('reference','Reference number (required)'),F('receiptId','Supporting receipt (optional)','receipt',{required:false,upload}),F('status','Tracking status','select',{options:['pending','approved','rejected'].map(value=>({value,label:label(value)}))})];
 const editExpense=row=>choose('Edit reimbursement tracking',`/reimbursements/${row.id}`,row.owner_purchase_id ? expenseFields.filter(f=>f.name==='status') : expenseFields,{...row,expenseDate:date(row.expense_date),payerId:row.payer_id,recipientId:row.recipient_id||'',recipientName:row.recipient_name,groupKind:row.group_kind,obligationKind:row.obligation_kind,receiptId:row.receipt_id||''},'PATCH');
 const grouped=new Map();for(const row of rows){const name=groupBy==='owner'?row.payer_name:groupBy==='group'?label(row.group_kind):date(row.expense_date).slice(0,7),key=name+'|'+row.currency;const total=grouped.get(key)||{id:key,name,currency:row.currency,amount:0,paid:0,remaining:0};for(const field of ['amount','paid','remaining'])total[field]+=Math.round(Number(row[field]||0)*100);grouped.set(key,total);}
 return <FinanceTableFilters.Provider value={{search:'',status:''}}><section className="finance-workspace"><header><div><p className="finance-eyebrow">Finance & Bookkeeping</p><h1>Reimbursements</h1><p>Track obligations, original payers, recipients, and partial payments. Tracking approval is separate from official accounting approval.</p></div><div className="finance-actions"><button className="finance-secondary" onClick={()=>download(`/export/${section}?${query}&format=xlsx`,section+'.xlsx')}>Export Excel</button><button className="finance-secondary" onClick={()=>download(`/export/${section}?${query}&format=pdf`,section+'.pdf')}>Export PDF</button></div></header>
 {notice&&<p role="status" className="finance-card">{notice}</p>}{error&&<p role="alert" className="finance-error">{error}</p>}
 {!canEdit&&<p className="finance-attention">View-only access. Changes, status updates, and posting are unavailable.</p>}
 <div className="finance-filters"><label>Search<input type="search" value={filters.search} onChange={e=>update('search',e.target.value)}/></label><label>From<input type="date" value={filters.from} onChange={e=>update('from',e.target.value)}/></label><label>Through<input type="date" value={filters.to} onChange={e=>update('to',e.target.value)}/></label><label>Owner<select value={filters.person} onChange={e=>update('person',e.target.value)}><option value="">All owners</option>{(data.people||[]).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Expense group<select value={filters.group} onChange={e=>update('group',e.target.value)}><option value="">All expenses</option><option value="company">Company-related</option><option value="owner">Owner-related</option></select></label><label>Obligation type<select value={filters.obligation} onChange={e=>update('obligation',e.target.value)}><option value="">All obligation types</option><option value="reimbursement">Reimbursement obligation</option><option value="bank_replenishment">Bank replenishment tracking</option></select></label><label>Payment status<select value={filters.status} onChange={e=>update('status',e.target.value)}><option value="">All statuses</option>{statuses.map(status=><option key={status} value={status}>{label(status)}</option>)}</select></label><label>Group summaries by<select value={groupBy} onChange={e=>setGroupBy(e.target.value)}><option value="month">Month</option><option value="owner">Owner</option><option value="group">Company / owner</option></select></label></div>
 {form&&<RecordForm key={form.title+form.path} title={form.title} fields={form.fields} initial={form.initial} onSubmit={async values=>{await request(form.path,values,form.method);setForm(null);setNotice('Saved successfully.');setRevision(v=>v+1);}}><button type="button" className="finance-secondary" onClick={()=>setForm(null)}>Cancel</button></RecordForm>}
 <div className="finance-stats">{['PHP','USD'].map(currency=>{const selected=rows.filter(r=>r.currency===currency&&r.payment_status!=='rejected');return <article key={currency}><span>{currency} unpaid obligations</span><strong>{money(selected.reduce((sum,r)=>sum+Number(r.remaining),0),currency)}</strong><p>Paid: {money(selected.reduce((sum,r)=>sum+Number(r.paid),0),currency)}</p></article>;})}</div>
 <Table title="Reimbursement Summaries" rows={[...grouped.values()].map(r=>({...r,amount:(r.amount/100).toFixed(2),paid:(r.paid/100).toFixed(2),remaining:(r.remaining/100).toFixed(2)}))} columns={[{key:'name',label:'Group'},{key:'currency',label:'Currency'},{key:'amount',label:'Amount'},{key:'paid',label:'Paid'},{key:'remaining',label:'Remaining'}]}/>
 <Table title="Reimbursement Tracking Register" rows={rows} columns={[{key:'description',label:'Expense'},{key:'expense_date',label:'Original date',render:r=>date(r.expense_date)},{key:'payer_name',label:'Paid by'},{key:'recipient_name',label:'Recipient'},{key:'category',label:'Category'},{key:'obligation_kind',label:'Type',render:r=>label(r.obligation_kind)},{key:'currency',label:'Currency'},{key:'amount',label:'Amount'},{key:'paid',label:'Paid'},{key:'remaining',label:'Remaining'},{key:'payment_status',label:'Status',render:r=>label(r.payment_status)},{key:'accounting_status',label:'Accounting',render:r=>label(r.accounting_status||r.status)},{key:'payments',label:'Payment dates',render:r=>(r.payments||[]).map(p=>date(p.payment_date)).join(', ')}]} actions={row=><>{canEdit&&!row.official&&!row.expense_id&&!(row.payments||[]).length&&<button onClick={()=>editExpense(row)}>Edit</button>}{canEdit&&!row.official&&row.status==='approved'&&Number(row.remaining)>0&&<button onClick={()=>choose('Record reimbursement payment',`/reimbursements/${row.id}/payments`,[F('amount','Payment amount','number'),F('date','Payment date','date'),F('reference','Payment reference')],{date:today()})}>Record Payment</button>}{canEdit&&!row.official&&!row.expense_id&&<button onClick={()=>choose('Attach supporting receipt',`/reimbursements/${row.id}/receipt`,[F('receiptId','Supporting receipt','receipt',{upload})],{})}>Attach Receipt</button>}{row.receipt_id&&<button onClick={()=>download(`/receipts/${row.receipt_id}`,'receipt')}>Receipt</button>}{!row.official&&<button onClick={()=>{setHistoryTarget(null);setHistory({title:row.description,transactions:row.payments||[],changes:[]});}}>Payments</button>}{!row.official&&<button onClick={()=>showHistory(row)}>Change History</button>}{data.canPost&&!row.official&&!row.expense_id&&row.obligation_kind==='reimbursement'&&<button onClick={()=>action(`/reimbursements/${row.id}/accounting`)}>Submit to Accounting</button>}{data.canPost&&row.expense_id&&<a href="/admin/finance/expenses">Review Accounting Expense</a>}{data.canPost&&row.expense_id&&(row.payments||[]).filter(p=>p.tracking_id&&!p.finance_payment_id).map(p=><button key={p.id} onClick={()=>choose('Post tracked reimbursement payment',`/reimbursements/${row.id}/payments/${p.id}/post`,[F('accountId','Cash / bank account','select',{options:options(data.accounts||[])}),F('postingDate','Accounting date','date'),F('adjustmentReason','Adjustment reason (if accounting date differs)','textarea',{required:false})],{postingDate:date(p.payment_date)})}>Post Payment {p.reference}</button>)}</>}/>
 {history && <HistorySection title={history.title + ' history'} defaultOpen>
   <LocalActivity key={history.title} activityLabel="Tracking history" entries={[
     ...(history.transactions || []).map(row => transactionEntry(row, 'Reimbursement payment')),
     ...(history.changes || []).map(auditEntry)
   ]} renderContent={entry => entry.reason && <p className="mt-3 text-sm text-slate-600">{entry.reason}</p>} />
 </HistorySection>}
 </section></FinanceTableFilters.Provider>;
}


export default function FinanceOperationsPanel({ token, section, officialAccess = false }) {
 if (section === 'expenses') return officialAccess ? <FinanceWorkspace token={token} section="expenses" /> : <OwnerPurchases token={token} />;
 return <ReimbursementTrackingPanel token={token} />;
}
