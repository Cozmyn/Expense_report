export function donutSegments(values: readonly number[]): {share:number;offset:number;visible:boolean}[];
export function barScale(values: readonly number[]): {max:number;ticks:number[]};
export function donutArc(segment: {share:number;offset:number;visible:boolean}, count: number, radius?:number, cx?:number, cy?:number): string;
