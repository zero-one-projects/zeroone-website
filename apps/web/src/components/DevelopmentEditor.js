import { defaultMilestones, milestoneAmounts, projectFeeDescription, supportsFeaturePricing } from '../utils/developmentTerms';

export default function DevelopmentEditor({ document, total, onChange, fieldClass, buttonClass, scopeOnly = false, showScope = true }) {
  const customDevelopment = !document.quoteType || document.quoteType === 'project';
  const pricedFeatures = supportsFeaturePricing(document);
  const features = document.projectFeatures || [];
  const projectItemIndex = document.items.findIndex(item => !item.chargeType || item.chargeType === 'one_time');
  const projectItem = document.items[projectItemIndex];
  const projectAmount = projectItem ? Math.round(Number(projectItem.quantity || 0) * Math.round(Number(projectItem.unitPrice || 0) * 100)) / 100 : 0;
  const enteredAmount = Number(projectItem?.quantity) === 1 ? projectItem.unitPrice : projectAmount;
  function setProjectAmount(value) {
    if (!/^\d*(?:\.\d{0,2})?$/.test(value) || Number(value) > 100000000) return;
    if (value.startsWith('.')) value = `0${value}`;
    const item = { ...projectItem, description: projectFeeDescription(projectItem || {}), chargeType: 'one_time', quantity: 1, unitPrice: value };
    onChange({ items: projectItemIndex < 0 ? [item, ...document.items] : document.items.map((entry, index) => index === projectItemIndex ? item : entry) });
  }
  const updateFeature = (index, changes) => onChange({ projectFeatures: features.map((feature, i) => i === index ? { ...feature, ...changes } : feature) });
  const move = (index, direction) => {
    const reordered = [...features];
    [reordered[index], reordered[index + direction]] = [reordered[index + direction], reordered[index]];
    onChange({ projectFeatures: reordered });
  };
  const money = value => new Intl.NumberFormat('en-PH', { style: 'currency', currency: document.currency }).format(value);
  const percentageTotal = (document.paymentMilestones || []).reduce((sum, milestone) => sum + Math.round(Number(milestone.percentage || 0) * 100), 0) / 100;
  return <>
    {!scopeOnly && <section className="grid gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4" aria-label="Project amount and total">
      <h3 className="text-lg font-bold">Project amount</h3>
      <label className="grid gap-2 text-sm font-bold">Project amount ({document.currency})
        <input className={fieldClass} type="text" inputMode="decimal" required disabled={projectItemIndex < 0 && document.items.length >= 100} value={enteredAmount} onChange={event => setProjectAmount(event.target.value)} placeholder="Enter the agreed project price" />
      </label>
      <p className="text-sm text-slate-600">Enter the base project price here. Agreed add-ons and other pricing items are added, then discount and tax are applied. The milestone amounts update automatically from the final total below.</p>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4"><span className="text-sm font-bold">Total project cost used for milestones</span><output className="text-xl font-bold text-[#514568]" aria-label="Total project cost for milestones">{money(total)}</output></div>
      {document.paymentMilestones && <div className="grid gap-3 sm:grid-cols-3" aria-label="Automatic milestone breakdown">{milestoneAmounts(document, total).map(milestone => <div className="rounded-lg border border-slate-200 bg-white p-3" key={milestone.id}><p className="text-sm font-bold">{milestone.name} · {milestone.percentage}%</p><p className="mt-2 text-lg font-bold text-[#514568]">{money(milestone.amount)}</p></div>)}</div>}
    </section>}
    {showScope && <section className="grid gap-4 rounded-lg border border-slate-200 p-4" aria-label="Features & Scope of Work">
      <h3 className="text-lg font-bold">Features &amp; Scope of Work</h3>
      <p className="text-sm text-slate-600">Group related deliverables under a feature and add a sub feature for each deliverable.{pricedFeatures && ' Enter a one-time price for each feature. Use 0 for features with no charge.'}</p>
      {features.map((feature, index) => <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4" key={feature.id}>
        <label className="grid gap-2 text-sm font-bold">{index + 1}. Feature<input className={fieldClass} list="development-feature-categories" required={feature.status !== 'excluded'} maxLength={180} value={feature.category} onChange={event => updateFeature(index, { category: event.target.value })} /></label>
        <label className="grid gap-2 text-sm font-bold">Sub feature<input className={fieldClass} required={feature.status !== 'excluded'} maxLength={300} value={feature.title} onChange={event => updateFeature(index, { title: event.target.value })} /></label>
        {scopeOnly && <label className="grid gap-2 text-sm font-bold">Feature description
          <textarea className={fieldClass} rows={2} maxLength={5000} value={feature.description || ''}
            onChange={event => updateFeature(index, { description: event.target.value })} />
        </label>}
        {(feature.subFeatures || []).map((name, childIndex) => <div className="flex items-end gap-2" key={childIndex}>
          <label className="grid min-w-0 flex-1 gap-2 text-sm font-bold">Sub feature {childIndex + 2}
            <input className={fieldClass} required={feature.status !== 'excluded'} maxLength={300} value={name} onChange={event => updateFeature(index, {
              subFeatures: feature.subFeatures.map((entry, i) => i === childIndex ? event.target.value : entry)
            })} />
          </label>
          <button type="button" className={buttonClass} aria-label={`Remove sub feature ${childIndex + 2} from feature ${index + 1}`} onClick={() => updateFeature(index, {
            subFeatures: feature.subFeatures.filter((_, i) => i !== childIndex)
          })}>Remove</button>
        </div>)}
        <button type="button" className={`${buttonClass} justify-self-start`} disabled={(feature.subFeatures || []).length >= 99}
          onClick={() => updateFeature(index, { subFeatures: [...(feature.subFeatures || []), ''] })}>Add sub feature</button>
        {pricedFeatures && feature.status === 'included' && <label className="grid gap-2 text-sm font-bold">
          Feature {index + 1} price ({document.currency})
          <input className={fieldClass} type="number" min="0" max="100000000" step="0.01" required value={feature.price ?? ''}
            onChange={event => updateFeature(index, { price: event.target.value })} />
        </label>}
        {feature.status === 'excluded' && <p className="text-sm text-slate-600">Excluded from quotation</p>}
        {!customDevelopment && feature.status === 'optional' && <>
          <label className="grid gap-2 text-sm font-bold">Feature {index + 1} add-on price ({document.currency})<input className={fieldClass} type="number" min="0" max="100000000" step="0.01" required value={feature.price} onChange={event => updateFeature(index, { price: event.target.value })} /></label>
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={feature.selected} onChange={event => updateFeature(index, { selected: event.target.checked })} />Feature {index + 1} add-on agreed — include in project total</label>
        </>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} aria-label={`Move feature ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}>Move up</button>
          <button type="button" className={buttonClass} aria-label={`Move feature ${index + 1} down`} disabled={index === features.length - 1} onClick={() => move(index, 1)}>Move down</button>
          <button type="button" className={buttonClass} onClick={() => onChange({ projectFeatures: features.filter((_, i) => i !== index) })}>Remove feature {index + 1}</button>
        </div>
      </div>)}
      <datalist id="development-feature-categories">{[
        'Setup Fee', 'Admin Dashboard', 'Payment Integration', 'Client Dashboard', 'Admin Side', 'Client Side',
        'User Management', 'Booking Management', 'Reports'
      ].map(category => <option key={category} value={category} />)}</datalist>
      <button type="button" className={`${buttonClass} justify-self-start`} disabled={features.length >= 100} onClick={() => onChange({ projectFeatures: [...features, { id: (window.crypto?.randomUUID?.() || `feature-${Date.now()}-${Math.random().toString(36).slice(2)}`), category: 'Admin Dashboard', title: '', description: '', status: 'included', selected: true, price: pricedFeatures || scopeOnly ? '' : 0 }] })}>Add feature / module</button>
    </section>}
    {!scopeOnly && <section className="grid gap-4 rounded-lg border border-slate-200 p-4" aria-label="Project payment milestones">
      <h3 className="text-lg font-bold">Payment milestones</h3>
      <p className="text-sm text-slate-600">Installments divide the total project cost after agreed add-ons, discount, and tax. They are not additional charges. The first milestone controls the payment instructions after signing.</p>
      {!document.paymentMilestones ? <button type="button" className={buttonClass} onClick={() => onChange({ paymentMilestones: defaultMilestones(), initialPaymentPercent: 30 })}>Configure 30%–50%–20% milestones</button> : <>
        {milestoneAmounts(document, total).map((milestone, index) => <div key={milestone.id} className="grid gap-3 rounded-lg bg-slate-50 p-4">
          <label className="grid gap-2 text-sm font-bold">Milestone {index + 1} name<input className={fieldClass} required maxLength={180} value={milestone.name} onChange={event => onChange({ paymentMilestones: document.paymentMilestones.map((entry, i) => i === index ? { ...entry, name: event.target.value } : entry) })} /></label>
          <label className="grid gap-2 text-sm font-bold">Milestone {index + 1} percentage<input className={fieldClass} type="number" min="0" max="100" step="0.01" required value={milestone.percentage} onChange={event => { const paymentMilestones = document.paymentMilestones.map((entry, i) => i === index ? { ...entry, percentage: event.target.value } : entry); onChange({ paymentMilestones, initialPaymentPercent: paymentMilestones[0].percentage }); }} /></label>
          <label className="grid gap-2 text-sm font-bold">Milestone {index + 1} payment description<textarea className={fieldClass} required rows={2} maxLength={2000} value={milestone.description} onChange={event => onChange({ paymentMilestones: document.paymentMilestones.map((entry, i) => i === index ? { ...entry, description: event.target.value } : entry) })} /></label>
          <output className="text-lg font-bold text-[#514568]" aria-label={`Milestone ${index + 1} amount`}>{money(milestone.amount)}</output>
        </div>)}
        <p className={`text-sm font-bold ${percentageTotal === 100 ? 'text-emerald-800' : 'text-rose-800'}`} role="status">Milestone total: {percentageTotal}%. {percentageTotal !== 100 ? 'Percentages must total 100% before saving.' : 'Ready to save.'}</p>
      </>}
    </section>}
  </>;
}
