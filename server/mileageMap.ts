import { allowSearch, suppliersNear } from './mileageSuppliers.js';
import { jobView,tiles } from '../src/features/expenses/routeView.js';
import { locate,type GeoRead } from './plannedMileage.js';

// Browser and GeoJSON use longitude first. Geoapify's default waypoint format is latitude first.
type Point=[number,number];
type Stop='job'|Point;
type MapRequest={op:'suppliers';query:string}|{op:'map'}|{op:'tiles';z:number;tiles:Point[]}|{op:'route';base:string;stops:Stop[]};
const point=(p:unknown):p is Point=>Array.isArray(p)&&p.length===2&&
  p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;

export function mapRequest({op,z,tiles,base,stops,query}:Record<string,unknown>):MapRequest|null{
  if(op==='suppliers'){
    if(query===undefined)return {op,query:''};
    if(typeof query!=='string'||!/^([\p{L}\p{N} .&'’()-]){2,48}$/u.test(query)
      ||query.trim().length<2||!/[\p{L}]/u.test(query))return null;
    return {op,query:query.trim()};
  }
  if(op==='map')return {op};
  if(op==='tiles'&&typeof z==='number'&&Number.isInteger(z)&&z>=8&&z<=18&&
    Array.isArray(tiles)&&tiles.length>0&&tiles.length<=(z===8?9:4)&&tiles.every(p=>Array.isArray(p)&&p.length===2&&
      p.every((n,i)=>Number.isInteger(n)&&n>=0&&n<2**Math.max(8,z-1)&&Math.abs(n-tiles[0][i])<=(z===8?2:1)))&&
    new Set(tiles.map(String)).size===tiles.length)return {op,z,tiles};
  if(op==='route'&&typeof base==='string'&&base.trim().length>=5&&base.length<=240&&!/\p{Cc}/u.test(base)
    &&Array.isArray(stops)&&stops.length<=5&&stops.filter(s=>s==='job').length===1&&stops.every(s=>s==='job'||point(s)))
    return {op,base:base.trim(),stops};
  return null;
}

// Warm-instance limits complement bounded viewport, browser budget and the Preview/owner gate.
// No addresses, coordinates, geometry or provider payloads are stored here.
const limits=new Map<string,{until:number;tiles:number;routes:number}>();
function reserve(company:string,tiles:number){
  const now=Date.now();
  for(const [k,v] of limits)if(v.until<=now)limits.delete(k);
  const cap=limits.get(company)??{until:now+60000,tiles:0,routes:0};
  if(tiles)cap.tiles+=tiles;else cap.routes++;
  limits.set(company,cap);
  return cap.tiles<=48 && cap.routes<=8;
}
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'?v as Record<string,unknown>:{};
async function resolve(value:string,read:GeoRead,signal:AbortSignal){
  const coords=(await locate(value,read,signal)).split(',').map(Number).reverse();
  if(!point(coords))throw Error('location');
  return coords;
}
async function tileBatch(z:number,cells:Point[],read:GeoRead,signal:AbortSignal){
  const level=z===8?8:z-1;
  const suffix=z===8?'.png':'@2x.png';
  return Promise.all(cells.map(async([x,y])=>{
    const png=await read('/v1/tile/osm-carto/'+level+'/'+x+'/'+y+suffix,{},signal);
    if(typeof png!=='string'||!png.startsWith('iVBORw0KGgo')||png.length>(z===8?320000:640000))throw Error('tile');
    return png;
  }));
}
export async function mapResult(input:MapRequest,saved:{site:string;company:string},read:GeoRead,signal:AbortSignal){
  if(input.op==='suppliers'){
    if(!allowSearch(saved.company))return null;
    const job=await resolve(saved.site,read,signal);
    return {job,suppliers:await suppliersNear(job,input.query,read,signal)};
  }
  if(!reserve(saved.company,input.op==='tiles'?input.tiles.length:0))return null;
  if(input.op==='tiles')return {images:await tileBatch(input.z,input.tiles,read,signal)};
  if(input.op==='map'){
    const job=await resolve(saved.site,read,signal);
    // One authorized request for the service pin and its exact opening viewport.
    const view=jobView(job);
    const cells=tiles(view).map<Point>(t=>[t.i,t.j]);
    if(!reserve(saved.company,cells.length))return null;
    return {job,images:await tileBatch(view.zoom,cells,read,signal)};
  }
  const [job,start]=await Promise.all([resolve(saved.site,read,signal),resolve(input.base,read,signal)]);
  const order=[start,...input.stops.map(s=>s==='job'?job:s),start];
  const waypoints=order.map(([lon,lat])=>lat+','+lon).join('|');
  const data=obj(await read('/v1/routing',{waypoints,mode:'drive',units:'metric',format:'geojson'},signal));
  const feature=obj(Array.isArray(data.features)&&data.features[0]);
  const props=obj(feature.properties),geo=obj(feature.geometry);
  const coords=geo.coordinates;
  if(!Array.isArray(props.legs)||props.legs.length!==order.length-1||
    !['meters','Meters'].includes(String(props.distance_units))||typeof props.distance!=='number'||
    !Number.isFinite(props.distance)||props.distance<=0||geo.type!=='MultiLineString'||
    !Array.isArray(coords)||coords.length!==props.legs.length)throw Error('route');
  let vertices=0;
  const lines=coords.map(leg=>{
    if(!Array.isArray(leg)||leg.length<2||(vertices+=leg.length)>30000||!leg.every(point))throw Error('geometry');
    return leg;
  });
  const miles=Math.round(props.distance*100/1609.344);
  if(miles<1||miles>99999999)throw Error('distance');
  return {job,start,lines,miles};
}
