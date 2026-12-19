import { validPoint, type Point } from '../src/features/expenses/routeView.js';
import type { GeoRead } from './plannedMileage.js';

const categories = [
  'commercial.houseware_and_hardware', 'commercial.trade', 'commercial.garden',
  'commercial.furniture_and_interior.bathroom', 'commercial.furniture_and_interior.lighting',
];
const radius = 25000;
const record = (v:unknown):Record<string,unknown> => v && typeof v==='object' ? v as Record<string,unknown> : {};
const label = (v:unknown) => typeof v==='string' && !/\p{Cc}/u.test(v) ? v.trim().slice(0,90) : '';
const normalized = (s:string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const radians = Math.PI / 180;
function meters(a:Point,b:Point) {
  const d = Math.sin((a[1]-b[1])*radians/2)**2 +
    Math.cos(a[1]*radians)*Math.cos(b[1]*radians)*Math.sin((a[0]-b[0])*radians/2)**2;
  return 12742000*Math.asin(Math.sqrt(d));
}

// Per-instance preview budget separate from driving and tile limits. Never cache places.
const searches=new Map<string,{until:number;requests:number}>();
export function allowSearch(company:string){
  const now=Date.now();
  for(const [id,budget] of searches)if(budget.until<=now)searches.delete(id);
  const budget=searches.get(company)??{until:now+60000,requests:0};
  searches.set(company,budget);
  return ++budget.requests<=6;
}

export async function suppliersNear(job:Point,query:string,read:GeoRead,signal:AbortSignal){
  const area={filter:'circle:'+job.join(',')+','+radius,bias:'proximity:'+job.join(',')};
  const matches:Array<{name:string;location:string;point:Point;distance:number;priority:number}>=[];
  function add(p:Record<string,unknown>,point:unknown){
    const name=label(p.name);
    if(!name || !validPoint(point) || (query&&!normalized(name).includes(normalized(query))))return;
    const distance=meters(job,point);
    if(!Number.isFinite(distance)||distance>radius||distance<5)return;
    if(matches.some(m=>meters(point,m.point)<(normalized(m.name)===normalized(name)?150:10)))return;
    const street=[label(p.housenumber),label(p.street)].filter(Boolean).join(' ');
    const location=[street,label(p.city)].filter(Boolean).join(', ');
    const tags=Array.isArray(p.categories)?p.categories.filter(t=>typeof t==='string').join(' '):'';
    const priority=/hardware|plumbing|lumber|building supply|home depot|lowe['’]?s|ferguson|builder|supply|tools/i.test(name)
      || /hardware_and_tools|doityourself|building_materials|commercial\.trade/.test(tags)?0:1;
    matches.push({name,location,point,distance,priority});
  }
  const payload=record(await read('/v2/places',{
    ...area,limit:'20',categories:query?'commercial,building.commercial,building.industrial':categories.join(','),
    ...(query?{name:query}:{}),
  },signal));
  if(!Array.isArray(payload.features))throw Error('places');
  for(const value of payload.features.slice(0,20)){
    const item=record(value), geo=record(item.geometry);
    if(geo.type==='Point')add(record(item.properties),geo.coordinates);
  }
  // A named amenity can be indexed by geocoding without being categorized as a store.
  // Never substitute a street, postcode or the coordinates of a guessed branch.
  if(query&&!matches.length){
    const data=record(await read('/v1/geocode/search',{...area,text:query,type:'amenity',format:'json',limit:'6'},signal));
    if(!Array.isArray(data.results))throw Error('places');
    for(const value of data.results.slice(0,6)){
      const p=record(value);
      if(p.result_type==='amenity')add(p,[p.lon,p.lat]);
    }
  }
  return matches.sort((a,b)=>(query?0:a.priority-b.priority)||a.distance-b.distance)
    .slice(0,6).map(({name,location,point})=>({name,location,point}));
}
