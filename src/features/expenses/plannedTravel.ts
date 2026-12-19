import { hundredths } from './jobCloseout';

type Store = 'none'|'round'|'detour';
export type Travel = {rateMills:number} & (
  {mode:'total'; miles:number} |
  {mode:'trips'; miles:number; visits:number; store:Store; storeMiles:number; stops:number}
);
export type TravelInput = {
  mode:'total'|'trips'; total:string; rate:string; round:string; visits:string;
  store:Store; storeMiles:string; stops:string;
};
export const blankTravel:TravelInput = {
  mode:'total',total:'',rate:'',round:'',visits:'1',store:'none',storeMiles:'',stops:'1',
};

export function travelInputs(t:Travel|null):TravelInput {
  if (!t) return blankTravel;
  const rate=String(t.rateMills/1000);
  return t.mode==='total' ? {...blankTravel,rate,total:String(t.miles/100)} : {
    ...blankTravel,mode:'trips',rate,round:String(t.miles/100),visits:String(t.visits),store:t.store,
    storeMiles:t.store==='none'?'':String(t.storeMiles/100),stops:t.store==='none'?'1':String(t.stops),
  };
}

const whole = (n:unknown,min:number,max:number) => typeof n==='number' && Number.isInteger(n) && n>=min && n<=max;
export function isTravel(t:unknown):t is Travel {
  if (!t || typeof t!=='object') return false;
  const v=t as Record<string,unknown>;
  if (!whole(v.rateMills,0,999999) || !whole(v.miles,0,99999999)) return false;
  if (v.mode==='total') return Object.keys(v).length===3;
  return v.mode==='trips' && Object.keys(v).length===7 && whole(v.visits,1,999) &&
    (v.store==='none' ? v.storeMiles===0 && v.stops===0 :
      (v.store==='round'||v.store==='detour') && whole(v.storeMiles,0,99999999) && whole(v.stops,1,999)
      && (v.store!=='detour' || Number(v.stops)<=Number(v.visits))) &&
    Number(v.miles)*Number(v.visits)+Number(v.storeMiles)*Number(v.stops)<=99999999;
}

export function mileageRate(rate:string) {
  const match=/^(\d{1,3})(?:\.(\d{1,3}))?$/.exec(rate.trim().replace(/^\./,'0.'));
  return match ? Number(match[1])*1000+Number((match[2]??'').padEnd(3,'0')) : null;
}

export function plannedTravel(input:TravelInput,base:number|null|'incomplete',price:number|null) {
  const {mode,rate,store}=input;
  const trips=mode==='trips';
  const miles=hundredths((trips?input.round:input.total).trim().replace(/^\./,'0.'));
  const visits=/^\d{1,3}$/.test(input.visits)?Number(input.visits):0;
  const storeMiles=store==='none'?0:hundredths(input.storeMiles.trim().replace(/^\./,'0.'));
  const stops=store==='none'||!/^\d{1,3}$/.test(input.stops)?0:Number(input.stops);
  const rateMills=mileageRate(rate);
  const entered=trips || Boolean(input.total.trim() || rate.trim());
  const candidate=trips ? {mode,miles,visits,store,storeMiles,stops,rateMills} : {mode,miles,rateMills};
  const travel=isTravel(candidate)?candidate:null;
  const distance=miles===null ? null : trips ? (storeMiles===null || !visits || (store!=='none' && !stops) ||
    (store==='detour' && stops>visits) ? null : miles*visits+storeMiles*stops) : miles;
  // Round once after all visits. Distances are hundredths of a mile, rates thousandths of a dollar.
  const trip=travel && distance!==null ? Math.round(distance*travel.rateMills/1000) : null;
  // null means no labor/material estimates. Never ignore a partially edited plan.
  const mileageOnly=base===null && trip!==null;
  const total=base==='incomplete' || (entered && trip===null) ? null :
    base===null ? trip : base+(trip??0);
  const issue=!entered||travel ? '' :
    miles===null ? 'Enter miles with up to two decimal places.' :
    trips && !visits ? 'Enter 1–999 visits.' :
    trips && store!=='none' && (storeMiles===null || !stops) ? 'Enter miles and 1–999 store runs.' :
    trips && store==='detour' && stops>visits ? 'Detours cannot exceed visits. Combine extra stops on the same visit.' :
    distance!==null && distance>99999999 ? 'Total miles cannot exceed 999,999.99.' :
    'Enter your cost per mile from $0 to $999.999.';
  return {entered,travel,distance,trip,total,mileageOnly,issue,margin:total===null || price===null ? null : price-total};
}
