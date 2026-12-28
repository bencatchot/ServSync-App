import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('Android QA uses isolated app identity, Debug only, and requires matching bundled marker', () => {
  const gradle = read('mobile/android/app/build.gradle');
  assert.match(gradle, /app\.servsync\.android\.qa/);
  assert.match(gradle, /app\.servsync\.demo/);
  assert.match(gradle, /contains\('release'\)/);
  assert.match(gradle, /contains\('bundle'\)/);
  assert.match(gradle, /androidQa != marker\.exists\(\)/);
  assert.match(read('mobile/android/app/src/main/AndroidManifest.xml'), /\$\{servsyncAppName\}/);
});

test('Android QA reuses Demo guard and syncs only Android with release-like guide navigation', () => {
  assert.match(read('vite.mobile.config.ts'), /assertMobileDemoEnvironment\(env\)/);
  assert.match(read('vite.mobile.config.ts'), /SERVSYNC_ANDROID_QA === "1"/);
  assert.match(read('src/features/help/internalGuide.ts'), /VITE_ANDROID_QA !== 'true'/);
  assert.match(read('src/mobile/main.ts'), /ServSync Android QA · Demo accounts only/);
  const script = read('scripts/mobile/android-qa.mjs');
  assert.match(script, /'cap', 'sync', 'android'/);
  assert.match(script, /':app:assembleDebug'/);
  assert.doesNotMatch(script, /cap', 'sync', 'ios'/);
});
