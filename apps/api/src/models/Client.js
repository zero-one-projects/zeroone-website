const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

module.exports = sequelize.define('Client', {
  id: { type: DataTypes.STRING(64), primaryKey: true },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  billingProfile: {type:DataTypes.JSON,allowNull:true,field:'billing_profile'},
  registration: { type: DataTypes.JSON, allowNull: true },
  type: { type: DataTypes.STRING(20), allowNull: false },
  contractStartedOn: { type: DataTypes.DATEONLY, allowNull: true },
  subscriptionSolution: { type: DataTypes.STRING(20), allowNull: true },
  clientName: { type: DataTypes.STRING(180), allowNull: false },
  clientEmail: { type: DataTypes.STRING(180), allowNull: false },
  contactPerson: { type: DataTypes.STRING(180), allowNull: false, defaultValue: '' },
  clientAddress: { type: DataTypes.TEXT, allowNull: false }
}, { tableName: 'clients', underscored: true, paranoid: true });
