import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monitorAndroidConnection, type NativeConnectionStatus } from '../../src/mobile/androidConnection';

function controlled() {
  let listener!: (status: NativeConnectionStatus) => void;
  const pending: Array<{ resolve: (status: NativeConnectionStatus) => void; reject: (error: Error) => void }> = [];
  const renders: boolean[] = [];
  const start = monitorAndroidConnection(
    async callback => { listener = callback; },
    () => new Promise((resolve, reject) => { pending.push({ resolve, reject }); }),
    ({ connected }) => { renders.push(connected); },
  );
  return {
    start, renders, pending,
    event: (connected: boolean) => listener({ connected }),
    reply: (index: number, connected: boolean) => pending[index].resolve({ connected }),
  };
}

test('initial native offline snapshot renders the connection warning', async () => {
  const f = controlled();
  await Promise.resolve();
  f.reply(0, false);
  await f.start;
  assert.deepEqual(f.renders, [false]);
});

test('an initial delayed connected snapshot cannot overwrite a newer offline event', async () => {
  const f = controlled();
  await Promise.resolve();
  // This is the original startup ordering bug: the connected read began
  // before the disconnect, yet resolves later. The event already rendered.
  f.event(false);
  f.reply(0, true);
  const refresh = await f.start;
  assert.deepEqual(f.renders, [false]);
  f.reply(1, false);
  await Promise.resolve();
  assert.deepEqual(f.renders, [false, false]);

  // Resume can repair an unobserved reconnection while backgrounded.
  const resumed = refresh();
  f.reply(2, true);
  await resumed;
  assert.deepEqual(f.renders, [false, false, true]);
});

test('two live events with reverse read completion retain the newest state', async () => {
  const f = controlled();
  await Promise.resolve();
  f.reply(0, true);
  await f.start;
  f.event(false);
  f.event(true);
  f.reply(2, true);
  await Promise.resolve();
  f.reply(1, false);
  await Promise.resolve();
  assert.deepEqual(f.renders, [true, false, true, true]);
});

test('onLost false during a default-network handover is reconciled with actual native status', async () => {
  const f = controlled();
  await Promise.resolve();
  f.reply(0, true);
  await f.start;
  f.event(false);
  f.reply(1, true);
  await Promise.resolve();
  assert.deepEqual(f.renders, [true, false, true]);
});

test('a failed event confirmation preserves the offline event and permits a subsequent refresh', async () => {
  const f = controlled();
  await Promise.resolve();
  f.reply(0, true);
  const refresh = await f.start;
  f.event(false);
  f.pending[1].reject(new Error('temporary native read failure'));
  await Promise.resolve();
  assert.deepEqual(f.renders, [true, false]);
  const retry = refresh();
  f.reply(2, true);
  await retry;
  assert.deepEqual(f.renders, [true, false, true]);
});
