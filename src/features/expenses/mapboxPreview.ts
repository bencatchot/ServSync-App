import {validPoint,type Point} from './routeView';

export type Place={name:string;point:Point};
export type Drive={miles:number;line:Point[]};

// Temporary Search and Directions results belong only to this open preview.
async function query(token:string,path:string,args:Record<string,string>,signal:AbortSignal) {
  const params=new URLSearchParams({...args,access_token:token});
  const response=await fetch('https://api.mapbox.com/'+path+'?'+params,{
    cache:'no-store',credentials:'omit',referrerPolicy:'origin',redirect:'error',signal,
  });
  if(!response.ok)throw Error('Mapbox unavailable');
  return response.json();
}

export async function geocode(token:string,address:string,signal:AbortSignal):Promise<Point>{
  const data=await query(token,'search/geocode/v6/forward',{
    q:address.replace(/\n/g,', '),types:'address',limit:'2',autocomplete:'false',permanent:'false',
  },signal);
  if(!Array.isArray(data?.features))throw Error('Address');
  const matches=data.features.filter((f:{properties?:{match_code?:{confidence?:string};feature_type?:string}})=>
    f?.properties?.feature_type==='address'&&['exact','high'].includes(f.properties.match_code?.confidence??''));
  const geometry=matches[0]?.geometry;
  if(matches.length!==1||geometry?.type!=='Point'||!validPoint(geometry.coordinates))throw Error('Address');
  return geometry.coordinates;
}

export function place(name:unknown,point:unknown):Place|undefined {
  if(typeof name!=='string'||!name.trim()||!validPoint(point))return;
  return {name:name.trim().slice(0,100),point};
}

export async function suppliers(token:string,job:Point,signal:AbortSignal){
  const [x,y]=job;
  const data=await query(token,'search/searchbox/v1/forward',{
    q:'hardware store',types:'poi',limit:'6',proximity:job.join(','),
    bbox:[Math.max(-180,x-.2),Math.max(-85,y-.2),Math.min(180,x+.2),Math.min(85,y+.2)].join(','),
  },signal);
  const result:Place[]=[];
  for(const feature of data.features.slice(0,6)){
    if(feature?.properties?.feature_type!=='poi'||feature.geometry?.type!=='Point')continue;
    const item=place(feature.properties.name,feature.geometry.coordinates);
    if(item&&Math.abs(item.point[0]-x)<=.2&&Math.abs(item.point[1]-y)<=.2&&
      !result.some(p=>String(p.point)===String(item.point)))result.push(item);
  }
  return result;
}

export async function drive(token:string,points:Point[],signal:AbortSignal):Promise<Drive>{
  if(points.length<3||points.length>7||!points.every(validPoint))throw Error('Stops');
  const data=await query(token,'directions/v5/mapbox/driving/'+points.map(p=>p.join(',')).join(';'),
    {geometries:'geojson',overview:'simplified',steps:'false',alternatives:'false'},signal);
  const route=data?.routes?.[0],line=route?.geometry?.coordinates;
  if(data.code!=='Ok'||route?.geometry?.type!=='LineString'||!Array.isArray(line)||line.length<2||
    line.length>30000||!line.every(validPoint)||!Array.isArray(route.legs)||route.legs.length!==points.length-1||
    !Number.isFinite(route.distance)||route.distance<=0)throw Error('Route');
  const miles=Math.round(route.distance*100/1609.344);
  if(miles<1||miles>99999999)throw Error('Distance');
  return {line,miles};
}
