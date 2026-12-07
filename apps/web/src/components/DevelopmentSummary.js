import { milestoneAmounts, isDevelopment, visibleProjectFeatures } from '../utils/developmentTerms';
import { quotationTotals } from '../utils/quotation';

export default function DevelopmentSummary({ document, scopeOnly = false, paymentsOnly = false, firstFeatureAmount, featureAmounts }) {
  const money = value => new Intl.NumberFormat('en-PH', { style: 'currency', currency: document.currency || 'PHP' }).format(value);
  const features = visibleProjectFeatures(document);
  const categories = [...new Set(features.map(feature => feature.category))];
  return <>
    {!paymentsOnly && features.length > 0 && <section className="quotation-terms development-scope" aria-label="Agreed features and scope of work">
      <h2>Features &amp; Scope of Work</h2>
      {categories.map((category, index) => {
        const group = features.filter(feature => feature.category === category);
        const headingAmount = (index === 0 ? firstFeatureAmount : undefined)
          ?? (group.length === 1 ? featureAmounts?.get(group[0].id) : undefined);
        return <div key={category}>
          {headingAmount === undefined ? <h3>{category}</h3> : <div className="quotation-feature-price">
            <h3>{category}</h3>
            <span className="quotation-item-amount">{headingAmount}</span>
          </div>}
          {group.map(feature => {
            const subFeatureAmount = group.length > 1 ? featureAmounts?.get(feature.id) : undefined;
            return <div className="development-feature" key={feature.id}>
              <div className={subFeatureAmount === undefined ? undefined : 'quotation-feature-price'}>
                <p><span className="font-normal">{feature.title}</span>{feature.status === 'optional' && (feature.selected ? ' · Optional Add-On — Agreed' : ' · Optional Add-On — Not included')}</p>
                {subFeatureAmount !== undefined && <span className="quotation-item-amount">{subFeatureAmount}</span>}
              </div>
              {feature.description && <p>{feature.description}</p>}
              {feature.subFeatures?.length > 0 && <ul className="list-disc pl-5">{feature.subFeatures.map((name, subIndex) => <li key={subIndex}>{name}</li>)}</ul>}
              {feature.status === 'optional' && <p>{money(feature.price)}{feature.selected ? ' · Included in one-time total' : ' · Excluded from one-time total and agreed deliverables'}</p>}
            </div>;
          })}
        </div>;
      })}
    </section>}
    {!scopeOnly && isDevelopment(document) && <section className="quotation-terms development-milestones" aria-label="Agreed payment milestones">
      <h2>Payment milestones</h2>
      <p>Installments of the total project cost; these amounts are not additional charges.</p>
      <table className="contract-data"><thead><tr><th>Milestone</th><th>Percentage</th><th>Amount</th><th>Payment due</th></tr></thead><tbody>{milestoneAmounts(document, quotationTotals(document).total).map(milestone => <tr key={milestone.id}><td>{milestone.name}</td><td>{milestone.percentage}%</td><td>{money(milestone.amount)}</td><td>{milestone.description}</td></tr>)}</tbody></table>
      <p>Development proceeds after administrator confirmation of the signed agreement and verification of the required upfront payment. Changes to agreed scope or pricing require a separately approved quotation or addendum.</p>
    </section>}
  </>;
}
