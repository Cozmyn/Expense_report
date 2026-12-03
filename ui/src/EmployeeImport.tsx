import { importErrorMessage, uiLabel } from './i18n.mjs';
import { roleLabel } from './UiLabels';
import { Input } from './components/ui/input';
import { Button } from './components/ui/button';
import { Upload } from 'lucide-react';
import React, { useState } from 'react';
import { api } from './api';
import { Field } from './Fields';
export default function EmployeeImport({ t, run, refresh }: any) {
  const [preview, P] = useState<any>(null),
    [reason, R] = useState(''),
    [password, Pass] = useState('');
  return (
    <section data-ui-workflow="employee-import" className="panel">
      <h2><Upload className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{t('Import angajați CSV / XLSX', 'Import employees CSV / XLSX')}</h2>
      <div className="import-template-actions">
        <a className="text-button" href="/api/admin/employee-import/template/employees">
          {t('Exemplu angajați CSV', 'Employee CSV example')}
        </a>
        <a className="text-button" href="/api/admin/employee-import/template/managers">
          {t('Exemplu manageri CSV', 'Manager CSV example')}
        </a>
      </div>
      <p className="small muted">{t(
        'Importă mai întâi managerii și centrele de cost, apoi angajații. Înlocuiește valorile fictive din exemple.',
        'Import managers and cost centres first, then employees. Replace illustrative example values.'
      )}</p>
      <Field name={t('Fișier angajați', 'Employee file')}>
        <input
          type="file"
          accept=".csv,.xlsx"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file)
              run(async () => {
                const form = new FormData();
                form.append('file', file);
                P(await api('/admin/employee-import/preview', 'POST', form));
              });
          }}
        />
      </Field>
      {preview && (
        <>
          <p>
            {preview.count} {t('conturi valide', 'valid accounts')} · {preview.errors.length}{' '}
            {t('erori', 'errors')}
          </p>
          {preview.errors.map((e: any) => (
            <p className="issue blocking" key={e.row}>
              {t('Rând','Row')} {e.row}: {importErrorMessage(e,t)}
            </p>
          ))}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Utilizator', 'Username')}</th>
                  <th>{t('Nume', 'Name')}</th>
                  <th>{t('E-mail','Email')}</th>
                  <th>{t('Cod Worker','Worker code')}</th>
                  <th>{t('Rol', 'Role')}</th>
                  <th>{t('Centru de cost', 'Cost centre')}</th>
                  <th>{t('Mod aprobare', 'Approval mode')}</th>
                  <th>{t('Manager fix', 'Fixed approver')}</th>
                  <th>{t('Manager organizațional', 'Organisational manager')}</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r: any) => (
                  <tr key={r.username}>
                    <td>{r.username}</td>
                    <td>{r.name}</td>
                    <td>{r.email}</td>
                    <td>{r.worker}</td>
                    <td>{roleLabel(r.role || 'Employee',t)}</td>
                    <td>{r.costCenter || '—'}</td>
                    <td>{uiLabel('approvalMode',r.approvalMode || 'CostCenter',t)}</td>
                    <td>{r.fixedApproverUsername || '—'}</td>
                    <td>{r.managerUsername || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Field
            name={t(
              'Parolă temporară pentru conturile importate',
              'Temporary password for imported accounts',
            )}
            note={t(
              'Schimbarea este obligatorie la prima autentificare. Comunică parola prin canalul intern autorizat.',
              'Change is mandatory at first sign-in. Communicate through your authorized internal channel.',
            )}
          >
            <Input
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={password}
              onChange={(e) => Pass(e.target.value)}
            />
          </Field>
          <Field name={t('Motiv import', 'Import reason')}>
            <Input minLength={3} value={reason} onChange={(e) => R(e.target.value)} />
          </Field>
          <Button
            className="primary"
            disabled={
              !preview.count ||
              preview.errors.length > 0 ||
              password.length < 12 ||
              reason.trim().length < 3
            }
            onClick={() =>
              run(async () => {
                await api('/admin/employee-import/confirm', 'POST', {
                  rows: preview.rows,
                  reason,
                  temporaryPassword: password,
                });
                P(null);
                Pass('');
                await refresh();
              })
            }
          >
            {t('Confirmă importul', 'Confirm import')}
          </Button>
        </>
      )}
    </section>
  );
}
