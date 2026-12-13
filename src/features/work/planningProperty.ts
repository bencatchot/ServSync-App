import type { WorkRecord } from './workRecords';
import type { ContractorLocalContact, Inspection, Estimate, Invoice } from '../../types';
import type { DurableDraftSubject } from '../drafts/durableDraftMappings';
import type { DurableDraftSupabaseClient } from '../drafts/durableDraftLaunchApi';
import { normalizeLocalCustomerSummaries } from '../customers/localCustomerDirectory';
import { contractorInvoiceServiceAddress, type ServiceAddressConnection } from '../invoices/invoicePdfAddress';

// Use the record that owns this overview. A related invoice cannot supply a
// missing job address, even when it names the same customer.
export function overviewPropertySource(row: WorkRecord) {
  if (row.unavailable || row.legacy) return null;
  if (row.draft) return row.draft.status === 'active' ? row.draft.draftId : null;
  if (row.job) return row.job;
  if (row.estimates.length) return row.estimates.length === 1 ? row.estimates[0] : null;
  return row.invoices.length === 1 ? row.invoices[0] : null;
}

export function savedPropertySubject(record: Inspection | Estimate | Invoice, contractorId: string): DurableDraftSubject | null {
  if (!contractorId || record.contractor_id !== contractorId) return null;
  if (record.local_contact_id && record.local_home_id && !record.homeowner_user_id && !record.home_id) {
    return {type:'local_contact', localContactId:record.local_contact_id, localHomeId:record.local_home_id};
  }
  if (record.homeowner_user_id && record.home_id && !record.local_contact_id && !record.local_home_id) {
    return {type:'connected_homeowner', homeownerUserId:record.homeowner_user_id, homeId:record.home_id,
      serviceRequestId:record.service_request_id};
  }
  return null;
}

export async function readPlanningProperty(client: DurableDraftSupabaseClient, contractorId: string, subject: DurableDraftSubject) {
  const empty = { serviceLabel: '', serviceAddress: '' };
  if (subject.type === 'local_contact') {
    if (!subject.localContactId || !subject.localHomeId) return empty;
    const { data, error } = await client.rpc('servsync_list_local_customer_summaries');
    return error ? empty : propertyAddress(subject, contractorId, normalizeLocalCustomerSummaries(data, contractorId), []);
  }
  if (!subject.homeownerUserId || !subject.homeId) return empty;
  const { data, error } = await client.rpc('servsync_contractor_connected_homeowners')
    .eq('homeowner_user_id', subject.homeownerUserId).eq('status', 'active')
    .select('homeowner_user_id,status,permissions,homes').maybeSingle();
  return error || !data ? empty : propertyAddress(subject, contractorId, [], [data]);
}

// Resolve only the saved property against the current authorized context.
function propertyAddress(subject: DurableDraftSubject, contractorId: string,
  locals: ContractorLocalContact[], connections: ServiceAddressConnection[]) {
  const connected = subject.type === 'connected_homeowner';
  const ids = {
    contractor_id: contractorId,
    homeowner_user_id: connected ? subject.homeownerUserId : null,
    home_id: connected ? subject.homeId : null,
    local_contact_id: connected ? null : subject.localContactId,
    local_home_id: connected ? null : subject.localHomeId,
  };
  return contractorInvoiceServiceAddress(ids,
    connections.find(c => c.status === 'active' && c.homeowner_user_id === ids.homeowner_user_id),
    locals.find(c => c.id === ids.local_contact_id && c.contractor_id === contractorId));
}
