import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Camera, Check, ChevronDown, LockKeyhole, Plus, ReceiptText, X } from 'lucide-react';
import { categories, centsFromText, validateSubmission, type Category, type ExpenseGateway, type Scope, type Submission } from './ledger';

import type { SubmissionRecovery } from './submissionRecovery';

const usd = (c: number) => new Intl.NumberFormat('en-US',{style:'currency', currency:'USD'}).format(c / 100);
function today() { const d = new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); }

export function ExpensePanel({ gateway, scope, recovery, startAdding = false, returnToReview }: {returnToReview?:()=>void; startAdding?:boolean; gateway:ExpenseGateway; scope:Scope; recovery?:SubmissionRecovery}) {
  function readPending() {
    try {
      return { current: recovery?.read(), legacy: recovery?.readLegacy() };
    } catch { return null; }
  }
  const [pending,setPending] = useState(readPending);
  const unresolved = !pending || pending.current;
  const storageError = 'Could not check pending expenses on this device. Reopen the app before recording an expense.';
  const [retry,setRetry]=useState<Submission|null>(null);
  const [amount,setAmount] = useState('');
  const [vendor,setVendor] = useState('');
  const [day,setDay] = useState(today);
  const [category,setCategory] = useState<Category>('Materials');
  const [file,setFile] = useState<File>();
  const [opened,setOpened] = useState(startAdding);
  const [revision,refresh] = useState(0);
  const confirmation = useRef<HTMLParagraphElement>(null);
  const [message,setMessage] = useState('');
  useEffect(() => { if (message) confirmation.current?.focus(); }, [message]);
  const [busy,setBusy] = useState(false);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const [preview,setPreview] = useState<File | null>(null);
  const [url,setUrl] = useState('');
  const [voidId,setVoidId] = useState<string | null>(null);
  const submitKey = useRef(crypto.randomUUID());
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const choosePhotoButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const ident = useId();
  useEffect(() => {
    if (!preview) { setUrl(''); return; }
    const next = URL.createObjectURL(preview);
    setUrl(next); dialog.current?.showModal(); closeButton.current?.focus();
    return () => { URL.revokeObjectURL(next); };
  },[preview]);
  const view = gateway.read(scope);
  if (view.kind === 'unavailable') return <section className="ex-card"><h2>Expenses unavailable</h2><p>You don’t have access to expenses for this work.</p></section>;
  const isManager = view.kind === 'manage';
  function clearPhoto() {
    setFile(undefined);
    if (fileInput.current) fileInput.current.value = '';
    if (cameraInput.current) cameraInput.current.value = '';
  }
  function removePhoto() {
    clearPhoto();
    setError('');
    choosePhotoButton.current?.focus();
  }
  function acknowledge(kind:'recorded'|'missing'|'legacy') {
    if (!pending || !recovery) return;
    try {
      if (kind === 'legacy' && pending.legacy) recovery.clearLegacy(pending.legacy);
      else if (pending.current) recovery.clear(pending.current);
      setPending(readPending());
      setError('');
      setMessage(kind === 'recorded' ? 'You marked this expense as recorded. Do not enter it again.'
        : kind === 'missing' ? 'You marked this expense as missing. Enter it once, including any receipt.'
        : 'Older reminder dismissed on this device.');
    } catch { setError(storageError); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || unresolved) return;
    setError(''); setMessage(''); setBusy(true); setSaving(true);
    try {
      const cents = centsFromText(amount);
      if (cents === null) throw Error('Enter a positive amount, such as 24.95.');
      const input = retry ?? {amountCents:cents, vendor, day, category, receipt:file, requestId:submitKey.current};
      validateSubmission(input);
      if (recovery && !recovery.start(input.requestId)) {
        setPending(readPending());
        return;
      }
      setRetry(input);
      await gateway.submit(scope, input);
      recovery?.clear(input.requestId); setRetry(null); setPending(readPending());
      setMessage(isManager ? usd(input.amountCents) + ' saved to this job' + (file ? ' with receipt.' : '.') : 'Expense submitted for this job.'); setAmount(''); setVendor(''); clearPhoto(); setOpened(false);
      submitKey.current = crypto.randomUUID(); refresh(revision+1);
    } catch(e) { setError(e instanceof Error ? e.message : 'Could not record expense.'); } finally { setBusy(false); setSaving(false); }
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError('');
    try { await action(); } catch { setError('This expense action could not be completed. Try again.'); } finally { setBusy(false); }
  }
  const planning = scope.kind === 'draft' && view.kind === 'manage' && view.acceptedPreTaxCents === null;
  return <section className="ex-card">
    {planning ? <div className="mb-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="!text-base font-bold text-slate-950">Job expenses</h2>
        <strong className="text-slate-950">{usd(view.costsCents)}</strong>
      </div>
      <p className="flex items-center gap-1 text-sm text-slate-600"><LockKeyhole size={14}/> Private to your team</p>
    </div> : <>
    <div className="ex-top"><div><span className="ex-private"><LockKeyhole size={13}/> Contractor only</span><h2>{isManager ? 'Job expenses' : 'Record an expense'}</h2>
      <p>{isManager ? 'Direct costs for this work. Never included on customer documents.' : 'Enter what you spent on this assigned job. A receipt is optional.'}</p></div></div>
    {view.kind === 'manage' && <div className="ex-metrics">
      <div><span>Accepted estimate subtotal</span><strong>{view.acceptedPreTaxCents === null ? 'Not available' : usd(view.acceptedPreTaxCents)}</strong></div>
      <div><span>Recorded direct costs</span><strong>{usd(view.costsCents)}</strong></div>
      <div className="ex-highlight"><span>Estimate less recorded costs*</span><strong>{view.projectedGrossCents === null ? 'Not available' : usd(view.projectedGrossCents)}</strong></div>
    </div>}
    {isManager && <p className="ex-hint">*Accepted estimate subtotal before discounts and tax less recorded direct costs. Deposits and collections are separate. This excludes overhead.</p>}
    </>}
    {message && <p tabIndex={-1} ref={confirmation} role="status" className="ex-success"><Check size={16}/>{message}</p>}
    {!pending && <p role="alert" className="ex-error">{storageError}</p>}
    {pending?.current && <div role="alert" className="ex-error">
      <p><strong>A previous submission could not be confirmed for this job.</strong></p>
      <p>{isManager ? 'Check the recorded expenses for this job before entering it again.'
        : 'Ask the owner or office to check this job before entering the expense again.'}</p>
      <p>Your choice clears this reminder on this device. It does not verify or change the expense.</p>
      <button type="button" onClick={()=>acknowledge('recorded')}>{isManager ? 'I found the expense' : 'I was told it was recorded'}</button>
      <button type="button" onClick={()=>acknowledge('missing')}>{isManager ? 'I checked and it’s missing' : 'I was told it’s missing'}</button>
    </div>}
    {pending?.legacy && !pending.current && <div role="alert" className="ex-error">
      <p><strong>Older expense reminder — job unknown</strong></p>
      <p>This device cannot tell which job the expense belongs to. {isManager
        ? 'Check the original job’s expenses before entering it again.'
        : 'Ask the owner or office to check the original job before entering it again.'}</p>
      <p>Dismissing this reminder does not verify any expense.</p>
      <button type="button" disabled={busy} onClick={()=>acknowledge('legacy')}>{isManager
        ? 'I checked the original job' : 'I checked with the owner or office'}</button>
    </div>}
    {retry && saving && <p role="status">Saving expense…</p>}
    {retry && !saving && <p role="alert">The save was not confirmed. Retry this same expense without changing its fields. Do not create another entry; it may already be recorded.</p>}
    {!unresolved && isManager && !opened && <button type="button" className={planning ? "min-h-11 !rounded-xl !border-blue-200 !text-sm !font-semibold !text-blue-700" : "ex-primary"} onClick={()=>{setOpened(true);setMessage('');}}><Plus size={17}/> Add expense</button>}
    {!unresolved && (opened || !isManager) && <form onSubmit={save} className="ex-form">
      <fieldset disabled={busy || Boolean(retry)}><div className="ex-fields"><label>Amount ($)<input required autoComplete="off" inputMode="decimal" placeholder="0.00" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
      <label>Purchase date<input type="date" required value={day} onChange={e=>setDay(e.target.value)}/></label>
      <label>Category<select value={category} onChange={e=>setCategory(e.target.value as Category)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
      <label>Vendor <small>(optional)</small><input maxLength={140} value={vendor} placeholder="e.g. Supply house" onChange={e=>setVendor(e.target.value)}/></label></div>
      <div className="ex-receipt"><Camera size={19}/><strong>Receipt photo <small>(optional JPG or PNG, up to 3 MB)</small></strong>
      <p className="ex-hint">If your iPhone supplies HEIC/HEIF, choose a JPG/PNG copy or remove the photo and save the expense without it.</p>
      <div className="ex-actions"><button type="button" disabled={busy} onClick={()=>cameraInput.current?.click()}>Take photo</button><button ref={choosePhotoButton} type="button" disabled={busy} onClick={()=>fileInput.current?.click()}>Choose photo</button></div>
      <input hidden ref={cameraInput} aria-label="Take receipt photo" type="file" accept="image/jpeg,image/png" capture="environment" onChange={e=>{if (e.target.files?.[0]) setFile(e.target.files[0]);}}/>
      <input hidden ref={fileInput} id={ident} aria-label="Choose receipt photo" type="file" accept="image/jpeg,image/png" onChange={e=>{if (e.target.files?.[0]) setFile(e.target.files[0]);}}/>
      {file && <div className="ex-photo-attached"><small>Attached: {file.name}</small><button type="button" disabled={busy} onClick={removePhoto}>Remove photo</button></div>}</div>
      </fieldset><div className="ex-actions"><button className="ex-primary" type="submit" disabled={busy}>{saving ? 'Saving expense…' : retry ? 'Retry same expense' : 'Record expense'}</button>{isManager && <button type="button" disabled={busy || Boolean(retry)} onClick={()=>{if (returnToReview) return returnToReview(); setOpened(false); clearPhoto(); setError(''); setAmount(''); setVendor('');}}>Cancel</button>}</div></form>}
    {error && <div role="alert" className="ex-error">{error}</div>}
    {!returnToReview && view.kind === 'manage' && (!planning || view.entries.length > 0) && <div className="ex-entries"><h3>Recorded expenses <span>{view.entries.length}</span></h3>
      {view.entries.length === 0 && <p>No expenses recorded for this work yet.</p>}
      {view.entries.map(e=><article key={e.id}><div className="ex-row"><ReceiptText size={20}/><div><b>{e.vendor || e.category}</b><small>{e.day} · {e.category}</small></div><strong>{usd(e.amountCents)}</strong></div>
      <div className="ex-links">{e.hasReceipt && <button disabled={busy} onClick={()=>void run(async()=>setPreview(await gateway.receipt(scope,e.id)))}>View receipt</button>}
      {voidId===e.id ? <><span>Remove from job costs?</span><button disabled={busy} onClick={()=>void run(async()=>{await gateway.void(scope,e.id);setVoidId(null);setMessage('Expense removed from job costs.');refresh(revision+1);})}>Yes, remove</button><button onClick={()=>setVoidId(null)}>Keep</button></> : <button onClick={()=>setVoidId(e.id)}>Correct an entry <ChevronDown size={12}/></button>}</div></article>)}{view.loadMore && <button disabled={busy} onClick={()=>void run(view.loadMore!)}>Load older expenses</button>}</div>}
    {preview && <dialog ref={dialog} onClose={()=>setPreview(null)}><div className="ex-top"><h3>Private receipt</h3><button ref={closeButton} aria-label="Close receipt" onClick={()=>dialog.current?.close()}><X size={16}/></button></div>{url && <img src={url} alt="Attached purchase receipt" onError={()=>{dialog.current?.close();setPreview(null);setError("This receipt could not be displayed. Try opening it again.");}}/>}</dialog>}
  </section>;
}
