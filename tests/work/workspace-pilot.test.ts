import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { canOpenOwnerWorkspace, sandboxPilotMode } from '../../src/features/work/workspacePilot';
import { contractorEstimateAddress } from '../../src/features/invoices/invoicePdfAddress';
import type { ContractorConnectedHomeowner, ContractorLocalContact } from '../../src/types';

const a = 'aaaaaaaa-0000-4000-8000-000000000001';
const b = 'aaaaaaaa-0000-4000-8000-000000000002';
const digest = createHash('sha256').update('servsync-workspace-sandbox:' + a).digest('hex');

test('workspace activation and rollback are independent of unrelated contractors', async () => {
  const config = { [digest]: 'workspace' } as const;
  assert.equal(await sandboxPilotMode(a, config), 'workspace');
  assert.equal(await sandboxPilotMode(a.toUpperCase(), config), 'workspace');
  for (const invalid of [b, '', 'not-an-id']) assert.equal(await sandboxPilotMode(invalid, config), 'off');
  assert.equal(await sandboxPilotMode(a, {}), 'off');
});

test('regular Work PDFs select the saved Rental and never fall back to the first property', () => {
  const doc = { contractor_id:a, local_contact_id:b, local_home_id:'rental', homeowner_user_id:null, home_id:null };
  const local = {id:b, contractor_id:a, homes:['first','rental'].map(id => ({
    id, contractor_id:a, local_contact_id:b, address_line1:id + ' road',
  }))} as ContractorLocalContact;
  assert.equal(contractorEstimateAddress(doc, null, local), 'rental road');
  assert.equal(contractorEstimateAddress({...doc,local_home_id:null}, null, local), '');
  assert.equal(contractorEstimateAddress({...doc,contractor_id:b}, null, local), '');
  assert.equal(contractorEstimateAddress({...doc,local_contact_id:a}, null, local), '');
});

test('per-home sharing controls address, label-only, and revoked access in regular Work', () => {
  const doc = {contractor_id:a, homeowner_user_id:b, home_id:'rental', local_home_id:null, local_contact_id:null};
  const connection = { homeowner_user_id:b, status:'active', permissions:{share_address:true, share_home_overview:true},
    homes:[{id:'rental', nickname:'Rental',address_line1:'Do not expose',share_address:false}],
  } as ContractorConnectedHomeowner;
  assert.equal(contractorEstimateAddress(doc, connection), 'Rental');
  assert.equal(contractorEstimateAddress(doc, {...connection,homes:[]}), '');
  assert.equal(contractorEstimateAddress(doc, {...connection,status:'revoked'}), '');
});

test('requires exact owner identity, active owner role and matching draft entitlement', () => {
  const contractor = {id:a, owner_user_id:b};
  const drafts = {canReadDrafts:true, contractorId:a};
  assert.ok(canOpenOwnerWorkspace('workspace',contractor,b,'owner',drafts));
  assert.ok(!canOpenOwnerWorkspace('off',contractor,b,'owner',drafts));
  assert.ok(!canOpenOwnerWorkspace('workspace',contractor,a,'owner',drafts));
  for (const role of ['admin','office','field_tech',null])
    assert.ok(!canOpenOwnerWorkspace('workspace',contractor,b,role,drafts));
  assert.ok(!canOpenOwnerWorkspace('workspace',contractor,b,'owner',{...drafts,contractorId:b}));
  assert.ok(!canOpenOwnerWorkspace('workspace',contractor,b,'owner',{...drafts,canReadDrafts:false}));
});
