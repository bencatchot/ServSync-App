import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { frame,height,jobView,offset,screen,tiles,validPoint,width,type Point,type View } from './routeView';
import { blankTravel,mileageRate,type TravelInput } from './plannedTravel';
import {cash} from './jobCloseout';

import { NearbySuppliers } from './NearbySuppliers';
import { supplierPins, useNearbySuppliers } from './useNearbySuppliers';
import MapboxPlanner from './MapboxPlanner';
type Props={
  client:SupabaseClient; draft:string; customer:string; property:string; address:string; base:string;
  input:TravelInput; change:(next:TravelInput)=>void;
};
type Stop='job'|Point;
type Route={start:Point;lines:Point[][];miles:number};
const btn='min-h-11 min-w-11 rounded-lg border border-slate-300 bg-white px-2 font-semibold text-blue-800 disabled:opacity-50';
const primary='min-h-11 rounded-lg bg-blue-700 px-3 font-semibold text-white disabled:opacity-50';

export function RouteMap({open,toggle,...props}:Props&{open:boolean;toggle:(open:boolean)=>void}){
  const notice=useId();
  const box=useRef<HTMLDivElement>(null);
  const [places,showPlaces]=useState(false);
  const wasOpen=useRef(false);
  useLayoutEffect(()=>{
    if(!open && !wasOpen.current)return;
    wasOpen.current=open;
    const dialog=box.current?.closest('dialog');
    if(!dialog?.open || !box.current)return;
    const target=box.current.querySelectorAll('button')[open||places?0:1];
    if(!target)return;
    target.focus({preventScroll:true});
    // Keep the map visible below the sticky header without moving the job.
    dialog.scrollTop+=box.current.getBoundingClientRect().top-dialog.getBoundingClientRect().top-92;
  },[open,places]);
  useEffect(()=>{
    const dialog=box.current?.closest('dialog');
    const close=()=>{if(open)toggle(false);};
    dialog?.addEventListener('close',close);
    return ()=>dialog?.removeEventListener('close',close);
  },[open,toggle]);
  return <div className="space-y-2 rounded-lg border border-blue-200 bg-slate-50 p-2" ref={box}>
    {!open && <>
      <h5 className="font-bold text-blue-950">Interactive map · Preview only</h5>
      <p className="text-xs leading-5" id={notice}>Use public test locations only. Opening shares the service address and map area with Mapbox. Stops, miles and cost won’t be saved.</p>
      <button className={primary+' w-full'} aria-describedby={notice} type="button" onClick={()=>{showPlaces(true);toggle(true);}}>Plan with Mapbox</button>
      <div className="border-t border-blue-200 pt-2">
        <h5 className="font-bold">Use miles in your plan</h5>
        <p className="mt-1 text-xs leading-5" id={notice+'-geo'}>Opening shares the service address and the area you view with Geoapify. Apply miles from the map or enter them manually below.</p>
      </div>
      <button className={btn+' w-full'} aria-describedby={notice+'-geo'} type="button" onClick={()=>{showPlaces(false);toggle(true);}}>Plan on map with Geoapify</button>
    </>}
    {open && <button className={btn} type="button" onClick={()=>toggle(false)}>Close map</button>}
    {open && (places?
      <MapboxPlanner key={[props.draft,props.customer,props.property,props.address].join('|')}
        client={props.client} draft={props.draft} customer={props.customer} property={props.property}
        address={props.address} base={props.base} rate={props.input.rate}/>
    :<Planner key={[props.draft,props.customer,props.property,props.address].join('|')} {...props}/>)}
  </div>;
}

export function Planner({client,draft,customer,property,address,base,input,change,automatic}:Omit<Props,'change'> & (
  {automatic:(distance:number|null)=>void;change?:never} | {automatic?:never;change:Props['change']}
)){
  const [retry,setRetry]=useState(0);
  const fallback=automatic?'Use manual mileage instead. The saved plan is unchanged.':'Close the map to use addresses or manual miles. Your current plan is unchanged.';
  const [job,setJob]=useState<Point>();
  const [view,setView]=useState<View>();
  const [backdrop,setBackdrop]=useState<View>();
  const [images,setImages]=useState<Record<string,string>>({});
  const [stops,setStops]=useState<Stop[]>(['job']);
  const [armed,setArmed]=useState(false);
  const [result,setResult]=useState<Route>();
  const [warning,setWarning]=useState('');
  const [mapError,setMapError]=useState('');
  const [busy,setBusy]=useState(false);
  const [applied,setApplied]=useState('');
  const pending=useRef<AbortController>();
  const allowance=useRef(48);
  const drag=useRef<{x:number;y:number;scale:number;moved:boolean}>();
  const layer=useRef<SVGGElement>(null);
  const inFlight=useRef(new Map<string,AbortController>());
  const latest=useRef<View>();
  const showShops=useRef(false);
  const request=useCallback(async(extra:object,signal:AbortSignal)=>{
    const {data,error}=await client.auth.getSession();
    if(error||!data.session)throw Error();
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(address));
    const fingerprint=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    const response=await fetch('/api/planned-mileage',{method:'POST',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},signal,
      body:JSON.stringify({draft,customer,property,fingerprint,...extra})});
    if(!response.ok)throw Error();
    return response.json();
  },[address,client,customer,draft,property]);
  const {search,find}=useNearbySuppliers(automatic?job:undefined,request);
  const [names,setNames]=useState<Record<string,string>>({});
  function receive(cells:ReturnType<typeof tiles>,values:unknown){
    if(!Array.isArray(values)||values.length!==cells.length||
      !values.every(v=>typeof v==='string'&&v.startsWith('iVBORw0KGgo')))throw Error();
    setImages(old=>({...old,...Object.fromEntries(cells.map((t,i)=>[t.id,values[i]]))}));
  }
  useEffect(()=>{
    const controller=new AbortController();
    const batches=inFlight.current;
    void request({op:'map'},controller.signal).then(({job,images})=>{
      if(controller.signal.aborted)return;
      if(!validPoint(job))throw Error();
      const initial=jobView(job);
      const cells=tiles(initial);
      receive(cells,images);
      allowance.current-=cells.length;
      setJob(job);setView(initial);
    }).catch(()=>{if(!controller.signal.aborted)setMapError('Map images unavailable. Check the service address. '+fallback);});
    return ()=>{
      controller.abort();
      for(const active of batches.values())active.abort();
      batches.clear();
    };
  },[request,fallback]);
  useLayoutEffect(()=>{latest.current=view;setMapError('');},[view]);
  useEffect(()=>{
    if(!view)return;
    // Coalesce quick gestures, but let an already requested cell finish once.
    // Completed cells are usable only at their own exact XYZ in this open map.
    const timer=setTimeout(async()=>{
      const batches=inFlight.current;
      const missing=tiles(view).filter(t=>!images[t.id]&&!batches.has(t.id));
      if(!missing.length)return;
      if(missing.length>allowance.current){setMapError('Map view limit reached. '+fallback);return;}
      allowance.current-=missing.length;
      const controller=new AbortController();
      for(const t of missing)batches.set(t.id,controller);
      try{
        const batch=await request({op:'tiles',z:view.zoom,tiles:missing.map(t=>[t.i,t.j])},controller.signal);
        if(!controller.signal.aborted)receive(missing,batch.images);
      }catch{
        if(!controller.signal.aborted&&latest.current&&tiles(latest.current).some(t=>batches.get(t.id)===controller))
          setMapError('Map images unavailable. '+fallback);
      }finally{
        for(const t of missing)if(batches.get(t.id)===controller)batches.delete(t.id);
      }
    },90);
    return ()=>clearTimeout(timer);
  },[view,images,request,fallback]);
  const reset=useCallback(()=>{
    pending.current?.abort();setBusy(false);setResult(undefined);setWarning('');
  },[]);
  // Only the ordered stops and committed start change the drive. Viewport and rate never do.
  useLayoutEffect(()=>{
    if(!automatic)return;
    reset();
    automatic(null);
    if(!job || base.trim().length<5)return;
    showShops.current=false;
    const timer=setTimeout(()=>void calculate(),550);
    return ()=>{clearTimeout(timer);pending.current?.abort();};
  // calculate reads the current job, base, stops and request, not price or viewport.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[automatic,base,job,request,reset,retry,stops]);
  const manual=automatic ? blankTravel : input;
  useLayoutEffect(()=>{if(!automatic)reset();return ()=>pending.current?.abort();},
    [automatic,reset,request,base,manual.mode,manual.round,manual.total,manual.store,manual.storeMiles,manual.visits,manual.stops]);
  function update(next:Stop[]){
    showShops.current=false;reset();setApplied('');setArmed(false);setStops(next);
  }
  function move(i:number,by:number){
    const next=stops.slice();
    [next[i],next[i+by]]=[next[i+by],next[i]];
    update(next);
  }
  const ready=view && tiles(view).every(t=>images[t.id]);
  function navigate(next:View){
    if(ready)setBackdrop(view);
    setView(next);
  }
  function pan(dx:number,dy:number){
    if(!view)return;
    const center=offset(view,dx,dy);
    if(validPoint(center))navigate({...view,center});
  }
  function drop(p:Point){
    if(ready && armed && stops.length<5 && validPoint(p))update([...stops,p]);
  }
  const selected=(item:{point:Point})=>stops.some(stop=>String(stop)===String(item.point));
  const pins=view&&job&&!armed&&stops.length<5
    ? supplierPins(search.items,view,[job,...stops.filter(validPoint),...(result?[result.start]:[])]) : [];
  function addSupplier(item:{point:Point;name:string}){
    if(stops.length>=5||selected(item))return;
    setNames(prev=>({...prev,[String(item.point)]:item.name}));
    update([...stops,item.point]);
  }
  function showSupplierPins(){
    if(!job)return;
    setArmed(false);
    try{
      navigate(frame([job,...search.items.map(item=>item.point)]));
      showShops.current=true;
      layer.current?.ownerSVGElement?.focus({preventScroll:true});
      layer.current?.ownerSVGElement?.scrollIntoView({block:'center',behavior:'instant'});
    }catch{setMapError('Pins are too far apart to show together. Add a stop from the list.');}
  }
  function cancelDrag(){
    drag.current=undefined;
    layer.current?.removeAttribute('transform');
  }
  function moveMap(e:PointerEvent<SVGSVGElement>){
    const gesture=drag.current;
    if(!gesture||!e.isPrimary)return;
    const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
    if(!gesture.moved&&Math.hypot(dx,dy)<=5)return;
    gesture.moved=true;
    // Translate the existing raster, road and pins together. No React render
    // or map request on pointermove, including while waiting on another zoom.
    layer.current?.setAttribute('transform','translate('+dx*gesture.scale+' '+dy*gesture.scale+')');
  }
  function finish(e:PointerEvent<SVGSVGElement>){
    if(!view||!drag.current)return;
    const {x,y,moved}=drag.current;
    cancelDrag();
    const rect=e.currentTarget.getBoundingClientRect();
    const dx=e.clientX-x,dy=e.clientY-y;
    if(moved||Math.hypot(dx,dy)>5){pan(-dx*width/rect.width,-dy*height/rect.height);return;}
    const px=(e.clientX-rect.left)*width/rect.width,py=(e.clientY-rect.top)*height/rect.height;
    const pin=pins.find(p=>Math.hypot(p.x-px,p.y-py)<=26) ??
      pins.find(({label,y})=>label&&Math.abs(y-py)<=15&&px>=label.left&&px<=label.left+label.size);
    if(pin){addSupplier(pin.item);return;}
    drop(offset(view,px-width/2,py-height/2));
  }
  async function calculate(){
    if(!job||(!automatic&&busy))return;
    reset();setApplied('');setArmed(false);setBusy(true);
    const op=new AbortController();
    pending.current=op;
    const timeout=setTimeout(()=>{
      if(op.signal.aborted)return;
      op.abort();setBusy(false);setWarning('Route timed out. '+fallback);
    },20000);
    try{
      const route=await request({op:'route',stops,base:base.trim()},op.signal);
      if(op.signal.aborted)return;
      if(!validPoint(route.job)||String(route.job)!==String(job)||!validPoint(route.start)||!Number.isSafeInteger(route.miles)||
        route.miles<=0||route.miles>99999999||!Array.isArray(route.lines)||route.lines.length!==stops.length+1||
        !route.lines.every((l:unknown)=>Array.isArray(l)&&l.length>=2&&l.every(validPoint)))throw Error();
      if(!showShops.current)setView(frame([job,route.start,...stops.filter(validPoint),...route.lines.flat()]));
      automatic?.(route.miles);
      setResult(route);
    }catch{if(!op.signal.aborted)setWarning('Driving route unavailable. '+fallback);}
    finally{clearTimeout(timeout);if(!op.signal.aborted)setBusy(false);}
  }
  const old=view&&!ready&&backdrop&&backdrop.zoom!==view.zoom?backdrop:undefined;
  const [cx,cy]=old&&view?screen(old.center,view):[0,0];
  const factor=old&&view?2**(view.zoom-old.zoom):1;
  function raster(at:View){
    return tiles(at).map(t=>images[t.id]&&<image key={t.id} href={'data:image/png;base64,'+images[t.id]}
      x={t.x} y={t.y} width={t.size} height={t.size}/>);
  }
  const rate=mileageRate(input.rate);
  const hasMiles=input.mode==='total'?!!input.total:!!input.round||input.store!=='none'||input.visits!=='1';
  return <div className="space-y-2 text-sm">
    {!automatic && <p className="text-xs">One round trip from the base and back. Add up to four stops. Use By trip below for repeated visits or separate store runs.</p>}
    {!view&&!mapError&&<p role="status">Opening map…</p>}
    {view&&job&&<>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <button type="button" className={btn} aria-pressed={armed} disabled={!ready||stops.length===5} onClick={()=>setArmed(!armed)}>{armed?'Cancel pin':'Add stop'}</button>
        <button type="button" className={btn} onClick={()=>navigate(jobView(job))}>Jobsite</button>
        {automatic&&<button type="button" className="min-h-11 rounded-lg border border-amber-400 bg-amber-100 px-2 font-semibold text-amber-950 disabled:opacity-60"
          disabled={!search.items.length||stops.length>=5} onClick={showSupplierPins}>Suppliers</button>}
        {[-1,1].map(n=><button type="button" key={n} aria-label={n===1?'Zoom in':'Zoom out'} className={btn}
          disabled={view.zoom+n>18||view.zoom+n<8} onClick={()=>navigate({...view,zoom:view.zoom+n})}>{n===1?'+':'−'}</button>)}
      </div>
      <p className="text-xs" role="status">{!ready&&!mapError?'Loading map…':armed?'Tap a spot or press Enter to pin the center.':automatic?(pins.length?'Tap a gold supplier pin or choose a store below.':search.items.length?'Choose Suppliers to see pins, or tap a store below.':'Drag or use arrows to pan. Add stop places a pin.'):'Drag or use arrow keys to pan. Choose Add stop to place a pin.'}</p>
      <svg role="group" tabIndex={0} aria-label="Route map" viewBox={'0 0 '+width+' '+height}
        className={'block w-full touch-none select-none rounded-lg bg-slate-200 focus:ring-2 focus:ring-blue-700'+(automatic?' mx-auto max-w-md':'')}
        onPointerDown={e=>{if(!e.isPrimary||e.button!==0){cancelDrag();return;}
          e.currentTarget.setPointerCapture(e.pointerId);drag.current={x:e.clientX,y:e.clientY,moved:false,scale:width/e.currentTarget.getBoundingClientRect().width};}}
        onPointerMove={moveMap} onPointerUp={finish} onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}
        onKeyDown={e=>{
          if(e.key==='Enter'&&armed){e.preventDefault();drop(view.center);return;}
          const by:Record<string,Point>={ArrowUp:[0,-72],ArrowDown:[0,72],ArrowLeft:[-72,0],ArrowRight:[72,0]};
          if(by[e.key]){e.preventDefault();pan(...by[e.key]);}
        }}>
        <g ref={layer}>
        {old&&<g aria-hidden="true" transform={'translate('+cx+' '+cy+') scale('+factor+') translate('+(-width/2)+' '+(-height/2)+')'}>{raster(old)}</g>}
        {raster(view)}
        {result?.lines.map((line,i)=><polyline key={i} points={line.map(p=>screen(p,view).join(',')).join(' ')}
          stroke="#1553ce" strokeWidth="5" strokeLinejoin="round" fill="none"/>)}
        {pins.map(({item,i,x,y,label})=><g key={String(item.point)} className="cursor-pointer" aria-hidden="true"
          transform={'translate('+x+' '+y+')'}>
          <title>{item.name}</title>
          {label&&<g transform={'translate('+(label.left-x)+' 0)'}>
            <rect y="-15" rx="7" width={label.size} height="30" fill="#fff8e6" stroke="#854d0e"/>
            <text y="5" x={label.size/2} textLength={label.size-14} lengthAdjust="spacingAndGlyphs" textAnchor="middle"
              fontWeight="bold" fontSize="15" fill="#422006">{label.short}</text>
          </g>}
          <circle r="18" fill="#ffcf68" stroke="#713f12" strokeWidth="2"/>
          <text pointerEvents="none" textAnchor="middle" fontSize="16" fontWeight="bold" y="6" fill="#422006">S{i+1}</text>
        </g>)}
        {[...stops,...(result?[result.start]:[])].map((stop,i)=>{
          const [x,y]=screen(stop==='job'?job:stop,view);
          return <g key={i} transform={'translate('+x+' '+y+')'}>
            <circle r="15" fill={stop==='job'?'#06664e':'#132d5a'} stroke="white" strokeWidth="2"/>
            <text fill="white" fontSize="17" fontWeight="bold" textAnchor="middle" y="6">{i===stops.length?'B':i+1}</text>
          </g>;
        })}
        </g>
        {armed&&<path d="M200 150h20M210 140v20" stroke="#d12817" strokeWidth={3}/>}
      </svg>
    </>}
    <p className="text-xs">Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer" className="underline">Geoapify</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">OpenStreetMap contributors</a></p>
    {mapError && <p role="status">{mapError}</p>}
    {job&&<>
      {automatic&&<NearbySuppliers search={search} find={find} add={addSupplier} selected={selected}
        full={stops.length>=5}/>}
      <p className="font-semibold">Base → stops → base</p>
      <ol>{stops.map((stop,i)=><li key={i} className="flex flex-wrap items-center gap-1 border-t border-slate-200 py-1">
        <span className="mr-auto min-w-0 break-words">{i+1}. {stop==='job'?'Jobsite':names[String(stop)]??'Pin'}</span>
        {stops.length>1&&[-1,1].map(by=><button type="button" key={by} className={btn}
          aria-label={'Move stop '+(i+1)+(by===1?' down':' up')} disabled={!stops[i+by]} onClick={()=>move(i,by)}>{by===1?'↓':'↑'}</button>)}
        {stop!=='job'&&<button type="button" className={btn} aria-label={'Remove stop '+(i+1)} onClick={()=>update(stops.filter((_,j)=>j!==i))}>Remove</button>}
      </li>)}</ol>
      {automatic ? <>
        <p role="status">{warning || (base.trim().length<5?'Enter your starting address above.':
          result?'Round trip · '+result.miles/100+' mi':'Updating driving distance…')}</p>
        {warning && <button type="button" className={btn} onClick={()=>setRetry(n=>n+1)}>Retry route</button>}
      </> : <>
      <p className="text-xs">Calculate route sends the base, service address and ordered pins to Geoapify. Pins and route lines aren’t saved. To type a store address, close the map and use By trip.</p>
      {base.trim().length<5 && <p>Enter your private base address above.</p>}
      <button type="button" className={primary} disabled={!ready||busy||base.trim().length<5} onClick={()=>void calculate()}>{busy?'Calculating route…':'Calculate route'}</button>
      <p role="status">{warning || (applied && applied===input.total && input.mode==='total'?'Miles applied. Save estimated costs to keep them.':'')}</p>
      {result&&<div className="space-y-2 rounded-lg bg-blue-50 p-3">
        <p className="font-semibold">Driving distance · {result.miles/100} mi</p>
        <p>{rate===null?'Enter a cost per mile below.':'Planned travel · '+cash(Math.round(result.miles*rate/1000))}</p>
        <p className="text-xs">Apply replaces all mileage and extra runs for this job with this route total. Your rate stays the same.</p>
        <button type="button" disabled={!ready} className={btn} onClick={()=>{
          change({...blankTravel,total:String(result.miles/100),rate:input.rate});setApplied(String(result.miles/100));setResult(undefined);
        }}>{hasMiles?'Replace miles with route':'Apply route miles'}</button>
      </div>}
      </>}
    </>}
  </div>;
}
