import { useState } from 'react';
import { submissionRecovery } from '../../src/features/expenses/submissionRecovery';
import { createRoot } from 'react-dom/client';
import { ExpensePanel } from '../../src/features/expenses/ExpensePanel';
import type { ExpenseGateway, Submission } from '../../src/features/expenses/ledger';
import '../../src/features/expenses/review.css';

const role = new URLSearchParams(location.search).get('role');
const failure = new URLSearchParams(location.search).get('failure');
const pending = new URLSearchParams(location.search).has('pending');
const scope = { kind: 'job' as const, id: new URLSearchParams(location.search).get('job') || 'fictional-job' };
const recovery = failure || pending ? await submissionRecovery('fictional-retry-test', localStorage, scope) : undefined;
let finishPending: (()=>void)|undefined;
const requestIds:string[]=[];
let attempted=false;
const committed=new Set<string>();
const writes: Pick<Submission,'amountCents'|'vendor'>[] = [];
const output = document.getElementById('gateway-writes')!;
output.textContent = '[]';
const gateway: ExpenseGateway = {
  read: () => role === 'owner'
    ? {kind:'manage',entries:[],costsCents:0,acceptedPreTaxCents:null,projectedGrossCents:null}
    : {kind:'capture'},
  submit: async (_scope,input) => {
    requestIds.push(input.requestId);
    document.getElementById('gateway-request-ids')!.textContent=JSON.stringify(requestIds);
    if(pending) await new Promise<void>(resolve=>{finishPending=resolve;});
    // Capture every call, including ones that the application should have blocked.
    if(failure==='before' && !attempted){attempted=true;throw Error('Response unavailable.');}
    if(!committed.has(input.requestId)){committed.add(input.requestId);writes.push({amountCents:input.amountCents,vendor:input.vendor,...(input.receipt ? {photoName:input.receipt.name} : {})});}
    output.textContent = JSON.stringify(writes);
    if(failure==='after' && !attempted){attempted=true;throw Error('Response unavailable.');}
  },
  receipt: () => null,
  void: () => {},
};
export function Fixture(){
  const [open,setOpen]=useState(true);
  return <div className="ex-embedded"><span id="gateway-request-ids"/>{pending && <button onClick={()=>{finishPending?.();finishPending=undefined;}}>Finish pending request</button>}<button onClick={()=>setOpen(!open)}>{open?'Close fixture':'Reopen fixture'}</button>{open && <ExpensePanel scope={scope} gateway={gateway} recovery={recovery}/>}</div>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
