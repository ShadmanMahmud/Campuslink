import { malaysiaTimestamp } from './arrangementPresentation'
export type CalendarView='day'|'week'|'month'
export const malaysiaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
export function shiftDate(date:string,days:number){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
export function calendarRange(date:string,view:CalendarView){
 let first=date,count=1
 if(view==='week'){const weekday=new Date(`${date}T12:00:00Z`).getUTCDay();first=shiftDate(date,-((weekday+6)%7));count=7}
 if(view==='month'){first=date.slice(0,8)+'01';first=shiftDate(first,-((new Date(`${first}T12:00:00Z`).getUTCDay()+6)%7));count=42}
 return{days:Array.from({length:count},(_,n)=>shiftDate(first,n)),start:malaysiaTimestamp(`${first}T00:00`)!,end:malaysiaTimestamp(`${shiftDate(first,count)}T00:00`)!}
}
export function moveCalendar(date:string,view:CalendarView,direction:number){if(view!=='month')return shiftDate(date,direction*(view==='week'?7:1));const d=new Date(`${date.slice(0,8)}01T12:00:00Z`);d.setUTCMonth(d.getUTCMonth()+direction);return d.toISOString().slice(0,10)}
export {withinVenueHours} from './venueOperatingHours'
