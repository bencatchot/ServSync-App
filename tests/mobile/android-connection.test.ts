import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ANDROID_CONNECTION_REFRESH_MS, monitorAndroidConnection, watchAndroidConnectionRefresh, type NativeConnectionStatus } from '../../src/mobile/androidConnection';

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

function fakeSignals() {
  let visible = true;
  let counter = 0;
  const windowEvents = new EventTarget();
  const documentEvents = new EventTarget();
  const intervals = new Map<number, () => void>();
  return {
    signals: {
      windowEvents, documentEvents,
      isVisible: () => visible,
      schedule(callback: () => void, ms: number) {
        assert.equal(ms, ANDROID_CONNECTION_REFRESH_MS);
        intervals.set(++counter, callback);
        return counter;
      },
      cancel(id: number) { intervals.delete(id); },
    },
    event(kind: 'online' | 'offline') { windowEvents.dispatchEvent(new Event(kind)); },
    visibility(next: boolean) {
      visible = next;
      documentEvents.dispatchEvent(new Event('visibilitychange'));
    },
    tick() { for (const callback of intervals.values()) callback(); },
    size() { return intervals.size; },
  };
}

async function flush() {
  // Complete resolved native refresh promises, including the finally
  // callback and its at-most-one queued refresh, before checking state.
  await new Promise(resolve => setImmediate(resolve));
}

test('WebView signals recover missed native callbacks using only authoritative native status', async () => {
  let actual = true;
  const rendered: boolean[] = [];
  const refresh = await monitorAndroidConnection(
    async () => {}, // Native event callback intentionally never arrives.
    async () => ({ connected: actual }),
    status => rendered.push(status.connected),
  );
  const f = fakeSignals();
  const watch = watchAndroidConnectionRefresh(refresh, f.signals);
  await flush();
  actual = false;
  f.event('offline');
  await flush();
  assert.equal(rendered.at(-1), false);
  // WebView can fire online before OS validation completes; this event
  // never itself turns the notice off.
  f.event('online');
  await flush();
  assert.equal(rendered.at(-1), false);
  actual = true;
  // No browser or native notification this time: foreground fallback.
  f.tick();
  await flush();
  assert.equal(rendered.at(-1), true);
  watch.dispose();
});

test('fallback samples only while visible and foregrounded, and rechecks on resume', async () => {
  let calls = 0;
  const f = fakeSignals();
  const watch = watchAndroidConnectionRefresh(async () => { calls++; }, f.signals);
  await flush();
  assert.equal(calls, 1);
  assert.equal(f.size(), 1);
  watch.setAppActive(false);
  assert.equal(f.size(), 0);
  f.event('offline');
  f.tick();
  await flush();
  assert.equal(calls, 1);
  f.visibility(false);
  watch.setAppActive(true);
  f.tick();
  await flush();
  assert.equal(calls, 1);
  f.visibility(true);
  await flush();
  assert.equal(calls, 2);
  assert.equal(f.size(), 1);
  watch.dispose();
  assert.equal(f.size(), 0);
  f.event('online');
  f.visibility(true);
  await flush();
  assert.equal(calls, 2);
});

test('fallback coalesces concurrent signals rather than issuing parallel native reads', async () => {
  let calls = 0;
  const resolves: Array<() => void> = [];
  const f = fakeSignals();
  const watch = watchAndroidConnectionRefresh(() => {
    calls++;
    return new Promise<void>(resolve => resolves.push(resolve));
  }, f.signals);
  f.event('offline');
  f.tick();
  f.event('online');
  assert.equal(calls, 1);
  resolves[0]();
  await flush();
  assert.equal(calls, 2);
  resolves[1]();
  await flush();
  assert.equal(calls, 2);
  watch.dispose();
});

test('failed fallback read preserves native-derived offline state until a successful read', async () => {
  let failed = false;
  let connected = false;
  const rendered: boolean[] = [];
  const refresh = await monitorAndroidConnection(
    async () => {},
    async () => {
      if (failed) throw new Error('native unavailable');
      return { connected };
    },
    status => rendered.push(status.connected),
  );
  const f = fakeSignals();
  const watch = watchAndroidConnectionRefresh(refresh, f.signals);
  await flush();
  failed = true;
  connected = true;
  f.event('online');
  await flush();
  assert.equal(rendered.at(-1), false);
  failed = false;
  f.tick();
  await flush();
  assert.equal(rendered.at(-1), true);
  watch.dispose();
});
