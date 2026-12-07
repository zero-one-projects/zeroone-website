import { useEffect, useMemo, useState } from 'react';
import { money } from './WorkflowFields';
import FinanceProjectsPanel from './FinanceProjectsPanel';
const solutionTypes = [['project', 'Custom Development'], ['solutions', 'Subscription-Based Solutions'], ['subscription', 'Custom Subscription System'], ['hybrid', 'Hybrid Solutions']];
export default function FinancePayoutsPanel({ data, openForm, download, onSelectionChange, formContent }) {
 const [type, setType] = useState(''), [projectId, setProjectId] = useState('');
 const available = useMemo(() => data.projects.filter(p => p.group === type && (p.payoutEligible ?? p.receipts?.some(r => r.allocated && r.accountId && r.currency === p.currency && !r.reviewWarning && Number(r.amount) > 0))), [data.projects, type]);
 useEffect(() => {
  if (projectId && !available.some(project => project.id === projectId)) { setProjectId(''); onSelectionChange?.(); }
 }, [projectId, available, onSelectionChange]);
 const selected = available.find(p => p.id === projectId);
 const description = p => `${p.title} — ${p.clientName} (${p.currency})`;
 const projectLabel = p => available.filter(row => description(row) === description(p)).length > 1 ? `${description(p)} · ${p.id.slice(0,8)}` : description(p);
 return <section className="payout-page-content" aria-label="Project payouts">
  <div className="finance-card payout-page-fields">
   <label className="payout-page-field">Solution type<select value={type} onChange={e => { setType(e.target.value); setProjectId(''); onSelectionChange?.(); }}><option value="">Select a solution type…</option>{solutionTypes.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
   <label className="payout-page-field">Project / solution<select disabled={!type} value={selected?.id || ''} onChange={e => { setProjectId(e.target.value); onSelectionChange?.(); }}><option value="">Select a project or solution…</option>{available.map(p => <option key={p.id} value={p.id}>{projectLabel(p)}</option>)}</select></label>
   <label className="payout-page-field">Client / company<input readOnly value={selected?.clientName || ''} placeholder="Filled from the selected project" /></label>
   <label className="payout-page-field">Client email<input readOnly value={selected?.clientEmail || ''} /></label>
   {selected && <div className="payout-page-project-meta"><p>Project currency: <strong>{selected.currency}</strong></p><a href={`/admin/projects?project=${selected.id}`} className="payout-page-project-link">Open Project</a></div>}
   {type && !available.length && <p role="status" className="payout-page-message">No projects with recorded and confirmed payments are available under this solution type.</p>}
  </div>
  {!selected && (!type || available.length > 0) && <p className="payout-page-help">Select a project with a confirmed bank receipt to calculate a payout.</p>}
  {selected?.payoutBalance && <dl className="payout-page-balances" aria-label="Project distributable balance">
   <div><dt>Collections after fees</dt><dd>{money(selected.payoutBalance.collected, selected.currency)}</dd></div>
   <div><dt>Available to allocate</dt><dd>{money(selected.payoutBalance.availableForAllocation, selected.currency)}</dd></div>
   <div><dt>Available to pay</dt><dd>{money(selected.payoutBalance.availableForPayment, selected.currency)}</dd></div>
   <div><dt>Paid to shareholders</dt><dd>{money(selected.payoutBalance.paid, selected.currency)}</dd></div>
  </dl>}
  {selected && formContent}
  {selected && <FinanceProjectsPanel key={selected.id} data={{ ...data, projects: [selected] }} initialProjectId={selected.id} openForm={openForm} download={download} payoutOnly />}
 </section>;
}
