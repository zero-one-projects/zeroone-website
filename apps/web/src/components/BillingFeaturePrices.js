export function featureTotal(features) {
  const cents = features.reduce((sum, feature) => sum + Math.round(Number(feature.price || 0) * 100), 0);
  return (cents / 100).toFixed(2);
}

export default function BillingFeaturePrices({ features, currency, onChange, fieldClass, disabled }) {
  return <div className="grid gap-3 rounded-lg border border-slate-200 p-4 text-sm">
    <p className="text-slate-600">Enter prices in {currency}. Leave a price blank for features included at no extra charge.</p>
    {features.map((feature, index) => <label key={feature.id} className="grid items-center gap-2 sm:grid-cols-[1fr_12rem]">
      <span className="break-words"><strong>{index + 1}. {feature.category}</strong> · {feature.title}</span>
      <input type="number" className={fieldClass} min="0" max="100000000" step="0.01" placeholder="0.00"
        disabled={disabled} value={feature.price ?? ''} onChange={event => onChange({
          projectFeatures: features.map(item => item.id === feature.id ? { ...item, price: event.target.value } : item)
        })} />
    </label>)}
  </div>;
}
