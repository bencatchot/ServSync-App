import type { SupabaseClient } from '@supabase/supabase-js';
import type { TradeSectionContractorRole } from '../trade-sections/tradeSectionAvailability';
import { DurableExpenseDrawer } from './DurableExpenseDrawer';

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
export function createPrivateExpenseRenderer(client:SupabaseClient|null, workspaceId:string|undefined, userId:string, role:TradeSectionContractorRole, backendUrl:string|undefined) {
  const enabled = privateExpensesEnabled(backendUrl);
  const manager = canManagePrivateExpenses(role);
  return (kind:'estimate'|'job'|'draft',id:string,contractorId:string,startEntry=false) =>
    enabled && client && workspaceId===contractorId && (manager||(kind==='job'&&role==='field_tech'))
      ? <DurableExpenseDrawer key={`${userId}:${contractorId}:${role}:${kind}:${id}`} client={client} startEntry={startEntry} scope={{kind,id}} recoveryKey={`${userId}:${contractorId}`} />
      : null;
}
