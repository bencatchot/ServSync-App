import assert from 'node:assert/strict';
import test from 'node:test';
import {submissionRecovery} from '../../src/features/expenses/submissionRecovery';
test('relaunch marker contains only the pending request id and is isolated per actor/contractor',()=>{
  const values=new Map<string,string>();
  const storage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);},removeItem:(k:string)=>{values.delete(k);}};
  const recovery=submissionRecovery('actor:contractor',storage);
  recovery.start('request-id');
  assert.equal(submissionRecovery('actor:contractor',storage).read(),'request-id');
  assert.equal(submissionRecovery('other:contractor',storage).read(),null);
  assert.deepEqual([...values.values()],['request-id']);
  recovery.clear();assert.equal(values.size,0);
});
