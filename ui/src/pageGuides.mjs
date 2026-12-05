// UI copy only. No live data, permissions, writes or implied AI decisions.
// Steps describe existing actions. Route authorization is always checked by the app.
const guide=(art,goal,steps,note)=>Object.freeze({art,goal,steps,note});
export const pageGuides=Object.freeze({
  dashboard:guide('overview',['Începe cu activitățile care îți revin.','Start with the tasks assigned to you.'],[
    ['Consultă indicatorii și lista de deconturi din aria ta.','Review indicators and reports within your scope.'],
    ['Folosește filtrele sau, dacă este disponibil, graficul pentru a restrânge lista fără să schimbi totalurile generale.','Use filters or, where available, a chart category to narrow the list without changing overall totals.'],
    ['Deschide un decont sau folosește accesul rapid pentru activitatea următoare.','Open a report or use quick access for the next task.']]),
  reports:guide('receipt',['Găsește decontul și continuă din starea lui actuală.','Find a report and continue from its current state.'],[
    ['Caută după număr sau scop; filtrează după stare și ordonează lista.','Search by number or purpose; filter by status and sort.'],
    ['Pentru ciorne, deschide decontul și verifică datele generale înainte de documente.','For drafts, open the report and check its general details before documents.'],
    ['Pentru deconturi trimise, consultă starea și istoricul disponibil.','For submitted reports, check the available status and history.']]),
  approvals:guide('approval',['Verifică întâi documentele și apoi ia decizia atribuită.','Review evidence first, then make the assigned decision.'],[
    ['Deschide un decont din lista de aprobare, nu din lista personală.','Open a report in the approval queue, not the personal list.'],
    ['Compară valorile cu originalele și verifică alocările care îți revin.','Compare amounts to originals and inspect the allocations assigned to you.'],
    ['Confirmă aprobarea sau precizează motivul unei returnări/respingere.','Confirm approval or explain a return/rejection.']],['Rolul de manager nu permite aprobarea propriului decont.','A manager role does not authorize approving your own report.']),
  reporting:guide('analysis',['Analizează cheltuielile fără să pierzi legătura cu bonurile.','Analyze expenses while keeping the link to receipts.'],[
    ['Alege gruparea și caută perioada, angajatul sau categoria în rezultatele disponibile.','Choose a grouping and search for the period, employee or category in the available results.'],
    ['Deschide un grup pentru detalii; revino la toate grupurile când este necesar.','Open a group for details; return to all groups when needed.'],
    ['Verifică aria filtrată înainte de exportul CSV.','Check the filtered scope before exporting CSV.']]),
  profile:guide('security',['Controlează preferințele și securitatea contului.','Manage preferences and account security.'],[
    ['Verifică datele și rolurile atribuite.','Review assigned profile details and roles.'],
    ['Alege limba și tema din controalele interfeței.','Choose language and theme through the interface controls.'],
    ['Schimbă parola folosind parola actuală și confirmarea celei noi.','Change your password using the current password and the new confirmation.']],['Modificarea rolurilor necesită administrator.','Role changes require an administrator.']),
  finance:guide('finance',['Lucrează pe lista corespunzătoare etapei de procesare.','Work in the queue for the relevant processing stage.'],[
    ['Selectează etapa și folosește filtrele pentru deconturile relevante.','Choose a stage and use filters for the relevant reports.'],
    ['Deschide detaliile pentru verificări, documente și excepții.','Open details for checks, documents and exceptions.'],
    ['Confirmă doar selecțiile eligibile pentru export sau rambursare.','Confirm only eligible selections for export or reimbursement.']],['O confirmare în aplicație nu înseamnă automat postare sau plată în ERP/bancă.','An application confirmation does not automatically post or pay in the ERP/bank.']),
  'finance-overview':guide('analysis',['Monitorizează situația organizației fără a modifica deconturile.','Monitor the organization without changing reports.'],[
    ['Verifică momentul ultimei citiri și eventualele avertismente.','Check the last read time and any warnings.'],
    ['Consultă distribuția pe stări și deschide detaliile permise.','Inspect the status distribution and open permitted details.'],
    ['Pentru operațiuni, folosește spațiul Finance dacă ai acces.','For operations, use the Finance workspace if authorized.']]),
  'finance-suppliers':guide('finance',['Rezolvă o asociere ERP la un moment dat.','Resolve one ERP mapping at a time.'],[
    ['Caută furnizorul după denumire sau CUI.','Find the supplier by name or VAT ID.'],
    ['Verifică furnizorul selectat, contul și data; explică modificarea.','Verify the selected supplier, account and effective date; explain the change.'],
    ['Consultă istoricul conturilor și actualizează lista dacă este depășită.','Inspect account history and refresh stale data.']]),
  posting:guide('finance',['Verifică exporturile și trasabilitatea contabilă.','Review exports and accounting traceability.'],[
    ['Aplică perioada și starea înainte de a interpreta rezultatele.','Apply the period and status before interpreting results.'],
    ['Separă analiza totalurilor de lista exporturilor și de excepții.','Separate total analysis from exports and exceptions.'],
    ['Consultă rândurile salvate și descarcă originalul XLSX când este necesar.','Inspect saved lines and download the original XLSX as needed.']]),
  cards:guide('finance',['Importă și reconciliază tranzacțiile cu documentele potrivite.','Import and reconcile transactions with the appropriate evidence.'],[
    ['Selectează cardul, verifică coloanele și previzualizarea extrasului.','Select the card and review statement columns and preview.'],
    ['Alege tranzacția și bonurile compatibile, apoi verifică suma rămasă.','Choose the transaction and compatible receipts, then check the remaining amount.'],
    ['Confirmă numai alocarea verificată; folosește excepțiile bancare pentru costuri separate.','Confirm only the reviewed allocation; use bank exceptions for separate charges.']]),
  'card-exceptions':guide('finance',['Separă costurile bancare de principal cu dovezi verificabile.','Separate bank charges from principal using verifiable evidence.'],[
    ['Selectează tranzacția, decontul și extrasul scanat.','Select the transaction, report and scanned statement.'],
    ['Verifică principalul, comisionul, adaosul și tipul de tratament.','Check principal, fee, markup and treatment type.'],
    ['Confirmă cu motiv; consultă istoricul înainte de o anulare.','Confirm with a reason; inspect history before undoing.']]),
  administration:guide('admin',['Alege domeniul, nu căuta configurații în paginile operaționale.','Choose the domain rather than searching operational pages for configuration.'],[
    ['Caută activitatea după nume sau cuvinte-cheie.','Find a task by name or keywords.'],
    ['Deschide o destinație dedicată și verifică versiunile existente înainte de modificare.','Open a focused destination and inspect existing versions before changes.'],
    ['Revino prin legăturile contextuale către aria de administrare.','Return through contextual links to the administration area.']]),
  users:guide('security',['Gestionează accesul pentru un cont identificat clar.','Manage access for a clearly identified account.'],[
    ['Caută utilizatorul și verifică rolurile, centrul de cost și starea.','Find the user and check roles, cost centre and status.'],
    ['Editează numai datele necesare și explică schimbarea.','Edit only the necessary data and explain the change.'],
    ['Folosește separat recuperarea accesului, deblocarea sau importul de personal.','Use account recovery, unlock or employee import separately.']]),
  'employee-import':guide('admin',['Importă personalul cu previzualizare înainte de creare.','Import employees with a preview before creation.'],[
    ['Descarcă modelul potrivit și pregătește managerii și centrele de cost.','Download the appropriate template and prepare managers and cost centres.'],
    ['Încarcă fișierul și corectează toate erorile de validare.','Upload the file and correct all validation errors.'],
    ['Verifică rândurile, motivul și parola temporară înainte de confirmare.','Check rows, reason and temporary password before confirmation.']],['Nu include date reale în fișierele demonstrative și nu transmite parole prin canale neautorizate.','Do not put real data in demo files or send passwords through unauthorized channels.']),
  assignments:guide('admin',['Menține structura organizațională și perioadele ei.','Maintain organizational structure and effective periods.'],[
    ['Alege angajatul și managerul, apoi verifică datele de început și sfârșit.','Choose employee and manager, then check start and end dates.'],
    ['Consultă alocările actuale și istorice prin filtre.','Inspect current and historical assignments using filters.'],
    ['Închide o perioadă numai cu data și motivul potrivite.','Close a period only with the appropriate date and reason.']],['Alocarea organizațională este distinctă de responsabilul aprobării.','Organizational assignment is distinct from approval ownership.']),
  'cost-centre-owners':guide('approval',['Verifică responsabilitatea aprobărilor pentru fiecare centru.','Review approval ownership for each cost centre.'],[
    ['Filtrează centrele care necesită verificare.','Filter centres needing review.'],
    ['Alege managerul activ pentru centrul corect și motivează schimbarea.','Choose the active manager for the correct centre and explain the change.'],
    ['Pentru modificări multiple, folosește previzualizarea importului.','For multiple changes, use the import preview.']],['Schimbările pot reruta aprobări în așteptare.','Changes may reroute pending approvals.']),
  delegations:guide('approval',['Deleagă aprobări numai pentru perioada necesară.','Delegate approvals only for the required period.'],[
    ['Alege doi manageri diferiți și verifică intervalul.','Choose two different managers and check the period.'],
    ['Consultă delegările în vigoare, viitoare și expirate.','Review effective, future and expired delegations.'],
    ['Verifică identitatea și perioada înainte de revocare.','Check identity and period before revocation.']]),
  settings:guide('admin',['Administrează nomenclatoarele prin versiuni, nu prin pierderea istoricului.','Manage master data through versions without losing history.'],[
    ['Alege tipul de nomenclator și caută codul sau denumirea.','Choose a master data type and search code or name.'],
    ['Pregătește versiunea nouă și verifică valabilitatea și motivul.','Prepare a new version and check effective dates and reason.'],
    ['Include versiunile istorice când verifici o schimbare.','Include historical versions when reviewing a change.']]),
  imports:guide('admin',['Folosește importul pentru schimbări controlate în volum.','Use import for controlled bulk changes.'],[
    ['Alege tipul și descarcă șablonul corespunzător.','Choose the type and download the appropriate template.'],
    ['Verifică previzualizarea, erorile și numărul de rânduri.','Check preview, errors and row count.'],
    ['Confirmă doar fișierul validat; inspectează istoricul importului.','Confirm only the validated file; inspect import history.']]),
  'policy-settings':guide('admin',['Modifică regulile de completare prin versiuni justificate.','Change entry rules through justified versions.'],[
    ['Alege tipul de regulă sau politică.','Choose a rule or policy type.'],
    ['Verifică domeniul, datele și versiunea anterioară.','Review scope, dates and prior version.'],
    ['Salvează versiunea cu motiv și păstrează istoricul.','Save the version with a reason and preserve history.']]),
  'finance-settings':guide('finance',['Alege politica financiară globală potrivită.','Choose the relevant global financial policy.'],[
    ['Separă monedele, deductibilitatea auto și politicile TVA.','Keep currencies, vehicle deductibility and VAT policies separate.'],
    ['Verifică versiunea și data de aplicare înainte de o schimbare.','Check version and effective date before a change.'],
    ['Revizuiește consecințele asupra deconturilor afectate.','Review consequences for affected reports.']]),
  'finance-currency':guide('finance',['Verifică regulile de conversie și rotunjire înainte de modificare.','Review conversion and rounding rules before changes.'],[
    ['Consultă politica și versiunile existente.','Inspect existing policy and versions.'],
    ['Alege metoda și data de aplicare, păstrând justificarea.','Choose method and effective date with a justification.'],
    ['Verifică rezultatele afectate prin fluxul Finance.','Review affected results through the Finance workflow.']]),
  'finance-vehicles':guide('finance',['Păstrează deductibilitatea și codurile contabile coerente.','Keep deductibility and accounting codes consistent.'],[
    ['Verifică procentul aplicabil și data de început.','Check applicable percentage and start date.'],
    ['Pentru procente diferite, completează codurile contabile cerute.','For different percentages, enter the required accounting codes.'],
    ['Consultă istoricul; verificările Finance rămân obligatorii.','Consult history; Finance checks remain required.']]),
  'finance-tax':guide('approval',['Separă crearea, aprobarea independentă și închiderea politicii.','Separate policy drafting, independent approval and retirement.'],[
    ['Verifică domeniul, valabilitatea și referința autorității.','Check scope, effective dates and authority reference.'],
    ['Salvează ciorna justificată.','Save the justified draft.'],
    ['Numai un reviewer eligibil poate aproba independent; istoricul rămâne disponibil.','Only an eligible reviewer can approve independently; history remains available.']]),
  'erp-settings':guide('finance',['Gestionează parametrii exportului ERP cu trasabilitate.','Manage ERP export parameters with traceability.'],[
    ['Consultă configurația activă și versiunile anterioare.','Inspect active configuration and prior versions.'],
    ['Pregătește schimbarea și verifică mapările și perioada.','Prepare the change and check mappings and period.'],
    ['Folosește destinația de acceptanță pentru controale și dovezi.','Use the acceptance destination for controls and evidence.']]),
  'erp-acceptance':guide('approval',['Înregistrează acceptanța doar pe baza dovezilor verificate.','Record acceptance only against verified evidence.'],[
    ['Verifică cerințele și datele de referință.','Check requirements and reference data.'],
    ['Revizuiește rezultatele și introdu referința verificării.','Review outcomes and enter the verification reference.'],
    ['Confirmă doar cu rolurile și condițiile existente.','Confirm only with the existing roles and conditions.']]),
  'email-settings':guide('operations',['Verifică livrarea fără să expui credențialele.','Verify delivery without exposing credentials.'],[
    ['Consultă configurația și starea serverului de e-mail.','Inspect email server configuration and status.'],
    ['Testează conexiunea sau trimite mesajul de test doar către contul tău.','Test the connection or send a test message only to your account.'],
    ['Consultă istoricul; verifică primirea efectivă în inbox.','Inspect history and verify actual inbox receipt.']],['Acceptarea SMTP nu dovedește livrarea în inbox.','SMTP acceptance does not prove inbox delivery.']),
  'notification-rules':guide('operations',['Configurează regulile fără a confunda politica cu livrarea.','Configure rules separately from delivery.'],[
    ['Alege evenimentul și canalele aplicabile.','Choose the event and applicable channels.'],
    ['Verifică valabilitatea, intervalele și justificarea versiunii.','Check effective period, intervals and version justification.'],
    ['Consultă configurația SMTP și istoricul livrărilor separat.','Inspect SMTP configuration and delivery history separately.']]),
  jobs:guide('operations',['Verifică starea reală a procesării înainte de intervenție.','Check actual processing status before intervening.'],[
    ['Consultă coada și filtrează operațiunile care necesită atenție.','Inspect the queue and filter operations needing attention.'],
    ['Extinde detaliile despre OCR și dependențe dacă sunt necesare.','Expand OCR and dependency details as needed.'],
    ['Reîncearcă numai după verificarea cauzei și cu motiv.','Retry only after investigating the cause and with a reason.']],['Numărul de corecții nu reprezintă precizia OCR.','Correction counts are not OCR accuracy.']),
  'ocr-templates':guide('receipt',['Gestionează șabloanele din originale verificate.','Manage layouts from verified originals.'],[
    ['Caută CUI-ul furnizorului și documentele eligibile.','Find supplier VAT ID and eligible documents.'],
    ['Selectează cel puțin două documente verificate și identifică layoutul.','Select at least two verified documents and identify the layout.'],
    ['Creează o versiune justificată sau schimbă starea exact a layoutului ales.','Create a justified version or change only the selected layout status.']]),
  audit:guide('analysis',['Urmărește modificările fără a altera înregistrările.','Trace changes without altering records.'],[
    ['Completează criteriile și aplică căutarea.','Enter criteria and apply the search.'],
    ['Extinde detaliile evenimentului pentru valori anterioare și noi.','Expand event details for before and after values.'],
    ['Exportă criteriile aplicate, nu doar pagina vizibilă.','Export applied criteria, not just the visible page.']]),
  detail:guide('receipt',['Lucrează în decontul deschis, conform stării și drepturilor tale.','Work in the open report according to its status and your permissions.'],[
    ['Verifică numărul, scopul, starea și următorul pas indicat.','Check report number, purpose, status and the indicated next step.'],
    ['Compară bonurile cu originalele și rezolvă câmpurile sau excepțiile necesare.','Compare receipts with originals and resolve required fields or exceptions.'],
    ['Salvează modificările și confirmă doar acțiunile disponibile pentru acest decont.','Save changes and confirm only actions available for this report.']],['Propunerile OCR necesită verificare umană; nu reprezintă o aprobare.','OCR suggestions require human verification; they are not an approval.']),
});
export function pageGuide(page){return Object.hasOwn(pageGuides,page)?pageGuides[page]:null;}
