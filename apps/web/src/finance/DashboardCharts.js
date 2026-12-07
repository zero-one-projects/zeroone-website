const titles = {
  collections: 'Monthly Collections',
  revenue: 'Revenue by Project',
  expenses: 'Approved Project Expenses',
  profitability: 'Project Profitability',
  receivables: 'Outstanding Receivables',
  reserve: 'Company Reserve Allocations'
};
export default function DashboardCharts({
  charts = {},
  currency = 'PHP'
}) {
  return <div className="finance-dashboard-grid">{Object.entries(titles).map(([key, title]) => {
      const rows = charts[key] || [],
        maximum = Math.max(1, ...rows.map(r => Math.abs(Number(r.value))));
      return <section className="finance-card" key={key}><h2>{title}</h2>{key === 'profitability' && <p>Posted revenue less approved project expenses.</p>}{key === 'revenue' && <p>Posted revenue only.</p>}{rows.length ? <div className="finance-chart" role="img" aria-label={`${title} in ${currency}`}>{rows.map((row, index) => <div className="finance-chart-row" key={index}><span title={row.label}>{row.label}</span><div className="finance-chart-track"><div style={{
                width: `${Math.abs(Number(row.value)) / maximum * 100}%`,
                background: Number(row.value) < 0 ? '#c24159' : undefined
              }} /></div><strong>{new Intl.NumberFormat('en-PH', {
                style: 'currency',
                currency
              }).format(Number(row.value))}</strong></div>)}</div> : <p className="finance-empty">No records in this period.</p>}</section>;
    })}</div>;
}
