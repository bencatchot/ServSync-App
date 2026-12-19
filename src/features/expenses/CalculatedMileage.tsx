import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import MapboxPlanner from './MapboxPlanner';
import { Planner } from './RouteMap';
import type { RouteProperty } from './RoadMileage';
import type { TravelInput } from './plannedTravel';

// This component only lives while the owner is looking at Mileage. Neither the
// resolved address, pin order nor any provider geometry enters the saved plan.
export function CalculatedMileage({client,draft,site,base,input,distance,preview,setPreview}:{
  preview:boolean;setPreview:(show:boolean)=>void;
  client:SupabaseClient;draft:string;site:RouteProperty;base:string;input:TravelInput;
  distance:(miles:number|null)=>void;
}){
  const notice=useId();
  const [address,setAddress]=useState<string>();
  const launch=useRef<HTMLButtonElement>(null);
  const stop=useRef<HTMLButtonElement>(null);
  const opened=useRef(false);
  const resolve=useRef(site.resolve);
  useLayoutEffect(()=>{
    let live=true;
    distance(null);
    void resolve.current().then(value=>{if(live)setAddress(value.serviceAddress||'');})
      .catch(()=>{if(live)setAddress('');});
    return ()=>{live=false;};
  },[distance]);
  useLayoutEffect(()=>{
    if(!preview&&!opened.current)return;
    opened.current=preview;
    const button=preview?stop.current:launch.current;
    button?.focus({preventScroll:true});
    button?.scrollIntoView({block:'start',behavior:'instant'});
  },[preview]);
  if(!address)return <p role="status" className="text-sm">{address===undefined?'Checking service address…':'No shared service address. Enter miles manually instead.'}</p>;
  const props={draft,client,customer:site.customer,property:site.property,address,base};
  return <div className="space-y-2 text-sm">
    <p className="break-words"><strong>Jobsite</strong> · {address.replace(/\n/g,', ')}</p>
    <div hidden={preview}><Planner {...props} input={input} automatic={distance}/></div>
    <div className="space-y-1 rounded-xl border border-slate-200 p-2">
      {!preview ? <>
        <p className="text-xs leading-5" id={notice}>Optional supplier preview · Mapbox receives the jobsite and map area on opening. Its stops, miles and costs cannot be saved or used in the driving plan.</p>
        <button type="button" ref={launch} aria-describedby={notice}
          className="min-h-11 font-semibold text-blue-800" onClick={()=>setPreview(true)}>Preview suppliers in Mapbox</button>
      </> : <>
        <button ref={stop} className="min-h-11 font-semibold text-blue-800" type="button" onClick={()=>setPreview(false)}>Close supplier preview</button>
        <MapboxPlanner {...props} rate={input.rate}/>
      </>}
    </div>
  </div>;
}
