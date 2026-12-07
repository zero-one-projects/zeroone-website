async function migrate() {
  const { sequelize } = require('../config/database');
  const qi = sequelize.getQueryInterface();
  if (!(await qi.describeTable('clients')).registration) await qi.addColumn('clients', 'registration', { type: require('sequelize').DataTypes.JSON, allowNull: true });
  if (!(await qi.describeTable('clients')).deleted_at) await qi.addColumn('clients', 'deleted_at', { type: require('sequelize').DataTypes.DATE, allowNull: true });
  await require('./client-sections').migrate();
}
module.exports = { migrate };
