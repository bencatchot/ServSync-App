import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

// Reuse the exact Demo backend allowlist. Vite always rebuilds the web output.
// Stamp only after success; Capacitor copies this marker into Android assets.
run(npm, ['run', 'mobile:build'], { env: { ...process.env, SERVSYNC_ANDROID_QA: '1' } });
writeFileSync('dist-mobile/servsync-android-qa.json', JSON.stringify({ mode: 'demo-qa', appId: 'app.servsync.android.qa' }));
run(npm, ['exec', '--', 'cap', 'sync', 'android'], { env: { ...process.env, SERVSYNC_ANDROID_QA: '1' } });
if (!process.argv.includes('--sync-only')) {
  run(process.platform === 'win32' ? 'gradlew.bat' : './gradlew',
    [':app:assembleDebug', '-PservsyncAndroidQa=true', '-Pandroid.builder.sdkDownload=false', '--no-daemon'],
    { cwd: resolve('mobile/android') });
}
