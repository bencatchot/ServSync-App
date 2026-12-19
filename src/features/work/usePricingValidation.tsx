import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { SharedDraftComposerDraft } from '../drafts/draftComposerTypes';
import { pricingIssue, type DocumentKind, type PricingIssue } from './pricingModel';

function focusControl(control: HTMLElement) {
  let details = control.closest('details');
  while (details) { details.open = true; details = details.parentElement?.closest('details') ?? null; }
  control.focus({preventScroll:true});
  control.scrollIntoView({block:'center', behavior:'instant'});
}

export type PricingValidation = ReturnType<typeof usePricingValidation>;

export function usePricingValidation(draft: SharedDraftComposerDraft, hasCustomer: boolean,
  expandLine: (id: string) => void, expandLabor: () => void) {
  const root = useRef<HTMLDivElement>(null);
  const errorId = useId();
  const [failure, setFailure] = useState<{draft: SharedDraftComposerDraft; kind: DocumentKind | 'plan'; problem: PricingIssue}>();
  const problem = failure?.draft === draft ? failure.problem : undefined;

  function validate(kind: DocumentKind | 'plan') {
    const issue: PricingIssue | undefined = hasCustomer ? pricingIssue(draft, kind)
      : {field:'customer',message:'Choose a customer from the list.'};
    if (!issue) {
      setFailure(undefined);
      return true;
    }
    if (issue.field === 'hours' && issue.index !== undefined) expandLine(draft.line_items[issue.index].id);
    if (issue.field === 'rate' || issue.field === 'jobHours') expandLabor();
    setFailure({draft,kind,problem:issue});
    return false;
  }

  function invalid(field: PricingIssue['field'], index?: number) {
    return problem?.field === field && problem.index === index;
  }

  function bind(field: PricingIssue['field'], index?: number) {
    if (invalid(field,index)) return {'aria-invalid':true, 'aria-describedby':errorId} as const;
  }

  function note(field: PricingIssue['field'], index?: number) {
    if (invalid(field,index)) return <span id={errorId} className="mt-1 block break-words text-sm font-semibold normal-case tracking-normal text-red-800">{problem!.message}</span>;
  }

  useLayoutEffect(() => {
    const element = root.current;
    if (!element || !problem) return;
    // The shared schedule renderer owns its controls. Scope the association
    // to this editor and the specific payment, even for identical labels.
    const schedule = problem.field === 'scheduleAmount' || problem.field === 'scheduleType';
    const control = schedule
      ? element.querySelectorAll('[data-testid="estimate-payment-schedule-row"]')[problem.index ?? 0]
        ?.querySelector<HTMLElement>(problem.field === 'scheduleAmount' ? 'input[type="number"]' : 'select')
      : element.querySelector<HTMLElement>(problem.field === 'customer'
        ? '[aria-invalid="true"]' : `[aria-describedby="${errorId}"]`);
    if (!control) return;
    if (schedule) {
      control.setAttribute('aria-describedby',errorId);
      control.setAttribute('aria-invalid','true');
    }
    focusControl(control);
    return () => {
      if (schedule) {
        control.removeAttribute('aria-invalid');
        control.removeAttribute('aria-describedby');
      }
    };
  },[problem,errorId]);

  const summary = problem && <div role={problem.field === 'customer' ? undefined : 'alert'} className="rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-900">
    <button type="button" className="min-h-11 break-words text-left underline underline-offset-4"
      onClick={() => validate(failure!.kind)}>Fix this field — {problem.message}</button>
  </div>;
  return {root, validate, problem, bind, note, summary};
}
