import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { projectAndroidPlayProfile } from '../../scripts/release/android-play-projection.mjs';
import { checkPlayReleaseEvidence } from '../../scripts/mobile/play-release-preflight.mjs';

const input = {
  mode: 'synthetic-plan-only', platform: 'android', distribution: 'google-play',
  applicationId: 'com.example.servsync.fixture',
  versionCode: 42, versionName: '1.2.3', backendOrigin: 'https://fixture.example.invalid',
  access: 'free', digitalCheckout: false,
};

test('synthetic Android projection produces explicit future build requirements, not a build or signer', () => {
  const p = projectAndroidPlayProfile(input);
  assert.equal(p.kind, 'synthetic-android-play-projection');
  assert.equal(p.actualPackagingPermitted, false);
  assert.equal(p.actualSigningPermitted, false);
  assert.equal(p.actualUploadPermitted, false);
  assert.deepEqual(p.android, {
    applicationId: input.applicationId, applicationName: 'ServSync',
    versionCode: 42, versionName: '1.2.3',
    minSdk: 24, targetSdk: 36, compileSdk: 36, debuggable: false,
  });
  assert.equal(p.webRequirements.demoMode, 'absent');
  assert.equal(p.webRequirements.qaMarker, 'absent');
  assert.equal(p.webRequirements.access, 'free');
  assert.equal(p.webRequirements.digitalCheckout, false);
  assert.equal(p.incompleteArtifactExpectations.certificateSha256, undefined);
  assert.equal(p.examplePlayMarker.privacyUrl, 'https://servsync.app/#/privacy');
  assert.equal(p.examplePlayMarker.supportAddress, 'support@servsync.app');
});

test('projection refuses real, unspecified, QA, Demo and beta package identities', () => {
  for (const applicationId of [
    'app.servsync.demo', 'app.servsync.android.qa', 'app.servsync.android', 'com.example.servsync.qa',
    'com.example.beta.servsync', 'com.example.demo', 'com.example.servsync.sandbox', '', null,
  ]) assert.throws(() => projectAndroidPlayProfile({...input, applicationId}), /Android ID/);
});

test('projection refuses real or malformed backend origins, payment access and unsigned identity ambiguity', () => {
  for (const backendOrigin of [
    'https://bdytwgejqnlblhrnqxkp.supabase.co', 'https://servsync.app', 'http://example.invalid',
    'https://example.invalid/', 'https://example.invalid:8080', 'https://user:pass@example.invalid', null,
  ]) assert.throws(() => projectAndroidPlayProfile({...input, backendOrigin}), /origin/);
  for (const patch of [{access:'paid'}, {digitalCheckout:true}, {digitalCheckout:'false'}])
    assert.throws(() => projectAndroidPlayProfile({...input,...patch}), /free-access/);
  for (const patch of [{versionCode:0}, {versionCode:2_100_000_001}, {versionCode:'42'}, {versionName:''}])
    assert.throws(() => projectAndroidPlayProfile({...input,...patch}), /version/);
});

test('projection refuses any implicit, non-Android, live, signing, mixed Demo/QA or credential configuration', () => {
  for (const patch of [{mode:'production'}, {platform:'ios'}, {distribution:'app-store'}])
    assert.throws(() => projectAndroidPlayProfile({...input,...patch}), /plan-only mode/);
  for (const patch of [{key:'dummy'}, {certificateSha256:'a'.repeat(64)}, {signing:{key:'fixture'}}])
    assert.throws(() => projectAndroidPlayProfile({...input,...patch}), /Exact synthetic plan fields/);
  const {mode, ...missingMode} = input;
  assert.throws(() => projectAndroidPlayProfile(missingMode), /Exact synthetic plan fields/);
  for (const inherited of [
    {SERVSYNC_ANDROID_QA:'1'}, {MOBILE_DISTRIBUTION:'app-store'}, {VITE_NATIVE_DEMO:'true'},
    {VITE_ANDROID_QA:'false'}, {VITE_SUPABASE_URL:'https://example.invalid'},
    {VITE_SUPABASE_ANON_KEY:'dummy'}, {ANDROID_KEYSTORE_PASSWORD:'dummy'},
  ]) assert.throws(() => projectAndroidPlayProfile(input,inherited), /inherited/);
});

test('generated marker shape agrees with the independent artifact guard but cannot bypass the certificate gate', () => {
  const p = projectAndroidPlayProfile(input);
  const fictionalDigest = 'a'.repeat(64);
  const evidence = {
    ...p.android, certificateSha256: fictionalDigest, signatureVerified:true, signerCount:1,
    debugSigner:false, hasQaMarker:false, backendOriginInBundle:true, supportAddressInBundle:true,
    playProfile:p.examplePlayMarker,
  };
  assert(checkPlayReleaseEvidence(p.incompleteArtifactExpectations,evidence).some(reason => /certificate fingerprint/.test(reason)));
  assert.deepEqual(checkPlayReleaseEvidence({...p.incompleteArtifactExpectations,certificateSha256:fictionalDigest},evidence), []);
});

test('plan CLI accepts only the exact synthetic plan-only command and refuses mixed environment or build mode', () => {
  const script = fileURLToPath(new URL('../../scripts/release/android-play-projection.mjs', import.meta.url));
  const invoke = (args, payload, env={}) => spawnSync(process.execPath, [script, ...args], {
    input: JSON.stringify(payload), encoding: 'utf8', env,
  });
  const plan = invoke(['--plan-only'], input);
  assert.equal(plan.status, 0);
  assert.equal(JSON.parse(plan.stdout).actualPackagingPermitted, false);
  for (const args of [[], ['--build'], ['--plan-only','--bundle']]) {
    const rejected = invoke(args, input);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /PLAN REFUSED/);
    assert.equal(rejected.stdout, '');
  }
  const mixed = invoke(['--plan-only'], input, {SERVSYNC_ANDROID_QA:'1'});
  assert.equal(mixed.status, 1);
  assert.match(mixed.stderr, /inherited/);
  const secretLike = invoke(['--plan-only'], {...input, key:'synthetic-never-echo'});
  assert.equal(secretLike.status, 1);
  assert.doesNotMatch(secretLike.stderr, /synthetic-never-echo/);
});
