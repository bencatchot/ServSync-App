export function DeletionAvailabilityNotice() {
  return <aside aria-label="Account deletion availability" className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm leading-6 text-slate-800">
    <p><strong>Request ServSync account and data deletion:</strong> You can request deletion without reinstalling the app or signing in. Email <a className="font-semibold underline" href="mailto:support@servsync.app?subject=ServSync%20account%20and%20data%20deletion%20request">support@servsync.app</a> to start your deletion request. ServSync support reviews requests and verifies account authority. Do not send passwords or identity documents in your first email.</p>
    <p className="mt-2">On Android or on the web, sign in to either portal, open <strong>Privacy &amp; Data Requests</strong>, then choose <strong>Open Support Request</strong> under Request account deletion. Review and send the prefilled request.</p>
    <p className="mt-2">In the ServSync iPhone or iPad app, sign in to either portal and open <strong>Privacy &amp; Data → Delete my account</strong>. After you confirm, the app shows your request reference.</p>
    <p className="mt-2">Verified closure removes the departing user's login, personal profile and private-only files. Shared records still needed by authorized participants, documented holds and restricted backups are handled as described in the Privacy Policy.</p>
  </aside>;
}
