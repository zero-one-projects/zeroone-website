require('dotenv').config({path:require('path').join(__dirname,'../../.env'),quiet:true});
const {sequelize}=require('../config/database');
require('../master-data/schema').migrate().then(()=>console.log('Master Data schema ready. Existing users and billing documents retained.')).catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>sequelize.close());
