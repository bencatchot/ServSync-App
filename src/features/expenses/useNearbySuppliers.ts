import { useEffect, useRef, useState } from 'react';
import { height, screen, validPoint, width, type Point, type View } from './routeView';

export type Supplier = {name:string;location:string;point:Point};
export type Search = {term:string;items:Supplier[];status:'loading'|'done'|'error'};
type Request = (data:object,signal:AbortSignal)=>Promise<{job:unknown;suppliers:unknown}>;
const initial:Search={term:'',items:[],status:'loading'};

export function useNearbySuppliers(job:Point|undefined,request:Request){
  const [search,setSearch]=useState(initial);
  const [lookup,setLookup]=useState({term:''});
  const nearby=useRef<Search>();
  useEffect(()=>{
    if(!job)return;
    const {term}=lookup;
    if(!term&&nearby.current){setSearch(nearby.current);return;}
    const controller=new AbortController();
    const {signal}=controller;
    setSearch({...initial,term});
    const timeout=setTimeout(()=>{
      controller.abort();
      setSearch({term,items:[],status:'error'});
    },14000);
    void request({op:'suppliers',...(term && {query:term})},signal).then(data=>{
      if(signal.aborted)return;
      if(!validPoint(data.job)||String(data.job)!==String(job)||!Array.isArray(data.suppliers)||
        data.suppliers.length>6||!data.suppliers.every(item=>item&&validPoint(item.point)&&
          typeof item.name==='string'&&item.name.trim()&&typeof item.location==='string'))throw Error();
      const next:Search={term,items:data.suppliers,status:'done'};
      if(!term)nearby.current=next;
      setSearch(next);
    }).catch(()=>{if(!signal.aborted)setSearch({term,items:[],status:'error'});})
      .finally(()=>clearTimeout(timeout));
    return ()=>{clearTimeout(timeout);controller.abort();};
  },[job,lookup,request]);
  return {search,find:(term:string)=>setLookup({term})};
}

// The corresponding named buttons remain available for offscreen or overlapping markers.
export function supplierPins(items:Supplier[],view:View,occupied:Point[]){
  const positions=occupied.map(p=>screen(p,view));
  const pins=items.flatMap((item,i)=>{
    const [x,y]=screen(item.point,view);
    if(x<19||y<19||x>width-19||y>height-19||positions.some(([a,b])=>Math.hypot(x-a,y-b)<55))return [];
    positions.push([x,y]);
    return [{item,i,x,y}];
  });
  const labels:{left:number;right:number;top:number}[]=[];
  return pins.map(pin=>{
    const {x,y,item}=pin;
    const short=item.name.length>16?item.name.slice(0,15).trimEnd()+'…':item.name;
    const size=Math.max(58,short.length*8+14);
    const left=[x+21,x-21-size].find(a=>a>=3&&a+size<=width-3&&
      positions.every(([px,py])=>px===x&&py===y || Math.abs(py-y)>37||px<a-24||px>a+size+24)&&
      labels.every(box=>Math.abs(box.top-y)>34||box.right<a-4||box.left>a+size+4));
    if(left===undefined)return {...pin,label:null};
    labels.push({left,right:left+size,top:y});
    return {...pin,label:{left,size,short}};
  });
}
