// Build-time selection for the web bundle only. Never grant a draft entitlement here.
const sandbox = 'https://zpzdkoaubyjtsomccxya.supabase.co';
const production = 'https://uqgtheclhxqlnjpfmheq.supabase.co';

export function ownerWorkTarget(environment?: string, branch?: string, backend?: string) {
  if (environment === 'production' && backend === production) return production;
  if (environment === 'preview' && (branch === 'codex/core-web-pilot-1213' || branch === 'codex/expense-lifecycle-preview') && backend === sandbox) return sandbox;
  return '';
}
