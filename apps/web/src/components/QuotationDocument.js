import { recurringFeeLabel, defaultBillingRule } from '../utils/businessModels.mjs';
import BusinessModelSummary from './BusinessModelSummary';
import ElectronicAcceptanceTerms from './ElectronicAcceptanceTerms';
import DevelopmentSummary from './DevelopmentSummary';
import { featureCharges, visibleProjectFeatures } from '../utils/developmentTerms';
import PosUpgradeTerms from './PosUpgradeTerms';
import HardwareTerms from './HardwareTerms';
import MonthlySubscriptionSummary from './MonthlySubscriptionSummary';
import { quotationItemDescription, quotationTotals } from '../utils/quotation';
import quotationLogo from '../assets/landing/Newlogo.png';

function formatDate(value) {
  if (!value) return '—';
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', { month: 'long', day: '2-digit', year: 'numeric' });
}

export default function QuotationDocument({ document, reference }) {
  const customDevelopment = !document.quoteType || document.quoteType === 'project';
  const scopeInDescription = visibleProjectFeatures(document).length > 0;
  const totals = quotationTotals(document);
  const projectFeeIndex = customDevelopment && scopeInDescription ? document.items.findIndex(item =>
    (!item.chargeType || item.chargeType === 'one_time') && quotationItemDescription(item, document) === 'Project fee'
  ) : -1;
  const money = (value) => `${document.currency} ${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: customDevelopment ? 2 : Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2
  }).format(value)}`;

  const charges = featureCharges(document);
  const featureAmounts = new Map(charges.filter(feature => feature.status === 'included')
    .map(feature => [feature.id, money(feature.amount)]));

  const pricingSummary = (
    <div className="quotation-summary">
        <p className="quotation-timeline">{document.timeline && <>Timeline: &nbsp;{document.timeline}</>}</p>
        <dl>
          {(Number(document.discount) > 0 || Number(document.taxRate) > 0) && <><dt>Subtotal:</dt><dd>{money(totals.subtotal)}</dd></>}
          {Number(document.discount) > 0 && <><dt>Discount:</dt><dd>−{money(Number(document.discount))}</dd></>}
          {Number(document.taxRate) > 0 && <><dt>Tax ({document.taxRate}%):</dt><dd>{money(totals.tax)}</dd></>}
          <dt className="quotation-grand-total">{customDevelopment ? 'Total Project Cost:' : totals.hasRecurring ? 'One-time total:' : 'Total:'}</dt><dd className="quotation-grand-total">{money(totals.total)}</dd>
          {totals.hasRecurring && <>{Number(document.taxRate) > 0 && <><dt>{recurringFeeLabel(document)} subtotal:</dt><dd>{money(totals.recurringSubtotal)}</dd><dt>{recurringFeeLabel(document)} tax:</dt><dd>{money(totals.recurringTax)}</dd></>}<dt className="quotation-grand-total">{document.billingPeriod === 'yearly' ? 'Yearly' : 'Monthly'} {recurringFeeLabel(document)} Total:</dt><dd className="quotation-grand-total">{document.currency === 'PHP' ? `₱${new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 }).format(totals.recurringTotal)}` : money(totals.recurringTotal)}/{document.billingPeriod === 'yearly' ? 'year' : 'month'}</dd></>}
        </dl>
      </div>
  );

  return (
    <section className="quotation-paper quotation-paper-arranged" aria-label="Quotation preview">
      <header className="quotation-letterhead">
        <div className="quotation-issuer">
          <div className="quotation-brand">
            <img className="quotation-logo" src={quotationLogo} alt="ZeroOne Information Technology Inc." />
          </div>
          <p className="quotation-company-name">Zero One Information Technology Inc.</p>
          <p>Zone 12, Alta Tierra, Tiguma</p>
          <p>Pagadian City, Zamboanga del Sur</p>
          <p>info@zerooneitinc.com | +63 919 079 7137</p>
          <p>TIN &amp; Branch Code: 801-375-987-00000</p>
        </div>
        <div className="quotation-reference">
          <h2>QUOTATION</h2>
          {document.quoteType && document.quoteType !== 'project' && <p>{document.quoteType === 'pos' ? 'Cloud-Based POS System' : document.quoteType === 'sync_court' ? 'Sync Court Subscription' : document.quoteType === 'hybrid' ? 'Hybrid Solutions' : 'Custom Subscription System'}</p>}
          <p><strong>Quotation No.</strong> {reference || 'DRAFT'}</p>
          <p><strong>DATE</strong> {formatDate(document.issuedOn)}</p>
          <p className="quotation-expiry">Valid until {formatDate(document.validUntil)}</p>
        </div>
      </header>

      <div className="quotation-recipient">
        <div><p><strong>Prepared For:</strong> {document.clientName || 'Client name'}</p>
          {document.clientAddress && <p className="quotation-client-detail">{document.clientAddress}</p>}
          {document.clientEmail && <p className="quotation-client-detail">{document.clientEmail}</p>}
        </div>
        <p className="quotation-purpose"><strong>Project:</strong> {document.title || 'Project title'}</p>
        {document.existingProjectTitle && <p className="quotation-purpose"><strong>Upgrade for</strong> {document.existingProjectTitle}</p>}
      </div>

      <table className="quotation-description-table">
        <thead><tr><th>Description</th><th>Amount</th></tr></thead>
        <tbody>
          {scopeInDescription && <tr><td className="quotation-scope-cell" colSpan={2}>
            <DevelopmentSummary document={document} scopeOnly featureAmounts={featureAmounts}
              firstFeatureAmount={projectFeeIndex >= 0 ? money(totals.amounts[projectFeeIndex]) : undefined} />
          </td></tr>}
          {document.items.map((item, index) => {
            const feeInScope = index === projectFeeIndex;
            const description = quotationItemDescription(item, document);
            const hideSetupFee = item.chargeType === 'setup' && totals.amounts[index] === 0
              && /^(?:one-time )?setup fee$/i.test(description.trim());
            if ((hideSetupFee && !item.scope?.length)
              || (feeInScope && Number(item.quantity) === 1 && !item.scope?.length)
              || (item.chargeType === 'recurring' && item.subscriptionRole === 'additional' && totals.amounts[index] === 0)) return null;
            return <tr key={index}>
            <td colSpan={feeInScope || hideSetupFee ? 2 : undefined} className={hideSetupFee ? 'quotation-scope-cell' : undefined}>
              {!feeInScope && !hideSetupFee && <p className="quotation-item-title">{item.chargeType === 'recurring' && item.subscriptionRole === 'current' && item.description?.trim().toLowerCase() === 'current subscription' ? (document.billingPeriod === 'yearly' ? 'Base Yearly Subscription' : 'Base Monthly Subscription') : description}</p>}
              {item.chargeType && !['one_time', 'setup', 'recurring'].includes(item.chargeType) && <p className="quotation-item-quantity">{item.chargeType === 'milestone' ? 'Milestone payment' : item.chargeType === 'hardware' ? 'Hardware · one-time' : 'Additional feature · one-time'}</p>}
              {!hideSetupFee && Number(item.quantity) !== 1 && <p className="quotation-item-quantity">{item.quantity} × {money(Number(item.unitPrice) || 0)}</p>}
              {item.scope?.length > 0 && <ul className="quotation-scope">{item.scope.map((group, groupIndex) => (
                <li key={groupIndex}>
                  <p className="quotation-scope-title">{group.title}</p>
                  {group.details && <p className="quotation-scope-details">{group.details}</p>}
                </li>
              ))}</ul>}
            </td>
            {!feeInScope && !hideSetupFee && <td className="quotation-item-amount">{money(totals.amounts[index])}{item.chargeType === 'recurring' && <small className="block text-xs">/ {document.billingPeriod === 'yearly' ? 'year' : 'month'}</small>}</td>}
          </tr>;
        })}
          {charges.filter(feature => feature.status === 'optional').map(feature => <tr key={feature.id}>
            <td>{feature.title} · Agreed optional add-on</td>
            <td className="quotation-item-amount">{money(feature.amount)}</td>
          </tr>)}
        </tbody>
      </table>

      {pricingSummary}
      {customDevelopment ? <DevelopmentSummary document={document} paymentsOnly /> : <section className="quotation-terms development-milestones quotation-billing-schedule" aria-label="Billing and payment schedule">
        <h2>Billing &amp; Payment Terms</h2>
        <p>One-time charges and recurring fees are billed separately.</p>
        <table><thead><tr><th>Charge Type</th><th>Amount</th><th>Billing / Payment Due</th></tr></thead><tbody>
          <tr><td>One-time charges</td><td>{money(totals.total)}</td><td>{document.contractDetails?.paymentTerms || 'According to the signed payment terms.'}</td></tr>
          {totals.hasRecurring && <tr><td>{recurringFeeLabel(document)}</td><td>{money(totals.recurringTotal)} / {document.billingPeriod === 'yearly' ? 'year' : 'month'}</td><td>{document.contractDetails?.billingCommencement || defaultBillingRule(document.quoteType)}</td></tr>}
          {document.contractDetails?.initialBillingTerms && <tr><td>Initial billing arrangements</td><td>As agreed</td><td>{document.contractDetails.initialBillingTerms}</td></tr>}
        </tbody></table>
      </section>}
      <BusinessModelSummary document={document} quotationLayout />
      {!customDevelopment && <ElectronicAcceptanceTerms document={document} />}<PosUpgradeTerms document={document} /><HardwareTerms document={document} />
      {document.notes && <div className="quotation-terms"><h3>Notes / payment terms</h3><p>{document.notes}</p></div>}
      {customDevelopment && totals.hasRecurring && !document.monthlySubscription && document.contractDetails?.billingCommencement && <div className="quotation-terms"><h3>{document.quoteType === 'hybrid' ? 'Maintenance billing commencement' : 'Subscription billing commencement'}</h3><p>{document.contractDetails.billingCommencement}</p><p>One-time charges are separate from recurring charges.</p></div>}
      {customDevelopment && document.contractDetails?.paymentTerms && <section className="quotation-terms"><h3>Payment terms</h3><p>{document.contractDetails.paymentTerms}</p></section>}
      <MonthlySubscriptionSummary document={document} />
      <footer className="quotation-document-end">*** NOTHING FOLLOWS ***</footer>
    </section>
  );
}
