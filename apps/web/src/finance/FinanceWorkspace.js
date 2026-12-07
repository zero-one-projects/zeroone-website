import { HistorySection, LocalActivity } from '../components/ActivityFeed';
import { auditEntry } from './historyEntries';
import HistoricalCompanyAllocations from './HistoricalCompanyAllocations';
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import { financePages, ownerPages, bookkeepingPages, bookkeepingReports } from './navigation';
import {financeDescriptions,pageSummary,reportColumns} from './presentation';
import {filterFinanceRecords} from '../utils/financeRecordFilters.mjs';
import { RecordForm, Table, Status, today, FinanceTableFilters } from './Forms';
import './finance.css';
import DashboardCharts from './DashboardCharts';
const F = (name, label, type = 'text', extra = {}) => ({
  name,
  label,
  type,
  ...extra
});
const options = (rows, label = 'title', key = 'id') => rows.map(r => ({
  value: r[key],
  label: r[label]
}));
const choices = values => values.map(value => ({
  value,
  label: value.replaceAll('_', ' ')
}));
const money = (value, currency = 'PHP') => new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency
}).format(Number(value || 0));
const amountColumn = {
  key: 'amount',
  label: 'Amount',
  render: r => money(r.amount, r.currency)
};
const currencyField = F('currency', 'Currency', 'select', {
  options: choices(['PHP', 'USD'])
});
const reasonField = F('reason', 'Reason / supporting basis', 'textarea');
const referenceField = F('reference', 'Transaction / document reference');
const dateField = F('date', 'Actual transaction date', 'date');
const dateOnly=value=>String(value||'').slice(0,10);
const enteredAt=value=>value?new Date(value).toLocaleString('en-PH',{timeZone:'Asia/Manila'}):'—';
const amountField = F('amount', 'Amount', 'number');
const mappingKeys = [['project_expense', 'Approved project expenses — debit account'], ['operating_expense', 'Approved operating expenses — debit account'], ['client_receipt', 'Client receipts — counter account'], ['revenue_debit', 'Revenue recognition — debit account'], ['development_revenue', 'Development revenue'], ['subscription_revenue', 'Subscription revenue'], ['maintenance_revenue', 'Maintenance revenue'], ['owner_allocation_debit', 'Owner allocations — reviewed debit classification'], ['owner_payout', 'Owner payout — payable account'], ['reimbursement_payout', 'Reimbursement payment — payable account'], ['supplier_payout', 'Supplier payment — payable account']];
export default function FinanceWorkspace({
  token,
  personal = false,
  section = 'dashboard'
}) {
  const [search,setSearch]=useState(''),[recordStatus,setRecordStatus]=useState('');
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [revision, setRevision] = useState(0),
    [filters, setFilters] = useState({
      from: '',
      to: '',
      project: '',
      model: '',
      currency: 'PHP'
    }),
    [form, setForm] = useState(null),
    [report, setReport] = useState(null),
    [setupLink, setSetupLink] = useState(''),
    [projectDetails, setProjectDetails] = useState(null),
    [audits, setAudits] = useState(null);
  const endpoint = personal ? '/api/owner' : '/api/admin/finance';
  useEffect(() => {
    if (personal) return undefined;
    const refresh = () => setRevision(value => value + 1);
    const onStorage = event => { if (event.key === 'zerooneBillingPaymentUpdated') refresh(); };
    window.addEventListener('billing-payment-updated', refresh);
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', refresh);
    return () => { window.removeEventListener('billing-payment-updated', refresh); window.removeEventListener('storage', onStorage); window.removeEventListener('focus', refresh); };
  }, [personal]);

  const request = useCallback(async (path, body, method) => {
    const response = await fetch(getApiBaseUrl() + path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: {
        Authorization: `Bearer ${token}`,
        ...(!(body instanceof FormData) ? {
          'Content-Type': 'application/json'
        } : {})
      },
      ...(body ? {
        body: body instanceof FormData ? body : JSON.stringify(body)
      } : {})
    });
    if (!response.ok) {
      let message;
      try {
        message = (await response.json()).message;
      } catch {
        message = 'Unable to load records.';
      }
      throw new Error(message);
    }
    return response;
  }, [token]);
  async function action(path, body, method) {
    const response = await request(path, body, method),
      result = await response.json();
    setNotice(result.message || 'Recorded successfully.');
    setForm(null);
    setRevision(v => v + 1);
    window.dispatchEvent(new Event('workspace-notifications-changed'));
    return result;
  }
  const query = new URLSearchParams(Object.fromEntries(Object.entries(filters).filter(([, v]) => v))).toString();
  useEffect(() => {
    let active = true;
    setError('');
    request(endpoint + (personal ? '' : '?' + query)).then(r => r.json()).then(payload => {
      if (active) setData(payload);
    }).catch(e => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
    };
  }, [endpoint, request, personal, revision, query]);
  useEffect(() => {
    setForm(null);
    setNotice('');
    setReport(null);
    setSetupLink('');
    setProjectDetails(null);
    setSearch('');setRecordStatus('');
  }, [section]);
  useEffect(() => {
    setReport(null);
  }, [query, revision]);
  useEffect(()=>{
    const name=!personal&&bookkeepingReports[section];if(!name)return;
    let active=true;
    request(`/api/admin/finance/reports/${name}?${query}`).then(r=>r.json()).then(result=>{if(active)setReport(result);}).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[section,personal,query,revision,request]);
  const title = (personal ? ownerPages : [...financePages,...bookkeepingPages]).find(([key]) => key === section)?.[1] || 'Workspace';
  const submit = (path, body) => action(endpoint + path, body);
  const runAction = async (path, body) => {
    try {
      await submit(path, body);
    } catch (e) {
      setError(e.message);
    }
  };
  const chooseForm = (title, path, fields, initial = {}) => setForm({
    title,
    path,
    fields,
    initial
  });
  async function upload(file) {
    const body = new FormData();
    body.append('file', file);
    return (await request('/api/owner/receipts', body)).json();
  }
  async function receipt(id) {
    try {
      const response = await request(`/api/owner/receipts/${id}`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = response.headers?.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1]||`supporting-document.${({'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg'})[response.headers?.get('Content-Type')?.split(';')[0]]||'bin'}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      setError(e.message);
    }
  }
  async function loadReport(name) {
    setSearch('');setRecordStatus('');
    try {
      const response = await request(`/api/admin/finance/reports/${name}?${query}`);
      setReport(await response.json());
    } catch (e) {
      setError(e.message);
    }
  }
  async function exportReport(format) {
    try {
      const response = await request(`/api/admin/finance/reports/${report.name}?${query}&search=${encodeURIComponent(search)}&status=${encodeURIComponent(recordStatus)}&format=${format}`),
        url = URL.createObjectURL(await response.blob()),
        link = document.createElement('a');
      link.href = url;
      link.download = `${report.name}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      setError(e.message);
    }
  }
  if (!data) return <section className="finance-workspace"><h1>{title}</h1>{error ? <p role="alert">{error}</p> : <p role="status">Loading workspace…</p>}</section>;
  const activeAccounts = (data.accounts || []).filter(account => account.is_active !== false && account.is_active !== 0);
  const projects = data.projects || [],
    projectField = F('projectId', 'Project', 'select', {
      options: options(projects)
    }),
    accountField = F('accountId', 'Cash / bank account', 'select', {
      options: options(activeAccounts, 'name')
    }),
    chartOptions = (data.chart || []).map(c => ({
      value: c.code,
      label: `${c.code} — ${c.name}`
    }));
  const expenseFields = [projectField, F('category', 'Expense category', 'select', {
    options: choices(['hosting', 'software_subscription', 'domain', 'equipment', 'office', 'travel', 'other'])
  }), F('expenseDate', 'Expense date', 'date'), amountField, currencyField, F('paymentMethod', 'Payment method used'), F('reference', 'Reference number (required)'), F('description', 'Description / purpose', 'textarea'), F('receiptId', 'Receipt attachment (optional)', 'receipt', { upload, required: false }), F('draft', 'Save as draft before submission', 'checkbox')];
  const documentField=F('receiptId','Supporting receipt or document','receipt',{upload,required:false});
  const adjustmentFields=[F('postingDate','Accounting date (only for an authorized adjustment)','date',{required:false}),F('adjustmentReason','Authorized adjustment reason','textarea',{when:v=>v.postingDate&&v.postingDate!==v.date})];
  const sourceDocuments=source=>(data.documents||[]).filter(d=>d.source_key===source).map(d=><button key={d.file_id} title={d.name} onClick={()=>receipt(d.file_id)}>Document</button>);
  const paymentFields = [accountField, dateField, amountField, referenceField,documentField,...adjustmentFields];
  const ownMetrics = () => {
    const cur = filters.currency || 'PHP',
      p = projects.filter(p => p.currency === cur),
      e = (data.expenses || []).filter(e => e.currency === cur);
    return [['Assigned Projects', p.length, false], ['Projected Earnings', p.reduce((s, p) => s + Number(p.projectedAllocation), 0)], ['Approved Earnings', p.reduce((s, p) => s + Number(p.approvedAllocation), 0)], ['Amount Already Paid', p.reduce((s, p) => s + Number(p.alreadyPaid), 0)], ['Remaining Payable', p.reduce((s, p) => s + Number(p.remaining), 0)], ['Paid Reimbursements', e.filter(e => e.reimbursement_id).reduce((s, e) => s + Number(e.paid), 0)], ['Pending Reimbursements', e.filter(e => e.reimbursement_id && !['paid', 'rejected', 'cancelled'].includes(e.reimbursement_status)).reduce((s, e) => s + Math.max(0, Number(e.amount) - Number(e.paid)), 0)]];
  };
  const stats = personal ? ownMetrics() : Object.entries(data.metrics?.[filters.currency || 'PHP'] || {}).filter(([k]) => k !== 'unmappedCollections').map(([key, value]) => [{
    recognizedRevenue: 'Recognized Revenue',
    expenses: 'Posted Expenses',
    netIncome: 'Net Income',
    verifiedCollections: 'Payments Collected',
    processingFees: 'Recorded Processing Fees',
    netCollections: 'Net Payments Received',
    cash: 'Recorded Cash',
    bank: 'Recorded Bank Balances',
    cashReserved: 'Reserved Team Allocations',
    cashAvailable: 'Available Cash After Allocations',
    receivables: 'Outstanding Receivables',
    pendingReimbursements: 'Pending Reimbursements',
    companyPayables: 'Outstanding Company Payables',
    unpaidOwnerAllocations: 'Approved Unpaid Owner Allocations',
    reserveAllocations: 'Company Reserve Allocations'
  }[key], value]);
  const reimbursementReadOnly = personal && data.profile?.ownerKey === 'khalid';
  const expenseActions = e => <>{!reimbursementReadOnly && e.status === 'draft' && (!personal || e.requester_id === data.profile.id) && <button onClick={() => runAction(`/expenses/${e.id}/submit`, {})}>Submit draft</button>}{e.receipt_id && <button onClick={() => receipt(e.receipt_id)}>Receipt</button>}{!personal && ['submitted', 'under_review'].includes(e.status) && <><button onClick={() => chooseForm('Review expense', `/expenses/${e.id}/review`, [F('status', 'Decision', 'select', {
        options: choices(['under_review', 'approved', 'rejected', 'cancelled'])
      }), reasonField,...adjustmentFields, ...(e.requester_id === data.owners.find(o => o.owner_key === 'alriza')?.id ? [F('selfApproval', 'I acknowledge this is my own expense', 'checkbox')] : [])],{date:dateOnly(e.expense_date)})}>Review</button></>}{!personal && e.status === 'approved' && e.project_id && <button onClick={() => chooseForm('Select deductible expense', `/expenses/${e.id}/deductible`, [F('status', 'Deductible status', 'select', {
      options: choices(['included', 'excluded', 'not_selected'])
    }), reasonField])}>Deductible</button>}{!personal && e.status === 'approved' && Number(e.paid) < Number(e.amount) && <button onClick={() => chooseForm('Record expense payment', '/payments', paymentFields, {
      kind: e.reimbursement_id ? 'reimbursement' : 'supplier',
      expenseId: e.id
    })}>Record payment</button>}</>;
  const expenseTable = <Table title={personal ? 'My Reimbursement Requests' : 'Expense & Reimbursement Register'} rows={(data.expenses || []).filter(e => personal ? e.reimbursement_id : section === 'reimbursements' ? e.reimbursement_id : section === 'project-expenses' ? e.project_id : true)} columns={[{
    key: 'id',
    label: 'Reference',
    render: e => e.id.slice(0, 8)
  }, {
    key: 'project_title',
    label: 'Project'
  }, ...(!personal ? [{
    key: 'requester_name',
    label: 'Requester'
  }] : []), {
    key: 'description',
    label: 'Description'
  },{key:'expense_date',label:'Actual transaction date',render:e=>dateOnly(e.expense_date)},{key:'created_at',label:'Entered (Manila)',render:e=>enteredAt(e.created_at)}, amountColumn, {
    key: 'paid',
    label: 'Paid',
    render: e => money(e.paid, e.currency)
  }, {
    key: 'status',
    label: 'Status',
    render: e => <Status value={e.reimbursement_status || e.status} />
  }, {
    key: 'deductible',
    label: 'Deductible'
  }, {
    key: 'reason',
    label: 'Review reason'
  }]} actions={expenseActions} />;
  const projectsTable = <Table title={personal ? 'My Assigned Projects' : 'Project Financial Records'} rows={projects} columns={[{
    key: 'title',
    label: 'Project'
  }, {
    key: 'clientName',
    label: 'Client'
  }, {
    key: 'model',
    label: 'Model'
  }, {
    key: 'contractValue',
    label: 'Contract value',
    render: p => money(p.contractValue, p.currency)
  }, {
    key: 'approvedExpenses',
    label: 'Approved expenses',
    render: p => money(p.approvedExpenses, p.currency)
  }, {
    key: 'deductibleExpenses',
    label: 'Deductible expenses',
    render: p => money(p.deductibleExpenses, p.currency)
  }, {
    key: 'netDistributable',
    label: 'Net distributable',
    render: p => p.netDistributable === null ? 'Needs review' : money(p.netDistributable, p.currency)
  }, ...(personal ? [{
    key: 'sharingPercentage',
    label: 'My share',
    render: p => `${p.sharingPercentage}%`
  }, {
    key: 'approvedAllocation',
    label: 'My approved earnings',
    render: p => money(p.approvedAllocation, p.currency)
  }] : []), {
    key: 'status',
    label: 'Status',
    render: p => <Status value={p.status} />
  }]} actions={p => <><button onClick={() => setProjectDetails(p)}>Details</button>{!personal && <><button onClick={() => chooseForm('Update project', `/projects/${p.id}/update`, [F('status', 'Financial status', 'select', {
        options: choices(['projected', 'under_review', 'approved', 'partially_distributed', 'fully_distributed', 'closed'])
      }), F('startsOn', 'Start date', 'date', {
        required: false
      }), F('completedOn', 'Completion date', 'date', {
        required: false
      }), F('goLiveOn', 'Go-Live date', 'date', {
        required: false
      }), F('ownerIds', 'Assigned owners', 'multiple', {
        options: options(data.owners, 'name')
      }), F('shares', 'Project sharing percentages', 'shares'), reasonField], {
        status: p.status,
        ownerIds: p.ownerIds,
        shares: p.shares
      })}>Manage</button>{['project', 'hybrid'].includes(p.model) && <button onClick={() => chooseForm('Calculate distribution', `/projects/${p.id}/calculate`, [F('basisKind', 'Calculation basis', 'select', {
        options: choices(['contract_projection', 'collected', 'recognized'])
      }), F('amount', 'Basis amount (blank uses source balance)', 'number', {
        required: false
      }), reasonField], {
        basisKind: 'collected'
      })}>Calculate</button>}</>}</>} />;
  const ownerAllocationRows = personal ? [] : projects.flatMap(p => data.owners.map(o => {
    const approved = Number(p.allocations?.[o.owner_key] || 0),
      paid = Number(p.paid.find(pay => pay.beneficiary_id === o.id)?.amount || 0);
    return {
      id: p.id + ':' + o.id,
      project: p.title,
      owner: o.name,
      currency: p.currency,
      percentage: p.sharingEligible ? p.shares[o.owner_key] : 0,
      projected: p.projectedAllocations?.[o.owner_key] || 0,
      approved,
      paid,
      remaining: Math.max(0, approved - paid),
      status: approved === 0 ? 'projected' : paid >= approved ? 'fully_paid' : paid > 0 ? 'partially_paid' : 'approved'
    };
  }));
  const earningsTable = personal ? <Table title="My Project Earnings" rows={projects} columns={[{
    key: 'title',
    label: 'Project'
  }, {
    key: 'sharingPercentage',
    label: 'Share (%)'
  }, {
    key: 'projectedAllocation',
    label: 'Projected',
    render: p => money(p.projectedAllocation, p.currency)
  }, {
    key: 'approvedAllocation',
    label: 'Approved',
    render: p => money(p.approvedAllocation, p.currency)
  }, {
    key: 'alreadyPaid',
    label: 'Paid',
    render: p => money(p.alreadyPaid, p.currency)
  }, {
    key: 'remaining',
    label: 'Remaining payable',
    render: p => money(p.remaining, p.currency)
  }]} /> : <Table title="Distribution Versions — Approved and Projected" rows={data.distributions} columns={[{
    key: 'project_title',
    label: 'Project'
  }, {
    key: 'version',
    label: 'Version'
  }, {
    key: 'basis_kind',
    label: 'Basis'
  }, {
    key: 'basis_amount',
    label: 'Basis amount'
  }, {
    key: 'deductible_amount',
    label: 'Deductible expenses'
  }, {
    key: 'net_amount',
    label: 'Net distributable'
  }, {
    key: 'status',
    label: 'Status',
    render: d => <Status value={d.status} />
  }]} actions={d => <>{d.status === 'for_review' && <button onClick={() => chooseForm('Approve distribution', `/distributions/${d.id}/approve`, [reasonField])}>Approve</button>}{d.status === 'approved' && <button onClick={() => chooseForm('Record owner payout', '/payments', [F('ownerId', 'Owner', 'select', {
      options: d.snapshot.owners.map(o => ({
        value: o.id,
        label: `${o.name} — ${money(d.snapshot.amounts[o.key], d.currency)} approved`
      }))
    }), ...paymentFields], {
      kind: 'earnings',
      distributionId: d.id
    })}>Record payout</button>}</>} />;
  const chartTable = <Table title="Chart of Accounts" rows={data.chart} columns={[{
    key: 'code',
    label: 'Code'
  }, {
    key: 'name',
    label: 'Account'
  }, {
    key: 'category',
    label: 'Category'
  }, {
    key: 'cash_flow',
    label: 'Cash flow class'
  }]} actions={a => <button onClick={() => chooseForm('Review cash-flow classification', `/chart/${a.code}/update`, [F('cashFlow', 'Cash-flow activity', 'select', {
    options: choices(['operating', 'investing', 'financing'])
  }), reasonField])}>Classify</button>} />;
  const pageStats = personal ? stats : pageSummary(data, section, filters.currency, stats, report ? {...report,records:filterFinanceRecords(report.records,search,recordStatus)} : report);
  const statusOptions = [...new Set([...(data.expenses || []).map(e => e.reimbursement_status || e.status), ...(data.projects || []).map(p => p.status), ...(data.journals || []).map(j => j.status), ...(report?.records || []).map(r => r.status)].filter(Boolean))].sort();
  return <FinanceTableFilters.Provider value={{
    search,
    status: recordStatus
  }}><div className="finance-workspace"><header><div><p className="finance-eyebrow">{personal ? 'My Workspace' : 'Finance & Bookkeeping'}</p><h1>{title}</h1><p>{personal ? "Your assigned projects, earnings and reimbursement requests." : financeDescriptions[section] || "Review company financial records."}</p></div><div className="finance-page-actions" aria-label="Page actions">{section === 'dashboard' && personal && !reimbursementReadOnly && <button className="admin-brand-surface finance-primary" onClick={() => chooseForm('Submit reimbursement', '/expenses', expenseFields, {
            reimbursement: true
          })}>Submit Reimbursement Request</button>}{section === 'projects' && !personal && <button className="admin-brand-surface finance-primary" onClick={() => chooseForm('Link approved quotation', '/projects', [F('quotationId', 'Approved quotation', 'select', {
            options: data.eligibleQuotations.map(q => ({
              value: q.id,
              label: `${q.clientName} — ${q.title}`
            }))
          }), F('startsOn', 'Start date', 'date', {
            required: false
          }), F('ownerIds', 'Assigned owners', 'multiple', {
            options: options(data.owners, 'name')
          }), F('shares', 'Sharing percentages', 'shares')], {
            ownerIds: data.owners.map(o => o.id)
          })}>Link Approved Quotation</button>}{!reimbursementReadOnly && ['expenses', 'project-expenses', 'reimbursements'].includes(section) && <button className="admin-brand-surface finance-primary" onClick={() => chooseForm(personal ? 'Submit reimbursement' : 'Record expense', '/expenses', personal ? expenseFields : [{
            ...projectField,
            required: false
          }, ...expenseFields.slice(1), F('reimbursement', 'Reimbursable owner expense', 'checkbox')], {
            reimbursement: true
          })}>{personal ? 'Submit Reimbursement Request' : section === 'reimbursements' ? 'Add Reimbursement' : 'Add Expense'}</button>}{!personal && section === 'income' && <div className="finance-actions"><button className="finance-secondary" onClick={() => chooseForm('Recognize project revenue', '/revenue', [projectField, amountField, dateField, referenceField, F('description', 'Recognition basis / supporting evidence', 'textarea'),documentField,...adjustmentFields, F('recurring', 'This is recurring subscription / maintenance revenue', 'checkbox')])}>Record Recognized Revenue</button><button className="finance-primary admin-brand-surface" onClick={() => chooseForm('Record invoice collection', '/invoice-payments', [F('billingId', 'Existing billing statement', 'select', {
              options: data.receivables.map(b => ({
                value: b.id,
                label: `${b.reference} — ${b.client} — ${b.currency} ${b.outstanding} outstanding`
              }))
            }), ...paymentFields])}>Record Payment</button></div>}{!personal && section === 'reserve' && <button className="finance-primary admin-brand-surface" onClick={() => chooseForm('Reserve allocation movement', '/reserve', [projectField, F('kind', 'Movement', 'select', {
            options: choices(['earmark', 'release'])
          }), amountField, reasonField])}>Earmark / Release Reserve</button>}{!personal && section === 'accounts' && <div className="finance-actions"><button className="finance-primary admin-brand-surface" onClick={() => chooseForm('Create cash / bank account', '/accounts', [F('name', 'Account name'), F('kind', 'Account type', 'select', {
              options: choices(['cash', 'bank'])
            }), currencyField, F('ledgerCode', 'Asset ledger account', 'select', {
              options: chartOptions.filter(o => data.chart.find(c => c.code === o.value)?.category === 'asset')
            }), F('bankDetails', 'Private banking details', 'textarea', {
              required: false
            })])}>Add Account</button><button className="finance-secondary" onClick={() => chooseForm('Record cash movement', '/movements', [F('kind', 'Transaction type', 'select', {
              options: choices(['receipt', 'disbursement', 'capital', 'advance', 'opening', 'transfer'])
            }), accountField, F('destinationId', 'Destination account', 'select', {
              options: options(activeAccounts, 'name'),
              when: v => v.kind === 'transfer'
            }), F('contraCode', 'Reviewed counter-account', 'select', {
              options: chartOptions,
              when: v => v.kind !== 'transfer'
            }), {
              ...projectField,
              required: false
            }, F('reserveTransfer', 'Transfer approved company reserve', 'checkbox', {
              when: v => v.kind === 'transfer'
            }), amountField, currencyField, dateField, referenceField, F('description', 'Description and supporting document reference', 'textarea'),documentField,...adjustmentFields])}>Receipt / Disbursement / Transfer</button><button className="finance-secondary" onClick={() => chooseForm('Reconcile account', '/reconciliations', [accountField, dateField, F('statementBalance', 'Closing statement balance', 'number'), referenceField])}>Bank Reconciliation</button></div>}{!personal && section === 'bookkeeping' && <div className="finance-actions"><button className="finance-secondary" onClick={async () => {
              try {
                setAudits((await (await request('/api/admin/finance/audits')).json()).audits);
              } catch (e) {
                setError(e.message);
              }
            }}>View Audit Trail</button><button className="finance-primary admin-brand-surface" onClick={() => chooseForm('Create balanced journal', '/journals', [{...dateField,label:'Accounting date'},F('originalDate','Original transaction date (if different)','date',{required:false}),F('adjustmentReason','Authorized adjustment reason','textarea',{when:v=>v.originalDate&&v.originalDate!==v.date}),documentField, currencyField, referenceField, F('kind', 'Journal type', 'select', {
              options: choices(['general', 'cash_receipt', 'cash_disbursement', 'opening', 'adjustment'])
            }), F('description', 'Description / source evidence', 'textarea'), F('sourceKey', 'Source key (if settling pending accounting)', 'text', {
              required: false
            }), F('lines', 'Journal lines', 'lines', {
              options: chartOptions
            }), F('post', 'Post after validation (reviewed settings required)', 'checkbox')], {
              lines: [{
                account_code: '',
                debit: '0',
                credit: '0'
              }, {
                account_code: '',
                debit: '0',
                credit: '0'
              }]
            })}>New Journal Entry</button><button className="finance-secondary" onClick={() => chooseForm('Add chart account', '/chart', [F('code', 'Account code'), F('name', 'Account name'), F('category', 'Category', 'select', {
              options: choices(['asset', 'liability', 'equity', 'income', 'expense'])
            }), F('cashFlow', 'Cash flow classification', 'select', {
              options: choices(['operating', 'investing', 'financing']),
              required: false
            })])}>Add Ledger Account</button><button className="finance-secondary" onClick={() => chooseForm('Close accounting period', '/periods', [F('period', 'Period (YYYY-MM)'), reasonField], {
              close: true
            })}>Close Period</button></div>}{report && <div className="finance-actions">{section === 'reports' && <button className="finance-secondary" onClick={()=>setReport(null)}>Change Report</button>}<button className="finance-primary admin-brand-surface" onClick={() => exportReport('pdf')}>Export PDF</button><button className="finance-secondary" onClick={() => exportReport('xlsx')}>Export Excel</button></div>}{!personal && section === "dashboard" && <a className="finance-primary admin-brand-surface" href="/admin/finance/reports">View Reports</a>}{!personal && section === "earnings" && <button className="finance-primary admin-brand-surface" disabled={!data.distributions.some(d => d.status === "approved")} onClick={() => chooseForm("Record owner payment", "/payments", [F("distributionId", "Approved distribution", "select", {
            options: data.distributions.filter(d => d.status === "approved").map(d => ({
              value: d.id,
              label: d.project_title + " — version " + d.version
            }))
          }), F("ownerId", "Owner", "select", {
            options: options(data.owners, "name")
          }), ...paymentFields], {
            kind: "earnings"
          })}>Record Payment</button>}{!personal && section === "settings" && <button className="finance-primary admin-brand-surface" type="submit" form="finance-settings-form">Save Settings</button>}{!personal && section === "chart-of-accounts" && <button className="finance-primary admin-brand-surface" onClick={() => chooseForm("Add chart account", "/chart", [F("code", "Account code"), F("name", "Account name"), F("category", "Category", "select", {
            options: choices(["asset", "liability", "equity", "income", "expense"])
          }), F("cashFlow", "Cash flow classification", "select", {
            options: choices(["operating", "investing", "financing"]),
            required: false
          })])}>Add Account</button>}{!personal && section === "reports" && !report && <button className="finance-primary admin-brand-surface" disabled>Export Report</button>}</div></header><section className="finance-stats" aria-label="Page summary">{pageStats.map(([label, value, isMoney]) => <article key={label}><span>{label}</span><strong>{isMoney === false ? value : money(value, filters.currency || "PHP")}</strong></article>)}</section><section className="finance-record-controls" aria-label="Search and filters"><div className="finance-search-row"><label>Search records<input type="search" placeholder="Search reference, client, project or description…" value={search} onChange={e => setSearch(e.target.value)} /></label><label>Status<select value={recordStatus} onChange={e => setRecordStatus(e.target.value)}><option value="">All Statuses</option>{statusOptions.map(status => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select></label><div className="finance-currencies" aria-label="Display currency">{['PHP', 'USD'].map(cur => <button className={filters.currency === cur ? 'finance-primary admin-brand-surface' : 'finance-secondary'} key={cur} onClick={() => setFilters(f => ({
              ...f,
              currency: cur
            }))}>{cur}</button>)}</div></div>{!personal && <div className="finance-filters"><label>From<input type="date" value={filters.from} onChange={e => setFilters(f => ({
              ...f,
              from: e.target.value
            }))} /></label><label>To<input type="date" value={filters.to} onChange={e => setFilters(f => ({
              ...f,
              to: e.target.value
            }))} /></label><label>Project<select value={filters.project} onChange={e => setFilters(f => ({
              ...f,
              project: e.target.value
            }))}><option value="">All Projects</option>{(data.projectOptions || projects).map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label><label>Business model<select value={filters.model} onChange={e => setFilters(f => ({
              ...f,
              model: e.target.value
            }))}><option value="">All Business Models</option>{choices(['project', 'hybrid', 'subscription', 'pos', 'sync_court']).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label><label>Client<select value={filters.client || ''} onChange={e => setFilters(f => ({
              ...f,
              client: e.target.value
            }))}><option value="">All Clients</option>{data.clients.map(c => <option key={c.id} value={c.id}>{c.clientName}</option>)}</select></label><button className="finance-secondary" onClick={() => setFilters(f => ({
            ...f,
            from: today(),
            to: today()
          }))}>Today</button><button className="finance-secondary" onClick={() => setFilters(f => ({
            ...f,
            from: `${today().slice(0, 4)}-${String(Math.floor((Number(today().slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`,
            to: today()
          }))}>This Quarter</button><button className="finance-secondary" onClick={() => setFilters(f => ({
            ...f,
            from: today().slice(0, 7) + '-01',
            to: today()
          }))}>This Month</button><button className="finance-secondary" onClick={() => setFilters(f => ({
            ...f,
            from: today().slice(0, 4) + '-01-01',
            to: today()
          }))}>This Year</button></div>}</section>

 {error && <p role="alert" className="finance-error">{error}<button onClick={() => {
          setError('');
          setRevision(v => v + 1);
        }}>Retry</button></p>}{notice && <p role="status" className="finance-success">{notice}</p>}
 {projectDetails && <section className="finance-card"><div className="finance-actions"><h2>{projectDetails.title}</h2><button onClick={() => setProjectDetails(null)}>Close details</button></div><p>{projectDetails.clientName} · {projectDetails.quotationReference}</p><p>Start: {String(projectDetails.startsOn || 'Not set').slice(0, 10)} · Completion: {String(projectDetails.completedOn || 'Not set').slice(0, 10)} · Go-Live: {String(projectDetails.goLiveOn || 'Not set').slice(0, 10)}</p><p>Contract: {money(projectDetails.contractValue, projectDetails.currency)} · Recognized one-time revenue: {money(projectDetails.recognizedRevenue, projectDetails.currency)} · Collected: {money(projectDetails.collected, projectDetails.currency)} · Contract balance: {money(projectDetails.contractBalance, projectDetails.currency)}</p><p>Agreed document version: {projectDetails.documentHash}</p>{!personal && <p>Assigned owners: {data.owners.filter(o => projectDetails.ownerIds.includes(o.id)).map(o => o.name).join(', ')}</p>}{projectDetails.milestones?.length > 0 && <Table title="Agreed Payment Milestones" rows={projectDetails.milestones} columns={[{
          key: 'name',
          label: 'Milestone'
        }, {
          key: 'percentage',
          label: 'Percentage'
        }, {
          key: 'description',
          label: 'Payment due'
        }]} />}</section>}
 {form && <section className="finance-edit-panel"><button className="finance-secondary" onClick={() => setForm(null)}>Close form</button><RecordForm key={form.title + form.path} {...form} onSubmit={values => submit(form.path, values)} /></section>}
 {section === 'dashboard' && <>{!personal && !data.settings.reviewed && <p className="finance-attention">Accounting policies and mappings need review in Finance Settings before journals can be posted. No quotation has been automatically recognized as revenue.</p>}{!personal && <div className="finance-dashboard-grid"><section className="finance-card"><h2>Income vs. Expenses</h2><p>Posted financial results — {filters.currency}</p><div className="finance-bars">{[['Recognized revenue', data.metrics[filters.currency]?.recognizedRevenue], ['Posted expenses', data.metrics[filters.currency]?.expenses]].map(([label, value]) => <div key={label}><span>{label}</span><div style={{
                  width: `${Math.max(2, Math.min(100, Number(value) / Math.max(1, Number(data.metrics[filters.currency]?.recognizedRevenue), Number(data.metrics[filters.currency]?.expenses)) * 100))}%`
                }} /><strong>{money(value, filters.currency)}</strong></div>)}</div></section><section className="finance-card"><h2>Pending Accounting &amp; Reconciliation</h2><p>{data.pendingAccounting.length} source transactions await posted accounting entries.</p><p>{data.metrics[filters.currency]?.unmappedCollections || 0} verified collections await account allocation.</p><a href="/admin/finance/bookkeeping">Open Bookkeeping →</a></section></div>}{!personal && <DashboardCharts charts={data.charts?.[filters.currency]} currency={filters.currency} />}{projectsTable}{expenseTable}</>}
 {section === 'projects' && <>{projectsTable}</>}
 {['expenses', 'project-expenses', 'reimbursements'].includes(section) && <>{expenseTable}</>}
 {section === 'earnings' && <>{!personal && <Table title="Owner Earnings Summary" rows={ownerAllocationRows} columns={[{
          key: 'project',
          label: 'Project'
        }, {
          key: 'owner',
          label: 'Owner'
        }, {
          key: 'percentage',
          label: 'Share (%)'
        }, ...['projected', 'approved', 'paid', 'remaining'].map(key => ({
          key,
          label: key.replace(/^./, c => c.toUpperCase()),
          render: r => money(r[key], r.currency)
        })), {
          key: 'status',
          label: 'Payment status',
          render: r => <Status value={r.status} />
        }]} />}{earningsTable}{!personal && <Table title="Actual Owner Payouts" rows={data.payments.filter(p => p.kind === 'earnings')} columns={[{
          key: 'beneficiary_name',
          label: 'Owner'
        }, {
          key: 'project_title',
          label: 'Project'
        }, amountColumn, {
          key: 'payment_date',
          label: 'Date'
        }, {
          key: 'reference',
          label: 'Reference'
        }]} />}</>}
 {section === 'history' && <Table title="My Payment History" rows={data.payments} columns={[{
        key: 'payment_date',
        label: 'Payment date'
      }, {
        key: 'project_title',
        label: 'Project'
      }, {
        key: 'kind',
        label: 'Payment type'
      }, amountColumn, {
        key: 'reference',
        label: 'Reference'
      }]} />}
 {section === 'profile' && <><section className="finance-card"><h2>{data.profile.name}</h2><p>{data.profile.email}</p><p>{data.profile.corporateTitle} / {data.profile.projectRole}</p></section><RecordForm title="My Profile" fields={[F('name', 'Display name')]} initial={{
          name: data.profile.name
        }} onSubmit={values => action('/api/owner/profile', values, 'PATCH')} /></>}
 {!personal && section === 'income' && <><Table title="Confirmed Billing Payments — Account Allocation" rows={data.billingCollections || []} columns={[
   { key: 'reference', label: 'Billing statement' }, { key: 'client', label: 'Client' }, { ...amountColumn, label: 'Client payment' },
   { key: 'fee_provider', label: 'Processor' }, { key: 'processing_fee', label: 'Processing fee', render: row => money(row.processing_fee || 0, row.currency) }, { key: 'net_received', label: 'Net received', render: row => money(row.net_received ?? row.amount, row.currency) },
   { key: 'payment_date', label: 'Payment date' }, { key: 'payment_mode', label: 'Mode' }, { key: 'payment_reference', label: 'Payment reference' }, { key: 'allocated', label: 'Allocated' }, { key: 'unallocated', label: 'Awaiting account allocation' }
 ]} actions={collection => Number(collection.unallocated) > 0 && <button onClick={() => chooseForm('Allocate confirmed billing payment', '/invoice-payments', [accountField, amountField, ...(Number(collection.processing_fee) > 0 ? [F('feeAccountCode', `Processing fee expense account (${money(collection.processing_fee, collection.currency)} deducted; ${money(collection.net_received, collection.currency)} net deposit)`, 'select', { options: chartOptions.filter(o => data.chart.find(c => c.code === o.value)?.category === 'expense') })] : []), dateField, referenceField, documentField, ...adjustmentFields], {
   billingId: collection.billing_id, amount: collection.unallocated, date: dateOnly(collection.payment_date), reference: collection.payment_reference || ''
 })}>Allocate account</button>} /><Table title="Existing Billing Statements & Receivables" rows={data.receivables} columns={[{
          key: 'reference',
          label: 'Statement'
        }, {
          key: 'client',
          label: 'Client'
        }, {
          key: 'currency',
          label: 'Currency'
        }, {
          key: 'total',
          label: 'Billed'
        }, {
          key: 'paid',
          label: 'Paid'
        }, {
          key: 'outstanding',
          label: 'Outstanding'
        }, {
          key: 'due_on',
          label: 'Due date'
        }]} /><Table title="Existing Verified Collections — Account Allocation" rows={data.collections} columns={[{
          key: 'reference_number',
          label: 'Reference'
        }, amountColumn, {
          key: 'payment_date',
          label: 'Date'
        }, {
          key: 'account_id',
          label: 'Allocated account'
        }]} actions={c => !c.account_id && <button onClick={() => chooseForm('Allocate verified collection', '/collections/import', [accountField,documentField,...adjustmentFields], {
          paymentId: c.id,date:dateOnly(c.payment_date)
        })}>Allocate account</button>} /></>}
 {!personal && ['dashboard', 'reserve'].includes(section) && <HistoricalCompanyAllocations rows={data.historicalCompanyAllocations || []} />}
 {!personal && section === 'reserve' && <><Table title="Company Reserve Allocations" rows={projects} columns={[{
          key: 'title',
          label: 'Project'
        }, {
          key: 'currency',
          label: 'Currency'
        }, {
          key: 'reserve',
          label: 'Approved allocation'
        }, {
          key: 'earmarked',
          label: 'Net earmarked',
          render: p => money(data.reserveMovements.filter(m => m.project_id === p.id).reduce((sum, m) => sum + (m.kind === 'earmark' ? 1 : -1) * Number(m.amount), 0), p.currency)
        }, {
          key: 'transferred',
          label: 'Funds transferred',
          render: p => money(data.reserveTransfers?.find(t => t.project_id === p.id)?.amount || 0, p.currency)
        }]} /><Table title="Reserve Movements — Not Expenses or Automatic Transfers" rows={data.reserveMovements} columns={[{
          key: 'project_id',
          label: 'Project'
        }, {
          key: 'kind',
          label: 'Kind'
        }, amountColumn, {
          key: 'reason',
          label: 'Reason'
        }]} /></>}
 {!personal && section === 'accounts' && <><Table title="Cash & Bank Balances" rows={activeAccounts} columns={[{
          key: 'name',
          label: 'Account'
        }, {
          key: 'kind',
          label: 'Type'
        }, {
          key: 'currency',
          label: 'Currency'
        }, {
          key: 'balance',
          label: 'Recorded balance'
        }, { key: 'reserved_balance', label: 'Pending allocations' }, { key: 'available_balance', label: 'Available after allocations' }, {
          key: 'ledger_code',
          label: 'Ledger code'
        }]} /><Table title="Cash Transaction Register" rows={data.movements} columns={[{
          key: 'transaction_date',
          label: 'Date'
        }, {
          key: 'account_name',
          label: 'Account'
        }, {
          key: 'kind',
          label: 'Type'
        }, amountColumn, {
          key: 'reference',
          label: 'Reference'
        }, {
          key: 'description',
          label: 'Description'
        },{key:'accounting_date',label:'Posted accounting date',render:m=>dateOnly(m.accounting_date)||'Not posted'},{key:'created_at',label:'Entered (Manila)',render:m=>enteredAt(m.created_at)}]} actions={m=>sourceDocuments(m.source_key.replace(/:IN$/,''))}/><Table title="Reconciliations" rows={data.reconciliations} columns={[{
          key: 'account_name',
          label: 'Account'
        }, {
          key: 'through_date',
          label: 'Through'
        }, {
          key: 'statement_balance',
          label: 'Statement'
        }, {
          key: 'book_balance',
          label: 'Books'
        }, {
          key: 'reference',
          label: 'Reference'
        }]} /></>}
 {!personal && section === 'bookkeeping' && <>{audits && <HistorySection title="Finance Audit Trail" defaultOpen>
   <LocalActivity activityLabel="Finance audit activity" entries={audits.map(auditEntry)}
     renderContent={entry => entry.reason && <p className="mt-3 text-sm text-slate-600">{entry.reason}</p>} />
 </HistorySection>}<Table title="Journal Entries" rows={data.journals} columns={[{
          key: 'reference',
          label: 'Reference'
        }, {
          key: 'entry_date',
          label: 'Accounting date'
        }, {
          key: 'currency',
          label: 'Currency'
        }, {
          key: 'kind',
          label: 'Journal'
        }, {
          key: 'description',
          label: 'Description'
        }, {
          key: 'status',
          label: 'Status',
          render: j => <Status value={j.status} />
        },{key:'original_transaction_date',label:'Original transaction date',render:j=>dateOnly(j.original_transaction_date||j.entry_date)},{key:'created_at',label:'Entered (Manila)',render:j=>enteredAt(j.entered_at||j.created_at)}]} actions={j => <>{sourceDocuments(j.source_key||`JOURNAL:${j.id}`)}{j.status === 'draft' ? <button onClick={() => runAction(`/journals/${j.id}/post`, {})}>Post balanced entry</button> : <button onClick={() => chooseForm('Reverse posted journal', `/journals/${j.id}/reverse`, [dateField, referenceField, reasonField])}>Reverse / Adjust</button>}</>} /><Table title="Pending Accounting Sources" rows={data.pendingAccounting} columns={[{
          key: 'source_key',
          label: 'Source key'
        }, {
          key: 'kind',
          label: 'Type'
        }, amountColumn, {
          key: 'transaction_date',
          label: 'Date'
        }]} actions={source => <button onClick={() => chooseForm('Post source accounting', '/sources/post', [{...dateField,label:'Accounting date'},F('originalDate','Original transaction date','date',{readOnly:true}),F('adjustmentReason','Authorized adjustment reason','textarea',{when:v=>v.date!==v.originalDate}),documentField,F('contraCode', 'Counter-account (if not mapped)', 'select', {
          options: chartOptions,
          required: false
        }), reasonField], {
          sourceKey: source.source_key,date:dateOnly(source.transaction_date),originalDate:dateOnly(source.transaction_date)
        })}>Review &amp; Post</button>} />{chartTable}<Table title="Accounting Periods" rows={data.periods} columns={[{
          key: 'period',
          label: 'Period'
        }, {
          key: 'is_closed',
          label: 'Closed',
          render: p => p.is_closed ? 'Yes' : 'No'
        }, {
          key: 'closed_at',
          label: 'Closed at'
        }]} /></>}
 {!personal && section === 'reports' && <>{!report && <Table title="Available Reports" rows={Object.entries(data.reports).map(([id,title])=>({id,title}))} columns={[{key:'title',label:'Financial Report'}]} actions={row=><button onClick={()=>loadReport(row.id)}>View report</button>}/>}{report && <><p className="finance-attention">{report.note}</p><Table title={report.title} rows={report.records} columns={reportColumns(report)} actions={r=>sourceDocuments(r.source_key||`JOURNAL:${r.journal_id}`)} /></>}</>}
 {!personal && section === 'settings' && <><RecordForm key={data.settings.version} title="Finance Settings — Reviewed Accounting Policies" fields={[F('recognitionBasis', 'Recognition / earnings policy', 'select', {
          options: choices(['manual_review', 'cash', 'accrual'])
        }), F('ownerTreatment', 'Reviewed shareholder/officer compensation treatment'), F('reserveTreatment', 'Reviewed company reserve treatment'), F('mappings', 'Account mappings', 'mappings', {
          keys: mappingKeys,
          options: chartOptions
        }), F('reviewed', 'I confirm these classifications have been reviewed before production posting', 'checkbox'), reasonField]} initial={{
          recognitionBasis: data.settings.recognition_basis || 'manual_review',
          ownerTreatment: data.settings.owner_treatment || '',
          reserveTreatment: data.settings.reserve_treatment || '',
          mappings: data.settings.mappings,
          reviewed: Boolean(data.settings.reviewed)
        }} onSubmit={v => submit('/settings', v)} formId="finance-settings-form" externalSubmit /><Table title="Owner Logins" rows={data.owners} columns={[{
          key: 'name',
          label: 'Name'
        }, {
          key: 'email',
          label: 'Login'
        }, {
          key: 'owner_key',
          label: 'Owner'
        }, {
          key: 'is_active',
          label: 'Active',
          render: o => o.is_active ? 'Yes' : 'Password setup required'
        }]} actions={o => o.owner_key !== 'alriza' && <button onClick={async () => {
          try {
            const result = await action(`/api/admin/finance/owners/${o.id}/setup-link`, {});
            setSetupLink(result.setupLink);
          } catch (e) {
            setError(e.message);
          }
        }}>Generate secure setup link</button>} />{setupLink && <section className="finance-card"><h2>Private owner setup link</h2><p>Single use, expires in 24 hours. Share privately with the named owner.</p><input readOnly aria-label="Owner password setup link" value={setupLink} onFocus={e => e.target.select()} /></section>}</>}
 {!personal && section === "chart-of-accounts" && chartTable}{!personal && bookkeepingReports[section] && <>{report ? <><p className="finance-attention">{report.note}</p><Table title={report.title} rows={report.records} columns={reportColumns(report)} actions={r=>sourceDocuments(r.source_key||`JOURNAL:${r.journal_id}`)} /></> : <p role="status">Loading posted report…</p>}</>}</div></FinanceTableFilters.Provider>;
}
