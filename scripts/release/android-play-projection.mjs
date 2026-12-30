/** Android Play build-profile projection, deliberately plan-only.
 *  This accepts ONLY fictitious com.example / .invalid configuration. It does
 *  not invoke Vite, Capacitor, Gradle, signing, installation, or an upload.
 *  A real, owner-approved Play identity/configuration needs a separate
 *  explicit implementation and matching release artifact preflight.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const inputKeys = [
  'mode', 'platform', 'distribution', 'applicationId',
  'versionCode', 'versionName', 'backendOrigin', 'access', 'digitalCheckout',
];
const profileMixingInputs = [
  'SERVSYNC_ANDROID_QA', 'SERVSYNC_ANDROID_PLAY_RELEASE', 'MOBILE_DISTRIBUTION',
  'VITE_ANDROID_QA', 'VITE_NATIVE_DEMO', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY',
  'ANDROID_KEYSTORE_PATH', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD',
];
const qaIdentity = /(?:^|[._-])(demo|qa|beta|debug|test|internal|sandbox)(?:$|[._-])/i;
const artificialId = /^com\.example\.(?:[a-z][a-z0-9_]*\.)*[a-z][a-z0-9_]*$/;
const privacyUrl = 'https://servsync.app/#/privacy';
const supportAddress = 'support@servsync.app';

function invalidDomainOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value && !url.port &&
      !url.username && !url.password && url.hostname.endsWith('.invalid');
  } catch { return false; }
}

export function projectAndroidPlayProfile(input, inherited = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).length !== inputKeys.length || !inputKeys.every(key => Object.hasOwn(input, key))) {
    throw new Error('Exact synthetic plan fields are required; do not provide credentials or signing materials.');
  }
  if (profileMixingInputs.some(name => Object.hasOwn(inherited, name))) {
    throw new Error('Refusing inherited Demo, QA, native distribution, backend or signing settings.');
  }
  if (input.mode !== 'synthetic-plan-only' || input.platform !== 'android' || input.distribution !== 'google-play') {
    throw new Error('Explicit synthetic Android Google Play plan-only mode is required.');
  }
  if (typeof input.applicationId !== 'string' || !artificialId.test(input.applicationId) || qaIdentity.test(input.applicationId)) {
    throw new Error('Use an invented com.example Android ID only; QA, Demo, beta and real store IDs are refused.');
  }
  if (!Number.isSafeInteger(input.versionCode) || input.versionCode < 1 || input.versionCode > 2_100_000_000
      || typeof input.versionName !== 'string' || !/^\d+\.\d+(?:\.\d+)?$/.test(input.versionName)) {
    throw new Error('Positive Android version code and numeric version name are required.');
  }
  if (!invalidDomainOrigin(input.backendOrigin)) {
    throw new Error('Only an invented HTTPS .invalid origin is permitted; real backend URLs are refused.');
  }
  if (input.access !== 'free' || input.digitalCheckout !== false) {
    throw new Error('The Android release plan is free-access only, with no digital checkout.');
  }
  const expected = {
    applicationId: input.applicationId,
    versionCode: input.versionCode,
    versionName: input.versionName,
    backendOrigin: input.backendOrigin,
    privacyUrl,
    supportAddress,
  };
  return {
    kind: 'synthetic-android-play-projection',
    actualPackagingPermitted: false,
    actualSigningPermitted: false,
    actualUploadPermitted: false,
    android: {
      applicationId: expected.applicationId,
      applicationName: 'ServSync',
      versionCode: expected.versionCode,
      versionName: expected.versionName,
      minSdk: 24,
      targetSdk: 36,
      compileSdk: 36,
      debuggable: false,
    },
    webRequirements: {
      backendOrigin: expected.backendOrigin,
      access: 'free',
      digitalCheckout: false,
      qaMarker: 'absent',
      demoMode: 'absent',
      privacyUrl,
      supportAddress,
    },
    // Example only; this script will never write a packaged build marker.
    examplePlayMarker: { profile: 'play-production', ...expected, access: 'free', digitalCheckout: false },
    // Deliberately omit any certificate. Artifact preflight must refuse
    // until the eventual independently approved signature is supplied.
    incompleteArtifactExpectations: expected,
    unresolved: [
      'Approve and verify permanent Play application ID and version in the Console.',
      'Implement and verify isolated Android release build configuration; never use QA-off Demo as Play.',
      'Approve exact backend and free-access features, measure bundled assets and permissions.',
      'Approve signing and verify candidate AAB/APK and Play access independently.',
    ],
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv.length !== 3 || process.argv[2] !== '--plan-only') {
      throw new Error('Usage: provide invented JSON on stdin to android-play-projection.mjs --plan-only. No build command exists.');
    }
    let input;
    try { input = JSON.parse(readFileSync(0, 'utf8')); }
    catch { throw new Error('Provide valid synthetic JSON only; input content is never echoed on failure.'); }
    console.log(JSON.stringify(projectAndroidPlayProfile(input, process.env), null, 2));
  } catch (error) {
    console.error('ANDROID PLAY PLAN REFUSED:', error.message);
    process.exitCode = 1;
  }
}
