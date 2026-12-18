import { useId } from 'react';
import { equipmentDescription, equipmentText } from './equipmentDescription';
import type { PricingValidation } from '../work/usePricingValidation';
import type { FocusEventHandler, KeyboardEventHandler } from 'react';
import { ChevronDown, ChevronUp, Copy, Trash2 } from 'lucide-react';
import type { EstimateLaborMode } from '../../types';
import { formatMoney } from '../../utils/format';
import type { WorkComposerLineDraft } from './types';
import {
  normalizeWorkComposerLineSupplyStatus,
  WORK_COMPOSER_LINE_SUPPLY_STATUS_LABELS,
  WORK_COMPOSER_LINE_TYPE_LABELS,
  WORK_COMPOSER_LINE_TYPE_OPTIONS,
  workComposerLineCanTrackLaborHours,
  workComposerLineIsUnpriced,
  workComposerLineTotalCents,
} from './workComposerDrafts';

type WritingAssistInputProps = {
  spellCheck?: boolean;
  autoCapitalize?: string;
  autoCorrect?: string;
  onBlur?: FocusEventHandler<HTMLInputElement>;
  onKeyUp?: KeyboardEventHandler<HTMLInputElement>;
};

type WorkComposerLineItemRowProps = {
  pricing?: boolean;
  validation?: PricingValidation;
  hidePrivateDetails?: boolean;
  line: WorkComposerLineDraft;
  index: number;
  itemLabel: 'estimate' | 'invoice' | 'draft job' | 'draft estimate' | 'draft';
  laborMode?: EstimateLaborMode;
  compactAdvanced?: boolean;
  draftLayout?: boolean;
  isPlaceholder?: boolean;
  advancedDetailsOpen?: boolean;
  onAdvancedDetailsOpenChange?: (open: boolean) => void;
  onChange: (updates: Partial<WorkComposerLineDraft>) => void;
  onRemove: () => void;
  onDuplicate?: () => void;
  writingAssistProps?: WritingAssistInputProps;
};

const INPUT_CLASS = 'w-full rounded-xl border border-[#E1E3E7] bg-white px-3 py-2 text-base text-[#02132D] placeholder:text-slate-400 outline-none transition focus:border-[#0078FF] focus:ring-2 focus:ring-[#0078FF]/15 md:text-sm';

export function workComposerLineItemRowAdvancedVisibility(
  itemLabel: WorkComposerLineItemRowProps['itemLabel'],
  line: Pick<WorkComposerLineDraft, 'line_type' | 'model_spec' | 'supply_status'>,
) {
  const supportsCatalogDetails = itemLabel !== 'draft job' && itemLabel !== 'draft estimate' && itemLabel !== 'draft';
  return {
    showModelSpec: supportsCatalogDetails && (line.line_type === 'material' || Boolean(line.model_spec.trim())),
    showSupplyStatus: supportsCatalogDetails && Boolean(line.supply_status),
  };
}

function WorkComposerField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.12em] text-[#223D67]/75">{label}</span>
      {children}
    </label>
  );
}

function workComposerLineTotalLabel(line: WorkComposerLineDraft) {
  return workComposerLineIsUnpriced(line) ? 'Price Required' : formatMoney(workComposerLineTotalCents(line));
}

export function WorkComposerLineItemRow({
  hidePrivateDetails = false,
  line,
  index,
  itemLabel,
  laborMode,
  compactAdvanced = false,
  draftLayout = false,
  pricing = false,
  validation,
  isPlaceholder = false,
  advancedDetailsOpen = !compactAdvanced,
  onAdvancedDetailsOpenChange,
  onChange,
  onRemove,
  onDuplicate,
  writingAssistProps,
}: WorkComposerLineItemRowProps) {
  const detailsId = useId();
  const isDraftScope = itemLabel === 'draft job' || itemLabel === 'draft estimate' || itemLabel === 'draft';
  const { showModelSpec, showSupplyStatus } = workComposerLineItemRowAdvancedVisibility(pricing ? 'estimate' : itemLabel, line);
  const sourceNote = line.editor_source_note?.trim();
  const hasSecondaryRow = showModelSpec || showSupplyStatus;
  const tracksHours = laborMode === 'line_specific' && workComposerLineCanTrackLaborHours(line);
  const showLaborHours = tracksHours || (pricing && Boolean(line.labor_hours.trim()));
  const hasAdvancedDetails = !hidePrivateDetails || !draftLayout || showLaborHours || showModelSpec || showSupplyStatus || Boolean(sourceNote);
  const priceColumnClass = showLaborHours ? 'lg:grid-cols-[8rem_1fr_5rem_5rem_7rem_6rem_6rem_auto]' : 'lg:grid-cols-[8rem_1fr_5rem_5rem_7rem_6rem_auto]';
  const inputPrefix = pricing ? 'Job' : itemLabel === 'invoice' ? 'Invoice' : itemLabel === 'estimate' ? 'Estimate' : itemLabel === 'draft job' ? 'Draft job' : itemLabel === 'draft estimate' ? 'Draft estimate' : 'Draft';
  const moreDetailsLabel = pricing ? 'job' : itemLabel;
  const setAdvancedDetailsOpen = (open: boolean) => {
    onAdvancedDetailsOpenChange?.(open);
  };
  const descriptionField = (
    <WorkComposerField label={pricing ? 'Description *' : 'Description'}>
      <div className={pricing && line.line_title ? 'job-edit-text' : 'space-y-2'}>
        {pricing && line.line_title && <span aria-hidden>{line.line_title}</span>}
        <input
          aria-label={`${inputPrefix} line item ${index + 1} description`}
          {...validation?.bind('description', index)}
          aria-required={pricing || undefined}
          data-estimate-line-description-id={line.id}
          className={INPUT_CLASS}
          {...writingAssistProps}
          value={line.line_title}
          onChange={event => onChange({ line_title: event.target.value, description: event.target.value })}
          placeholder={pricing ? "Item" : "Labor, material, trip fee..."}
        />
        {!compactAdvanced && sourceNote ? (
          <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800">
            {sourceNote}
          </p>
        ) : null}
      </div>
      {!pricing && validation?.note('description', index)}
    </WorkComposerField>
  );
  const quantityField = (
    <WorkComposerField label={pricing ? 'Qty *' : 'Qty'}>
      <input
        aria-label={`${inputPrefix} line item ${index + 1} quantity`}
        {...validation?.bind('quantity', index)}
        className={INPUT_CLASS}
        aria-required={pricing || undefined}
        type="number"
        inputMode={pricing ? 'decimal' : undefined}
        min="0"
        step="0.01"
        value={line.quantity}
        onChange={event => onChange({ quantity: event.target.value })}
      />
    </WorkComposerField>
  );
  const unitField = (
    <WorkComposerField label="Unit">
      <input
        className={INPUT_CLASS}
        value={line.unit}
        onChange={event => onChange({ unit: event.target.value })}
      />
    </WorkComposerField>
  );
  const unitPriceField = (
    <WorkComposerField label="Unit price">
      <input
        aria-label={`${inputPrefix} line item ${index + 1} unit price`}
        {...validation?.bind('price', index)}
        className={INPUT_CLASS}
        value={line.unit_price}
        inputMode={hidePrivateDetails || pricing ? 'decimal' : undefined}
        onChange={event => onChange({ unit_price: event.target.value })}
        placeholder={pricing ? 'Unpriced' : '$0.00'}
      />
    </WorkComposerField>
  );
  const needsCorrection = validation?.problem?.index === index
    && (validation.problem.field === 'price' || validation.problem.field === 'quantity');
  const totalBlock = (
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Total</p>
      <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-950">
        {isPlaceholder ? '—' : workComposerLineTotalLabel(line)}
      </p>
    </div>
  );
  const removeButton = (
    <button
      type="button"
      onClick={onRemove}
      className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:text-red-600"
      aria-label={`Remove ${moreDetailsLabel} line ${index + 1}`}
    >
      <Trash2 size={15} />
    </button>
  );
  const duplicateButton = (pricing || itemLabel === 'estimate') && onDuplicate ? (
    <button
      type="button"
      onClick={onDuplicate}
      className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200 bg-white text-blue-600 hover:border-blue-300 hover:bg-blue-50"
      aria-label={`Duplicate ${pricing ? 'job' : 'estimate'} line item ${index + 1}`}
    >
      <Copy size={15} />
    </button>
  ) : null;
  const actionButtons = (
    <div className="flex items-center gap-2">
      {duplicateButton}
      {(!isPlaceholder || (pricing && index > 0)) && removeButton}
    </div>
  );
  const lineTypeField = (
    <WorkComposerField label="Type">
      <select
        aria-label={`${inputPrefix} line item ${index + 1} type`}
        className={INPUT_CLASS}
        value={line.line_type}
        onChange={event => onChange({ line_type: event.target.value as WorkComposerLineDraft['line_type'] })}
      >
        {WORK_COMPOSER_LINE_TYPE_OPTIONS.map(type => (
          <option key={type} value={type}>{pricing && type === 'other' ? 'Service / Other' : WORK_COMPOSER_LINE_TYPE_LABELS[type]}</option>
        ))}
      </select>
    </WorkComposerField>
  );
  const laborHoursField = showLaborHours ? (
    <WorkComposerField label={pricing ? 'Labor hours' : 'Labor hrs'}>
      <input
        aria-label={`${inputPrefix} line item ${index + 1} labor hours`}
        {...validation?.bind('hours', index)}
        className={INPUT_CLASS}
        type="number"
        min="0"
        step={pricing ? "0.01" : "0.25"}
        inputMode={pricing ? "decimal" : undefined}
        value={line.labor_hours}
        onChange={event => onChange({ labor_hours: event.target.value })}
        placeholder="0"
      />
      {!tracksHours && pricing && <span className="block text-xs text-slate-700">{laborMode === 'job_total' ? 'Kept for By line item. Whole job hours apply instead.' : 'Only Material and Service / Other can use these hours.'}</span>}
      {validation?.note('hours', index)}
    </WorkComposerField>
  ) : null;
  const modelSpecField = (
    <WorkComposerField label={pricing ? 'Catalog spec (document only)' : 'Model/spec'}>
      <input
        aria-label={`${inputPrefix} line item ${index + 1} model or specification`}
        className={INPUT_CLASS}
        value={line.model_spec}
        onChange={event => onChange({ model_spec: event.target.value })}
        placeholder={pricing ? 'Optional size, brand or spec' : 'Optional model, size, brand, or spec'}
      />
    </WorkComposerField>
  );
  const supplyStatusField = (
    <WorkComposerField label="Supply status">
      <select
        className={INPUT_CLASS}
        value={line.supply_status}
        onChange={event => onChange({ supply_status: normalizeWorkComposerLineSupplyStatus(event.target.value) })}
      >
        <option value="">Not specified</option>
        {Object.entries(WORK_COMPOSER_LINE_SUPPLY_STATUS_LABELS).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>
    </WorkComposerField>
  );
  const roomField = isDraftScope && !hidePrivateDetails ? (
    <WorkComposerField label="Room">
      <input
        aria-label={`${inputPrefix} line item ${index + 1} room`}
        className={INPUT_CLASS}
        value={line.room_label ?? ''}
        onChange={event => onChange({ room_label: event.target.value })}
        placeholder="Kitchen, hallway, exterior..."
      />
    </WorkComposerField>
  ) : null;
  const locationField = isDraftScope && !hidePrivateDetails ? (
    <WorkComposerField label="Location">
      <input
        aria-label={`${inputPrefix} line item ${index + 1} location`}
        className={INPUT_CLASS}
        value={line.location_label ?? ''}
        onChange={event => onChange({ location_label: event.target.value })}
        placeholder="Optional detail"
      />
    </WorkComposerField>
  ) : null;
  const internalNotesField = isDraftScope && !hidePrivateDetails ? (
    <div className="lg:col-span-2">
      <WorkComposerField label="Internal notes">
        <input
          aria-label={`${inputPrefix} line item ${index + 1} internal notes`}
          className={INPUT_CLASS}
          value={line.internal_notes ?? ''}
          onChange={event => onChange({ internal_notes: event.target.value })}
          placeholder="Private notes for your team"
        />
      </WorkComposerField>
    </div>
  ) : null;

  if (pricing && draftLayout) {
    const equipment = equipmentDescription(line.customer_description);
    const equipmentField = (key: 'model' | 'serial', label: string) => (
      <WorkComposerField label={label}>
        <input
          aria-label={`${inputPrefix} line item ${index + 1} ${label.toLowerCase()}`}
          className={INPUT_CLASS}
          value={equipment[key]}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          onChange={event => onChange({
            customer_description: equipmentText({ ...equipment, [key]: event.target.value }),
          })}
        />
      </WorkComposerField>
    );
    return (
      <div data-testid="draft-compact-line">
        <div className="job-columns">
          {descriptionField}
          {quantityField}
          <div className="job-unit">{unitField}</div>
          {unitPriceField}
          <strong>{isPlaceholder || needsCorrection ? '—' : workComposerLineIsUnpriced(line) ? 'Pending' : workComposerLineTotalLabel(line)}</strong>
          <button type="button" className="job-line-toggle"
            aria-controls={detailsId}
            aria-description={laborMode === 'line_specific' ? 'Type, labor hours, model and serial number' : 'Type, model and serial number'}
            aria-expanded={advancedDetailsOpen}
            aria-label={`${advancedDetailsOpen ? 'Hide' : 'Show'} job line item ${index + 1} more details`}
            onClick={() => setAdvancedDetailsOpen(!advancedDetailsOpen)}>
            <span>Details {advancedDetailsOpen ? <ChevronUp size={13}/> : <ChevronDown size={13}/>}</span>
            {laborMode === 'line_specific' && <span className="font-normal">
              {tracksHours && line.labor_hours.trim() ? line.labor_hours + ' hr' : 'Labor hrs'}
            </span>}
          </button>
        </div>
        {validation?.note('description', index)}
        {validation?.note('quantity', index)}
        {validation?.note('price', index)}
        <div id={detailsId} hidden={!advancedDetailsOpen}>
          {advancedDetailsOpen && <div className="grid gap-3 rounded-b-lg border bg-slate-50 p-3 sm:grid-cols-2">
            {lineTypeField}
            {laborHoursField || <p className="self-center text-sm text-slate-700">
              {laborMode === 'job_total'
                ? 'Whole job hours apply. Choose By line item in Labor pricing to enter hours here.'
                : 'Choose Material or Service / Other for hours at the shared rate. Labor lines use their own price.'}
            </p>}
            <div className="job-unit-detail">{unitField}</div>
            <fieldset className="col-span-full min-w-0">
              <legend className="mb-2 text-sm font-medium">Equipment · Shown on customer documents</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {equipmentField('model', 'Model')}
                {equipmentField('serial', 'Serial number')}
              </div>
              {equipment.prose && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{equipment.prose}</p>}
            </fieldset>
            {showModelSpec && modelSpecField}
            {showSupplyStatus && supplyStatusField}
            {roomField}{locationField}{internalNotesField}
            {sourceNote && <p className="text-xs text-blue-800">{sourceNote}</p>}
            <div className="col-span-full flex justify-end">{actionButtons}</div>
          </div>}
        </div>
      </div>
    );
  }

  if (compactAdvanced) {
    return (
      <div key={line.id} className={pricing ? 'rounded-xl border border-slate-300 bg-white p-3 shadow-sm' : 'rounded-xl border border-slate-200 bg-white p-3'}>
        {pricing && <div className="mb-3 flex items-center justify-between gap-2 border-b border-blue-100 pb-2">
          <span className="rounded-md bg-blue-100 px-2 py-1 text-xs font-bold text-blue-900">Line {index + 1}</span>
          {isPlaceholder && <span className="text-xs text-slate-600">Starts when you type</span>}
        </div>}
        {draftLayout ? (
          <div className="space-y-3" data-testid="draft-compact-line">
            {descriptionField}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {lineTypeField}
              {quantityField}
              {unitField}
              {unitPriceField}
            </div>
            {validation?.note('quantity', index)}
            {validation?.note('price', index)}
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-slate-600">Line total <strong className="ml-2 text-slate-950">{isPlaceholder || needsCorrection ? '—' : pricing && workComposerLineIsUnpriced(line) ? 'Price pending' : workComposerLineTotalLabel(line)}</strong></p>
              {actionButtons}
            </div>
          </div>
        ) : (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_5rem_5rem_7rem_6rem_auto] lg:items-end">
          {descriptionField}
          {quantityField}
          {unitField}
          {unitPriceField}
          {totalBlock}
          {actionButtons}
        </div>
        )}
        {hasAdvancedDetails && <div className="mt-3 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => setAdvancedDetailsOpen(!advancedDetailsOpen)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-blue-200 hover:bg-blue-50"
            aria-expanded={advancedDetailsOpen}
            aria-label={`${advancedDetailsOpen ? 'Hide' : 'Show'} ${moreDetailsLabel} line item ${index + 1} more details`}
          >
            {advancedDetailsOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            More details{pricing && ' · Optional'}
          </button>
          {advancedDetailsOpen && (
            <div className="mt-3 grid gap-3 lg:grid-cols-4">
              {!draftLayout ? lineTypeField : null}
              {laborHoursField}
              {showModelSpec ? modelSpecField : null}
              {showSupplyStatus ? supplyStatusField : null}
              {roomField}
              {locationField}
              {internalNotesField}
              {sourceNote ? (
                <div className="lg:col-span-4">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Source note</p>
                  <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800">
                    {sourceNote}
                  </p>
                </div>
              ) : null}
            </div>
          )}
        </div>}
      </div>
    );
  }

  return (
    <div key={line.id} className="rounded-xl border border-slate-200 bg-white p-3">
      <div className={`grid gap-3 ${priceColumnClass} lg:items-end`}>
        {lineTypeField}
        {descriptionField}
        {quantityField}
        {unitField}
        {unitPriceField}
        {totalBlock}
        {laborHoursField}
        {actionButtons}
      </div>
      {hasSecondaryRow || isDraftScope ? (
        <div className={`mt-3 grid gap-3 border-t border-slate-100 pt-3 ${isDraftScope ? 'lg:grid-cols-4' : 'lg:grid-cols-[minmax(0,1fr)_14rem]'}`}>
          {isDraftScope ? (
            <>
              {showModelSpec ? modelSpecField : null}
              {showSupplyStatus ? supplyStatusField : null}
              {roomField}
              {locationField}
              {internalNotesField}
            </>
          ) : (
            <>
              <div className="space-y-2">
                {showModelSpec ? modelSpecField : null}
              </div>
              {showSupplyStatus ? supplyStatusField : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
