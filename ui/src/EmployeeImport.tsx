import { importErrorMessage, uiLabel } from './i18n.mjs';
import { roleLabel } from './UiLabels';
import { Input } from './components/ui/input';
import { Button } from './components/ui/button';
import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from './api';
import { Field, validateFields } from './Fields';
import { passwordProblems } from './formValidation.mjs';
import { ImportProgress } from './ImportProgress';
export default function EmployeeImport({ t, run, refresh }: any) {
  const [preview,P]=useState<any>(null),[reason,R]=useState(''),[password,Pass]=useState('');
  const [kind,Kind]=useState('employees'),[fileName,FileName]=useState('');
  const [busy,Busy]=useState(false),[failed,Failed]=useState(false),[receipt,Receipt]=useState<number|null>(null);
  const [page,Page]=useState(0),[errorPage,ErrorPage]=useState(0);
  const active=useRef(false);
  const pageSize=40;
  const reset=()=>{P(null);Pass('');R('');Receipt(null);Failed(false);Page(0);ErrorPage(0);};
  const start=()=>{if(active.current)return false;active.current=true;Busy(true);return true;};
  const finish=()=>{active.current=false;Busy(false);};
  const uploadFile=(file:File)=>{
    if(!start())return;
    reset();FileName(file.name);
    run(async()=>{
      try{const body=new FormData();body.append('file',file);P(await api('/admin/employee-import/preview','POST',body));}
      catch(e){Failed(true);throw e;}finally{finish();}
    });
  };
  const confirm=(event:React.MouseEvent<HTMLButtonElement>)=>{
    if(!preview?.count||preview.errors.length)return;
    if(!validateFields(event.currentTarget.closest('section'),[{key:'password',message:passwordProblems(password,t)},{key:'reason',message:reason.trim().length<3?t('Motiv import: minimum 3 caractere.','Import reason: at least 3 characters.'):''}])||!start())return;
    run(async()=>{
      try{
        const result=await api('/admin/employee-import/confirm','POST',{rows:preview.rows,reason:reason.trim(),temporaryPassword:password});
        reset();Receipt(result.count);await refresh();
      }finally{finish();}
    });
  };
  const pager=(n:number,count:number,set:(value:number)=>void)=>count>pageSize?<div className="actions finance-pagination">
    <button className="secondary" type="button" disabled={busy||n===0} onClick={()=>set(n-1)}>{t('Anterior','Previous')}</button>
    <span>{n*pageSize+1}–{Math.min(count,(n+1)*pageSize)} / {count}</span>
    <button className="secondary" type="button" disabled={busy||(n+1)*pageSize>=count} onClick={()=>set(n+1)}>{t('Următor','Next')}</button>
  </div>:null;
  return <section data-ui-workflow="employee-import" className="employee-import-content">
    <h2><Upload className="lm-workflow-heading-icon" size={22} aria-hidden="true"/>{t('Import angajați CSV / XLSX','Import employees CSV / XLSX')}</h2>
    <ImportProgress t={t} step={receipt!==null?3:preview&&!preview.errors.length?2:fileName?1:0}/>
    <Field name={t('Model de import','Import template')}>
      <select value={kind} disabled={busy} onChange={e=>{Kind(e.target.value);reset();FileName('');}}><option value="employees">{t('Angajați','Employees')}</option><option value="managers">{t('Manageri','Managers')}</option></select>
    </Field>
    <div className="import-template-actions actions">
      <a className="secondary" href={'/api/admin/employee-import/template/'+kind+'/xlsx'}>{t('Descarcă șablon Excel','Download Excel template')}</a>
      <a className="text-button" href={'/api/admin/employee-import/template/'+kind}>{t('Exemplu CSV','CSV example')}</a>
    </div>
    <p className="small muted">{t('Importă mai întâi managerii și centrele de cost, apoi angajații. Înlocuiește datele fictive. Conturile existente nu sunt suprascrise. Coloana username reprezintă și codul Worker.','Import managers and cost centres first, then employees. Replace example data. Existing accounts are not overwritten. The username column is also the Worker code.')}</p>
    <Field name={t('Fișier angajați','Employee file')} note={t('CSV sau XLSX, maximum 5 MB și 10.000 de rânduri.','CSV or XLSX, up to 5 MB and 10,000 rows.')}>
      <input type="file" accept=".csv,.xlsx" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)uploadFile(file);}}/>
    </Field>
    {fileName&&<p className="small">{t('Fișier selectat','Selected file')}: <strong>{fileName}</strong></p>}
    {busy&&<p role="status">{preview?t('Se confirmă importul…','Confirming import…'):t('Se verifică fișierul…','Checking file…')}</p>}
    {failed&&<p role="alert" className="issue blocking">{t('Verificarea nu a reușit. Încarcă fișierul corectat. Nu au fost create conturi.','Validation failed. Upload the corrected file. No accounts were created.')}</p>}
    {preview&&<>
      <div className="form-grid" role="status">
        <p className="import-count" data-tone="success"><strong>{preview.count}</strong> {t('conturi valide','valid accounts')}</p>
        <p className="import-count" data-tone={preview.errors.length?'danger':'neutral'}><strong>{preview.errors.length}</strong> {t('erori','errors')}</p>
      </div>
      {!!preview.errors.length&&<><p role="alert" className="issue blocking">{t('Corectează toate erorile înainte de confirmare.','Correct all errors before confirming.')}</p>
        {preview.errors.slice(errorPage*pageSize,(errorPage+1)*pageSize).map((e:any)=><p key={e.row} className="issue blocking">{t('Rând','Row')} {e.row}: {importErrorMessage(e,t)}</p>)}{pager(errorPage,preview.errors.length,ErrorPage)}</>}
      <div className="table-wrap"><table><thead><tr>{[t('Cod Worker / utilizator','Worker code / username'),t('Nume','Name'),t('E-mail','Email'),t('Rol','Role'),t('Centru de cost','Cost centre'),t('Mod aprobare','Approval mode'),t('Manager fix','Fixed approver'),t('Manager organizațional','Organisational manager'),t('Activ','Active')].map(v=><th key={v}>{v}</th>)}</tr></thead>
        <tbody>{preview.rows.slice(page*pageSize,(page+1)*pageSize).map((r:any)=><tr key={r.username}><td>{r.username}</td><td>{r.name}</td><td>{r.email}</td><td>{roleLabel(r.role||'Employee',t)}</td><td>{r.costCenter||'—'}</td><td>{uiLabel('approvalMode',r.approvalMode||'CostCenter',t)}</td><td>{r.fixedApproverUsername||'—'}</td><td>{r.managerUsername||'—'}</td><td>{r.active?t('Da','Yes'):t('Nu','No')}</td></tr>)}</tbody>
      </table></div>{pager(page,preview.rows.length,Page)}
      {preview.count>0&&!preview.errors.length&&<>
        <Field validationKey="password" name={t('Parolă temporară pentru conturile importate','Temporary password for imported accounts')} note={t('Schimbarea este obligatorie la prima autentificare. Comunică parola prin canalul intern autorizat.','Change is mandatory at first sign-in. Communicate through your authorized internal channel.')}>
          <Input type="password" autoComplete="new-password" minLength={8} value={password} disabled={busy} onChange={e=>Pass(e.target.value)}/>
        </Field>
        <Field validationKey="reason" name={t('Motiv import','Import reason')}><Input minLength={3} value={reason} disabled={busy} onChange={e=>R(e.target.value)}/></Field>
        <Button type="button" className="primary" disabled={busy} onClick={confirm}>{t('Confirmă importul','Confirm import')}</Button>
      </>}
    </>}
    {receipt!==null&&<div role="status" className="success">{t('Import finalizat','Import completed')}: <strong>{receipt}</strong> {t('conturi create','accounts created')}</div>}
  </section>;
}
