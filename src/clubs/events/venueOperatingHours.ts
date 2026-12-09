// Policy dates use Malaysia local days; datetime-local is never interpreted
// using the browser/host timezone. Matches the existing MYT form conversion.
export function withinVenueHours(start:string,end:string,prepare:number,cleanup:number){
 const a=Date.parse(start)-prepare*60000,b=Date.parse(end)+cleanup*60000
 if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a||![prepare,cleanup].every(n=>Number.isInteger(n)&&n>=0&&n<=1440))return false
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(a))
 return a>=Date.parse(day+'T08:00:00+08:00')&&b<=Date.parse(day+'T00:00:00+08:00')+86400000
}
