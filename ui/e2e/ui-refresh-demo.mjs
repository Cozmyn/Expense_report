// Read-only projection of the existing Development DEMO_DATA fixtures.
// Sources: server/DemoData.cs and docs/LOCAL-DEMO.md, at the baseline SHA.
// No real or production-like data; never send a request to an actual API.
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
const timestamp = '2026-02-01T10:00:00Z';
const employee = { id:id(1), worker:'DEMO-E001', userName:'DEMO-E001', name:'DEMO Employee',
  email:'demo_employee@demo.invalid', roles:['Employee'], active:true, changePassword:false,
  managerId:id(2), costCenter:'DEMO-OPS', approvalMode:'CostCenter' };
const manager = { ...employee, id:id(2), worker:'DEMO-M001', userName:'DEMO-M001', name:'DEMO Manager',
  email:'demo_manager@demo.invalid', roles:['Manager'], managerId:null, costCenter:'DEMO-ADMIN' };
const finance = { ...manager, id:id(3), worker:'DEMO-F001', userName:'DEMO-F001', name:'DEMO Finance',
  email:'demo_finance@demo.invalid', roles:['Finance'] };
const auditor = { ...manager, id:id(4), worker:'DEMO-A001', userName:'DEMO-A001', name:'DEMO Auditor',
  email:'demo_auditor@demo.invalid', roles:['Auditor'] };
// DEMO_DATA seeds no Admin; this is the existing isolated CI bootstrap identity,
// not a new account. No login, password, or live authentication is used.
const admin = { ...manager, id:id(5), worker:'ci-admin', userName:'ci-admin', name:'CI Admin',
  email:'ci-admin@example.invalid', roles:['Admin'] };
const master = (n,kind,code,nameRo,nameEn,json={},from='2000-01-01') =>
  ({id:id(n),kind,code,nameRo,nameEn,json:JSON.stringify(json),from,to:null,active:true});
const masters = [
  master(10,'costCenters','DEMO-OPS','DEMO — Operațiuni','DEMO — Operations',{erpCode:'DEMO-CC-100'}),
  master(11,'projects','DEMO-PROJECT','DEMO — Proiect intern','DEMO — Internal project',{erpCode:'DEMO-P01'}),
  master(12,'expenseTypes','DEMO-GENERAL','DEMO — Cheltuieli generale','DEMO — General expenses',{ocrKeywords:['diverse','consumabile']}),
  master(13,'accounting','DEMO-GENERAL','DEMO — Cheltuieli generale','DEMO — General expenses',{mainAccount:'DEMO-628',localAccount:'DEMO-628-LOCAL',subAccount:'',vehicle:false,repair:false}),
  master(14,'suppliers','9000000011','DEMO Market SRL (fictiv)','DEMO Market SRL (fictional)',{vendorAccount:'DEMO-V001'}),
  master(15,'policies','company','DEMO — Companie fictivă','DEMO — Fictional company',{cui:'9000000046'},'2025-08-01'),
  master(16,'countries','RO','România','Romania',{},'2025-08-01'),
  master(17,'documentTypes','Receipt','Bon fiscal','Receipt',{},'2025-08-01'),
  master(18,'fx','RON','RON — curs fictiv','RON — fictional rate',{ronRate:1},'2025-08-01'),
  master(19,'fx','EUR','EUR — curs fictiv','EUR — fictional rate',{ronRate:5},'2025-08-01'),
  ...[0,11,21].map((rate,i)=>master(20+i,'vat','DEMO-VAT-'+rate,rate+'% — DEMO',rate+'% — DEMO',{
    rate,salesTaxGroup:'DEMO-RO',itemTaxGroup:'DEMO-VAT-'+rate,deductible50Code:'DEMO-D50-'+rate,nonDeductible50Code:'DEMO-N50-'+rate},'2025-08-01')),
];
const tax = {rateId:id(22),printedRate:21,base:'100.00',vat:'21.00',state:3};
const receipt = {id:id(31),position:1,estimatedRon:'121.00',evidence:[],reconciled:false,
  data:{date:'2026-02-01',country:'RO',documentType:'Receipt',category:'DEMO-GENERAL',
    payment:'Personal',cardId:null,currency:'RON',costCenter:'DEMO-OPS',project:'DEMO-PROJECT',
    amount:'121.00',invoice:'DEMO-001',supplier:'DEMO Market SRL (fictiv)',cui:'RO9000000011',
    hasCompanyCui:true,supplierVatRegistered:true,supplierConfirmed:true,taxCurrency:'RON',
    description:'Test decont local',taxes:[tax],vatTreatment:'STANDARD'}};
const row = {id:id(30),number:'Lant00001',purpose:'Test decont local',employeeId:employee.id,
  employeeName:employee.name,employeeWorker:employee.worker,managerId:manager.id,managerName:manager.name,
  departmentCode:'DEMO-OPERATIONS',costCenter:'DEMO-OPS',state:'DRAFT',payment:'Personal',cardId:null,
  created:timestamp,updated:timestamp,ageDays:1,total:'121.00',personal:'121.00',card:'0.00',
  version:1,revision:1,canApprove:false};
const attachment = {id:id(32),name:'DEMO-001.svg',mime:'image/svg+xml',receiptMode:'Manual',
  scan:'Clean',archived:false,coveredLines:JSON.stringify([receipt.id]),size:512};
// A test-only rendering of the receipt example already documented in LOCAL-DEMO.
const original = '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="520" viewBox="0 0 360 520"><rect width="360" height="520" fill="white"/><g fill="black" font-family="monospace" font-size="18"><text x="20" y="45">DEMO ONLY</text><text x="20" y="90">DEMO Market SRL</text><text x="20" y="125">RO9000000011</text><text x="20" y="160">DEMO-001</text><text x="20" y="195">01.02.2026</text><text x="20" y="230">CUI 9000000046</text><text x="20" y="300">BAZA 100.00 RON</text><text x="20" y="340">TVA 21% 21.00 RON</text><text x="20" y="400">TOTAL 121.00 RON</text></g></svg>';
const detail = {report:{...row,lines:[receipt],attachments:[attachment]},employeeCostCenter:'DEMO-OPS',
  managerName:manager.name,approvalRouting:{ready:true,managerName:manager.name,dominantCostCenter:'DEMO-OPS',routingMode:'CostCenter',costCenters:[]},
  issues:[],sourceGroups:[],approvalAssignments:[],pendingIntake:[],comments:[],timeline:[],snapshots:[]};
export const visualScreens = {
  login:{path:'/',selector:'.internal-login-panel',user:null},
  dashboard:{path:'/dashboard',selector:'.lm-kpi',user:employee},
  reports:{path:'/reports',selector:'.report-list-table',user:employee},
  detail:{path:'/reports/'+row.id,selector:'.saved-expense-row',user:employee},
  receipt:{path:'/reports/'+row.id,selector:'.saved-expense-row',user:employee},
  finance:{path:'/finance',selector:'.finance-focus-tab',user:finance},
  admin:{path:'/users',selector:'.admin-users-list',user:admin},
};
export async function serveDemoApi(route, screen, journal, unexpected) {
  const request = route.request(), url = new URL(request.url()), method = request.method();
  const path = url.pathname;
  const entry = {method,url:path+url.search,body:request.postData()===null?null:request.postData()};
  journal.push(entry);
  const json = (value,status=200) => route.fulfill({status,json:value});
  if (method==='GET') {
    if(path==='/api/me') return screen.user ? json(screen.user) : json({},401);
    if(path==='/api/reports') return json(screen.user===employee?[row]:[]);
    if(path==='/api/masters'||path==='/api/configuration/masters') return json(masters);
    if(path==='/api/notices') return json([]);
    if(path==='/api/auth/csrf') return json({token:'demo-test-csrf'});
    if(path==='/api/reports/'+row.id) return json(detail);
    if(path==='/api/report-attachments/'+attachment.id) return route.fulfill({contentType:'image/svg+xml',body:original});
    if(path==='/api/finance/workspace') return json([{...row,state:'FINANCE_REVIEW',receipts:1,approvers:[{name:manager.name,approved:true}],payments:['Personal'],cardIds:[],canExport:false,canEdit:true}]);
    if(path==='/api/admin/users') return json([employee,manager,finance,auditor,admin]);
    if(path==='/api/rules') return json({project:'OPTIONAL',costCenter:'REQUIRED'});
    if(path==='/api/suppliers/lookup') return json({found:true,cui:'9000000011',name:receipt.data.supplier});
  }
  // Existing read-only VAT calculation endpoint; this does not commit data.
  if(method==='POST'&&path==='/api/vat-validation') return json({taxes:[tax],issues:[],calculation:{policy:{exponent:2}}});
  unexpected.push(entry);
  return json({ro:'Cerere neașteptată',en:'Unexpected request'},404);
}
