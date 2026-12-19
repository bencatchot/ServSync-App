export function WorkspaceSectionTabs({financials,tabs,activeTab,onSelect}:{
  financials:boolean;
  tabs:{id:string;label:string;helper:string;mobileClassName:string}[];
  activeTab:string;
  onSelect:(id:string)=>void;
}) {
  return <div role="tablist" aria-label={`Contractor ${financials ? 'Financials' : 'Work'} section tabs`} className="grid w-full grid-cols-6 gap-1.5 lg:flex lg:w-auto lg:gap-2">
    {tabs.map(tab => {
      const active=activeTab===tab.id;
      return <button key={tab.id} type="button" role="tab" aria-selected={active}
        data-testid={`contractor-${financials ? 'financials' : 'work'}-header-tab-${tab.id}`}
        onClick={()=>onSelect(tab.id)}
        className={`${tab.mobileClassName} min-h-[3.25rem] rounded-xl border px-2 py-1.5 text-left transition sm:px-2.5 lg:min-w-[8.5rem] lg:px-3 lg:py-2 ${active ? 'border-blue-600 bg-blue-600 text-white shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-950'}`}>
        <span className={`block text-xs font-bold sm:text-sm ${active ? 'text-white' : 'text-slate-950'}`}>{tab.label}</span>
        <span className={`mt-0.5 block text-[0.68rem] leading-3 sm:text-xs sm:leading-4 ${active ? 'text-blue-50' : 'text-slate-500'}`}>{tab.helper}</span>
      </button>;
    })}
  </div>;
}
