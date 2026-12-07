const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
module.exports = sequelize.define('BillingStatement', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  paidAt: { type: DataTypes.DATE(3), allowNull: true, field: 'paid_at' },
  paymentDetails: { type: DataTypes.JSON, allowNull: true, field: 'payment_details' },
  paidBy: { type: DataTypes.STRING(180), allowNull: true, field: 'paid_by' },
  clientId:{type:DataTypes.STRING(64),allowNull:true,field:'client_id'},
  billingKey:{type:DataTypes.STRING(64),allowNull:true,field:'billing_key'},
  shareToken: { type: DataTypes.STRING(64), allowNull: true, unique: true, field: 'share_token' },
  quotationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'quotation_id' },
  emailSentAt: { type: DataTypes.DATE(3), allowNull: true, field: 'email_sent_at' },
  emailSentTo: { type: DataTypes.STRING(180), allowNull: true, field: 'email_sent_to' },
  period: { type: DataTypes.STRING(7), allowNull: false },
  document: { type: DataTypes.JSON, allowNull: false }
}, { tableName: 'billing_statements', underscored: true,
  indexes: [{ unique: true, name: 'billing_source_key_unique', fields: ['billing_key'] }] });
