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
