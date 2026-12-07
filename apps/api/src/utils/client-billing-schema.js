const {
  DataTypes
} = require('sequelize');
const {
  sequelize
} = require('../config/database');
async function migrate() {
  await require('./client-directory-schema').migrate();
  const qi = sequelize.getQueryInterface(),
    cc = await qi.describeTable('clients'),
    bc = await qi.describeTable('billing_statements');
  if (!cc.billing_profile) await qi.addColumn('clients', 'billing_profile', {
    type: DataTypes.JSON,
    allowNull: true
  });
  if (!bc.client_id) await qi.addColumn('billing_statements', 'client_id', {
    type: DataTypes.STRING(64),
    allowNull: true,
    references: {
      model: 'clients',
      key: 'id'
    }
  });
  if (!bc.billing_key) await qi.addColumn('billing_statements', 'billing_key', {
    type: DataTypes.STRING(64),
    allowNull: true
  });
  const {
      Client,
      Quotation,
      BillingStatement
    } = require('../models'),
    {
      key,
      typeOf,
      normalize
    } = require('./client-billing'),
    {
      clientId
    } = require('./client-records');
  const clients = await Client.findAll({
      logging: false
    }),
    quotes = await Quotation.findAll({
      paranoid: false,
      logging: false
    }),
    bills = await BillingStatement.findAll({
      logging: false
    });
  for (const bill of bills) {
    const patch = {};
    if (!bill.billingKey) patch.billingKey = bill.quotationId ? key(['quote', bill.quotationId, 'monthly', bill.period]) : key(['legacy', bill.id]);
    if (!bill.clientId) {
      const q = quotes.find(q => q.id === bill.quotationId),
        quoteClientId = q ? await require('./client-sections').resolve(typeOf(q.document),q.document.clientName,q.document.clientEmail) : null,
        match = q ? clients.filter(c => c.id === quoteClientId) : clients.filter(c => normalize(c.clientName) === normalize(bill.document.clientName) && normalize(c.clientEmail) === normalize(bill.document.clientEmail));
      if (match.length === 1) patch.clientId = match[0].id;
    }
    if (Object.keys(patch).length) await bill.update(patch, {
      logging: false
    });
  }
  const indexes = await qi.showIndex('billing_statements');
  if (!indexes.some(i => i.name === 'billing_source_key_unique')) await qi.addIndex('billing_statements', ['billing_key'], {
    unique: true,
    name: 'billing_source_key_unique'
  });
  for (const index of indexes) if (index.unique && index.fields.map(f => f.attribute).join(',') === 'quotation_id,period') await qi.removeIndex('billing_statements', index.name);
}
module.exports = {
  migrate
};
