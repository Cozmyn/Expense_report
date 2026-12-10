type Translator = (ro: string, en: string) => string;

export function ReportHelp({ t }: { t: Translator }) {
  return (
    <details className="quick-help lm-guide">
      <summary>{t('Ghid scurt: cum trimit un decont?', 'Quick guide: submitting a report')}</summary>
      <ol>
        <li>{t('Creează un decont, completează datele obligatorii și alege metoda de plată.', 'Create an expense report, complete the required details and select the payment method.')}</li>
        <li>
          {t(
            'Adaugă documentele justificative ca fotografii sau PDF-uri, inclusiv fișiere cu mai multe bonuri. Completează manual datele necesare sau folosește OCR dacă ai acces la această funcție.',
            'Attach supporting documents as photos or PDFs, including files containing multiple receipts. Enter the required details manually or use OCR if you have access to this feature.',
          )}
        </li>
        <li>
          {t(
            'Compară datele fiecărui bon cu documentul original, rezolvă erorile semnalate și trimite decontul la aprobare.',
            'Compare each receipt entry with the original document, resolve any flagged errors and submit the report for approval.',
          )}
        </li>
      </ol>
      <p className="small muted">
        {t(
          'Fiecare bon trebuie să aibă document scanat. Dacă apare CUI-ul companiei, introdu totalul și TVA-ul pe cote; bazele se calculează automat.',
          'Each receipt needs scanned evidence. If the company VAT ID appears, enter gross and VAT by rate; bases are calculated automatically.',
        )}
      </p>
    </details>
  );
}

export function OcrHelp({ t }: { t: Translator }) {
  return (
    <details className="quick-help lm-guide">
      <summary>{t('Cum citește aplicația un bon?', 'How does receipt scanning work?')}</summary>
      <ol>
        <li>
          {t(
            'Fotografiază bonul întreg, clar și fără reflexii sau încarcă un PDF.',
            'Photograph the whole receipt clearly, without glare, or upload a PDF.',
          )}
        </li>
        <li>
          {t(
            'Aplicația citește textul și caută data, furnizorul, CUI-ul, totalul, moneda și TVA-ul afișat.',
            'The app reads the text and looks for the date, supplier, VAT ID, total, currency and printed VAT.',
          )}
        </li>
        <li>
          {t(
            'După citire se deschide editorul bonului. Completează fiecare câmp direct sau prin Din OCR. Pentru PDF-uri cu probleme de grupare, deschide verificarea avansată.',
            'After reading, the receipt editor opens. Enter each field directly or choose From OCR. For PDFs with grouping issues, open advanced review.',
          )}
        </li>
      </ol>
      <p className="small muted">
        {t(
          'OCR poate greși sau poate rata câmpuri. Verifică fiecare valoare propusă în documentul original și completează manual informațiile lipsă. Aplicația nu trimite automat decontul la aprobare.',
          'OCR may misread or miss fields. Verify every suggested value against the original document and enter missing information manually. The application never submits your report for approval automatically.',
        )}
      </p>
    </details>
  );
}
