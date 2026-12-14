import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TradeSectionContractorRole } from '../trade-sections/tradeSectionAvailability';
import { AssignedJobExpenses, DurableExpenseDrawer } from './DurableExpenseDrawer';

export function privateExpensesEnabled(backendUrl:string|undefined) {
  const local = import.meta.env.DEV && import.meta.env.VITE_SERVSYNC_DEV_JOB_EXPENSES === 'true'
    && /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/?$/.test(backendUrl ?? '');
  const sandboxPreview = import.meta.env.VITE_SERVSYNC_EXPENSE_SANDBOX_PREVIEW === 'true'
    && backendUrl === 'https://zpzdkoaubyjtsomccxya.supabase.co';
  return local || sandboxPreview;
}
export function canManagePrivateExpenses(role:TradeSectionContractorRole) {
  return role==='owner'||role==='admin'||role==='office';
}
export function createPrivateExpenseRenderer(client:SupabaseClient|null, workspaceId:string|undefined, userId:string, role:TradeSectionContractorRole, backendUrl:string|undefined, recoveryAliases?:readonly string[]) {
  const enabled = privateExpensesEnabled(backendUrl);
  const manager = canManagePrivateExpenses(role);
  return (kind:'estimate'|'job'|'draft', id:string, contractorId:string, aliases = recoveryAliases) => {
    if (!enabled || !client || workspaceId !== contractorId) return null;
    const key = [userId, contractorId, role, kind, id].join(':');
    const recoveryKey = userId + ':' + contractorId;
    if (manager) return <DurableExpenseDrawer key={key} client={client} recoveryAliases={aliases} scope={{kind,id}} recoveryKey={recoveryKey} />;
    return kind === 'job' && role === 'field_tech'
      ? <AssignedJobExpenses key={key} client={client} id={id} recoveryKey={recoveryKey} />
      : null;
  };
}

// This controls discovery only. Every ledger operation independently checks enrollment.
export function useExpenseEnrollment(client: SupabaseClient | null, backend: string | undefined, company: string | undefined, user: string) {
  const [enrolled, setEnrolled] = useState('');
  const key = client && company && privateExpensesEnabled(backend) ? user + ':' + company : '';
  useEffect(() => {
    let active = true;
    setEnrolled('');
    if (!key || !client) return;
    async function refresh() {
      try {
        const response = await client!.rpc('servsync_job_expense_view', {p_kind:'access', p_id:company});
        if (active) setEnrolled(!response.error && response.data?.kind === 'access' ? key : '');
      } catch {
        if (active) setEnrolled('');
      }
    }
    void refresh();
    window.addEventListener('focus',refresh);
    return () => { active = false; window.removeEventListener('focus',refresh); };
  }, [client,company,key]);
  return Boolean(key && enrolled === key);
}
