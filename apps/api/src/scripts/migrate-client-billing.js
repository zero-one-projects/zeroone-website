require('dotenv').config({path:require('path').resolve(__dirname,'../../.env')});
const {sequelize}=require('../config/database');
require('../utils/client-billing-schema').migrate().then(()=>console.log('Client-based billing migration completed. Statement amounts, documents, links and payment records were retained.')).catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>sequelize.close());
