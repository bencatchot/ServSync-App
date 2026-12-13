import { ClipboardList, Receipt } from 'lucide-react';

export function WorkPricingTools({templateCount, priceCount, planCount, openTemplates, openPrices, openPlans}: {
  templateCount: number; priceCount: number; planCount: number;
  openTemplates: () => void; openPrices: () => void; openPlans: () => void;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <div className="mb-2 flex items-center gap-2">
        <ClipboardList size={16} className="text-blue-700" />
        <h3 className="text-sm font-bold text-slate-950">Templates & pricing</h3>
      </div>
      <div data-testid="contractor-jobs-overview-tools-list" className="space-y-2 md:grid md:grid-cols-3 md:gap-2 md:space-y-0">
        {([
          {
            id: 'templates',
            label: 'Templates',
            value: String(templateCount),
            helper: 'Saved work templates and inspection checklists',
            icon: <ClipboardList size={15} />,
            onClick: openTemplates,
          },
          {
            id: 'custom_pricing',
            label: 'Price Book',
            value: String(priceCount),
            helper: 'Reusable pricing library',
            icon: <Receipt size={15} />,
            onClick: openPrices,
          },
          {
            id: 'service_agreements',
            label: 'Service Plans',
            value: String(planCount),
            helper: 'Plan templates and homeowner offers',
            icon: <ClipboardList size={15} />,
            onClick: openPlans,
          },
        ] as Array<{ id: string; label: string; value: string; helper: string; icon: React.ReactNode; onClick: () => void }>).map(item => (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            className="relative flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-2.5 text-left text-slate-950 transition hover:border-blue-300 hover:bg-blue-50 sm:p-3 md:block"
          >
            <span className="shrink-0 rounded-lg bg-slate-100 p-1.5 text-slate-600 md:inline-flex">{item.icon}</span>
            <span className="min-w-0 flex-1 md:mt-2 md:block md:pr-10">
              <span className="block break-words text-[11px] font-bold uppercase leading-4 tracking-[0.06em] text-slate-600 sm:text-xs sm:leading-5">{item.label}</span>
              <span className="mt-0.5 block line-clamp-2 break-words text-[11px] leading-4 text-slate-500 sm:text-xs sm:leading-5 md:mt-1">{item.helper}</span>
            </span>
            <span className="shrink-0 text-base font-bold sm:text-lg md:absolute md:right-3 md:top-3">{item.value}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
