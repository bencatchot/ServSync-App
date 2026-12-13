import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function PricingSheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={dialog} aria-label={title} onCancel={close}
    className="fixed inset-0 m-0 mt-auto max-h-[88dvh] w-full max-w-full overflow-auto overscroll-contain rounded-t-2xl bg-white text-slate-950 backdrop:bg-slate-950/40 sm:ml-auto sm:mt-0 sm:h-dvh sm:max-h-screen sm:max-w-lg sm:rounded-none">
    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2">
      <h3 className="text-lg font-bold">{title}</h3>
      <button type="button" onClick={close} aria-label={'Close ' + title} className="grid size-11 place-items-center text-slate-600"><X size={18}/></button>
    </div>
    <div className="p-4 pb-8">{children}</div>
  </dialog>;
}
