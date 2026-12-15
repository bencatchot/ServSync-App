# ServSync standard iOS help and signup review

This change is based on the job messaging and Discover safety revision 8b2ad761, not the later web job/expense releases. The store archive uses the private standard packaging. Do not build it with the tracked Demo-only mobile configuration or promote the web preview.

## Reproduction on the release Mac

Start with a private copy of the approved local standard packaging tree (Git index tree 1c9961d38dc5b6fc471c37bf5a92640608ed7190). The earlier submitted binary was unavailable for byte comparison. The local reconstruction preserves the standard bundle and isolated origin, real deletion receipt flow, document handling, policy version, sign-up session handling and explicit AI consent. No backend updates are required.

1. Apply the source delta from 0d10ed6e through this branch for Discover, message safety, inspection consent and release help. Retain the native App.tsx changes in a three-way merge with that base. At the invoice panel retain the native HomeownerRecordsLayout and change just the sentence to “Payment collection happens outside ServSync.” Do not replace the native privacy flow with the web support form. The resulting native App.tsx SHA-256 is d7a3cc66a9aca3223df44e9dc934601ce7c31bac63a88fb823f8f5086928f754.
2. Use the existing standard prepare-ios-store script with public client verification and the published policy date. Set the isolated local standard build number to 10. Verify the archive with verify-ios-store, check the signed distribution profile, and verify the signature. Keep all signing and release inputs outside Git. No upload or public distribution is part of preparation.
3. Run `node tests/mobile/release-help.mjs <App.app/public>` from this branch. Run the same test with the internal build's web directory and `--internal`. The tests fulfill all requests locally and close realtime sockets. They verify UI behavior without sending email, filing support tickets or requesting account deletion.
4. On an authorized device, check both fresh and populated sessions, Back, restored navigation, Support, a report dialog, and cancellation of deletion. For fresh homeowner signup on the narrow standard shell, tap the ServSync logo on the contractor sign-in screen and select the homeowner option. Verify delivery of the confirmation email separately with a controlled address. Keep populated review accounts intact.

## Local results

The signed standard archive passed deep strict signature verification and matched the unsigned web assets. Four mobile WebKit journeys covered both roles and both signup and existing login with synthetic responses, including restoration of stale guide state, the feedback handoff, Privacy & Data and Back. Both internal roles retained the guide and Support. The guide heading, guide button, private-beta invitation, landing badge and 30-day trial promise were absent from the standard bundle. The previously approved legal documents are unchanged and still contain beta terminology. Internal billing codes and eligibility are unchanged.

The separate Discover reporting/blocking and inspection consent checks use local fixtures. These checks do not establish installed-device operation, actual authentication or mail delivery, App Store acceptance or publication.
