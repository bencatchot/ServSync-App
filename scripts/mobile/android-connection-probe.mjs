// Read-only diagnostic for the disposable Debug WebView via an ADB loopback
// forward. No app state, routing, auth, or network settings are modified.
const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Expected a temporary ADB loopback port');
const origin = 'http://127.0.0.1:' + port;
const targets = await fetch(origin + '/json/list', { signal: AbortSignal.timeout(5000) }).then(r => {
  if (!r.ok) throw new Error('Debug WebView target query failed');
  return r.json();
});
const target = targets.find(t => {
  try {
    return t.type === 'page' && ['localhost', '127.0.0.1'].includes(new URL(t.url).hostname)
      && t.webSocketDebuggerUrl;
  } catch { return false; }
});
if (!target) throw new Error('Local bundled Debug WebView target not found');
const wsUrl = new URL(target.webSocketDebuggerUrl);
if (wsUrl.protocol !== 'ws:' || !['localhost', '127.0.0.1'].includes(wsUrl.hostname) || Number(wsUrl.port) !== port) {
  throw new Error('Refusing a non-loopback WebView diagnostic');
}
const expression = `(async () => {
  const notice = document.querySelector('.native-connection-notice');
  const status = await window.Capacitor?.Plugins?.Network?.getStatus();
  const rectangle = notice?.getBoundingClientRect();
  const visible = Boolean(notice && !notice.hidden && getComputedStyle(notice).display !== 'none'
    && getComputedStyle(notice).visibility !== 'hidden' && rectangle?.width && rectangle?.height
    && rectangle.bottom > 0 && rectangle.top < window.innerHeight);
  return {
    nativeConnected: typeof status?.connected === 'boolean' ? status.connected : null,
    nativeType: status?.connectionType || null,
    navigatorOnline: navigator.onLine,
    noticeExists: Boolean(notice),
    noticeVisible: visible,
    noticeTextCorrect: Boolean(notice?.textContent?.includes('No connection. Changes cannot be saved')),
    qaLabel: Boolean(document.querySelector('.native-demo-label')?.textContent?.includes('ServSync Android QA')),
    signIn: document.body?.textContent?.includes('Sign in') || false
  };
})()`;
const ws = new WebSocket(wsUrl);
try {
  const result = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out reading bundled WebView diagnostic')), 8000);
    function done(fn, value) { clearTimeout(timer); fn(value); }
    ws.addEventListener('error', () => done(reject, new Error('Debug WebView websocket failed')), { once: true });
    ws.addEventListener('open', () => ws.send(JSON.stringify({
      id: 1, method: 'Runtime.evaluate',
      params: { expression, returnByValue: true, awaitPromise: true },
    })), { once: true });
    ws.addEventListener('message', event => {
      const result = JSON.parse(event.data);
      if (result.id !== 1) return;
      if (result.error || result.result?.exceptionDetails) return done(reject, new Error('Native status diagnostic evaluation failed'));
      done(resolve, result.result.result.value);
    });
  });
  if (!result || typeof result.nativeConnected !== 'boolean' || !result.qaLabel) {
    throw new Error('Native connected state or Android QA label missing');
  }
  console.log(JSON.stringify(result));
} finally { ws.close(); }
