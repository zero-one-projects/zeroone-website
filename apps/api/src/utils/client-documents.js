const crypto = require('crypto');
const D = require('../finance/db');
const { Client } = require('../models');
const sourceKey = clientId => `CLIENT:${clientId}:HISTORICAL_CONTRACT_REFERENCE`;
const validClient = value => /^[a-f0-9]{64}$/.test(value || '');
async function list(clientId) {
  if (!validClient(clientId)) return [];
  const client = await Client.findByPk(clientId, { attributes: ['registration'], logging: false });
  const registrationFileId = client?.registration?.contractFileId || null;
  const files = await D.rows(`SELECT f.id,f.name,f.mime,f.sha256,OCTET_LENGTH(f.data) byte_length,f.created_at,
      p.id AS project_id,COALESCE(p.title,legacy.title) AS project_title
    FROM finance_source_documents d JOIN finance_files f ON f.id=d.file_id
    LEFT JOIN finance_source_documents contract ON contract.file_id=f.id AND contract.source_key LIKE 'PROJECT:%:CONTRACT'
    LEFT JOIN finance_projects p ON p.id=SUBSTRING_INDEX(SUBSTRING_INDEX(contract.source_key, ':', 2), ':', -1) AND p.client_id=:clientId
    LEFT JOIN finance_projects legacy ON legacy.manual_client_id=:clientId AND f.id=:registrationFileId
    WHERE d.source_key=:source ORDER BY f.created_at DESC,f.id DESC`, { clientId, registrationFileId, source: sourceKey(clientId) });
  return files.map(file => ({
    id: file.id, fileName: file.name, mime: file.mime, sha256: file.sha256, projectTitle: file.project_title || null,
    byteLength: Number(file.byte_length), createdAt: file.created_at,
    ...(client?.registration?.contractFileId === file.id ? client.registration.method === 'in_person' ? { purpose: 'in_person_contract', signatureStatus: 'signed_in_person', signedOn: client.registration.signedOn, signerName: client.registration.signerName } : { purpose: 'existing_agreement_contract', signatureStatus: 'not_verified' } : file.project_id ? { purpose: 'project_contract', signatureStatus: 'not_verified' } : { purpose: 'historical_contract_reference', signatureStatus: 'pending' }),
    downloadPath: `/api/admin/clients/${clientId}/documents/${file.id}`
  }));
}
async function download(clientId, fileId) {
  if (!validClient(clientId) || !/^[a-f0-9-]{36}$/i.test(fileId || '') || !await Client.findByPk(clientId, { attributes: ['id'], logging: false })) D.fail('Client document not found.', 404);
  const file = await D.one('SELECT f.* FROM finance_source_documents d JOIN finance_files f ON f.id=d.file_id WHERE d.source_key=:source AND f.id=:file', { source: sourceKey(clientId), file: fileId });
  if (!file) D.fail('Client document not found.', 404);
  if (file.mime !== 'application/pdf' || crypto.createHash('sha256').update(file.data).digest('hex') !== file.sha256) D.fail('Client document could not be verified.', 409);
  return file;
}
module.exports = { sourceKey, list, download };
