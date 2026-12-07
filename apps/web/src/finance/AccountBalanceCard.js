const money = (value, currency) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: currency || 'PHP' }).format(Number(value || 0));
export default function AccountBalanceCard({ account: row }) {
  const reserved = Number(row.reserved_balance || 0);
  const verified = row.reported_balance !== null && row.reported_balance !== undefined;
  return <article>
    <span>{row.name} · {row.currency}</span>
    <p>{reserved > 0 ? 'Available after pending allocations' : verified && row.balance_source !== 'transactions' ? 'Reported balance' : 'Recorded book balance'}</p>
    <strong>{money(row.available_balance ?? row.current_balance, row.currency)}</strong>
    {reserved > 0 && <><p>Recorded balance: {money(row.current_balance, row.currency)}</p><p>Reserved for pending team allocations: {money(reserved, row.currency)}</p></>}
    {verified ? <p>{row.balance_source === 'transactions' ? 'Bank reference balance' : 'Reported balance'} as of: {String(row.balance_date || '').slice(0, 10)}{row.balance_source === 'transactions' ? ` · ${money(row.reported_balance, row.currency)}` : ''}</p> : <p>Actual balance not yet verified against a bank statement or cash count.</p>}
    {Number(row.replenish_target) > 0 && <><p>Replenishment target: {money(row.replenish_target, row.currency)}</p><p>Projected after replenishment: <b>{money(row.expected_balance, row.currency)}</b></p></>}
    <p>Last updated: {new Date(row.updated_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}</p>
  </article>;
}
