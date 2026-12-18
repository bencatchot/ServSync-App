import type { RouteProperty } from './RoadMileage';
import type { SavedScope } from './savedScopePrice';
import { JobClosing, type CloseAction } from './JobClosing';
import { useEffect, useState } from 'react';
import type { WorkRecord } from '../work/workRecords';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TradeSectionContractorRole } from '../trade-sections/tradeSectionAvailability';
import { AssignedJobExpenses, DurableExpenseDrawer, PricingExpenseAction } from './DurableExpenseDrawer';

export function privateExpensesEnabled(backendUrl:string|undefined) {
  const local = import.meta.env.DEV && import.meta.env.VITE_SERVSYNC_DEV_JOB_EXPENSES === 'true'
    && /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/?$/.test(backendUrl ?? '');
  const target = import.meta.env.VITE_SERVSYNC_EXPENSE_TARGET;
  return local || Boolean(target && backendUrl === target);
}
export function jobCloseoutPreviewEnabled(backendUrl?:string) {
  return import.meta.env.VITE_SERVSYNC_JOB_CLOSEOUT_PREVIEW === 'true' && (
    backendUrl === 'https://zpzdkoaubyjtsomccxya.supabase.co' ||
    (import.meta.env.DEV && /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/?$/.test(backendUrl ?? '')));
}
export function canManagePrivateExpenses(role:TradeSectionContractorRole) {
  return role==='owner'||role==='admin'||role==='office';
}
export function createPrivateExpenseRenderer(client:SupabaseClient|null, workspaceId:string|undefined, userId:string, role:TradeSectionContractorRole, backendUrl:string|undefined, recoveryAliases?:readonly string[]) {
  const enabled = privateExpensesEnabled(backendUrl);
  const manager = canManagePrivateExpenses(role);
  return (kind:'estimate'|'job'|'draft', id:string, contractorId:string, aliases = recoveryAliases, overview = false, closeout?:WorkRecord, closing?:CloseAction, savedScope?:SavedScope) => {
    if (!enabled || !client || workspaceId !== contractorId) return null;
    const key = [userId, contractorId, role, kind, id].join(':');
    const recoveryKey = userId + ':' + contractorId;
    if (manager) return <DurableExpenseDrawer key={key} overview={overview} closing={closing} client={client} recoveryAliases={aliases} closeout={overview && role === 'owner' &&
      jobCloseoutPreviewEnabled(backendUrl) && closeout ? {...closeout,savedScope} : undefined} scope={{kind,id}} recoveryKey={recoveryKey} />;
    return kind === 'job' && role === 'field_tech'
      ? <AssignedJobExpenses key={key} client={client} id={id} recoveryKey={recoveryKey} />
      : null;
  };
}

// This controls discovery only. Every ledger operation independently checks enrollment.
export function useExpenseEnrollment(client: SupabaseClient | null, backend: string | undefined, company: string | undefined, user: string) {
  return { ...useExpenseDiscovery(privateExpensesEnabled(backend) ? client : null, company, user), configured: privateExpensesEnabled(backend) };
}

type Access = 'checking' | 'allowed' | 'unavailable' | 'failed';

// A transport failure is recoverable. Only a positive reply for this identity
// may mount the expense controls. Ignore stale replies after focus or sign-out.
export function useExpenseDiscovery(client: SupabaseClient | null, company: string | undefined, user: string) {
  const [result, setResult] = useState<{key:string; state:Access}>();
  const [attempt, setAttempt] = useState(0);
  const key = client && company && user ? user + ':' + company : '';
  useEffect(() => {
    setResult(undefined);
    if (!key || !client) return;
    const api = client;
    let pending: AbortController | undefined;
    async function refresh() {
      pending?.abort();
      const request = new AbortController();
      pending = request;
      const timer = window.setTimeout(() => request.abort(), 10000);
      let state: Access = 'failed';
      try {
        const {data,error,status} = await api.rpc('servsync_job_expense_view', {p_kind:'access', p_id:company})
          .abortSignal(request.signal);
        if (!error && data?.kind === 'access') state = 'allowed';
        else if (data?.kind === 'unavailable' || status === 401 || status === 403 || error?.code === '42501')
          state = 'unavailable';
      } catch {
        // Retry here without reloading the pricing editor.
      } finally {
        window.clearTimeout(timer);
        if (pending === request) setResult({key,state:request.signal.aborted ? 'failed' : state});
      }
    }
    void refresh();
    window.addEventListener('focus',refresh);
    window.addEventListener('online',refresh);
    return () => {
      pending?.abort();
      pending = undefined;
      window.removeEventListener('focus',refresh);
      window.removeEventListener('online',refresh);
    };
  }, [client,company,key,attempt]);
  const state: Access = !key ? 'unavailable' : result?.key === key ? result.state : 'checking';
  return {state, enabled:state === 'allowed', retry:()=>setAttempt(n=>n+1)};
}

export function createPlanningExpenseRenderer(
  access: ReturnType<typeof useExpenseEnrollment>, client: SupabaseClient | null,
  company: string, user: string, role: TradeSectionContractorRole, backendUrl?:string,
) {
  if (!client || !canManagePrivateExpenses(role)) return undefined;
  return (id:string, pricing = false, workingPrice?:number|null, closing?:CloseAction, routeProperty?:RouteProperty) => access.enabled
    ? <PricingExpenseAction closing={closing} key={[user,company,role,id].join(':')} client={client}
      closeout={pricing && role === 'owner' && jobCloseoutPreviewEnabled(backendUrl) ? {estimates:[],invoices:[],workingPrice,routeProperty} : undefined} scope={{kind:'draft',id}} recoveryKey={user+':'+company} />
    : <>{expenseAccessHint(access)}{closing && <JobClosing action={closing}/>}</>;
}

export function expenseAccessHint(access:ReturnType<typeof useExpenseEnrollment>) {
  if (access.state === 'unavailable') return <span role="status" className="col-span-full text-sm font-medium text-slate-700">
    {access.configured === false ? 'Expenses are unavailable in this build.' :
      'Expenses are unavailable for this account in this workspace. Check the business and account you’re using.'}
  </span>;
  if (access.state === 'checking') return <span role="status"
    className="inline-flex min-h-11 items-center justify-center px-1 text-sm text-slate-600">Checking expense access…</span>;
  if (access.state !== 'failed') return null;
  return <button type="button" onClick={access.retry}
    className="min-h-11 rounded-lg border border-blue-200 bg-white px-2 text-sm font-semibold text-blue-700">
    Retry expense access
  </button>;
}
