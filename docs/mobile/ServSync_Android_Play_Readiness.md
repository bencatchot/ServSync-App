# ServSync on Android — Google Play readiness

## First build: isolated Android QA

Continue from the December 15 iOS review-source line, not the unreleased Sandbox feature branch. Reuse the current Capacitor web bundle, shared React workflows and existing backend. The QA package is **app.servsync.android.qa**, distinct from the September Demo and any future Play listing. This is deliberately a local debug APK, not a signed Play App Bundle. QA shows a visible Demo-only notice and suppresses the internal Beta Guide to exercise release-like navigation. It does not change web or iOS output defaults.

Prerequisites: Node 22+, JDK 21, Android SDK API 36, corresponding build tools and accepted SDK licenses. The existing project declares target/compile API 36 and min API 24. Use only the existing authorized Demo environment (see mobile README); use no production users, secrets, or production writes.

```sh
npm ci
npm run mobile:test
npm run mobile:android:qa
```

For web asset generation and Android sync without Gradle: `npm run mobile:android:qa -- --sync-only`. This rebuilds the bundle and only syncs Android. The Android packaging identity and QA marker must match; QA prohibits release tasks. To restore the previous Demo package, run normal mobile build and sync Android before its next build. Do not reuse the temporary QA app ID for the public listing.

## Acceptance and release gates

1. Install the debug APK on a dedicated Android emulator, then real-device (both roles, minimum supported and API 36). Check launch/sign-in, free signup/confirmation and password recovery, session restoration, role navigation, keyboard/safe areas, Android Back, PDF preview/share and file picker/camera. Use approved fictional Demo accounts; do not send real mail, invoices, messages, or payments. Verify actual APK identity/assets and no beta guide in release navigation. Earlier September demo emulator passes are not validation of this candidate.
2. Confirm the latest reviewed iPhone baseline and deliberate feature parity, including app review restrictions and no external sales of digital app access. Android store build must have its own verified production profile, permanent application ID (after checking availability in Play Console), branded assets, native/web URL handling and an unsigned AAB before adding authorized store signing. Never upload this Demo-bound QA APK. No Stripe expansion.
3. Verify Google Play's public account-deletion resource (https://support.google.com/googleplay/android-developer/answer/13327111). Both tracked Android portals use Privacy & Data Requests → Request account deletion → Open Support Request, which prefills a titled deletion request for support review. That is not the same direct receipt flow as the previously reviewed iPhone/iPad app. The public web privacy URL https://servsync.app/#/privacy rendered while signed out at 390×844 (HTTP 200, deletion notice visible at y=295 and no horizontal overflow). The existing notice uses the support email but describes it only as help and omits Android. The draft adds an explicit email initiation link, Android/web support-request steps, iPhone/iPad receipt steps and a short retention summary without altering published policy body or backend. The monitored support email itself was previously reported working by the owner; no deletion email was sent for this validation. The production page remains unchanged until separately approved. After web publication, verify the public URL and mailto target again without sending a live request. No changes to hosted deletion machinery are part of this QA package.
4. Complete Play Console account verification, developer details, privacy policy, Data safety and account deletion, content rating, app access/reviewer credentials, current payments and UGC moderation disclosures, screenshots, support and branding. Inspect manifest/SDK permissions and current Google policy before final declarations. Prepare scoped internal testing, then any applicable account-type closed-testing requirement and production access. Obtain separate approval before any live release, signing identity/credential change or public submission.

No Android SDK/emulator is present on the cloud environment as inspected on December 28. A complete APK and installed-device test remain pending. This branch does not modify any backend, account, provider, or live deployment.

## Android deletion UI verification

Run `node tests/mobile/release-help.mjs dist-mobile --android-qa` after the synthetic-key Android QA build. The 390×844 WebKit harness loads the exact built assets; all network calls are intercepted. Verify the public email link and both signed-in fictional role support drafts; never press Send. This test confirms navigation and prefilled title/body, not actual live email or support delivery, backend deletion, or authenticated Android-device access.
