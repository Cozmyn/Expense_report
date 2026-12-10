export const decimalTextPattern:string;
export const integerTextPattern:string;
export type NumericTextOptions={min?:string|number;max?:string|number;step?:string|number;required?:boolean};
export type NumericTextError='required'|'format'|'min'|'max'|'step';
export function numericTextError(value:unknown,options?:NumericTextOptions):NumericTextError|null;
