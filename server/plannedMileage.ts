import { get } from 'node:https';

// No shared geocoder, request tracing or URL logging. The provider's GET
// parameters contain both private locations and the server credential.
export type GeoRead = (path:string, params:Record<string,string>, signal:AbortSignal)=>Promise<unknown>;
// Shared by map tiles, geocoding and directions in this warm instance.
// Count starts in a rolling second, without retaining request details.
export function paceProvider(read:GeoRead):GeoRead {
  const times:number[]=[];
  return async(path,params,signal)=>{
    for(;;){
      signal.throwIfAborted();
      const now=performance.now();
      while(times.length && now-times[0]>=1050)times.shift();
      if(times.length<5){
        times.push(now);
        return read(path,params,signal);
      }
      await new Promise(done=>setTimeout(done,Math.ceil(1050-(now-times[0]))));
    }
  };
}
const paced=paceProvider(rawRead);
export function geoReader(key:string):GeoRead {
  return (path,params,signal)=>paced(path,{...params,apiKey:key},signal);
}
function rawRead(path:string,params:Record<string,string>,signal:AbortSignal):Promise<unknown> {
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(new Error('Route unavailable'));
    const tile=/^\/v1\/tile\/osm-carto\/\d{1,2}\/\d{1,6}\/\d{1,6}(?:@2x)?\.png$/.test(path);
    const side=path.endsWith('@2x.png')?512:256;
    if(!tile && path!=='/v2/places' && path!=='/v1/geocode/search' && path!=='/v1/routing')return fail();
    const query=new URLSearchParams(params);
    const req=get({hostname:tile?'maps.geoapify.com':'api.geoapify.com',path:path+'?'+query,signal},res=>{
      res.on('error',fail);
      if (res.statusCode!==200 || (tile && res.headers['content-type']?.split(';')[0]!=='image/png')) {res.destroy();fail();return;}
      const chunks:Buffer[]=[];
      let size=0;
      res.on('data',(part:Buffer)=>{
        size+=part.length;
        if (size>(tile?(side===512?480_000:240_000):2_000_000)) {res.destroy();fail();return;}
        chunks.push(part);
      });
      res.on('end',()=>{
        const bytes=Buffer.concat(chunks);
        if(tile){
          if(bytes.length<24||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||
            bytes.readUInt32BE(16)!==side||bytes.readUInt32BE(20)!==side)return fail();
          resolve(bytes.toString('base64'));return;
        }
        try {resolve(JSON.parse(bytes.toString('utf8')));}
        catch {fail();}
      });
    });
    req.on('error',fail);
  });
}

export type StoreTrip='none'|'round'|'detour';
const object=(v:unknown):Record<string,unknown>=>v && typeof v==='object'?v as Record<string,unknown>:{};
const coordinate=(x:unknown,max:number)=>typeof x==='number' && Number.isFinite(x) && Math.abs(x)<=max;

export async function locate(address:string,read:GeoRead,signal:AbortSignal) {
  const result=object(await read('/v1/geocode/search',{text:address,format:'json',limit:'2',bias:'countrycode:none'},signal));
  if (!Array.isArray(result.results)) throw Error('address');
  const matches=result.results.map(object).filter(place=>{
    const rank=object(place.rank);
    return place.result_type==='building' && typeof rank.confidence==='number' && rank.confidence>=0.9
      && coordinate(place.lat,90) && coordinate(place.lon,180);
  });
  if (matches.length!==1) throw Error('address');
  return String(matches[0].lat)+','+String(matches[0].lon);
}

async function drive(stops:string[],read:GeoRead,signal:AbortSignal) {
  const payload=object(await read('/v1/routing',{waypoints:stops.join('|'),mode:'drive',units:'metric',format:'json'},signal));
  const route=object(Array.isArray(payload.results) && payload.results[0]);
  if (route.distance_units!=='meters' && route.distance_units!=='Meters') throw Error('units');
  if (!Array.isArray(route.legs) || route.legs.length!==stops.length-1 ||
      typeof route.distance!=='number' || !Number.isFinite(route.distance) || route.distance<=0) throw Error('route');
  return Math.round(route.distance*100/1609.344);
}

export async function roadEstimate(base:string,site:string,kind:StoreTrip,store:string,read:GeoRead,signal:AbortSignal) {
  const from=await locate(base,read,signal);
  const to=await locate(site,read,signal);
  if (from===to) throw Error('location');
  const round=await drive([from,to,from],read,signal);
  if (!round || round>99999999) throw Error('distance');
  if (kind==='none') return {round,storeMiles:0};
  const shop=await locate(store,read,signal);
  if (shop===to || shop===from) throw Error('location');
  // A separate supply run starts and ends at the job. A detour replaces
  // one base → job → base loop. Store only its incremental miles.
  const loop=await drive(kind==='round'?[to,shop,to]:[from,shop,to,from],read,signal);
  const storeMiles=kind==='round'?loop:loop-round;
  if (storeMiles<0 || storeMiles>99999999 || (kind==='round' && !storeMiles)) throw Error('distance');
  return {round,storeMiles};
}
