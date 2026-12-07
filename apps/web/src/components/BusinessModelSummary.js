import { modelLabels, termLabels, defaultBusinessTerms } from '../utils/businessModels.mjs';
export default function BusinessModelSummary({ document, quotationLayout = false }) {
  if (!document.businessTerms) return null;
  if (quotationLayout) {
    const custom = !document.quoteType || document.quoteType === 'project';
    const hybrid = document.quoteType === 'hybrid';
    const defaults = defaultBusinessTerms('project');
    const standardWarranty = document.businessTerms.warranty === defaults.warranty && document.businessTerms.support === defaults.support;
    return <section className="quotation-model-overview" aria-label="Business model and agreed terms">
      <h2>{modelLabels[document.quoteType || 'project']}</h2>
      <p className="quotation-model-intro">{!custom ? hybrid ? 'A client-owned system with a one-time development or purchase fee and ongoing monthly maintenance.' : document.quoteType === 'subscription' ? 'A customized ZeroOne-owned system with a one-time setup/development fee and recurring subscription.' : 'A ready-made ZeroOne-owned solution with an optional setup fee and recurring subscription.' : standardWarranty ? 'A client-specific system development with client ownership and a 3-month free warranty and support.' : 'A client-specific system development with client ownership, warranty and support as agreed below.'}</p>
      <dl>{[['ownership', 'Software Ownership'], ['paymentStructure', 'Payment Structure'], ['warranty', 'Warranty Period'], ['support', 'Maintenance & Support'], ...(!custom ? [['recurringTerms', hybrid ? 'Maintenance Terms' : 'Subscription Terms']] : [])].map(([key, label]) => <div key={key}><dt>{label}:</dt><dd>{document.businessTerms[key]}</dd></div>)}</dl>
    </section>;
  }
  return <section className="quotation-terms" aria-label="Business model and agreed terms">
    <h2>{modelLabels[document.quoteType]}</h2>
    <p>These client-specific terms govern ownership, warranty and support where a general contract template differs.</p>
    {Object.entries(termLabels).map(([key, label]) => <p key={key}><strong>{label}:</strong> {document.businessTerms[key]}</p>)}
  </section>;
}
