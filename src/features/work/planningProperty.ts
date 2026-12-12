import type { ContractorLocalContact } from '../../types';
import type { DurableDraftSubject } from '../drafts/durableDraftMappings';
import type { DurableDraftSupabaseClient } from '../drafts/durableDraftLaunchApi';
import { normalizeLocalCustomerSummaries } from '../customers/localCustomerDirectory';
import { contractorInvoiceServiceAddress, type ServiceAddressConnection } from '../invoices/invoicePdfAddress';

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
