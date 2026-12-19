// Only an unresolved request ID is persisted. Never amounts, vendor, photos,
// receipt bytes, tokens, ledger entries or successful submission history.
export function submissionRecovery(identity:string, storage:Pick<Storage,'getItem'|'setItem'|'removeItem'>) {
  const key=`servsync.expense.pending:${identity}`;
  return {
    read:()=>storage.getItem(key),
    start:(requestId:string)=>storage.setItem(key,requestId),
    clear:()=>storage.removeItem(key),
  };
}
export type SubmissionRecovery=ReturnType<typeof submissionRecovery>;
