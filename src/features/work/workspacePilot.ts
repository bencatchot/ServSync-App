type Mode = 'off' | 'workspace';

// The existing draft entitlement is bound to the current contractor and session.
// A backend mismatch or unresolved entitlement leaves regular Work in place.
export function ownerWorkspaceMode(
  draftsEnabled: boolean,
  backendUrl: string | undefined,
  target: string | undefined,
): Mode {
  return draftsEnabled && target && target === backendUrl ? 'workspace' : 'off';
}

export function canOpenOwnerWorkspace(
  mode: Mode, contractor: { id: string; owner_user_id: string } | null | undefined,
  userId: string, role: string | null | undefined, drafts: { canReadDrafts: boolean; contractorId?: string | null },
) {
  return mode === 'workspace' && Boolean(userId && contractor?.id) && contractor?.owner_user_id === userId
    && role === 'owner' && drafts.canReadDrafts && drafts.contractorId === contractor.id;
}
