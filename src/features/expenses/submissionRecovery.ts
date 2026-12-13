import type { Scope } from './ledger';

type StorageAccess = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// Persist only an opaque key and request UUID. Never persist the expense, document
// identifiers, receipt, or a list of successful submissions.
export async function submissionRecovery(
  identity: string,
  storage: StorageAccess,
  scope: Scope,
  aliases: readonly string[] = [],
) {
  const legacy = 'servsync.expense.pending:' + identity;
  const origin = scope.kind + ':' + scope.id;
  // Only a verified work record may bridge a consumed plan to its outputs.
  const links = aliases.includes(origin) ? aliases.filter(id => /^(job|draft|estimate):/.test(id)) : [];
  const keys = await Promise.all([...new Set([origin, ...links])].map(async link => {
    const bytes = new TextEncoder().encode(JSON.stringify([identity, link]));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return 'servsync.expense.pending:v2:' + Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  }));

  function read() {
    for (const key of keys) {
      const id = storage.getItem(key);
      if (id) return id;
    }
    return null;
  }

  return {
    read,
    start(requestId: string) {
      const previous = read();
      if (previous && previous !== requestId) return false;
      if (!previous) storage.setItem(keys[0], requestId);
      return true;
    },
    // A stale response or acknowledgment must not clear a newer request.
    clear(requestId: string) {
      for (const key of keys) {
        if (storage.getItem(key) === requestId) storage.removeItem(key);
      }
    },
    readLegacy: () => storage.getItem(legacy),
    clearLegacy(requestId: string) {
      if (storage.getItem(legacy) === requestId) storage.removeItem(legacy);
    },
  };
}

export type SubmissionRecovery = Awaited<ReturnType<typeof submissionRecovery>>;
