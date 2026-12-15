import { supabase } from '../../supabaseClient';
import type { ServiceRequestAppointment, ServiceRequestAppointmentWindow, ServiceRequestSummary } from '../../types';

export function normalizeServiceRequestAppointmentWindows(windows?: ServiceRequestAppointmentWindow[] | null) {
  return (windows || [])
    .filter(window => window.status === 'proposed')
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
}

export async function serviceRequestsWithAppointmentWindows(requests: ServiceRequestSummary[]) {
  const normalizedRequests = requests.map(normalizeServiceRequestSummary);
  const requestIds = normalizedRequests.map(request => request.id).filter(Boolean);
  if (!supabase || requestIds.length === 0) return normalizedRequests;

  const windowsRes = await supabase
    .from('service_request_appointment_windows')
    .select('id,request_id,starts_at,ends_at,status,proposal_batch_id,contractor_note,homeowner_response_note,created_at,accepted_at,cancelled_at')
    .in('request_id', requestIds)
    .eq('status', 'proposed')
    .order('starts_at', { ascending: true });

  if (windowsRes.error) throw windowsRes.error;

  const windowsByRequest = new Map<string, ServiceRequestAppointmentWindow[]>();
  ((windowsRes.data || []) as ServiceRequestAppointmentWindow[]).forEach(window => {
    const existing = windowsByRequest.get(window.request_id) || [];
    existing.push(window);
    windowsByRequest.set(window.request_id, existing);
  });

  return normalizedRequests.map(request => ({
    ...request,
    appointment_windows: normalizeServiceRequestAppointmentWindows(windowsByRequest.get(request.id)),
  }));
}

function normalizeServiceRequestSummary(request: ServiceRequestSummary): ServiceRequestSummary {
  const withDefaults = {
    ...request,
    home_id: request.home_id ?? null,
    home_label: request.home_label ?? '',
    home_address: request.home_address ?? '',
    appointment_windows: normalizeServiceRequestAppointmentWindows(request.appointment_windows),
    review_eligible: Boolean(request.review_eligible),
  };
  if (!withDefaults.appointment) return withDefaults;
  const rawAppointment = request.appointment as ServiceRequestAppointment & { proposed_by?: 'contractor' | 'homeowner' | null };
  return {
    ...withDefaults,
    appointment: {
      ...withDefaults.appointment,
      proposed_by: rawAppointment.proposed_by ?? 'contractor',
    },
  };
}
