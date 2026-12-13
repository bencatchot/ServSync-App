import type { DraftJobComposerDraft } from '../jobs/draftJobMappings';
import type { DraftChecklistSourceSnapshot } from './checklistDraftScope';

export type DraftIntendedOutput = 'estimate' | 'job' | 'invoice';
export type DraftWorkFormat = 'standard' | 'inspection_checklist';

export type DraftOutcomeSessionState = {
  visited: boolean;
};

export type SharedDraftComposerDraft = DraftJobComposerDraft & {
  pricingOptions?: import('../work/pricingModel').PricingOptions;
  intended_output: DraftIntendedOutput | null;
  work_format: DraftWorkFormat;
  checklist_source: DraftChecklistSourceSnapshot | null;
  estimate_session: DraftOutcomeSessionState;
  job_session: DraftOutcomeSessionState;
  invoice_session: DraftOutcomeSessionState;
};
