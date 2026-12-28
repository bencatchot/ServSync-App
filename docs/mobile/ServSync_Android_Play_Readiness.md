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
3. Verify Google Play's public account-deletion resource (https://support.google.com/googleplay/android-developer/answer/13327111). Both portals have an in-app Privacy & Data request path in the December review source. The public web privacy candidate https://servsync.app/#/privacy and support@servsync.app require a browser check that the deletion instructions are prominent, functional and usable by someone who has uninstalled the app. Existing copy refers to iPhone/iPad and web; update generic Android guidance before submission after verification. No changes to hosted deletion machinery are part of this QA package.
4. Complete Play Console account verification, developer details, privacy policy, Data safety and account deletion, content rating, app access/reviewer credentials, current payments and UGC moderation disclosures, screenshots, support and branding. Inspect manifest/SDK permissions and current Google policy before final declarations. Prepare scoped internal testing, then any applicable account-type closed-testing requirement and production access. Obtain separate approval before any live release, signing identity/credential change or public submission.

No Android SDK/emulator is present on the cloud environment as inspected on December 28. A complete APK and installed-device test remain pending. This branch does not modify any backend, account, provider, or live deployment.
