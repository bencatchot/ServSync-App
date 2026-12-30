import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const notice = readFileSync(new URL('../../src/features/privacy/DeletionAvailabilityNotice.tsx', import.meta.url), 'utf8');

test('deletion notice distinctly identifies iOS receipt, Android/web support and signed-out intake', () => {
  assert.match(notice, /iPhone or iPad app.*Privacy &amp; Data → Delete my account.*request reference/);
  assert.match(notice, /Android or on the web.*Privacy &amp; Data Requests.*Open Support Request.*Request account deletion/);
  assert.match(notice, /without reinstalling the app or signing in/);
  assert.match(notice, /mailto:support@servsync\.app\?subject=ServSync%20account%20and%20data%20deletion%20request/);
  assert.match(notice, /start your deletion request/);
  assert.match(notice, /Do not send passwords or identity documents/);
  assert.match(notice, /Shared records still needed.*documented holds and restricted backups/);
  assert.doesNotMatch(notice, /not available yet|aren.t available yet/i);
});

const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8');
test('public Trust & Safety routes to explicit account and data deletion instructions', () => {
  const start = app.indexOf('function TrustSafetyPublicPage(');
  assert(start >= 0, 'public Trust & Safety component exists');
  const section = app.slice(start, app.indexOf('\nfunction ', start + 1));
  assert.match(section, /<DeletionAvailabilityNotice \/>/);
  assert.match(section, /Follow the account and data deletion\s+instructions above to request deletion without reinstalling the app or signing in/);
  assert.doesNotMatch(section, /Use the email address for help with an existing request or sign-in/);
});
