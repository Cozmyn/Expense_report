export type AppRoute = {page:string;reportId?:string;tab?:string;workspace?:'finance';edit?:boolean};
export function readRoute(pathname:string):AppRoute;
export function routePath(route:AppRoute):string;
export function canVisit(route:AppRoute,roles:string[]):boolean;
