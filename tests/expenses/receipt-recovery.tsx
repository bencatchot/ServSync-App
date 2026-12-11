import { useState } from 'react';
import { submissionRecovery } from '../../src/features/expenses/submissionRecovery';
import { createRoot } from 'react-dom/client';
import { ExpensePanel } from '../../src/features/expenses/ExpensePanel';
import type { ExpenseGateway, Submission } from '../../src/features/expenses/ledger';
import '../../src/features/expenses/review.css';

const role = new URLSearchParams(location.search).get('role');
const failure = new URLSearchParams(location.search).get('failure');
let attempted=false;
const committed=new Set<string>();
const writes: Pick<Submission,'amountCents'|'vendor'>[] = [];
const output = document.getElementById('gateway-writes')!;
output.textContent = '[]';
const gateway: ExpenseGateway = {
  read: () => role === 'owner'
    ? {kind:'manage',entries:[],costsCents:0,acceptedPreTaxCents:null,projectedGrossCents:null}
    : {kind:'capture'},
  submit: (_scope,input) => {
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
  return <div className="ex-embedded"><button onClick={()=>setOpen(!open)}>{open?'Close fixture':'Reopen fixture'}</button>{open && <ExpensePanel scope={{kind:'job',id:'fictional-job'}} gateway={gateway} recovery={failure ? submissionRecovery('fictional-retry-test',localStorage):undefined}/>}</div>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
