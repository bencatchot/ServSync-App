import { cleanHumanWrittenText } from '../../textCleanup';

// These are literal, customer-visible lines of the existing customer description.
// A planning item has no catalog or serial columns. Leave catalog model_spec,
// private notes and the rest of the customer's text alone.
export function equipmentDescription(description: string) {
  const rows = description.split('\n');
  const take = (label: string) => rows[rows.length - 1]?.startsWith(label)
    ? rows.pop()!.slice(label.length)
    : '';
  const serial = take('Serial number: ');
  const model = take('Model: ');
  const prose = rows.join('\n');
  return { prose, model, serial };
}

export function equipmentRows({ prose, model, serial }: ReturnType<typeof equipmentDescription>) {
  return [prose, model && 'Model: ' + model, serial && 'Serial number: ' + serial].filter(Boolean);
}

export function equipmentText(details: ReturnType<typeof equipmentDescription>) {
  return equipmentRows(details).join('\n');
}

// Prose cleanup can capitalize or punctuate a case-sensitive part identifier.
export function customerLineText(description: string) {
  const details = equipmentDescription(description);
  return equipmentText({ ...details, prose: cleanHumanWrittenText(details.prose) });
}
