import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import {place,type Place,type Drive} from './mapboxPreview';
import type {Point} from './routeView';

export function createSurface(container:HTMLDivElement,token:string,job:Point,
  select:(place:Place)=>void,ready:()=>void,failed:()=>void){
  if(!mapboxgl.supported())throw Error('WebGL');
  const map=new mapboxgl.Map({
    container,accessToken:token,style:'mapbox://styles/mapbox/standard',
    center:job,zoom:15,minZoom:8,maxZoom:19,renderWorldCopies:false,
    config:{basemap:{show3dObjects:false,showPointOfInterestLabels:true}},
    pitchWithRotate:false,dragRotate:false,performanceMetricsCollection:false,
    fadeDuration:0,trackResize:true,
  });
  const markers:mapboxgl.Marker[]=[];
  const resize=new ResizeObserver(()=>map.resize());
  resize.observe(container);
  const timer=setTimeout(failed,18000);
  map.on('webglcontextlost',failed);
  map.on('error',event=>{
    if(!('sourceId' in event)||[401,403,429].includes((event.error as {status?:number}).status??0))failed();
  });
  map.once('load',()=>{
    clearTimeout(timer);
    try{
      map.addControl(new mapboxgl.NavigationControl({showCompass:false}),'top-right');
      map.addInteraction('job-poi',{
        type:'click',target:{featuresetId:'poi',importId:'basemap'},
        handler:({feature})=>{
          if(feature?.geometry.type!=='Point')return;
          const item=place(feature.properties?.name,feature.geometry.coordinates);
          if(item)select(item);
        },
      });
      map.addSource('trip',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
      map.addLayer({id:'trip',type:'line',slot:'middle',source:'trip',paint:{'line-width':5,'line-color':'#1d4ed8'}});
      ready();
    }catch{failed();}
  });
  function mark(item:Place,label:string,color:string,interactive=false){
    const el=document.createElement('button');
    el.type='button';
    el.textContent=label;
    el.setAttribute('aria-label',item.name);
    el.style.cssText='border:2px solid white;border-radius:50%;width:36px;height:36px;font-weight:bold;color:white;background:'+color;
    if(interactive){
      // Mapbox otherwise exposes even clickable markers as images.
      el.setAttribute('role','button');
      el.onclick=e=>{e.stopPropagation();select(item);};
    }
    else{el.tabIndex=-1;el.style.pointerEvents='none';el.disabled=true;}
    markers.push(new mapboxgl.Marker({element:el}).setLngLat(item.point).addTo(map));
  }
  function fit(points:Point[]){
    const bounds=new mapboxgl.LngLatBounds();
    for(const p of points)bounds.extend(p);
    map.fitBounds(bounds,{padding:48,maxZoom:16,duration:0});
  }
  return {
    center:()=>map.jumpTo({center:job,zoom:15}),
    show(stops:Place[],nearby:Place[],start?:Point){
      markers.splice(0).forEach(marker=>marker.remove());
      nearby.forEach((p,i)=>{
        if(!stops.some(s=>String(s.point)===String(p.point)))mark(p,String.fromCharCode(65+i),'#9a3412',true);
      });
      stops.forEach((p,i)=>mark(p,String(i+1),p.point===job?'#06664e':'#132d5a'));
      if(start)mark({name:'Base',point:start},'B','#132d5a');
    },
    nearby(items:Place[]){if(items.length)fit([job,...items.map(item=>item.point)]);},
    draw(result?:Drive){
      map.getSource<mapboxgl.GeoJSONSource>('trip')?.setData(result?
        {type:'Feature',properties:{},geometry:{type:'LineString',coordinates:result.line}}:
        {type:'FeatureCollection',features:[]});
      if(result)fit(result.line);
    },
    dispose(){
      clearTimeout(timer);resize.disconnect();markers.forEach(marker=>marker.remove());map.remove();
    },
  };
}
