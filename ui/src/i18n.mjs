// UI labels are presentation only. Stable API codes and user-supplied values
// must never be translated in a request, persisted record or accounting export.
export const languageKey = 'decont.language';
let memoryLanguage = 'ro';
export function rememberLanguage(value) { memoryLanguage=normalizeLanguage(value); }
export function normalizeLanguage(value) { return value === 'en' ? 'en' : 'ro'; }
export function getLanguage() {
  try { const stored=globalThis.localStorage?.getItem(languageKey); return stored==='ro'||stored==='en'?stored:memoryLanguage; }
  catch { return memoryLanguage; }
}
export function localeFor(language) { return normalizeLanguage(language) === 'en' ? 'en-GB' : 'ro-RO'; }
export function translate(ro, en, language = getLanguage()) { return normalizeLanguage(language) === 'en' ? en : ro; }
export function displayDateTime(value, t = translate) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(t('ro-RO','en-GB'));
}
export function displayDate(value, t = translate) {
  if (!value) return '—';
  // Calendar dates are not instants: do not shift by the viewer's time zone.
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    const [y,m,d]=String(value).split('-');
    return t(d+'.'+m+'.'+y,d+'/'+m+'/'+y);
  }
  const date=new Date(value);
  return Number.isNaN(date.getTime())?String(value):date.toLocaleDateString(t('ro-RO','en-GB'));
}
const pick = (entries, key, t, fallback) => {
  const name=String(key??'');
  return Object.hasOwn(entries,name)?t(...entries[name]):(fallback??name)||'—';
};
const eventLabels = {
  OcrReviewReady: [
    'Documentele sunt pregătite pentru verificare',
    'Documents are ready for review',
  ],
  OcrProcessingFailed: [
    'Extragerea documentelor necesită intervenție',
    'Document extraction needs attention',
  ],
  HeaderChanged: ['Date generale modificate', 'Report header changed'],
  DocumentVerified: ['Document verificat', 'Document verified'],
  HumanCorrectionApplied: ['Valori OCR corectate', 'OCR values corrected'],
  DocumentGroupsChanged: ['Gruparea documentelor modificată', 'Document grouping changed'],
  PageDispositionChanged: ['Pagina sursă clasificată', 'Source page classified'],
  DocumentReviewStarted: ['Verificarea paginilor începută', 'Page review started'],
  VerifiedSourceReopened: ['Document redeschis pentru verificare', 'Source reopened for review'],
  ReportDocumentArchived: ['Document arhivat', 'Document archived'],
  Submitted: ['Trimis la aprobare', 'Submitted for approval'],
  approve: ['Aprobat', 'Approved'],
  financeApprove: ['Aprobat excepțional de Finance','Exceptionally approved by Finance'],
  FinanceExceptionalApproval: ['Aprobare excepțională Finance','Exceptional Finance approval'],
  ERPCombinedExport: ['Export ERP comun','Combined ERP export'],
  PartialApproval: ['Aprobare parțială', 'Partial approval'],
  reject: ['Respins', 'Rejected'],
  Returned: ['Returnat pentru corecții', 'Returned for correction'],
  VendorRequired: ['Furnizor de înregistrat', 'Supplier registration required'],
  VendorResolved: ['Furnizor înregistrat', 'Supplier registered'],
  ERPReady: ['Gata pentru ERP', 'Ready for ERP'],
  ReapprovalRequired: ['Reaprobare necesară', 'Reapproval required'],
  Reminder: ['Reminder de procesare', 'Processing reminder'],
  Escalation: ['Escalare de procesare', 'Processing escalation'],
  CriticalJobFailure: ['Operațiune eșuată', 'Failed operation'],
  Created: ['Decont creat', 'Report created'],
  PurposeChanged: ['Scop modificat', 'Purpose changed'],
  LineAdded: ['Bon adăugat', 'Receipt added'],
  LineChanged: ['Bon modificat', 'Receipt changed'],
  LineArchived: ['Bon arhivat', 'Receipt archived'],
  LineDuplicated: ['Bon duplicat', 'Receipt duplicated'],
  OcrSuggestionsReviewed: ['Propuneri OCR verificate', 'OCR suggestions reviewed'],
  ExtractionRequested: ['Extragere solicitată', 'Extraction requested'],
  ERPExported: ['Export ERP generat', 'ERP export generated'],
  BatchDownloaded: ['Export descărcat', 'Export downloaded'],
  PostedBatchReopened: ['Decont redeschis după reversare', 'Report reopened after reversal'],
  ReportRoutingCorrected: ['Angajat sau manager corectat', 'Employee or manager corrected'],
  CommentAdded: ['Comentariu adăugat', 'Comment added'],
  complete: ['Verificare Finance finalizată', 'Finance review completed'],
  close: ['Decont închis', 'Report closed'],
};

Object.assign(eventLabels,{
  ERPPosted:['Decont postat în ERP','Report posted in ERP'],
  Posted:['Decont postat în ERP','Report posted in ERP'],
  BatchVoided:['Export ERP anulat','ERP export voided'],
  FinanceReviewInvalidated:['Verificare Finance invalidată','Finance review invalidated'],
  ApprovalManagerRecalculated:['Aprobator recalculat','Approver recalculated'],
  ApprovalOwnerRouted:['Atribuire spre aprobare actualizată','Approval assignment updated'],
  AssignmentCreated:['Alocare creată','Assignment created'],
  AssignmentRetired:['Alocare închisă','Assignment retired'],
  CostCenterOwnerImported:['Responsabil centru de cost importat','Cost centre owner imported'],
  UserCreated:['Cont creat','Account created'],
  UserChanged:['Cont actualizat','Account updated'],
  PasswordReset:['Parolă resetată','Password reset'],
  UserUnlocked:['Cont deblocat','Account unlocked'],
  DelegationCreated:['Delegare creată','Delegation created'],
  DelegationRevoked:['Delegare revocată','Delegation revoked'],
  MasterPeriodClosed:['Perioadă de nomenclator închisă','Master data period closed'],
  MasterVersionCreated:['Versiune de nomenclator creată','Master data version created'],
  MasterBatchImported:['Import nomenclatoare finalizat','Master data import completed'],
  EmployeeImported:['Cont importat','Account imported'],
  EmployeeBatchImported:['Import conturi finalizat','Account import completed'],
  CostCenterOwnerBatchImported:['Import responsabili finalizat','Owner import completed'],
  JobRetried:['Operațiune relansată','Job retried'],
  ReceiptCoverageConfirmed:['Număr de bonuri confirmat','Receipt coverage confirmed'],
  EvidenceArchived:['Document justificativ arhivat','Supporting document archived'],
  CardMatched:['Tranzacție asociată','Card transaction matched'],
  CardMatchedAutomatically:['Tranzacție asociată automat','Card transaction matched automatically'],
  StatementPrincipalConfirmed:['Sumă RON din extras verificată','Booked statement RON verified'],
  BankFxConfirmed:['Valoare bancară RON confirmată','Bank RON value confirmed'],
  CardMatchUndone:['Asociere tranzacție anulată','Card transaction match undone'],
  LegalHoldChanged:['Blocare legală modificată','Legal hold changed'],
  LegalNoticeAcknowledged:['Informare juridică consultată','Legal notice acknowledged'],
  FinanceOcrPrepared:['OCR pregătit de Finance','OCR prepared by Finance'],
  OcrTrainingAuthorized:['Învățare OCR autorizată','OCR training authorised'],
  ExtractionCompleted:['Extragere document finalizată','Document extraction completed'],
  Retried:['Operațiune relansată','Operation retried'],
});
Object.assign(eventLabels,{
  DraftReminder:['Ciornă de finalizat','Draft to complete'],
  ManagerDigest:['Aprobări restante','Outstanding approvals'],
  PaymentSubmitted:['Rambursare în curs','Reimbursement in progress'],
  PaymentPaid:['Rambursare confirmată','Reimbursement confirmed'],
  PaymentRejected:['Rambursare nefinalizată','Payment not completed'],
});
Object.assign(eventLabels,{
  BankAccountChanged:['Cont bancar actualizat','Bank account updated'],
  BankAccountVerified:['Cont bancar verificat','Bank account verified'],
  PaymentPrepared:['Lot de rambursare pregătit','Reimbursement lot prepared'],
  PaymentRetryRequested:['Reluare rambursare solicitată','Reimbursement retry requested'],
  PaymentRetryReleased:['Reluare rambursare aprobată independent','Reimbursement retry independently approved'],
  PaymentRetryWithdrawn:['Solicitare de reluare retrasă','Reimbursement retry withdrawn'],
  ExternalPaymentConfirmed:['Plată externă confirmată','External payment confirmed'],
  PaymentExported:['Fișier bancar pregătit','Bank file prepared'],
  PaymentCancelled:['Lot anulat înainte de export','Lot cancelled before export'],
  PaymentReminder:['Rambursare de urmărit','Reimbursement follow-up'],
});
export const auditActions = Object.keys(eventLabels);
export function eventTitle(code,t) {
  return pick(eventLabels,String(code??'').split(':')[0],t,t('Altă acțiune înregistrată','Other recorded action'));
}
export const vocabulary = {
  navigation:{
    "finance": [
      "Finance",
      "Finance"
    ],
    "administration": [
      "Administrare",
      "Administration"
    ],
    "finance-overview": [
      "Status și audit",
      "Status & audit"
    ],
    "finance-activities": [
      "Activități",
      "Activities"
    ],
    "finance-suppliers": [
      "Furnizori",
      "Suppliers"
    ],
    "finance-cards": [
      "Carduri",
      "Cards"
    ],
    "finance-accounting": [
      "Contabilitate",
      "Accounting"
    ],
    "finance-status": [
      "Status",
      "Status"
    ],
    "admin-people": [
      "Persoane",
      "People"
    ],
    "admin-configuration": [
      "Date și reguli",
      "Data & rules"
    ],
    "admin-finance": [
      "Financiar și ERP",
      "Finance & ERP"
    ],
    "admin-communication": [
      "Sistem",
      "System"
    ],
    "admin-controls": [
      "Monitorizare și control",
      "Monitoring & control"
    ],
    "card-exceptions": [
      "Excepții bancare",
      "Bank exceptions"
    ],
    "group-everyday": [
      "Zilnic",
      "Everyday tasks"
    ],
    "group-insights": [
      "Analiză",
      "Insights"
    ],
    "group-workspaces": [
      "Spații de lucru",
      "Workspaces"
    ],
    "group-account": [
      "Contul meu",
      "My account"
    ],
    "search-results": [
      "Rezultatele căutării",
      "Search results"
    ],
    "breadcrumb": [
      "Fir de navigare",
      "Breadcrumb"
    ],
    "workspace": [
      "Spațiu de lucru",
      "Workspace"
    ],
    "page-detail": [
      "Detalii decont",
      "Report details"
    ],
    "page-forbidden": [
      "Acces indisponibil",
      "Access unavailable"
    ],
    "page-not-found": [
      "Pagina nu există",
      "Page not found"
    ],
    "page-workspace-unavailable": [
      "Date indisponibile",
      "Data unavailable"
    ]
  },
  navigationSearchAliases:{'notification-rules':['notificări','notifications']},
  tableDensity:{compact:['Tabele compacte','Compact tables'],scroll:['Tabel cu derulare','Scrollable table']},
  receiptReview:{
    extractedText:['Text extras','Extracted text'],
    proposals:['Propuneri OCR de verificat','OCR proposals to review'],
    proposalHint:['Compară cu originalul. Valorile sunt propuneri, nu sunt aplicate fără confirmare.','Compare with the original. These are proposals, not applied until confirmed.'],
    confirm:['Confirmă','Confirm'], reconfirm:['Confirmă din nou','Confirm again'], correct:['Corectează în câmp','Correct in field'],
    source:['Alege sursa','Choose source'],review:['De verificat','Review'],mapped:['Asociat','Mapped'],
    yes:['Da','Yes'],no:['Nu','No'],
    proposedValue:['Propunere OCR','OCR proposal'],
    individualReview:['Verifică individual','Review individually'],
    noMatchingSource:['Alege rândul sursă sau corectează în câmp.','Choose the source row or correct the field.'],
    batchHeading:['Verificare rapidă OCR','Quick OCR review'],
    batchHint:['Verifică valorile lângă câmpuri. Un click confirmă doar sursele fără ambiguitate, fără a înlocui corecțiile manuale.','Review values next to their fields. One click confirms only unambiguous sources, without replacing manual corrections.'],
    confirmAll:['Confirmă toate propunerile fără ambiguitate','Confirm all unambiguous proposals'],
    batchProgress:['asocieri confirmate','mappings confirmed'],
    batchStopped:['asocieri confirmate — lot oprit','mappings confirmed — batch stopped'],
    batchChanged:['Datele au fost modificate în timpul confirmării. Verifică propunerile rămase.','Values changed during confirmation. Review the remaining proposals.'],
    batchResult:['Rezultatul ultimului lot','Last batch result'],
    batchStatus_pending:['În așteptare','Pending'],batchStatus_sending:['În curs','In progress'],
    batchStatus_confirmed:['Confirmat în lot','Confirmed in batch'],
    batchStatus_failed:['Eroare — verifică individual','Error — review individually'],
    batchStatus_manual:['Asociere acceptată; valoare manuală păstrată','Mapping accepted; manual value preserved'],
    batchStatus_notProcessed:['Neprocesat','Not processed'],
    batchStatus_acceptedReview:['Asociere acceptată; verifică formularul','Mapping accepted; review the form'],
    batchHistorical:['Acesta este rezultatul lotului, nu starea curentă a câmpurilor. Asocierile cu eroare se verifică individual. Bonul nu este salvat automat.','This is the batch result, not the current field state. Review failed mappings individually. The receipt is not saved automatically.'],
    originalTab:['Original','Original'],
    showOriginal:['Vezi originalul','View original'],
    hideOriginal:['Ascunde originalul','Hide original'],
    hideSource:['Restrânge sursa','Collapse source'],
    inlineHint:['Verifică propunerile lângă câmpuri, confirmă-le sau corectează direct valorile.','Review proposals next to their fields, confirm them or correct values directly.'],
  },
  status:{
    DRAFT:['Ciornă','Draft'], MANAGER_REVIEW:['La manager','Manager review'], REJECTED:['Respins','Rejected'],
    EMPLOYEE_CORRECTION:['De corectat','Needs correction'], FINANCE_REVIEW:['La Finance','Finance review'],
    FINANCE_CORRECTION:['Corecție Finance','Finance correction'], REAPPROVAL_REQUIRED:['Reaprobare','Reapproval'],
    READY_FOR_ERP:['Gata de export','Ready for ERP'], ERP_EXPORTED:['Exportat ERP','ERP exported'],
    POSTED:['Postat','Posted'], CLOSED:['Închis','Closed'], PENDING_VENDOR:['Furnizor de înregistrat','Supplier registration required'],
    PENDING_CARD_MATCH:['Tranzacție de reconciliat','Card reconciliation required'],
    Pending:['În așteptare','Pending'], Processing:['În procesare','Processing'], Completed:['Finalizat','Completed'],
    Skipped:['Nu mai este necesar','No longer required'],
    Failed:['Eșuat','Failed'], Retried:['Relansat','Retried'], Verified:['Verificat','Verified'],
    ReviewRequired:['De verificat','Needs review'], Deleted:['Eliminat','Removed'], Supporting:['Justificativ','Supporting document'],
    Split:['Divizat','Split'], Merged:['Comasat','Merged'], Clean:['Verificat','Scan complete'], Rejected:['Respins','Rejected'],
    AwaitingCompletion:['Încărcare incompletă','Upload incomplete'], Quarantined:['În carantină','Quarantined'],
    Exported:['Nepostat','Exported — not posted'], Posted:['Postat','Posted'], Voided:['Anulat','Voided'], Reversed:['Reversat','Reversed'],
  },
  job:{
    Scan:['Scanare de securitate','Security scan'], ScanReport:['Scanare document decont','Report document security scan'],
    Ocr:['Extragere OCR','OCR extraction'], OcrReport:['Extragere OCR decont','Report OCR extraction'],
    DocumentEvent:['Eveniment document','Document event'], Email:['Livrare e-mail','Email delivery'],
  },
  approvalMode:{CostCenter:['Responsabil centru de cost','Cost centre owner'],Fixed:['Manager fix','Fixed approver']},
  payment:{Personal:['Personală','Personal'],CompanyCard:['Card companie','Company card']},
  field:{
    supplier:['Furnizor','Supplier'],cui:['CUI furnizor','Supplier VAT ID'],invoice:['Număr document','Document number'],
    date:['Data documentului','Document date'],category:['Categorie','Category'],description:['Descriere','Description'],
    payment:['Metodă de plată','Payment method'],cardId:['Card companie','Company card'],costCenter:['Centru de cost','Cost centre'],
    project:['Proiect','Project'],currency:['Monedă','Currency'],amount:['Sumă','Amount'],taxCurrency:['Moneda TVA','VAT currency'],
    taxes:['TVA pe cote','VAT by rate'],accounting:['Date contabile','Accounting details'],country:['Țara furnizorului','Supplier country'],
    documentType:['Tip document','Document type'],hasCompanyCui:['CUI companie pe document','Company VAT ID on document'],
    reference:['Referință','Reference'],merchant:['Comerciant','Merchant'],settledRon:['Sumă decontată RON','Settled amount (RON)'],
    month:['Lună','Month'],employee:['Angajat','Employee'],gl:['Cont GL','GL account'],state:['Stare','Status'],
    q:['Entitate / motiv','Entity / reason'],actor:['Nume sau utilizator','Name or username'],action:['Acțiune','Action'],
    from:['Din data','From date'],to:['Până la data','To date'],code:['Cod','Code'],nameRo:['Denumire în română','Romanian name'],
    nameEn:['Denumire în engleză','English name'],
  },
  documentKind:{Receipt:['Bon fiscal','Receipt'],InvoiceWithCui:['Factură cu CUI','Invoice with VAT ID'],InvoiceWithoutCui:['Factură fără CUI','Invoice without VAT ID'],'*':['Orice tip','Any document type']},
  countryGroup:{RO:['România','Romania'],FOREIGN:['Străinătate','Foreign'],'*':['Oricare','Any country']},
};
export function uiLabel(group,key,t) { return pick(vocabulary[group]||{},key,t); }
export function importErrorMessage(issue,t=translate) {
  const ro=issue?.ro??issue?.message;
  const en=issue?.en;
  const message=t(ro,en);
  if (typeof message==='string' && message.trim()) return message;
  return t('Rând invalid. Verifică datele și șablonul de import.','Invalid row. Check the data and the import template.');
}
export function requestErrorMessage(problem,status,t=translate) {
  const fallback = status===401?t('Autentificarea este necesară.','Authentication is required.')
    :status===403?t('Nu ai permisiunea necesară pentru această operațiune.','You do not have permission to perform this operation.')
    :status===404?t('Resursa nu a fost găsită.','Resource not found.')
    :status===429?t('Prea multe cereri. Încearcă din nou mai târziu.','Too many requests. Please try again later.')
    :status===409?t('Datele s-au modificat. Reîncarcă înregistrarea înainte de a reîncerca.','Data has changed. Refresh the record before retrying.')
    :status===413?t('Fișierul sau cererea depășește limita permisă.','The file or request exceeds the permitted size.')
    :status>=500?t('Rezultatul nu a putut fi confirmat. Verifică starea înainte de a reîncerca.','The result could not be confirmed. Check the status before retrying.')
    :t('Operațiunea nu a putut fi finalizată. Verifică datele și încearcă din nou.','The operation could not be completed. Check the details and try again.');
  if(status>=500&&problem?.code!=='scan_unavailable')return fallback;
  const safe = value=>typeof value==='string' && value.trim() &&
    !/\b(?:System\.[A-Z]|Npgsql\.|SqliteException|SQLSTATE|stack trace|at Microsoft\.|at System\.)/i.test(value);
  const message=t(problem?.ro,problem?.en);
  if(typeof message!=='string'||!message.trim())return fallback;
  try {
    const issues=JSON.parse(message);
    if(Array.isArray(issues))return issues.map(i=>safe(t(i?.ro,i?.en))?t(i.ro,i.en):fallback).join('\n');
  }catch{}
  return safe(message)?message:fallback;
}
