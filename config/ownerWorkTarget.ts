// Build-time selection for the web bundle only. Never grant a draft entitlement here.
const sandbox = 'https://zpzdkoaubyjtsomccxya.supabase.co';
const production = 'https://uqgtheclhxqlnjpfmheq.supabase.co';

const expenseBranch = 'codex/owner-work-expenses-1214';

// The release source must be built separately for each environment.
// This selects the discovery RPC only. Enrollment and roles remain server-side.
const expenseRelease = 'codex/expense-web-rc-1214';
const ownerPlanPreview = 'codex/servsync-job-closeout-save-20261216';

export function isOwnerPlanPreview(environment?:string, branch?:string) {
  return environment === 'preview' && branch === ownerPlanPreview;
}

export function isWorkPreview(environment?: string, branch?: string) {
  return environment === 'preview' && (branch === 'codex/core-web-pilot-1213' || branch === 'codex/work-home-1214' || branch === expenseBranch || branch === expenseRelease || branch === ownerPlanPreview);
}

export function expensePreviewEnabled(environment?: string, branch?: string, backend?: string) {
  return environment === 'preview' && (branch === expenseBranch || branch === expenseRelease || branch === ownerPlanPreview) && backend === sandbox;
}

export function expenseDiscoveryTarget(environment?: string, branch?: string, backend?: string) {
  if (expensePreviewEnabled(environment, branch, backend)) return sandbox;
  if (environment === 'production' && branch === expenseRelease && backend === production) return production;
  return '';
}

export function ownerWorkTarget(environment?: string, branch?: string, backend?: string) {
  if (environment === 'production' && backend === production) return production;
  if (isWorkPreview(environment, branch) && backend === sandbox) return sandbox;
  return '';
}
