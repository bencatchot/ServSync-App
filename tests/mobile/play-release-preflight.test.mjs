import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPlayReleaseEvidence } from '../../scripts/mobile/play-release-preflight.mjs';

// Deliberately invented identities/certificate/backend, NOT store configuration.
const expected = {
  applicationId: 'com.example.servsync.fixture',
  versionCode: 42, versionName: '1.2.3',
  backendOrigin: 'https://fixture.example.invalid',
  privacyUrl: 'https://servsync.app/#/privacy',
  supportAddress: 'support@servsync.app',
  certificateSha256: 'a'.repeat(64),
};
const good = {
  applicationId: expected.applicationId, applicationName: 'ServSync',
  versionCode: expected.versionCode, versionName: expected.versionName,
  minSdk: 24, targetSdk: 36, debuggable: false, signatureVerified: true,
  signerCount: 1, debugSigner: false, certificateSha256: expected.certificateSha256,
  hasQaMarker: false, backendOriginInBundle: true, supportAddressInBundle: true,
  playProfile: {
    profile: 'play-production', applicationId: expected.applicationId,
    versionCode: expected.versionCode, versionName: expected.versionName,
    backendOrigin: expected.backendOrigin, privacyUrl: expected.privacyUrl,
    supportAddress: expected.supportAddress, access: 'free', digitalCheckout: false,
  },
};
test('synthetic fully concordant metadata passes conditional artifact preflight', () => {
  assert.deepEqual(checkPlayReleaseEvidence(expected, good), []);
});
test('real QA and Demo profile identities can never be accidentally released', () => {
  for (const applicationId of ['app.servsync.android.qa', 'app.servsync.demo']) {
    const errors = checkPlayReleaseEvidence({...expected, applicationId}, {
      ...good, applicationId, applicationName: 'ServSync QA', debuggable: true,
      debugSigner: true, hasQaMarker: true, playProfile: null,
    });
    assert(errors.some(error => /Expected permanent Android ID/.test(error)));
    assert(errors.some(error => /Artifact ID/.test(error)));
    assert(errors.some(error => /branding/.test(error)));
    assert(errors.some(error => /non-debuggable/.test(error)));
    assert(errors.some(error => /signature/.test(error)));
    assert(errors.some(error => /QA marker/.test(error)));
    assert(errors.some(error => /production profile/.test(error)));
  }
});
test('reject mismatched version, target SDK, debug certificate and absent packaged provider', () => {
  const cases = [
    [{ versionCode: 41 }, /version/],
    [{ targetSdk: 35 }, /SDK levels/],
    [{ signerCount: 2 }, /signature/],
    [{ certificateSha256: 'f'.repeat(64) }, /signature/],
    [{ signatureVerified: false }, /signature/],
    [{ debuggable: undefined }, /non-debuggable/],
    [{ backendOriginInBundle: false }, /backend origin/],
    [{ supportAddressInBundle: false }, /support address/],
    [{ playProfile: {...good.playProfile, digitalCheckout: true} }, /production profile/],
    [{ playProfile: {...good.playProfile, access: 'paid'} }, /production profile/],
    [{ playProfile: {...good.playProfile, backendOrigin: 'https://other.example.invalid'} }, /production profile/],
  ];
  for (const [patch, message] of cases) assert(checkPlayReleaseEvidence(expected, {...good, ...patch}).some(error => message.test(error)));
});
test('malformed or missing approval expectations fail closed', () => {
  for (const patch of [
    { applicationId: null }, { applicationId: 'com.example.beta' },
    { backendOrigin: 'http://example.invalid' }, { backendOrigin: 'https://example.invalid/' },
    { privacyUrl: 'https://example.invalid' }, { certificateSha256: '' },
  ]) assert(checkPlayReleaseEvidence({...expected, ...patch}, good).length > 0);
});
