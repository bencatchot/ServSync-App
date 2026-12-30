/**
 * Build-only guard for a future approved Play candidate. This does not choose
 * an application ID, alter signing, create an account or upload anything.
 * An APK built from the exact release profile is required; a debug/QA artifact
 * must always fail. Final AAB/bundletool and Play tests remain separate gates.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const identityPattern = /^(?:[a-z][a-z0-9_]*\.)+[a-z][a-z0-9_]*$/;
const nonStoreIdentity = /(?:^|[._-])(demo|qa|beta|debug|test|internal|sandbox)(?:$|[._-])/i;
const normalizedDigest = value => String(value ?? '').replaceAll(':', '').toLowerCase();
const verifiedOrigin = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value && !url.username && !url.password;
  } catch { return false; }
};
const requireEvidence = (checks, condition, message) => { if (!condition) checks.push(message); };

export function checkPlayReleaseEvidence(expected, evidence) {
  const reasons = [];
  const check = (condition, description) => requireEvidence(reasons, condition, description);
  const expectedId = expected.applicationId;
  check(typeof expectedId === 'string' && identityPattern.test(expectedId) && !nonStoreIdentity.test(expectedId), 'Expected permanent Android ID must be supplied and cannot be a QA/Demo/beta identity.');
  check(Number.isSafeInteger(expected.versionCode) && expected.versionCode > 0, 'Expected positive version code is required.');
  check(typeof expected.versionName === 'string' && expected.versionName.length > 0, 'Expected version name is required.');
  check(verifiedOrigin(expected.backendOrigin), 'Expected approved HTTPS backend origin is required.');
  check(expected.privacyUrl === 'https://servsync.app/#/privacy' && expected.supportAddress === 'support@servsync.app', 'Expected official external privacy/support destinations are required.');
  check(/^[0-9a-f]{64}$/.test(normalizedDigest(expected.certificateSha256)), 'Expected approved certificate fingerprint is required.');

  check(evidence.applicationId === expectedId && !nonStoreIdentity.test(evidence.applicationId), 'Artifact ID does not match an approved permanent non-QA identity.');
  check(evidence.applicationName === 'ServSync', 'Artifact branding must be ServSync, not Demo/QA.');
  check(evidence.versionCode === expected.versionCode && evidence.versionName === expected.versionName, 'Artifact version does not match the approved version.');
  check(evidence.targetSdk >= 36 && evidence.minSdk === 24, 'Artifact SDK levels must match current API 36+ and minSdk 24 requirements.');
  check(evidence.debuggable === false, 'Artifact must be non-debuggable.');
  check(evidence.signatureVerified === true && evidence.signerCount === 1 && evidence.debugSigner === false &&
    normalizedDigest(evidence.certificateSha256) === normalizedDigest(expected.certificateSha256), 'Artifact signature must verify against the approved single non-debug certificate.');
  check(evidence.hasQaMarker === false, 'Artifact must not include the Android QA marker.');

  // The future release packaging command must write this marker from the
  // approved build profile; absence fails closed. Never add it to QA assets.
  const profile = evidence.playProfile;
  check(profile?.profile === 'play-production' &&
    profile.applicationId === expectedId &&
    profile.versionCode === expected.versionCode &&
    profile.versionName === expected.versionName &&
    profile.backendOrigin === expected.backendOrigin &&
    profile.access === 'free' &&
    profile.digitalCheckout === false &&
    profile.privacyUrl === expected.privacyUrl &&
    profile.supportAddress === expected.supportAddress,
  'Artifact does not contain the expected approved free-access Play production profile.');
  check(evidence.backendOriginInBundle === true, 'Expected backend origin was not found in packaged executable web assets.');
  check(evidence.supportAddressInBundle === true, 'Expected support address was not found in packaged executable web assets.');
  return reasons;
}

function run(cmd, args, limit = 64 * 1024 * 1024) {
  const result = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: limit });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${cmd} failed (exit ${result.status})`);
  return result.stdout;
}

export function collectCandidateApkEvidence(apk, buildToolsDir, expected) {
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const badging = run(join(buildToolsDir, 'aapt' + suffix), ['dump', 'badging', apk]);
  const match = (regex) => badging.match(regex)?.[1];
  const certificateTool = join(buildToolsDir, process.platform === 'win32' ? 'apksigner.bat' : 'apksigner');
  const signed = run(certificateTool, ['verify', '--print-certs', apk]);
  const signerLines = signed.match(/^Signer #\d+ certificate SHA-256 digest:.*$/gm) ?? [];
  const dn = signed.match(/^Signer #\d+ certificate DN:.*$/gm) ?? [];
  const entries = run('unzip', ['-Z1', apk]).split(/\r?\n/);
  const qa = 'assets/public/servsync-android-qa.json';
  const profilePath = 'assets/public/servsync-play-release.json';
  let playProfile = null;
  if (entries.includes(profilePath)) {
    try { playProfile = JSON.parse(run('unzip', ['-p', apk, profilePath])); }
    catch { throw new Error('Packaged Play profile is unreadable or invalid.'); }
  }
  const scripts = entries.filter(path => /^assets\/public\/assets\/[^/]+\.js$/.test(path));
  let backendOriginInBundle = false;
  let supportAddressInBundle = false;
  for (const path of scripts) {
    const js = run('unzip', ['-p', apk, path]);
    backendOriginInBundle ||= !!expected.backendOrigin && js.includes(expected.backendOrigin);
    supportAddressInBundle ||= !!expected.supportAddress && js.includes(expected.supportAddress);
  }
  return {
    applicationId: match(/^package: name='([^']+)'/m),
    applicationName: match(/^application-label:'([^']+)'/m),
    versionCode: Number(match(/^package: .*versionCode='(\d+)'/m)),
    versionName: match(/^package: .*versionName='([^']+)'/m),
    minSdk: Number(match(/^sdkVersion:'(\d+)'/m)),
    targetSdk: Number(match(/^targetSdkVersion:'(\d+)'/m)),
    debuggable: /^application-debuggable\b/m.test(badging),
    signatureVerified: true,
    signerCount: signerLines.length,
    debugSigner: dn.length !== signerLines.length || dn.some(line => /android debug/i.test(line)),
    certificateSha256: signerLines[0]?.split('digest:')[1]?.trim(),
    hasQaMarker: entries.includes(qa), playProfile, backendOriginInBundle, supportAddressInBundle,
  };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const args = process.argv.slice(2);
    const [apk, expectedPath, buildToolsDir] = args;
    if (args.length !== 3 || !apk.endsWith('.apk')) throw new Error('Usage: node scripts/mobile/play-release-preflight.mjs <candidate.apk> <approved-expectations.json> <sdk-build-tools-directory>');
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    const evidence = collectCandidateApkEvidence(apk, buildToolsDir, expected);
    const reasons = checkPlayReleaseEvidence(expected, evidence);
    if (reasons.length) {
      console.error('PLAY CANDIDATE REFUSED');
      for (const reason of reasons) console.error('- ' + reason);
      process.exitCode = 1;
    } else {
      console.log('APK artifact identity/profile/signature preflight passed. This is not AAB, Play upload or authenticated workflow approval.');
    }
  } catch (error) {
    console.error('PLAY PREFLIGHT UNVERIFIED:', error.message);
    process.exitCode = 2;
  }
}
