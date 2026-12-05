export type TableDensity='comfort'|'compact';
type DensityStorage=Pick<Storage,'getItem'|'setItem'>|undefined;
export function supportsTableDensity(page:string,roles:readonly string[]):boolean;
export function tableDensityKey(userId:string):string;
export function readTableDensity(storage:DensityStorage,userId:string|undefined):TableDensity;
export function writeTableDensity(storage:DensityStorage,userId:string|undefined,density:TableDensity):boolean;
