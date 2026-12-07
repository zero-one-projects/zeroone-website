const D=require('../finance/db');
const {clientId}=require('./client-records');
const labels={project:'Custom Development',solutions:'Subscription-Based Solutions',subscription:'Custom Subscription System',hybrid:'Hybrid Solutions'};
async function migrate(){await D.run('CREATE TABLE IF NOT EXISTS client_section_aliases (identity_id CHAR(64) PRIMARY KEY, client_id VARCHAR(64) NOT NULL, created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(client_id) REFERENCES clients(id)) ENGINE=InnoDB');}
async function resolve(type,name,email,transaction){const id=clientId(type,name,email);return(await D.one('SELECT client_id FROM client_section_aliases WHERE identity_id=:id',{id},transaction))?.client_id||id;}
async function matches(client,document,transaction){if(document.existingClientId)return document.existingClientId===client.id;const type=['pos','sync_court'].includes(document.quoteType)?'solutions':document.quoteType||'project';return await resolve(type,document.clientName,document.clientEmail,transaction)===client.id;}
async function claim(identityId,canonicalId,tx){
 await D.run('INSERT IGNORE INTO client_section_aliases(identity_id,client_id) VALUES (:identity,:client)',{identity:identityId,client:canonicalId},tx);
 const alias=await D.one('SELECT client_id FROM client_section_aliases WHERE identity_id=:id FOR UPDATE',{id:identityId},tx);
 if(alias.client_id!==canonicalId)D.fail('This client already exists in the destination section. Review the existing record; records are not merged automatically.',409);
}
async function transfer(id,input,actor){
 if(!/^[a-f0-9]{64}$/.test(id)||!labels[input.targetType]||input.confirmed!==true||!labels[input.fromType])D.fail('Choose the destination section and confirm the transfer.');
 const {Client,Quotation}=require('../models');
 return D.sequelize.transaction({logging:false},async tx=>{
  const saved=await Client.findAll({paranoid:false,transaction:tx,lock:tx.LOCK.UPDATE,logging:false});
  let client=saved.find(c=>c.id===id);
  const aliases=await D.rows('SELECT * FROM client_section_aliases',{},tx);
  if(!client){
   const quotes=await Quotation.findAll({transaction:tx,logging:false});
   const group=require('./client-records').clientRecords(quotes,input.fromType,'',saved,aliases).find(c=>c.id===id);
   if(!group)D.fail('Client record not found.',404);
   client=await Client.create({id,type:input.fromType,clientName:group.clientName,clientEmail:group.clientEmail||'',contactPerson:group.contactPerson||'',clientAddress:group.clientAddress||'',isActive:group.isActive,contractStartedOn:group.contractStartedOn||null,billingProfile:group.billingProfile||null},{transaction:tx,logging:false});
  }
  if(client.deletedAt)D.fail('Client record not found.',404);
  if(client.type!==input.fromType)D.fail('This client has already moved. Refresh its record before trying again.',409);
  if(client.type===input.targetType)D.fail('Choose a different client section.');
  const destination=clientId(input.targetType,client.clientName,client.clientEmail);
  const duplicate=saved.find(c=>c.id!==client.id&&(c.id===destination||c.type===input.targetType&&clientId(c.type,c.clientName,c.clientEmail)===destination));
  if(duplicate)D.fail('A record for this client already exists in the destination section. Review it before transferring.',409);
  let systemId=input.systemId||null;
  if(input.targetType==='solutions'&&!systemId)D.fail('Choose a subscription-based solution for the destination.');
  if(systemId){const system=await D.one('SELECT id,category FROM subscription_systems WHERE id=:id',{id:systemId},tx);if(!system||!['solutions','subscription'].includes(input.targetType)||system.category!==(input.targetType==='solutions'?'subscription':'custom'))D.fail('Choose a system belonging to the destination section.');}
  await claim(client.id,client.id,tx);await claim(clientId(client.type,client.clientName,client.clientEmail),client.id,tx);await claim(destination,client.id,tx);
  const before=client.toJSON();
  const profile=client.billingProfile?{...client.billingProfile}:null;
  if(profile){delete profile.systemId;if(systemId)profile.systemId=systemId;}
  await client.update({type:input.targetType,subscriptionSolution:systemId,billingProfile:profile|| (systemId?{systemId}:null)},{transaction:tx,logging:false});
  await D.audit(actor,'client.section_transfer','client',client.id,{type:before.type,billingProfile:before.billingProfile,subscriptionSolution:before.subscriptionSolution},{type:client.type,billingProfile:client.billingProfile,subscriptionSolution:client.subscriptionSolution},D.text(input.reason||'Client classification corrected','transfer reason',1000)+' — saved quotations, contracts, bills, payment history and Finance links retained',tx);
  return{client:client.toJSON(),message:`Client transferred to ${labels[client.type]}.`};
 });
}
module.exports={migrate,resolve,matches,claim,transfer,labels};
