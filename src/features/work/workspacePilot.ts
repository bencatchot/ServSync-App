import { useEffect, useState } from 'react';
import { normalizeDurableDraftCohortUuid } from '../drafts/durableDraftCohortAvailability';

type Mode = 'off' | 'ledger' | 'workspace';
type Enrollment = Readonly<Record<string, Exclude<Mode, 'off'>>>;

// Release configuration, never authorization. Only the fictional Preview tenant.
// Roll back to regular Work by changing workspace to ledger, retaining private history.
// A digest avoids publishing fixture IDs. It is neither a secret nor a permission.
const sandboxEnrollment: Enrollment = {
  '0faad5c524b6bed2a46eb1e03e62e5a19f727ad04a705434b30d57a71b26e2ed': 'workspace',
};

export async function sandboxPilotMode(
  contractorId: string,
  enrollment: Enrollment = sandboxEnrollment,
): Promise<Mode> {
  const id = normalizeDurableDraftCohortUuid(contractorId);
  if (!id) return 'off';
  const bytes = new TextEncoder().encode('servsync-workspace-sandbox:' + id);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const key = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  const mode = enrollment[key];
  return mode === 'ledger' || mode === 'workspace' ? mode : 'off';
}

export function useWorkspacePilot(
  contractorId: string | undefined,
  userId: string,
  draftsEnabled: boolean,
  backendUrl: string | undefined,
): Mode {
  const eligible = import.meta.env.VITE_JOB_WORKSPACE_PREVIEW === true
    && backendUrl === 'https://zpzdkoaubyjtsomccxya.supabase.co'
    && draftsEnabled && Boolean(userId && contractorId);
  const [result, setResult] = useState<{ contractorId: string; userId: string; mode: Mode }>();
  useEffect(() => {
    let current = true;
    setResult(undefined);
    if (eligible && contractorId) {
      void sandboxPilotMode(contractorId).then(mode => {
        if (current) setResult({ contractorId, userId, mode });
      }).catch(() => { /* Missing Web Crypto leaves regular Work in place. */ });
    }
    return () => { current = false; };
  }, [eligible, contractorId, userId]);

  return eligible && result && result.contractorId === contractorId && result.userId === userId
    ? result.mode : 'off';
}
