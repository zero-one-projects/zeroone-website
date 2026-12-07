const { Sequelize } = require('sequelize');

const sequelize = new Sequelize(
  require('./workspace').current().database,
  process.env.DB_USER || 'root',
  process.env.DB_PASSWORD || '',
  {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    dialect: 'mysql',
    logging: process.env.NODE_ENV === 'development' ? console.log : false
  }
);

module.exports = {
  sequelize
};
