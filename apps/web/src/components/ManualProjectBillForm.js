import { useEffect, useId, useRef, useState } from 'react';
import BillingFeaturePrices, { featureTotal } from './BillingFeaturePrices';
import DevelopmentEditor from './DevelopmentEditor';
import DocumentStepNavigation from './DocumentStepNavigation';

const steps = ['Project Details', 'Scope & Features', 'Pricing & Billing', 'Review & Generate'];
const field = 'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal';
const secondary = 'rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-[#514568] disabled:opacity-40';
const primary = 'admin-brand-surface rounded-lg px-5 py-3 text-sm font-bold disabled:opacity-40';

export default function ManualProjectBillForm({ request, onGenerated, options, clientId = '' }) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  const [form, setForm] = useState(() => ({
    clientId, billingType: '', projectId: '', title: '', projectFeatures: [], amount: '', currency: 'PHP',
    issuedOn: today, dueOn: today, notes: ''
  }));
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [projectList, setProjectList] = useState(null);
  const [projectAttempt, setProjectAttempt] = useState(0);
  const formRef = useRef(null);
  const headingId = useId();
  const requestKey = useRef(null);
  const submitting = useRef(false);
  const client = options.clients.find(item => item.id === form.clientId);
  const type = options.types.find(item => item.id === form.billingType);
  const projectClientId = type?.requiresProject ? form.clientId : '';
  const currentProjects = projectList?.clientId === projectClientId ? projectList : null;
  const matchingProjects = currentProjects?.projects?.filter(item => item.model === type?.model) || [];
  const project = matchingProjects.find(item => item.id === form.projectId);
  const currency = project?.currency || form.currency;

  const featurePricing = Boolean(form.featurePricing && form.projectFeatures.length);
  const amount = featurePricing ? featureTotal(form.projectFeatures) : form.amount;
  const money = new Intl.NumberFormat('en-PH', { style: 'currency', currency });

  useEffect(() => {
    if (!projectClientId) return undefined;
    const controller = new AbortController();
    const query = new URLSearchParams({ clientId: projectClientId });
    request(`/manual/projects?${query}`, { signal: controller.signal })
      .then(response => response.json())
      .then(({ projects }) => {
        if (!controller.signal.aborted) setProjectList({ clientId: projectClientId, projects });
      })
      .catch(failure => {
        if (!controller.signal.aborted) setProjectList({ clientId: projectClientId, error: failure.message });
      });
    return () => controller.abort();
  }, [projectClientId, projectAttempt, request]);

  function update(changes) {
    requestKey.current = null;
    setForm(current => ({ ...current, ...changes }));
  }

  function updateField(event) {
    const { name, value } = event.target;
    const resetProject = name === 'clientId' || name === 'billingType';
    update({ [name]: value, ...(resetProject ? { projectId: '' } : {}) });
  }

  function validateBefore(next) {
    const invalid = Array.from(formRef.current.elements).find(element =>
      element.willValidate && !element.validity.valid && Number(element.closest('[data-billing-step]')?.dataset.billingStep) < next
    );
    if (invalid) {
      const invalidStep = Number(invalid.closest('[data-billing-step]').dataset.billingStep);
      setStep(invalidStep);
      setError(`Complete the required fields in ${steps[invalidStep]}.`);
      requestAnimationFrame(() => invalid.isConnected && invalid.reportValidity());
      return false;
    }
    if (next > 2 && featurePricing && !(Number(amount) > 0 && Number(amount) <= 100000000)) {
      setStep(2);
      setError('Enter feature prices totaling between 0.01 and 100,000,000.');
      return false;
    }
    return true;
  }

  function visit(next) {
    if (submitting.current || (next > step && !validateBefore(next))) return;
    setStep(next);
    setError('');
    requestAnimationFrame(() => formRef.current?.querySelector(`[data-billing-step="${next}"] h3`)?.focus());
  }

  async function save(event) {
    event.preventDefault();
    if (submitting.current) return;
    if (step < steps.length - 1) { visit(step + 1); return; }
    if (!validateBefore(steps.length)) return;
    setError('');
    submitting.current = true;
    setBusy(true);
    try {
      requestKey.current ||= window.crypto.randomUUID();
      const response = await request('/manual', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, currency, amount, featurePricing,
          projectFeatures: featurePricing ? form.projectFeatures : form.projectFeatures.map(item => ({ ...item, price: 0 })),
          requestKey: requestKey.current })
      });
      onGenerated(await response.json());
    } catch (failure) {
      setError(failure.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (!options.clients.length) return <p>Add the client in <a className="underline" href="/admin/clients/add">Client Records</a> before creating a bill.</p>;

  return <form ref={formRef} onSubmit={save} noValidate aria-label="Manual bill"
    className="grid gap-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
    <div>
      <h3 className="text-lg font-bold">Manual bill</h3>
      <p className="mt-2 text-sm text-slate-600">{!clientId && 'Select a client already in Client Records. '}{type?.requiresProject ? 'Saving adds a one-time bill to the selected project.' : 'Saving creates a one-time bill and a linked project.'}</p>
    </div>
    <div className="quotation-step-workspace">
      <DocumentStepNavigation label="Billing steps" steps={steps} activeStep={step} onSelect={visit} />
      <fieldset disabled={busy} className="quotation-step-content">
        <section className="quotation-step" data-billing-step="0" hidden={step !== 0} aria-labelledby={headingId + '-project'}>
          <h3 id={headingId + '-project'} tabIndex={-1} className="font-bold">Project Details</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {!clientId && <label className="grid gap-2 text-sm font-bold">Client / Company
              <select className={field} name="clientId" required value={form.clientId} onChange={updateField}>
                <option value="">Select a registered client</option>
                {options.clients.map(item => <option key={item.id} value={item.id}>
                  {[item.clientName, item.clientEmail, item.isActive === false ? 'Inactive' : ''].filter(Boolean).join(' · ')}
                </option>)}
              </select>
            </label>}
            <label className="grid gap-2 text-sm font-bold">Billing type
              <select className={field} name="billingType" required value={form.billingType} onChange={updateField}>
                <option value="">Choose a billing type</option>
                {options.types.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
            {type?.requiresProject && <div className="grid gap-2 sm:col-span-2">
              <label className="grid gap-2 text-sm font-bold">Existing project
                <select className={field} name="projectId" required value={form.projectId} onChange={updateField}>
                  <option value="">Select an active project</option>
                  {matchingProjects.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
                </select>
              </label>
              {!form.clientId && <p className="text-sm text-slate-600">Select a client to see their active projects.</p>}
              {projectClientId && !currentProjects && <p role="status" className="text-sm">Loading active projects…</p>}
              {currentProjects?.error && <p role="alert" className="text-sm text-rose-700">{currentProjects.error}
                <button type="button" className="ml-3 underline" onClick={() => {
                  setProjectList(null);
                  setProjectAttempt(attempt => attempt + 1);
                }}>Retry</button>
              </p>}
              {currentProjects?.projects && !matchingProjects.length &&
                <p className="text-sm text-slate-600">This client has no active projects for this billing type.</p>}
            </div>}
            <label className="grid gap-2 text-sm font-bold sm:col-span-2">{type?.requiresProject ? 'Upgrade title' : 'Project title'}
              <input className={field} name="title" maxLength={180} required value={form.title} onChange={updateField} />
            </label>
          </div>
        </section>
        <section className="quotation-step" data-billing-step="1" hidden={step !== 1} aria-labelledby={headingId + '-scope'}>
          <h3 id={headingId + '-scope'} tabIndex={-1} className="font-bold">Scope &amp; Features</h3>
          <DevelopmentEditor scopeOnly document={{ items: [], projectFeatures: form.projectFeatures }}
            onChange={update} fieldClass={field} buttonClass={secondary} />
        </section>
        <section className="quotation-step" data-billing-step="2" hidden={step !== 2} aria-labelledby={headingId + '-pricing'}>
          <h3 id={headingId + '-pricing'} tabIndex={-1} className="font-bold">Pricing &amp; Billing</h3>
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" checked={featurePricing} disabled={!form.projectFeatures.length}
              onChange={event => update({ featurePricing: event.target.checked })} />
            Price by feature
          </label>
          {!form.projectFeatures.length && <p className="text-sm text-slate-600">Add features in Scope &amp; Features to enable individual prices.</p>}
          {featurePricing && <BillingFeaturePrices features={form.projectFeatures} currency={currency} onChange={update} fieldClass={field} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-bold">Amount due
              <input className={field} name="amount" type="number" min="0.01" max="100000000" step="0.01" required={!featurePricing} readOnly={featurePricing} value={amount} onChange={updateField} />
            </label>
            <label className="grid gap-2 text-sm font-bold">Currency
              <select className={field} name="currency" value={currency} disabled={Boolean(project)} onChange={updateField}>
                <option value="PHP">PHP</option><option value="USD">USD</option>
              </select>
            </label>
            <label className="grid gap-2 text-sm font-bold">Billing issue date
              <input className={field} name="issuedOn" type="date" max={today} required value={form.issuedOn} onChange={updateField} />
            </label>
            <label className="grid gap-2 text-sm font-bold">Payment due date
              <input className={field} name="dueOn" type="date" min={form.issuedOn} required value={form.dueOn} onChange={updateField} />
            </label>
            <label className="grid gap-2 text-sm font-bold sm:col-span-2">Billing notes (optional)
              <textarea className={field} name="notes" maxLength={5000} value={form.notes} onChange={updateField} />
            </label>
          </div>
        </section>
        <section className="quotation-step" data-billing-step="3" hidden={step !== 3} aria-labelledby={headingId + '-review'}>
          <h3 id={headingId + '-review'} tabIndex={-1} className="font-bold">Review &amp; Generate</h3>
          <dl className="grid gap-4 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2">
            <div><dt className="font-bold">Client / Company</dt><dd>{client?.clientName}</dd></div>
            <div><dt className="font-bold">Project title</dt><dd>{form.title}</dd></div>
            <div><dt className="font-bold">Billing type</dt><dd>{type?.label}</dd></div>
            {project && <div><dt className="font-bold">Existing project</dt><dd>{project.title}</dd></div>}
            <div><dt className="font-bold">Amount due</dt><dd>{money.format(Number(amount))}</dd></div>
            <div><dt className="font-bold">Billing issue date</dt><dd>{form.issuedOn}</dd></div>
            <div><dt className="font-bold">Payment due date</dt><dd>{form.dueOn}</dd></div>
          </dl>
          {!!form.projectFeatures.length && <section className="text-sm">
            <h4 className="font-bold">Features &amp; Scope of Work</h4>
            <ul className="mt-2 list-disc space-y-2 pl-5">{form.projectFeatures.map(item => <li key={item.id}>
              <strong>{item.category}</strong> · {item.title}
              {featurePricing && <strong> — {money.format(Number(item.price || 0))}</strong>}
              {!!item.subFeatures?.length && <ul className="list-disc pl-5">{item.subFeatures.map((name, index) =>
                <li key={index}>{name}</li>)}</ul>}
            </li>)}</ul>
          </section>}
          {form.notes && <p className="whitespace-pre-wrap text-sm"><strong>Billing notes</strong><br />{form.notes}</p>}
        </section>
      </fieldset>
    </div>
    {error && <p className="text-sm text-rose-700" role="alert">{error}</p>}
    <div className="quotation-step-footer">
      <button type="button" className={secondary} disabled={step === 0 || busy} onClick={() => visit(step - 1)}>← Back</button>
      <span aria-live="polite">Step {step + 1} of {steps.length}</span>
      {step < steps.length - 1
        ? <button type="button" className={primary} onClick={() => visit(step + 1)}>Next: {steps[step + 1]} →</button>
        : <button type="submit" className={primary} disabled={busy}>{busy ? 'Saving…' : type?.requiresProject ? 'Save Upgrade Bill' : 'Save Bill and Project'}</button>}
    </div>
  </form>;
}
