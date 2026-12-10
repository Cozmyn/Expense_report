import { useState } from 'react';
import { CheckCheck } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Field } from '../../Fields';
import { Textarea } from '../ui/textarea';
import { money } from '../../ReportDisplay';

type Assignment = { managerId: string; managerName: string; positions: number[]; total: string | number };
type Report = { id: string; number: string; version: number; revision: number; purpose: string; employeeName?: string };
type Props = {
  report: Report; assignments: Assignment[]; assignmentCount: number;
  reason: string; setReason: (value: string)=>void; blocked: boolean; busy: boolean;
  t: (ro:string,en:string)=>string; decide: (kind:string, managerId:string)=>Promise<any>;
};
export function ManagerDecisionPanel({report,assignments,assignmentCount,reason,setReason,blocked,busy,t,decide}:Props){
  const [request, Request] = useState<{kind:'approve'|'reject';assignment:Assignment;version:number}|null>(null);
  const [submitting, Submitting] = useState(false);
  const [error, ErrorMessage] = useState('');
  const valid = request && request.version === report.version && assignments.some(a=>a.managerId===request.assignment.managerId)
    && (request.kind === 'approve' ? !blocked : reason.trim().length >= 3);
  const start = (kind:'approve'|'reject',assignment:Assignment) => {ErrorMessage('');Request({kind,assignment,version:report.version});};
  return <section id="manager-decision" tabIndex={-1} data-ui-section="decision" className="panel decision-panel manager-review-target" aria-label={t('Decizia managerului','Manager decision')}>
    <h2>{t('Decizia managerului','Manager decision')}</h2>
    <p className="muted">{t('Decizia este înregistrată pentru revizia curentă și aprobatorul desemnat. Angajatul primește o notificare.','Your decision is recorded for the current revision and assigned approver. The employee receives a notification.')}</p>
    {blocked && <p className="issue blocking" role="status">{t('Există verificări obligatorii nefinalizate. Aprobarea este blocată; poți respinge cu motiv.','Blocking checks remain. Approval is unavailable; you can reject with a reason.')}</p>}
    <Field name={t('Motiv / observații','Reason / comments')}>
      <Textarea value={reason} onChange={e=>setReason(e.target.value)} placeholder={t('Motiv obligatoriu pentru respingere.','Reason required for rejection.')}/>
    </Field>
    <div className="manager-decision-assignments">
      {assignments.map(a=><div key={a.managerId} className="manager-decision-assignment">
        <div><strong>{a.managerName}</strong><p className="small muted">{t('Bonuri','Receipts')} {a.positions.join(', ') || '—'} · {money(a.total)} RON</p></div>
        <div className="actions">
          <button type="button" className="primary" disabled={busy || blocked} onClick={()=>start('approve',a)}><CheckCheck size={18}/>{assignmentCount===1?t('Aprobă revizia','Approve revision'):t('Aprobă bonurile alocate','Approve assigned receipts')}</button>
          <button type="button" className="secondary danger" disabled={busy || reason.trim().length<3} onClick={()=>start('reject',a)}>{t('Respinge','Reject')}</button>
        </div>
      </div>)}
    </div>
    <Dialog open={!!request} onOpenChange={open=>{if(!open&&!submitting)Request(null);}}>
      {request && <DialogContent closeLabel={t('Închide','Close')} showCloseButton={!submitting}
        onEscapeKeyDown={e=>{if(submitting)e.preventDefault();}}
        onPointerDownOutside={e=>{if(submitting)e.preventDefault();}}>
        <DialogHeader>
          <DialogTitle>{request.kind==='approve'?t('Confirmă aprobarea','Confirm approval'):t('Confirmă respingerea','Confirm rejection')}</DialogTitle>
          <DialogDescription>{report.number} · {report.purpose} · {t('Revizia','Revision')} {report.revision}</DialogDescription>
        </DialogHeader>
        <div className="manager-confirm-summary">
          {report.employeeName && <p><strong>{t('Angajat','Employee')}:</strong> {report.employeeName}</p>}
          <p><strong>{t('Aprobator','Approver')}:</strong> {request.assignment.managerName}</p>
          <p><strong>{t('Bonuri','Receipts')}:</strong> {request.assignment.positions.join(', ') || '—'}</p>
          <p><strong>{t('Valoare alocată','Assigned amount')}:</strong> {money(request.assignment.total)} RON</p>
          {request.kind==='reject' && <p><strong>{t('Motiv','Reason')}:</strong> {reason}</p>}
          {request.kind==='approve' && <p className="muted">{t('Decontul trece la Finance numai după toate aprobările necesare.','The report moves to Finance only after every required approval.')}</p>}
          {request.kind==='reject' && <p className="muted">{t('Respingerea returnează decontul pentru corectare.','Rejection sends the report back for correction.')}</p>}
        </div>
        {!valid && <p className="error" role="alert">{t('Revizia sau dreptul de aprobare s-a schimbat. Închide și actualizează decontul.','The revision or approval authority changed. Close and refresh the report.')}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <DialogFooter>
          <button type="button" className="secondary" disabled={submitting} onClick={()=>Request(null)}>{t('Anulează','Cancel')}</button>
          <button type="button" className={request.kind==='approve'?'primary':'secondary danger'} disabled={!valid||busy||submitting}
            onClick={async()=>{if(!valid||submitting)return;Submitting(true);ErrorMessage('');
              try{const result=await decide(request.kind,request.assignment.managerId);if(result)Request(null);else ErrorMessage(t('Decizia nu a fost confirmată. Închide și verifică starea decontului înainte de reîncercare.','Decision was not confirmed. Close and verify the report status before retrying.'));}
              catch(e){ErrorMessage((e as Error).message);}finally{Submitting(false);}
            }}>{submitting?t('Se salvează…','Saving…'):t('Confirmă decizia','Confirm decision')}</button>
        </DialogFooter>
      </DialogContent>}
    </Dialog>
  </section>;
}
