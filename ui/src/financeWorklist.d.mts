export const financeViews:string[];
export function financeBucket(row:any):string;
export function financeInView(row:any,view:string):boolean;
export function financeStateLabel(state:string,t:(ro:string,en:string)=>string):string;
export function financeNextStep(state:string,t:(ro:string,en:string)=>string):string;
export function financeFilter(rows:any[],view:string,filters:Record<string,string>):any[];
export function financeTotals(rows:any[]):{personal:string;card:string;total:string;pendingPersonal:string;pendingCard:string;payment:string};
export function financeCsvCell(value:unknown,numeric?:boolean):string;

export function paymentStateLabel(state:string,t:(ro:string,en:string)=>string):string;
export function paymentNextStep(state:string,t:(ro:string,en:string)=>string):string;
