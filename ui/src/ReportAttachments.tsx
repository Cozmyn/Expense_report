import { Input } from './components/ui/input';
import React, { useState } from 'react';
import { Upload, X } from 'lucide-react';
import { api } from './api';
import { Field } from './Fields';
export default function ReportAttachments({
  report: r,
  editable,
  busy,
  reason,
  t,
  run,
  refresh,
}: any) {
  const [archiveTarget, AT] = useState<any | null>(null),
    [archiveReason, AR] = useState('');
  const [files, F] = useState<File[]>([]),
    [confirmed, C] = useState(false),
    [preview, P] = useState<any | null>(null),
    [pickerVersion, PV] = useState(0);
  const docs = r.attachments || [];
  return (
    <section data-ui-workflow="attachments" className="panel combined-documents">
      <h2><Upload className="lm-workflow-heading-icon" size={22} aria-hidden="true" />{t('Fișier comun pentru bonuri', 'Combined receipt file')}</h2>
      <p>
        {t(
          'Dacă ai toate bonurile într-un singur fișier, încarcă-l aici după ce ai introdus fiecare bon separat. Valorile și TVA-ul se completează pentru fiecare bon; fișierul comun nu înlocuiește aceste date.',
          'If all receipts are in one file, upload it here after entering each receipt separately. Amounts and VAT must still be entered for every receipt; the combined file does not replace that data.',
        )}
      </p>
      {docs.map((e: any) => {
        const covered = JSON.parse(e.coveredLines);
        const current = r.lines.filter((l: any) => covered.includes(l.id)).length;
        return (
          <div className="combined-file" key={e.id}>
            <div className="simple-row">
              <span>
                <strong>
                  {e.scan === 'Clean' ? (
                    <button className="text-button" onClick={() => P(e)}>
                      {e.name}
                    </button>
                  ) : (
                    e.name
                  )}
                </strong>
                <small>
                  {t('Acoperă', 'Covers')} {current}/{r.lines.length} {t('bonuri', 'receipts')} ·{' '}
                  {e.scan === 'Clean'
                    ? t('Verificat', 'Scanned')
                    : e.scan === 'Rejected'
                      ? t('Respins la scanare', 'Scan rejected')
                      : t('Scanare în curs', 'Scan pending')}
                </small>
              </span>
              {editable && (
                <button
                  className="icon"
                  aria-label={t('Arhivează fișierul comun', 'Archive combined file')}
                  onClick={() => {
                    AT(e);
                    AR(reason || '');
                  }}
                >
                  <X size={16} />
                </button>
              )}
            </div>
            {editable && current < r.lines.length && (
              <button
                className="secondary"
                onClick={() =>
                  run(async () => {
                    await api(`/reports/${r.id}/attachments/${e.id}/coverage`, 'POST', {
                      version: r.version,
                      reason,
                    });
                    await refresh();
                  })
                }
              >
                {t(
                  'Confirm că acest fișier include toate bonurile actuale',
                  'I confirm this file includes all current receipts',
                )}
              </button>
            )}
          </div>
        );
      })}
      {archiveTarget && (
        <section
          className="panel"
          role="region"
          aria-label={t('Arhivează documentul', 'Archive document')}
        >
          <h3>
            {t('Arhivează documentul', 'Archive document')}: {archiveTarget.name}
          </h3>
          <p>
            {t(
              'Originalul și istoricul se păstrează. Bonurile vor necesita un alt document justificativ.',
              'The original and history are retained. Receipts will need replacement evidence.',
            )}
          </p>
          <Field name={t('Motivul arhivării', 'Archive reason')}>
            <Input value={archiveReason} onChange={(e) => AR(e.target.value)} />
          </Field>
          <div className="actions">
            <button
              className="secondary danger"
              disabled={busy || archiveReason.trim().length < 3}
              onClick={() =>
                run(async () => {
                  await api(
                    '/reports/' + r.id + '/attachments/' + archiveTarget.id + '/archive',
                    'POST',
                    { version: r.version, reason: archiveReason },
                  );
                  AT(null);
                  await refresh();
                })
              }
            >
              {t('Confirmă arhivarea', 'Confirm archive')}
            </button>
            <button className="secondary" onClick={() => AT(null)}>
              {t('Anulează', 'Cancel')}
            </button>
          </div>
        </section>
      )}
      {preview && (
        <div className="inline-document">
          <div className="section-heading">
            <strong>{preview.name}</strong>
            <button className="icon" onClick={() => P(null)}>
              <X size={16} />
            </button>
          </div>
          {preview.mime === 'application/pdf' ? (
            <iframe title={preview.name} src={'/api/report-attachments/' + preview.id} />
          ) : preview.mime === 'image/heic' ? (
            <img alt={preview.name} src={`/api/reports/${r.id}/documents/${preview.id}/preview`} />
          ) : (
            <img alt={preview.name} src={'/api/report-attachments/' + preview.id} />
          )}
        </div>
      )}
      {editable && (
        <>
          <Field
            name={t(
              'Selectează fișierul comun (PDF, JPG, PNG, HEIC)',
              'Browse combined file (PDF, JPG, PNG, HEIC)',
            )}
          >
            <input
              key={pickerVersion}
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,.heic,.heif"
              onChange={(e) => {
                F(Array.from(e.target.files || []));
                C(false);
              }}
            />
          </Field>
          {files.map((f, i) => (
            <p className="small" key={i}>
              {f.name} · {(f.size / 1024).toFixed(0)} KB
            </p>
          ))}
          <label className="confirmation">
            <input type="checkbox" checked={confirmed} onChange={(e) => C(e.target.checked)} />
            {t(
              'Confirm că fiecare fișier selectat include toate bonurile introduse mai sus.',
              'I confirm every selected file contains all receipts entered above.',
            )}
          </label>
          <button
            className="primary"
            disabled={busy || !files.length || !confirmed || !r.lines.length}
            onClick={() =>
              run(async () => {
                let version = r.version;
                try {
                  for (const file of files) {
                    const form = new FormData();
                    form.append('file', file);
                    form.append('version', String(version));
                    form.append('reason', reason || '');
                    form.append('coversAll', 'true');
                    const saved = await api(`/reports/${r.id}/attachments`, 'POST', form);
                    version = saved.version;
                    F((old) => old.filter((x) => x !== file));
                  }
                  C(false);
                  PV((old) => old + 1);
                } finally {
                  await refresh();
                }
              })
            }
          >
            <Upload size={16} />
            {t('Încarcă fișierul comun', 'Upload combined file')}
          </button>
          <p className="receipt-hint">
            {t(
              'Decontul nu poate fi trimis fără documente verificate pentru fiecare bon sau un fișier comun confirmat. Dacă adaugi bonuri după încărcare, reconfirmă că fișierul le include sau adaugă documentele lipsă.',
              'Submission requires scanned files for every receipt or a confirmed combined file. If you add receipts after uploading, reconfirm that they are included or attach missing files.',
            )}
          </p>
        </>
      )}
    </section>
  );
}
