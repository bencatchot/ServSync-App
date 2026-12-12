import assert from 'node:assert/strict';
import test from 'node:test';
import { submissionRecovery } from '../../src/features/expenses/submissionRecovery';

function fixture() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => values.set(k, v),
    removeItem: (k: string) => values.delete(k),
  };
  const open = (id: string, identity = 'actor:contractor', aliases: string[] = []) =>
    submissionRecovery(identity, storage, { kind: 'job', id }, aliases);
  return { values, storage, open };
}

test('opaque markers survive re-open independently by user, contractor, kind and exact work', async () => {
  const { open, values, storage } = fixture();
  const a = await open('first');
  const b = await open('second');
  a.start('request-a');
  assert.equal(b.read(), null);
  b.start('request-b');
  assert.equal((await open('first')).read(), 'request-a');
  assert.equal((await open('first', 'other:contractor')).read(), null);
  assert.equal((await open('first', 'actor:other')).read(), null);
  assert.equal((await submissionRecovery('actor:contractor', storage, {kind:'draft',id:'first'})).read(), null);
  assert.deepEqual([...values.values()], ['request-a', 'request-b']);
  for (const key of values.keys()) assert.match(key, /^servsync\.expense\.pending:v2:[a-f0-9]{64}$/);
  b.clear('request-a');
  assert.equal(a.read(), 'request-a');
  assert.equal(b.read(), 'request-b');
  assert.equal(a.start('another-request'), false);
  a.clear('request-a');
  a.start('newer');
  a.clear('request-a');
  assert.equal(a.read(), 'newer');
  assert.equal(b.read(), 'request-b');
});

test('unscoped reminders never become the current job or disappear on another save', async () => {
  const { open, values } = fixture();
  values.set('servsync.expense.pending:actor:contractor', 'old');
  const a = await open('first');
  assert.equal(a.readLegacy(), 'old');
  assert.equal(a.read(), null);
  assert.equal((await open('first', 'other:contractor')).readLegacy(), null);
  a.start('new');
  a.clear('new');
  assert.equal(a.readLegacy(), 'old');
  a.start('pending');
  a.clearLegacy('old');
  assert.equal(a.readLegacy(), null);
  assert.equal(a.read(), 'pending');
});
