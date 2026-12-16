import assert from 'node:assert/strict';
import { expenseDiscoveryTarget, expensePreviewEnabled, isOwnerPlanPreview, isWorkPreview, ownerWorkTarget } from '../../config/ownerWorkTarget';
import test from 'node:test';
import { canOpenOwnerWorkspace, ownerWorkLanding, ownerWorkspaceMode } from '../../src/features/work/workspacePilot';
import { contractorEstimateAddress } from '../../src/features/invoices/invoicePdfAddress';
import type { ContractorConnectedHomeowner, ContractorLocalContact } from '../../src/types';

const a = 'aaaaaaaa-0000-4000-8000-000000000001';
const b = 'aaaaaaaa-0000-4000-8000-000000000002';

test('web builds require the intended environment and backend, plus existing session entitlement', () => {
  const branch = 'codex/core-web-pilot-1213';
  const live = 'https://uqgtheclhxqlnjpfmheq.supabase.co';
  const sandbox = 'https://zpzdkoaubyjtsomccxya.supabase.co';
  assert.equal(ownerWorkTarget('production', undefined, live), live);
  assert.equal(ownerWorkTarget('preview', branch, sandbox), sandbox);
  assert.equal(ownerWorkTarget('preview', 'codex/work-home-1214', sandbox), sandbox);
  assert.equal(ownerWorkTarget('preview', 'codex/work-home-1214', live), '');
  assert.equal(ownerWorkTarget('preview', branch, live), '');
  assert.equal(ownerWorkTarget('preview', 'other', sandbox), '');
  assert.equal(ownerWorkTarget('production', branch, sandbox), '');
  assert.equal(ownerWorkTarget(undefined, branch, live), '');
  for (const url of [live, sandbox]) {
    assert.equal(ownerWorkspaceMode(true, url, url), 'workspace');
    assert.equal(ownerWorkspaceMode(false, url, url), 'off');
    assert.equal(ownerWorkspaceMode(true, url, ''), 'off');
  }
  assert.equal(ownerWorkspaceMode(true, undefined, undefined), 'off');
  assert.equal(ownerWorkspaceMode(true, sandbox, live), 'off');
});

test('each eligible owner sees their own workspace without an account list', () => {
  for (const [id, user] of [[a,b],[b,a]]) {
    assert.ok(canOpenOwnerWorkspace('workspace', {id, owner_user_id:user}, user, 'owner', {canReadDrafts:true, contractorId:id}));
  }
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

test('owner Work, Practice resume and reloaded draft destinations have a single landing', () => {
  assert.equal(ownerWorkLanding(true,'work','overview','list',false), 'all');
  assert.equal(ownerWorkLanding(true,'work','drafts','list',true), 'drafts');
  assert.equal(ownerWorkLanding(true,'work','new_jobs','draft_job',false), 'drafts');
  assert.equal(ownerWorkLanding(true,'work','new_jobs','draft_job',true), null);
  assert.equal(ownerWorkLanding(true,'work','open_jobs','detail',false), null);
  for (const route of ['templates','custom_pricing','service_agreements','new_estimates','open_estimates','open_jobs']) {
    assert.equal(ownerWorkLanding(true,'work',route,'list',false), null);
  }
  for (const route of ['overview','drafts','new_jobs']) {
    assert.equal(ownerWorkLanding(false,'work',route,'list',false), null);
    assert.equal(ownerWorkLanding(true,'financials',route,'list',false), null);
  }
});

test('the original Sandbox branch stays Preview-only', () => {
  const sandbox = 'https://zpzdkoaubyjtsomccxya.supabase.co';
  const live = 'https://uqgtheclhxqlnjpfmheq.supabase.co';
  const branch = 'codex/owner-work-expenses-1214';
  assert.ok(isWorkPreview('preview', branch));
  assert.equal(ownerWorkTarget('preview', branch, sandbox), sandbox);
  assert.equal(ownerWorkTarget('preview', branch, live), '');
  assert.ok(expensePreviewEnabled('preview', branch, sandbox));
  assert.equal(ownerWorkTarget('preview', 'codex/work-home-1214', sandbox), sandbox);
  assert.equal(ownerWorkTarget('production', branch, live), live);
  for (const ref of ['codex/work-home-1214','codex/core-web-pilot-1213','other',undefined]) {
    assert.equal(expensePreviewEnabled('preview', ref, sandbox), false);
  }
  for (const url of [live, undefined, sandbox + '/']) assert.equal(expensePreviewEnabled('preview', branch, url), false);
  for (const url of [live,sandbox]) assert.equal(expensePreviewEnabled('production', branch, url), false);
});

test('expense release discovery requires the exact web branch, environment and backend', () => {
  const sandbox = 'https://zpzdkoaubyjtsomccxya.supabase.co';
  const live = 'https://uqgtheclhxqlnjpfmheq.supabase.co';
  const release = 'codex/expense-web-rc-1214';
  const previous = 'codex/owner-work-expenses-1214';
  for (const env of ['production', 'preview', 'development', undefined]) {
    for (const ref of [release, previous, 'main', 'codex/work-home-1214', release + '-other', undefined]) {
      for (const url of [live, sandbox, live + '/', sandbox + '/', '', undefined]) {
        const prodMatch = env === 'production' && ref === release && url === live;
        const qaMatch = env === 'preview' && (ref === previous || ref === release) && url === sandbox;
        const expected = prodMatch ? live : qaMatch ? sandbox : '';
        assert.equal(expenseDiscoveryTarget(env, ref, url), expected);
        if (expected) assert.equal(ownerWorkTarget(env, ref, url), expected);
      }
    }
  }
  assert.equal(isWorkPreview('preview', release), true);
  assert.equal(ownerWorkTarget('preview', release, live), '');
});

test('only the exact owner-plan review branch can opt in to Sandbox Work and expense discovery', () => {
  const branch = 'codex/servsync-job-closeout-save-20261216';
  const sandbox = 'https://zpzdkoaubyjtsomccxya.supabase.co';
  assert.equal(isOwnerPlanPreview('preview', branch), true);
  assert.equal(ownerWorkTarget('preview', branch, sandbox), sandbox);
  assert.equal(expenseDiscoveryTarget('preview', branch, sandbox), sandbox);
  assert.equal(isOwnerPlanPreview('production', branch), false);
  assert.equal(isOwnerPlanPreview('preview', 'main'), false);
  for (const wrong of [undefined, 'https://uqgtheclhxqlnjpfmheq.supabase.co', 'https://bdytwgejqnlblhrnqxkp.supabase.co']) {
    assert.equal(ownerWorkTarget('preview', branch, wrong), '');
    assert.equal(expenseDiscoveryTarget('preview', branch, wrong), '');
  }
});
