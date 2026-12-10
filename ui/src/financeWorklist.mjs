import { compare, sum } from './decimal.mjs';

const review = new Set(['FINANCE_REVIEW','FINANCE_CORRECTION','PENDING_VENDOR','PENDING_CARD_MATCH']);
const erp = new Set(['READY_FOR_ERP','ERP_EXPORTED']);
const archive = new Set(['CLOSED','REJECTED']);
export const financeViews = ['active','review','erp','payment','finish','waiting','archive'];

export function financeBucket(row) {
  if (archive.has(row.state)) return 'archive';
  if (review.has(row.state)) return 'review';
  if (erp.has(row.state)) return 'erp';
  if (row.state === 'POSTED') return row.paymentCandidate === true && compare(row.personal ?? '0','0') > 0 ? 'payment' : 'finish';
  return 'waiting';
}
export function financeInView(row,view) {
  const bucket=financeBucket(row);
  return view==='active' ? ['review','erp','payment','finish'].includes(bucket) : bucket===view;
}
export function financeStateLabel(state,t) {
  const labels={
    FINANCE_REVIEW:['De verificat','To review'],
    FINANCE_CORRECTION:['În corecție Finance','Finance correction'],
    PENDING_VENDOR:['Așteaptă cont furnizor','Supplier account required'],
    PENDING_CARD_MATCH:['Așteaptă reconciliere','Card reconciliation required'],
    READY_FOR_ERP:['Verificat · gata de export','Reviewed · ready for export'],
    ERP_EXPORTED:['Exportat · nepostat','Exported · not posted'],
    POSTED:['Postat în ERP','Posted in ERP'],
    CLOSED:['Închis','Closed'],
    REJECTED:['Respins','Rejected'],
    DRAFT:['Ciornă','Draft'],
    MANAGER_REVIEW:['La manager','Manager review'],
    REAPPROVAL_REQUIRED:['La reaprobare','Awaiting reapproval'],
    EMPLOYEE_CORRECTION:['Returnat angajatului','Returned to employee'],
  };
  return Object.hasOwn(labels,state)?t(...labels[state]):t('Stare de verificat','Status needs review');
}
export function financeNextStep(state,t) {
  switch(state){
    case 'FINANCE_REVIEW': return t('Verifică bonurile, TVA, cursurile și excepțiile; finalizează verificarea.','Review receipts, VAT, rates and exceptions; complete the review.');
    case 'FINANCE_CORRECTION': return t('Salvează corecțiile și retrimite decontul spre aprobare.','Save corrections and resubmit for approval.');
    case 'PENDING_VENDOR': return t('Completează contul ERP al furnizorului.','Assign the supplier ERP account.');
    case 'PENDING_CARD_MATCH': return t('Reconciliază tranzacțiile de card.','Reconcile card transactions.');
    case 'READY_FOR_ERP': return t('Verifică previzualizarea contabilă și generează exportul ERP.','Check the accounting preview and generate the ERP export.');
    case 'ERP_EXPORTED': return t('Postează în ERP și înregistrează referința reală.','Post in the ERP and record the actual reference.');
    case 'POSTED': return t('Verifică operațiunile externe aplicabile, inclusiv rambursarea personală, apoi închide decontul.','Check applicable external operations, including employee reimbursement, then close the report.');
    case 'MANAGER_REVIEW': case 'REAPPROVAL_REQUIRED': return t('Așteaptă decizia aprobatorului.','Await the approver’s decision.');
    case 'EMPLOYEE_CORRECTION': return t('Așteaptă corecțiile angajatului.','Await the employee’s corrections.');
    case 'DRAFT': return t('Angajatul nu a trimis încă decontul.','The employee has not submitted the report yet.');
    case 'CLOSED': return t('Consultă istoricul; închiderea nu dovedește plata bancară.','Review history; closure is not proof of bank payment.');
    case 'REJECTED': return t('Consultă motivul respingerii și istoricul.','Review the rejection reason and history.');
    default:return t('Deschide decontul pentru a verifica starea.','Open the report to verify the status.');
  }
}
export function financeFilter(rows,view,filters) {
  const {q='',employee='',payment='',from='',to='',state=''}=filters;
  if(from && to && from>to)return [];
  const needle=q.trim().toLocaleLowerCase();
  return rows.filter(r=>{
    if(!financeInView(r,view) || (employee && r.employeeId!==employee) || (state && r.state!==state))return false;
    if(payment && !(payment==='Personal'||payment==='CompanyCard'?(r.payments||[]).includes(payment):(r.cardIds||[]).includes(payment.slice(5))))return false;
    if(needle && ![r.number,r.purpose,r.employeeName,r.employeeWorker,r.costCenter,r.erpReference].some(v=>String(v??'').toLocaleLowerCase().includes(needle)))return false;
    // The active backlog must never disappear because it started before a selected date.
    // Archive dates are closure dates (or last change for rejected reports).
    const date=String(view==='archive'?(r.state==='CLOSED'?r.closedAt:r.updated):r.created??'').slice(0,10);
    if(view==='archive'){
      if((from||to)&&!date)return false;
      if(from&&date<from)return false;
    }
    if(to&&date&&date>to)return false;
    return true;
  });
}
export function financeTotals(rows) {
  return {
    personal:sum(rows.map(r=>r.personal??'0')),
    card:sum(rows.map(r=>r.card??'0')),
    total:sum(rows.map(r=>r.total??'0')),
    pendingPersonal:sum(rows.map(r=>r.pendingPersonal??'0')),
    pendingCard:sum(rows.map(r=>r.pendingCard??'0')),
    payment:sum(rows.filter(r=>financeBucket(r)==='payment').map(r=>r.personal??'0')),
  };
}
// User-controlled text must never be interpreted as spreadsheet formulas.
export function financeCsvCell(value,numeric=false) {
  let text=String(value??'');
  if(numeric && /^-?\d+(?:\.\d+)?$/.test(text)) return text;
  if(/^[\s]*[=+\-@]|^[\t\r\n]/.test(text))text="'"+text;
  return '"'+text.replace(/"/g,'""')+'"';
}

export function paymentStateLabel(state,t) {
  const labels={
    Prepared:['Lot pregătit','Lot prepared'],
    Exported:['Fișier pregătit pentru ING','File ready for ING'],
    Submitted:['Import bancar confirmat','Bank import confirmed'],
    Paid:['Rambursare confirmată','Reimbursement confirmed'],
    Rejected:['Plată nefinalizată','Payment not completed'],
    RetryRequested:['Reîncercare de verificat','Retry awaiting verification'],
    Released:['Reluare autorizată','Retry authorized'],
    ExternalPaid:['Plată externă confirmată','External payment confirmed'],
    Cancelled:['Lot anulat','Lot cancelled']
  };
  return Object.hasOwn(labels,state)?t(...labels[state]):t('Fără rambursare înregistrată','No reimbursement recorded');
}
export function paymentNextStep(state,t) {
  const steps={
    Prepared:['Verificare independentă și aprobare export.','Independent review and export approval.'],
    Exported:['Importă o singură dată în ING și înregistrează referința.','Import once in ING and record its reference.'],
    Submitted:['Verifică executarea efectivă în extrasul de cont.','Check actual execution in the bank statement.'],
    Paid:['Rambursarea a fost confirmată; poți finaliza decontul.','Reimbursement confirmed; the report can be closed.'],
    Rejected:['Verifică extrasul. Confirmă plata dacă a fost executată sau solicită reluarea numai după dovada neexecutării.','Check the statement. Confirm settlement if executed or request a retry only after proof of non-execution.'],
    RetryRequested:['Alt operator Finance trebuie să verifice dovada bancară.','Another Finance operator must verify the bank evidence.'],
    Released:['Lotul original rămâne în istoric. Decontul poate fi pregătit din nou.','The original lot stays in history. The report can be prepared again.'],
    ExternalPaid:['Plata externă a fost înregistrată în audit.','The external payment was recorded in the audit log.'],
    Cancelled:['Lotul nu a fost exportat; poți pregăti un lot nou.','The lot was never exported; a new lot may be prepared.']
  };
  return Object.hasOwn(steps,state)?t(...steps[state]):t('Verifică dacă rambursarea este necesară.','Check whether reimbursement is required.');
}
