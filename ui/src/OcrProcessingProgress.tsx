import { CheckCircle2, Clock, ScanLine, AlertCircle } from 'lucide-react';
import { ocrProcessingProgress, type OcrProgressState } from './ocrProcessingProgress.mjs';

export default function OcrProcessingProgress({scan, ocr, t}: {
  scan: string; ocr?: OcrProgressState | null; t: (ro:string,en:string)=>string;
}) {
  const p = ocrProcessingProgress(scan, ocr);
  if (!p) return null;
  if (p.stage === 'Rejected') return <p className="issue warning" role="status">{t('Document respins', 'Document rejected')}</p>;
  // The intake panel below offers the existing retry/manual-completion actions.
  if (p.stage === 'Failed') return <p className="issue warning" role="status">{t('Scanare completă · citirea OCR a eșuat', 'Security scan complete · OCR reading failed')}</p>;
  const labels: Record<string,[string,string]> = {
    Scanning:['Scanare de securitate în curs…','Security scan in progress…'],
    Queued:['Scanare completă. În așteptarea motorului OCR…','Security scan complete. Waiting for OCR…'],
    Normalizing:['Se pregătește documentul pentru citire…','Preparing the document for reading…'],
    Rendering:['Se pregătesc paginile…','Preparing pages…'],
    Extracting:['Se citesc bonurile cu OCR…','Reading receipts with OCR…'],
    Validating:['Se identifică bonurile și se verifică propunerile…','Identifying receipts and checking proposals…'],
    ReviewRequired:['Citire OCR finalizată. Verifică numărul de bonuri.','OCR reading complete. Check the receipt count.'],
    ManualEntryRequired:['Citire OCR finalizată. Verifică rezultatul.','OCR reading complete. Check the result.'],
    PartiallyProcessed:['Citire OCR finalizată parțial. Verifică originalul.','OCR reading partially completed. Check the original.'],
  };
  const phases = [t('Scanare','Scan'),t('Pregătire','Prepare'),t('Citire OCR','OCR reading'),t('Verificare','Review')];
  const label = t(...labels[p.stage]);
  const done = p.completed === phases.length;
  const phaseText = p.completed + '/' + phases.length + ' ' + t('etape finalizate','stages completed');
  const Icon = p.stage === 'PartiallyProcessed' ? AlertCircle : done ? CheckCircle2 : p.stage === 'Queued' ? Clock : ScanLine;
  return <section className="ocr-processing-progress" data-stage-tone={p.stage==='PartiallyProcessed'?'warning':done?'review':'processing'} aria-label={t('Progres procesare document','Document processing progress')}>
    <div className="ocr-progress-heading">
      <Icon size={20} aria-hidden="true"/>
      <p role="status">{label}</p>
      <span className="small muted" data-ocr-stage={p.stage}>{phaseText}</span>
    </div>
    <progress className="ocr-stage-bar" max={phases.length} value={p.completed}
      aria-label={t('Etape OCR finalizate','Completed OCR stages')} aria-valuetext={phaseText}/>
    <ol className="ocr-progress-phases">
      {phases.map((phase,i)=><li key={i} aria-current={i===p.completed?'step':undefined} data-phase-state={i<p.completed?'complete':i===p.completed?'current':'pending'}>
        {i<p.completed && <CheckCircle2 size={15} aria-hidden="true"/>}
        <span>{phase}</span>
      </li>)}
    </ol>
    {!done && p.totalPages>0 && <div className="ocr-page-progress">
      <span>{p.completedPages}/{p.totalPages} {t('pagini procesate','pages processed')}</span>
      {p.totalPages>1 && <progress max={p.totalPages} value={p.completedPages} aria-label={t('Pagini OCR procesate','OCR pages processed')}/>}
      {p.failedPages>0 && <span className="muted">{p.failedPages} {t('pagini necesită verificare manuală','pages need manual review')}</span>}
    </div>}
  </section>;
}
