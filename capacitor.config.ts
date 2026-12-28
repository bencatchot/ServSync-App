import type { CapacitorConfig } from '@capacitor/cli';

const androidQa = process.env.SERVSYNC_ANDROID_QA === '1';
const config: CapacitorConfig = {
  appId: androidQa ? 'app.servsync.android.qa' : 'app.servsync.demo',
  appName: androidQa ? 'ServSync QA' : 'ServSync Demo',
  webDir: 'dist-mobile',
  ios: { path: 'mobile/ios', contentInset: 'never' },
  android: { path: 'mobile/android' },
  // Bundle the app locally. No remote-server URL, cleartext, or navigation wildcard.
};
export default config;
