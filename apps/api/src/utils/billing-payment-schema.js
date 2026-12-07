async function migrate() {
  const { DataTypes } = require('sequelize');
  const { sequelize } = require('../config/database');
  const qi = sequelize.getQueryInterface();
  const columns = await qi.describeTable('billing_statements');
  if (!columns.payment_details) await qi.addColumn('billing_statements', 'payment_details', { type: DataTypes.JSON, allowNull: true });
  if (!columns.paid_at) await qi.addColumn('billing_statements', 'paid_at', { type: DataTypes.DATE(3), allowNull: true });
  if (!columns.paid_by) await qi.addColumn('billing_statements', 'paid_by', { type: DataTypes.STRING(180), allowNull: true });
}
module.exports = { migrate };
