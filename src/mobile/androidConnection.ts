// Android-only reconciliation: a native event can arrive while getStatus() is pending.
export type NativeConnectionStatus = { connected: boolean };

type Subscribe = (listener: (status: NativeConnectionStatus) => void) => Promise<unknown>;
type Read = () => Promise<NativeConnectionStatus>;
type Render = (status: NativeConnectionStatus) => void;

/**
 * Render events immediately, but confirm with a fresh native read: Android's
 * onLost may be followed by another default network becoming active. Never let
 * an older async read overwrite a newer event or resume-triggered refresh.
 */
export async function monitorAndroidConnection(subscribe: Subscribe, read: Read, render: Render) {
  let revision = 0;
  async function refresh() {
    const requestedRevision = ++revision;
    const status = await read();
    if (requestedRevision === revision) render(status);
  }
  await subscribe(status => {
    ++revision;
    render(status);
    // A failed confirmation cannot turn a known offline event into online.
    // The initial/explicit refresh retains its rejection for the caller.
    void refresh().catch(() => {});
  });
  await refresh();
  return refresh;
}

export const ANDROID_CONNECTION_REFRESH_MS = 15_000;

type RefreshSignals = {
  windowEvents: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  documentEvents: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  isVisible: () => boolean;
  schedule: (callback: () => void, milliseconds: number) => number;
  cancel: (id: number) => void;
};

/**
 * Android WebView can report a connection transition even when the native
 * networkStatusChange callback isn't delivered. Treat browser events and a
 * modest foreground-only timer as triggers, never as the value of connected:
 * every decision still comes from Network.getStatus() (local OS state, not
 * a network request). Coalesce triggers while a native refresh is pending.
 */
export function watchAndroidConnectionRefresh(refresh: () => Promise<void>, signals: RefreshSignals) {
  let appActive = true;
  let disposed = false;
  let timer: number | null = null;
  let pending = false;
  let queued = false;
  const active = () => !disposed && appActive && signals.isVisible();

  async function sample() {
    if (!active()) return;
    if (pending) {
      queued = true;
      return;
    }
    pending = true;
    try { await refresh(); }
    catch { /* Keep the last known state; a failed read is not a reconnection. */ }
    finally {
      pending = false;
      if (queued) {
        queued = false;
        if (active()) void sample();
      }
    }
  }
  const onSignal = () => { void sample(); };
  const reconcileForeground = () => {
    if (active()) {
      onSignal();
      if (timer === null) timer = signals.schedule(onSignal, ANDROID_CONNECTION_REFRESH_MS);
    } else if (timer !== null) {
      signals.cancel(timer);
      timer = null;
      queued = false;
    }
  };
  signals.windowEvents.addEventListener('online', onSignal);
  signals.windowEvents.addEventListener('offline', onSignal);
  signals.documentEvents.addEventListener('visibilitychange', reconcileForeground);
  reconcileForeground();
  return {
    setAppActive(value: boolean) {
      appActive = value;
      reconcileForeground();
    },
    dispose() {
      disposed = true;
      reconcileForeground();
      signals.windowEvents.removeEventListener('online', onSignal);
      signals.windowEvents.removeEventListener('offline', onSignal);
      signals.documentEvents.removeEventListener('visibilitychange', reconcileForeground);
    },
  };
}
