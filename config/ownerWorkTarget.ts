// Build-time selection for the web bundle only. Never grant a draft entitlement here.
const sandbox = 'https://zpzdkoaubyjtsomccxya.supabase.co';
const production = 'https://uqgtheclhxqlnjpfmheq.supabase.co';

const expenseBranch = 'codex/owner-work-expenses-1214';

export function isWorkPreview(environment?: string, branch?: string) {
  return environment === 'preview' && (branch === 'codex/core-web-pilot-1213' || branch === 'codex/work-home-1214' || branch === expenseBranch);
}

export function expensePreviewEnabled(environment?: string, branch?: string, backend?: string) {
  return environment === 'preview' && branch === expenseBranch && backend === sandbox;
}

export function ownerWorkTarget(environment?: string, branch?: string, backend?: string) {
  if (environment === 'production' && backend === production) return production;
  if (isWorkPreview(environment, branch) && backend === sandbox) return sandbox;
  return '';
}
