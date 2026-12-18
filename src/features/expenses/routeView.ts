// Coordinates are [longitude, latitude] throughout the map. Pixels are Web Mercator.
export type Point=[number,number];
export type View={center:Point;zoom:number};
export const width=420,height=300;
export const validPoint=(p:unknown):p is Point=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)
  &&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;
const scale=(zoom:number)=>256*2**zoom;
function world([x,y]:Point,z:number):Point{
  const n=scale(z);
  return [(x+180)/360*n,(1-Math.asinh(Math.tan(y*Math.PI/180))/Math.PI)/2*n];
}
export function screen(point:Point,view:View):Point{
  const [x,y]=world(point,view.zoom),[cx,cy]=world(view.center,view.zoom);
  return [x-cx+width/2,y-cy+height/2];
}
export function offset(view:View,dx:number,dy:number):Point{
  const [cx,cy]=world(view.center,view.zoom),n=scale(view.zoom);
  return [(cx+dx)/n*360-180,Math.atan(Math.sinh(Math.PI*(1-2*(cy+dy)/n)))*180/Math.PI];
}
export function frame(points:Point[]):View{
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(const point of points){
    const [x,y]=world(point,0);
    minX=Math.min(x,minX);minY=Math.min(y,minY);maxX=Math.max(x,maxX);maxY=Math.max(y,maxY);
  }
  const center=offset({zoom:0,center:[0,0]},(minX+maxX)/2-128,(minY+maxY)/2-128);
  const zoom=Math.min(16,Math.floor(Math.log2(Math.min((width-64)/(maxX-minX),(height-64)/(maxY-minY)))));
  if(zoom<8)throw Error('Route too wide for local map');
  return {zoom,center};
}
// Open and recenter on neighborhood streets. @2x doubles resolution, not
// label detail: logical zoom 17 uses Carto level 16. Route fit is independent.
export const jobView=(center:Point):View=>({center,zoom:17});

// Same world pixels at every zoom. A high-density parent tile covers four
// regular cells. Keep the original lower bound on provider zoom.
export function tiles(view:View){
  const size=view.zoom>8?512:256;
  const count=scale(view.zoom)/size;
  const [x,y]=world(view.center,view.zoom),left=x-width/2,top=y-height/2;
  const list=[];
  for(let i=Math.floor(left/size);i*size<left+width;i++){
    for(let j=Math.floor(top/size);j*size<top+height;j++){
      if(i>=0&&j>=0&&i<count&&j<count)list.push({
        id:[view.zoom,i,j].join('/'),i,j,size,x:i*size-left,y:j*size-top,
      });
    }
  }
  return list;
}
