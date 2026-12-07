require('dotenv').config({path:require('path').resolve(__dirname,'../../.env')});
const crypto = require('crypto');
const { User } = require('../models');
const { run, one, sequelize } = require('../finance/db');
const owners = [['alriza','admin@zerooneitinc.com','Alriza Palahuddin','Treasurer / Office Admin','Admin'],['paul','ceo@zerooneitinc.com','Paul John Peligro','CEO','Programmer 1'],['khalid','bdtech@zerooneitinc.com','Al Khalid Palahuddin','Corporate Secretary','Programmer 2']];
(async()=>{
  await require('../finance/schema').migrate();
  for(const [key,email,name,title,role] of owners){
    const savedOwner = await one('SELECT user_id FROM owner_profiles WHERE owner_key=:key',{key});
    const [user] = savedOwner ? [await User.findByPk(savedOwner.user_id,{logging:false})] : await User.findOrCreate({where:{email},defaults:{name,role:1,isActive:false,passwordSalt:crypto.randomBytes(16).toString('hex'),passwordHash:await require('bcryptjs').hash(crypto.randomBytes(64).toString('hex'),12)},logging:false});
    const binding = await one('SELECT * FROM owner_profiles WHERE owner_key=:key OR user_id=:user',{key,user:user.id});
    if(binding && (binding.owner_key!==key || binding.user_id!==user.id)) throw new Error('Conflicting owner account binding; migration stopped.');
    await run('INSERT IGNORE INTO owner_profiles(user_id,owner_key,corporate_title,project_role) VALUES (:user,:key,:title,:role)',{user:user.id,key,title,role});
    console.log(`${key}: existing/new account linked; ${user.isActive?'active':'secure password setup required'}`);
  }
  console.log('Finance migrations completed. No historical balances, payments or journals were created.');
})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>sequelize.close());
