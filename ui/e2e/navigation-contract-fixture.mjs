// Independent access-contract snapshot from routes.mjs at the step-2 head.
// Do not derive expected permissions from the candidate's navigation catalog.
export const staticRouteRoles = Object.freeze({
  dashboard:[],reports:[],reporting:[],profile:[],approvals:['Manager'],
  finance:['Finance'],'finance-overview':['Finance','Admin','Auditor'],
  posting:['Finance'],cards:['Finance'],'card-exceptions':['Finance'],
  'finance-settings':['Admin'],settings:['Admin'],imports:['Admin'],
  'email-settings':['Admin'],'erp-settings':['Admin'],'policy-settings':['Admin'],
  users:['Admin'],delegations:['Admin'],assignments:['Admin'],jobs:['Admin'],
  audit:['Finance','Admin','Auditor'],'finance-suppliers':['Finance'],
  administration:['Admin'],'employee-import':['Admin'],'cost-centre-owners':['Admin'],
  'finance-currency':['Admin'],'finance-vehicles':['Admin'],'finance-tax':['Admin'],
  'notification-rules':['Admin'],'erp-acceptance':['Admin'],'ocr-templates':['Admin'],
});
export const pageIds=Object.keys(staticRouteRoles);
export const knownRoles=['Employee','Manager','Finance','Admin','Auditor','FinanceReopen','OcrTrainer'];
export const roleCombinations=Array.from({length:2**knownRoles.length},(_,mask)=>
  knownRoles.filter((_,bit)=>mask&(1<<bit)));
export const browserProfiles=[
  ...knownRoles.map(role=>[role]),['Employee','Manager'],['Finance','Admin'],knownRoles,
];
export function expectedPages(roles){
  return pageIds.filter(id=>!staticRouteRoles[id].length||staticRouteRoles[id].some(role=>roles.includes(role)));
}
