export type Translate=(ro:string,en:string)=>string;
export function nativeFieldMessage(validity:ValidityState,control:{minLength?:number;maxLength?:number;min?:string;max?:string},label:string,t:Translate):string;
export function passwordProblems(value:string,t:Translate):string;
