import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Estimate, Invoice } from '../../types';

import { listLocalEstimateDeliveryLinks } from '../estimates/requestFreeEstimateDelivery';
import { listLocalInvoiceDeliveryLinks } from '../invoices/requestFreeInvoiceDelivery';

import type { PortalRefresh } from './documentActivity';

type Doc = Estimate | Invoice;
type Times = { sent_at: string; delivered_at?: string; opened_at?: string };
function target(doc: Doc) {
  return {p_kind: 'invoice_type' in doc ? 'invoice' : 'estimate', p_id: doc.id, p_version: doc.updated_at};
}

async function portalEvent(client: SupabaseClient, doc: Doc, action: 'delivered'|'opened'|'status'): Promise<Times | undefined> {
  if (!doc.homeowner_user_id || doc.local_contact_id || !doc.updated_at || ['draft','revised','void'].includes(doc.status)) return;
  try {
    const {data,error} = await client.rpc('servsync_job_portal_event', {...target(doc),p_action:action});
    if (error || !data || data.id !== doc.id || data.kind !== target(doc).p_kind || !data.sent_at) return;
    for (const value of [data.sent_at,data.delivered_at,data.opened_at]) {
      if (value != null && (typeof value !== 'string' || !Number.isFinite(Date.parse(value)))) return;
    }
    return data;
  } catch { /* Tracking must never interrupt reading, responding or paying. */ }
}

// Only mounted on signed-in homeowner cards. Details are expanded by a
// homeowner action. A list render alone can acknowledge availability only.
export function HomeownerPortalCard({client,doc,user,expanded}: {
  client:SupabaseClient|null; doc:Doc; user:string; expanded:boolean;
}) {
  useEffect(() => {
    if (!client || user !== doc.homeowner_user_id) return;
    const frame = requestAnimationFrame(() => {
      if (document.visibilityState === 'visible') void portalEvent(client, doc, expanded ? 'opened' : 'delivered');
    });
    return () => cancelAnimationFrame(frame);
  }, [client,doc,user,expanded]);
  return null;
}

const timestamp = (value:string) => new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});

// A homeowner response changes updated_at. Keep the RPC's version check on
// both reads. Only use an authorized revision of the same issued document.
async function latestRevision(client: SupabaseClient, doc: Doc, source: PortalRefresh) {
  if (!doc.homeowner_user_id || !doc.contractor_id || doc.local_contact_id) return;
  const invoice = 'invoice_type' in doc;
  const {data,error} = await client.from(invoice ? 'invoices' : 'estimates')
    .select(invoice ? source.invoice : source.estimate)
    .eq('id',doc.id).eq('contractor_id',doc.contractor_id)
    .eq('homeowner_user_id',doc.homeowner_user_id).is('local_contact_id',null).maybeSingle();
  const next = data as unknown as Doc | null;
  if (error || !next || next.id !== doc.id || next.contractor_id !== doc.contractor_id ||
      next.homeowner_user_id !== doc.homeowner_user_id || next.home_id !== doc.home_id ||
      next.local_contact_id ||
      !next.updated_at || next.updated_at === doc.updated_at) return;
  if ('invoice_type' in doc) {
    if (!('invoice_type' in next) || doc.job_id !== next.job_id || doc.estimate_id !== next.estimate_id) return;
  } else if ('invoice_type' in next || doc.inspection_id !== next.inspection_id) return;
  const evidence = await portalEvent(client,next,'status');
  if (evidence) return next;
}

export function PortalActivity({client,doc,refresh:source}: {client:SupabaseClient;doc:Doc;refresh?:PortalRefresh}) {
  const [external,setExternal] = useState('');
  const [times,setTimes] = useState<Times>();
  useEffect(() => {
    let current = true;
    let pending = false;
    let awaitingOpen = false;
    let timer: number | undefined;
    async function refresh() {
      if (!current || pending || document.visibilityState === 'hidden') return;
      pending = true;
      window.clearTimeout(timer);
      try {
        await readStatus();
      } finally {
        pending = false;
        if (current && source && doc.homeowner_user_id && !doc.local_contact_id &&
            (awaitingOpen || ['sent','viewed','overdue','partially_paid'].includes(doc.status))) {
          timer = window.setTimeout(refresh, 15000);
        }
      }
    }
    async function readStatus() {
      if (doc.status === 'draft' || doc.status === 'revised') return;
      if (doc.local_contact_id && !doc.homeowner_user_id) {
        try {
          const links = 'invoice_type' in doc ? await listLocalInvoiceDeliveryLinks(client,doc.id)
            : await listLocalEstimateDeliveryLinks(client,doc.id);
          const last = links.slice().sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))[0];
          const sent = last && 'email_deliveries' in last && Array.isArray(last.email_deliveries)
            ? last.email_deliveries.filter(a=>a.status==='sent' && a.sent_at).map(a=>a.sent_at).sort().pop() : undefined;
          if(current) setExternal(sent ? 'Email sent · ' + timestamp(sent) : last ? 'Secure link created · ' + timestamp(last.created_at) : '');
        } catch { if (current) setExternal(''); }
      } else {
        let result = await portalEvent(client,doc,'status');
        if (!current) return;
        if (result) awaitingOpen = !result.opened_at;
        if (!result && source && doc.homeowner_user_id) {
          try {
            const latest = await latestRevision(client,doc,source);
            if (!current) return;
            if (latest) {
              source.apply(doc,latest);
              return;
            }
          } catch { /* A failed refresh cannot replace the last confirmed snapshot. */ }
        }
        // Earlier records and deployments can have send evidence only.
        if (!result && doc.homeowner_user_id) {
          const kind = target(doc).p_kind;
          try {
            const {data,error} = await client.from('workflow_activity_events').select('created_at')
              .eq('contractor_id',doc.contractor_id).eq('homeowner_user_id',doc.homeowner_user_id)
              .eq('context_type',kind).eq('event_type',kind+'_sent').eq(kind+'_id',doc.id)
              .order('created_at',{ascending:false}).limit(1).maybeSingle();
            if (!error && data?.created_at && Number.isFinite(Date.parse(data.created_at))) result={sent_at:data.created_at};
          } catch { /* Unsupported histories stay unconfirmed. */ }
        }
        if (current && result) {
          const confirmed = result;
          setTimes(prior => prior?.sent_at === confirmed.sent_at ? {
            ...confirmed,
            delivered_at: prior.delivered_at ?? confirmed.delivered_at,
            opened_at: prior.opened_at ?? confirmed.opened_at,
          } : confirmed);
        }
      }
    }
    refresh();
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return () => {
      current=false;
      window.clearTimeout(timer);
      window.removeEventListener('focus',refresh);
      document.removeEventListener('visibilitychange',refresh);
    };
  }, [client,doc,source]);
  if (doc.status === 'draft' || doc.status === 'revised') return null;
  const issued = 'invoice_type' in doc && doc.issued_at;
  return <div className="space-y-1 rounded-lg bg-slate-50 p-2 text-sm text-slate-700">
    {times ? <>
      <p>Sent in ServSync · {timestamp(times.sent_at)}</p>
      <p>{times.delivered_at ? 'Delivered to homeowner portal · ' + timestamp(times.delivered_at) : 'Portal delivery not yet confirmed'}</p>
      {times.opened_at && <p>First opened · {timestamp(times.opened_at)}</p>}
    </> : <>
      {issued && <p>Issued · {timestamp(issued)}</p>}
      {external && <p>{external}</p>}
      <p>{doc.local_contact_id ? 'External sharing does not confirm receipt or opening.' : 'Portal delivery and opening unconfirmed.'}</p>
    </>}
  </div>;
}
