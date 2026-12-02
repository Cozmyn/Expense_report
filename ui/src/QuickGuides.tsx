type Translator = (ro: string, en: string) => string;

export function ReportHelp({ t }: { t: Translator }) {
  return (
    <details className="quick-help lm-guide">
      <summary>{t('Ghid scurt: cum trimit un decont?', 'Quick guide: submitting a report')}</summary>
      <ol>
        <li>{t('Creează decontul și alege metoda de plată.', 'Create a report and choose how you paid.')}</li>
        <li>
          {t(
            'Adaugă bonurile: prin fotografii, PDF-uri (inclusiv fișiere comune) sau manual.',
            'Add receipts using photos, PDFs (including combined files) or manual entry.',
          )}
        </li>
        <li>
          {t(
            'Verifică datele, corectează problemele și trimite la aprobare.',
            'Review the details, fix any issues and submit for approval.',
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
          'OCR poate greși sau poate rata câmpuri. Nu completează sigur informațiile lipsă și nu trimite singur decontul.',
          'OCR may misread or miss fields. It cannot reliably fill in missing details and never submits your report.',
        )}
      </p>
    </details>
  );
}
