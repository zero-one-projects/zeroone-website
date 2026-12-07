const D = require('../finance/db');
const { defaultShares, shares: validateShares } = require('../finance/engine');

async function directory(tx) {
  return D.rows(`SELECT u.id,u.name,o.owner_key FROM users u
    LEFT JOIN owner_profiles o ON o.user_id=u.id WHERE u.role=1 ORDER BY u.id`, {}, tx);
}

function recipients(users, configured) {
  const byKey = new Map(users.map(user => [user.owner_key || `user_${user.id}`, user]));
  const keys = [...Object.keys(defaultShares).filter(key => key !== 'reserve'), ...byKey.keys(), 'reserve'];
  return [...new Set(keys)].filter(key => Object.hasOwn(configured, key) && (key === 'reserve' || byKey.has(key))).map(key => {
    const percentage = configured[key];
    if (key === 'reserve') return { key, name: 'ZeroOne reserve', percentage };
    const user = byKey.get(key);
    return { key, id: user.id, name: user.name, percentage };
  });
}

async function get(tx) {
  const row = await D.one('SELECT revision,shares FROM master_payout_settings WHERE id=1', {}, tx);
  const configured = D.json(row.shares);
  const users = await directory(tx);
  const defaultOwners = users.filter(user => Object.hasOwn(defaultShares, user.owner_key));
  const defaults = Object.fromEntries(defaultOwners.map(user => [user.owner_key, defaultShares[user.owner_key]]));
  defaults.reserve = 100 - Object.values(defaults).reduce((sum, share) => sum + share, 0);
  return { revision: Number(row.revision), recipients: recipients(users, configured || defaults) };
}

async function save(actor, input) {
  const proposed = input.shares;
  if (!proposed || typeof proposed !== 'object' || Array.isArray(proposed) || !Object.hasOwn(proposed, 'reserve')) {
    D.fail('Include ZeroOne reserve in the payout shares.');
  }
  return D.sequelize.transaction(async tx => {
    await D.one('SELECT id FROM master_payout_settings WHERE id=1 FOR UPDATE', {}, tx);
    const previous = await get(tx);
    if (input.revision !== previous.revision) D.fail('Payout shares changed. Reload Users and try again.', 409);
    const users = await directory(tx);
    const valid = users.map(user => user.owner_key || `user_${user.id}`);
    const keys = [...valid.filter(key => Object.hasOwn(proposed, key)), 'reserve'];
    if (Object.keys(proposed).length !== keys.length) D.fail('Choose shareholders from the user directory.');
    const shares = validateShares(proposed, keys);
    const next = { revision: previous.revision + 1, recipients: recipients(users, shares) };
    await D.run('UPDATE master_payout_settings SET shares=:shares,revision=:revision WHERE id=1',
      { shares: JSON.stringify(shares), revision: next.revision }, tx);
    await D.audit(actor, 'master.payout_shares_updated', 'payout_settings', 1, previous, next, 'Master Data payout shares', tx);
    return next;
  });
}

module.exports = { get, save };
