import type { UserRole } from '../../types';

export function AuthHeading({ mode, publicLogin, role, roleLabel }: {
  mode: 'signin' | 'signup' | 'reset';
  publicLogin: boolean;
  role: UserRole;
  roleLabel: string;
}) {
  return (
    <>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#0078FF]">{publicLogin ? 'ServSync' : roleLabel}</p>
      <h1 className="mt-2 text-3xl font-bold text-[#02132D]">
        {mode === 'reset'
          ? 'Reset your password'
          : mode === 'signin'
          ? 'Sign in'
          : role === 'contractor'
            ? 'Create free contractor account'
            : 'Create homeowner account'}
      </h1>
      <p className="mt-2 text-sm leading-6 text-[#223D67]">
        {mode === 'reset'
          ? 'Enter the email address for your ServSync account and we’ll send instructions to reset your password.'
          : publicLogin
          ? 'Use the email and password for your homeowner or contractor account.'
          : role === 'contractor'
          ? 'Manage service jobs, inspections, estimates, invoices, reports, and homeowner-initiated requests.'
          : role === 'platform_admin'
            ? 'Sign in with an existing ServSync admin account. Admin profiles are created manually.'
          : 'Organize your home, connect with local contractors, request service, and keep records together.'}
      </p>
    </>
  );
}

export function SignupGuidance({ role }: { role: UserRole }) {
  const items = role === 'contractor'
    ? [
      'Try a sample estimate or start with your own work.',
      'Add your business name for customer documents; polish your profile later.',
      'Save a Draft, review the customer preview, and send only when you choose.',
    ]
    : [
      'Add your home profile and key property details.',
      'Upload documents or photos you want stored with your home record.',
      'Find contractors, request service, review estimates, and view invoices.',
    ];
  return (
    <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-3">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-blue-700">After signup</p>
      <ul className="mt-2 space-y-1 text-sm leading-5 text-blue-950">
        {items.map(item => <li key={item}>- {item}</li>)}
      </ul>
    </div>
  );
}
