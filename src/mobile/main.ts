import './native.css';
import { installNativeViewport } from './viewport';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Network } from '@capacitor/network';
import { monitorAndroidConnection, watchAndroidConnectionRefresh } from './androidConnection';
import { registerNativePdfAction } from '../utils/nativePdfAction';
import { showNativePdf } from './pdf';

async function start() {
  if (Capacitor.isNativePlatform()) {
    document.documentElement.classList.add('servsync-native');
    installNativeViewport();
    registerNativePdfAction(showNativePdf);
    const label = document.createElement('div');
    label.textContent = import.meta.env.VITE_ANDROID_QA === 'true'
      ? 'ServSync Android QA · Demo accounts only'
      : 'ServSync Demo · Test accounts only';
    label.className = 'native-demo-label';
    document.body.prepend(label);
    const connection = document.createElement('div');
    connection.setAttribute('role', 'status');
    connection.className = 'native-connection-notice';
    document.getElementById('root')?.before(connection);
    const updateConnection = ({ connected }: { connected: boolean }) => {
      connection.hidden = connected;
      connection.textContent = connected ? '' : 'No connection. Changes cannot be saved. Reconnect before continuing.';
    };
    if (Capacitor.getPlatform() === 'android') {
      const refreshConnection = await monitorAndroidConnection(
        listener => Network.addListener('networkStatusChange', listener),
        () => Network.getStatus(),
        updateConnection,
      );
      // WebView's online/offline events are independent of the Capacitor
      // callback. On Android, use either as a trigger for the real native
      // status; a low-rate foreground-only fallback covers missed events.
      const connectionRefresh = watchAndroidConnectionRefresh(refreshConnection, {
        windowEvents: window,
        documentEvents: document,
        isVisible: () => !document.hidden,
        schedule: (callback, milliseconds) => window.setInterval(callback, milliseconds),
        cancel: id => window.clearInterval(id),
      });
      await App.addListener('appStateChange', ({ isActive }) => {
        connectionRefresh.setAppActive(isActive);
      });
      await App.addListener('backButton', ({ canGoBack }) => {
        const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
        if (dialog) {
          const event = new Event('cancel', { cancelable: true });
          if (dialog.dispatchEvent(event)) dialog.close();
        } else if (canGoBack) window.history.back();
        else void App.minimizeApp();
      });
    } else {
      // Keep the existing iOS connection-monitoring path unchanged.
      await Network.addListener('networkStatusChange', updateConnection);
      updateConnection(await Network.getStatus());
    }
  }
  if (!window.location.hash) window.location.hash = '/contractor';
  await import('../main');
}

void start().catch(() => {
  const message = document.createElement('p');
  message.textContent = 'ServSync could not start. Close and reopen the app to try again.';
  document.getElementById('root')?.replaceChildren(message);
});
