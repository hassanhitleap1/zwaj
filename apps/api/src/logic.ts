// Pure helpers used by the service and unit tests.
export function canonicalPair(a:string,b:string):[string,string] {
  if(a===b) throw new Error('Self interaction');
  return a<b?[a,b]:[b,a];
}
export function pairLock(a:string,b:string) { return 'pair:'+canonicalPair(a,b).join(':'); }
export function toMinor(value:number,digits:number):number {
  if(!Number.isFinite(value)||value<0||!Number.isInteger(digits)||digits<0||digits>3) throw new Error('Invalid amount');
  return Math.round(value*10**digits);
}
