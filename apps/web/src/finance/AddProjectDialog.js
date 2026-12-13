import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RecordForm } from './Forms';
import { field as F, choices } from './WorkflowFields';
import { additionalFeatureOptions } from '../utils/projectExtras.mjs';
import { projectServiceDates } from '../utils/projectServiceDates.mjs';
import { defaultMilestones } from '../utils/developmentTerms.mjs';

export default function AddProjectDialog({ request, onSave, onClose, clientId, project = null, onViewPayments, download }) {
  const [options, setOptions] = useState(null), [error, setError] = useState('');
  const dialog = useRef(null);
  useEffect(() => {
    let active = true;
    request('/project-options').then(r => r.json()).then(value => { if (active) { if (project && !value.clients.some(c => c.id === project.client_id)) value = { ...value, clients: [...value.clients, { id: project.client_id, name: project.clientName, email: project.clientEmail }] }; setOptions(value); } }).catch(e => { if (active) setError(e.message); });
    const previous = document.activeElement;
    dialog.current?.focus();
    return () => { active = false; previous?.focus(); };
  }, [request, project]);
  const saved = typeof project?.configuration === 'string' ? JSON.parse(project.configuration) : project?.configuration || {};
  const initial = project ? {
    clientId: project.client_id, expectedHash: project.document_hash, type: project.group,
    title: project.title, systemId: project.systemId || '', mobileApp: project.mobileApp || 'none',
    currency: project.currency, receivingAccountId: project.receivingAccountId || '', developmentFee: project.basePrice ?? saved.developmentFee ?? project.total,
    rushFee: project.rushFee || '', additionalFeatures: project.additionalFeatures || 'none', monthlyFee: project.monthlyFee || '0.00',
    monthlyMethod: project.monthlyMethod || 'zeroone', goLiveOn: project.goLiveOn || '', notes: saved.notes || project.notes || '',
    ...Object.fromEntries(defaultMilestones().map(m => [m.id + 'Percentage', m.percentage])),
    ...Object.fromEntries((project.milestones || []).filter(m => m.percentage != null).map(m => [m.id + 'Percentage', m.percentage ?? 0]))
  } : { clientId: clientId || '', type: 'project', mobileApp: 'none', currency: 'PHP', receivingAccountId: '', developmentFee: '0.00', rushFee: '', additionalFeatures: 'none', monthlyFee: '0.00', monthlyMethod: 'zeroone', goLiveOn: '', ...Object.fromEntries(defaultMilestones().map(m => [m.id + 'Percentage', m.percentage])) };
  const contractLabel = project ? 'Contract PDF (optional, maximum 2 MB)' : 'Contract PDF (required, maximum 2 MB)';
  const sections = options && [
    { title: 'Client & project',
      fields: [
        F('clientId', 'Client name', 'select', { options: options.clients.map(c => ({ value: c.id, label: c.name })) }),
        F('clientEmail', 'Client email', 'text', { required: false, render: v => <input aria-label="Client email" type="text" readOnly value={options.clients.find(c => c.id === v.clientId)?.email || ''} placeholder="Select a client to view their email" className="cursor-default bg-slate-100 text-slate-600" /> }),
        F('type', 'Solution type', 'select', { render: (v, change) => <select aria-label="Solution type" required value={v.type} onChange={e => { change('type', e.target.value); change('systemId', ''); }}>{[['project', 'Custom Development'], ['solutions', 'Subscription-Based Solutions'], ['subscription', 'Custom Subscription System'], ['hybrid', 'Hybrid Solutions']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select> }),
        F('title', 'Project name', 'text', { when: v => v.type !== 'solutions' }),
        F('systemId', 'Subscription-Based Solution', 'select', { when: v => v.type === 'solutions', options: (options.systems || []).filter(s => s.category === 'subscription').map(s => ({ value: s.id, label: s.name })) }),
        F('mobileApp', 'Application Included', 'select', { options: choices([['included', 'With mobile application'], ['none', 'No mobile application']]) }),
        F('additionalFeatures', 'Additional features (optional)', 'select', { required: false, options: choices(additionalFeatureOptions) }),
      ]
    },
    { title: 'Pricing & billing',
      fields: [
        F('currency', 'Currency', 'select', { render: (v, change) => <select aria-label="Currency" value={v.currency} onChange={event => {
          change('currency', event.target.value);
          change('receivingAccountId', '');
        }}><option value="PHP">PHP</option><option value="USD">USD</option></select> }),
        F('receivingAccountId', 'Receiving bank account', 'select', { render: (v, change) => {
          const banks = (options.banks || []).filter(bank => bank.currency === v.currency);
          const unavailable = v.receivingAccountId && !banks.some(bank => bank.id === v.receivingAccountId);
          return <>
            <select aria-label="Receiving bank account" value={v.receivingAccountId} onChange={event => change('receivingAccountId', event.target.value)}>
              <option value="">Use company default</option>
              {unavailable && <option value={v.receivingAccountId} disabled>Previously selected bank is unavailable</option>}
              {banks.map(bank => <option key={bank.id} value={bank.id}>{bank.name}</option>)}
            </select>
            {banks.length === 0 && <small>Add a {v.currency} savings account in <a className="underline" href="/admin/finance/flow">Money Flow &amp; Reports</a>.</small>}
          </>;
        } }),
        F('developmentFee', 'Agreed development / purchase price', 'money', { when: v => ['project', 'hybrid'].includes(v.type) }),
        F('developmentFee', 'Agreed setup / development fee', 'money', { when: v => ['solutions', 'subscription'].includes(v.type) }),
        F('rushFee', 'Rush fee (optional)', 'money', { required: false }),
        F('goLiveOn', 'Official Go-Live date (optional)', 'date', { required: false }),
        F('monthlyFee', 'Monthly subscription fee', 'money', { when: v => ['solutions', 'subscription'].includes(v.type) }),
        F('monthlyFee', 'Monthly maintenance fee', 'money', { when: v => v.type === 'hybrid' }),
        F('monthlyMethod', 'Monthly billing location', 'select', { options: choices([['zeroone', 'ZeroOne Billing'], ['external', 'Client website / external billing']]), when: v => v.type !== 'project' }),
        F('goLiveTerms', '', 'custom', { render: v => { const dates = projectServiceDates(v.type, v.goLiveOn); return <p>{v.type === 'project' ? dates.supportFrom ? `Three months of free support: ${dates.supportFrom} through ${dates.supportThrough}. No monthly payments.` : 'Three months of free support starts at Go-Live. No monthly payments. Leave the date blank if it is not yet confirmed.' : dates.monthlyStartsOn ? `Monthly ${v.type === 'hybrid' ? 'maintenance' : 'subscription'} payments start on ${dates.monthlyStartsOn} and recur on the monthly Go-Live anniversary.` : 'Monthly payments start at Go-Live. Leave the date blank until confirmed; monthly billing will wait for that date.'}</p>; } }),
      ]
    },
    { title: 'Payment milestones', columns: 3,
      fields: [
        ...defaultMilestones().map(m => F(m.id + 'Percentage', `${m.name} (%)`, 'number', { when: v => ['project', 'hybrid'].includes(v.type) })),
      ]
    },
    { title: 'Contract',
      fields: [
        ...(project?.contractFile ? [F('savedContract', 'Saved contract', 'text', { render: () => <button type="button" className="finance-secondary" onClick={() => download?.(project.contractFile.downloadPath, project.contractFile.fileName)}>Download {project.contractFile.fileName}</button> })] : []),
        F('contract', contractLabel, 'custom', { render: (v, change) => <input aria-label={contractLabel} required={!project} type="file" accept="application/pdf,.pdf" onChange={e => { const file = e.target.files?.[0] || null; const message = file && file.size > 2 * 1024 * 1024 ? 'PDF contracts must be 2 MB or smaller.' : file && !/\.pdf$/i.test(file.name) ? 'Choose a PDF contract.' : ''; e.target.setCustomValidity(message); e.target.reportValidity(); change('contract', message ? null : file); }} /> }),
        ...(!project ? [F('notes', 'Remarks', 'textarea', { required: false })] : [])
      ]
    }
  ];
  return createPortal(<div className="fixed inset-0 z-[200] grid place-items-center bg-slate-950/55 p-4" onKeyDown={e => {
    if (e.key === 'Tab') {
      const elements = Array.from(dialog.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]')).filter(el => !el.closest('fieldset:disabled'));
      const first = elements[0], last = elements[elements.length - 1];
      if (!elements.length) { e.preventDefault(); return; }
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { e.preventDefault(); first.focus(); }
    }
  }}><section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="add-project-title" className="finance-workspace admin-finance-dialog project-dialog max-h-[90vh] w-full overflow-y-auto rounded-xl bg-white p-6 shadow-2xl">
    <div className="project-dialog-heading"><h2 id="add-project-title">{project ? 'Edit Project' : 'Add Project'}</h2>{!project && <p>Choose a saved client, enter the agreed terms, and attach the contract PDF.</p>}</div>
    {error && <p role="alert" className="finance-error">{error}</p>}
    {!options ? <><p role="status">{error ? 'Unable to load clients.' : 'Loading clients…'}</p><button type="button" onClick={() => onClose()}>Close</button></> : !options.clients.length ? <><p>Save the client using Add Client first.</p><a href="/admin/clients/add">Add Client</a><button type="button" onClick={() => onClose()}>Close</button></> : <RecordForm key={project?.id || 'new'} unlockField="clientId" submit={project ? 'Save Changes' : 'Add Project'} sections={sections} initial={initial} onSubmit={async values => { const { contract, ...details } = values; if (!project && !contract) throw new Error('Upload a contract PDF to add this project.'); const payload = { ...details, ...(details.type === 'project' ? { monthlyFee: 0, systemId: null } : {}) }; let body = payload; if (contract) { body = new FormData(); body.append('payload', JSON.stringify(payload)); body.append('contract', contract); } const result = await onSave(body); onClose(result.project.id); }}><button type="button" className="finance-secondary" onClick={() => onClose()}>Cancel</button>{onViewPayments && <button type="button" className="finance-secondary" onClick={onViewPayments}>Payments &amp; Billing</button>}</RecordForm>}
  </section></div>, document.body);
}
