# Bonuri normale — confirmarea numărului de bonuri (RO/EN)

Pentru utilizatorii cu acces OCR, opțiunea implicită este **Detectare automată · fără delimitare**.
După scanare/extragere, aplicația afișează numărul propus de OCR și originalul.
Confirmă numărul exact sau introdu numărul real (minimum 1, maximum limita rămasă din 50/decont).
Dacă OCR a identificat corect bonurile și propunerile nu sunt ambigue, păstrează câmpurile propuse.
Dacă numărul diferă ori propunerile sunt nesigure, creează exact numărul confirmat de formulare inițial necompletate, fără a copia valori între bonuri. Textul OCR al întregului original rămâne disponibil: folosește **Din OCR** pentru a selecta sau corecta valorile bonului curent, ori scrie direct în formular. Dacă textul nu a fost citit, poți reîncerca OCR din lista documentelor; numărul detectat nu reprezintă o măsură a disponibilității textului.
Completează **Bonul 1 din N**, apoi **Salvează și următorul**. Originalul rămâne același; nu desena regiuni.
Ciornele și bonurile salvate rămân pe server; la revenire, continuă de la următorul bon.
Trimiterea rămâne blocată până când numărul confirmat corespunde grupurilor active și toate au bonuri verificate. Înregistrările manuale au referință la întregul original, nu delimitează artificial un bon și nu antrenează OCR.
Accesul OCR și validările financiare existente nu se schimbă. Modurile avansate Single/Multiple rămân pentru verificări tehnice explicite; modurile manuale existente nu se schimbă.

**English:** The default authorized OCR intake proposes a receipt count. Confirm it or enter the real count after inspecting the original. Reliable matching proposals are retained; mismatched or ambiguous proposals become initially blank, uniquely identified receipt slots sharing the original. The full recognized text remains available for explicit field selection or correction, even when no receipt candidate was detected. No learning anchors are recorded for whole-document slots. Save each receipt sequentially. There is no drawing step or fabricated bounding box. The server records count evidence, blocks incomplete submission, preserves saved receipts and excludes unaligned slots from OCR training. Legacy advanced modes and role restrictions remain available.

## Acces angajat standard / Standard employee access

OCR-ul automat (modul Counted) este disponibil fiecărui angajat pentru propriul decont editabil. Nu este necesar rolul OcrTrainer. Angajatul confirmă numărul de bonuri, verifică valorile precompletate și editează direct formularul. Nu primește textul OCR integral, selectarea de text, instrumente de delimitare, istoricul tehnic sau drepturi de antrenare. Dacă numărul propus diferă și nu există asociere sigură între valori și bonuri, câmpurile ambigue rămân necompletate pentru a evita transferul unei sume de la alt bon. Modurile avansate rămân rezervate trainerilor autorizați și contextului Finance.

Documentele vechi încărcate explicit în modul Manual rămân nemodificate. Pentru un document neutilizat, utilizatorul poate selecta modul manual, elimina documentul și reîncărca originalul în modul implicit Cu OCR.

English: ordinary employees can run counted OCR and confirm the count for their own editable reports. They receive editable structured proposals, not raw text selection, region tools, technical history or training authorization. Previously manual documents retain their original intake mode.

## OCR automat și progres real / Automatic OCR and actual progress

Interfața nu mai oferă alegerea Cu/Fără OCR. Toate documentele noi solicită OCR, implicit modul Counted; modurile OCR avansate rămân disponibile numai rolurilor autorizate. Originalele istorice Manual rămân utilizabile fără a expune o nouă încărcare fără OCR. Bara afișează etapele raportate de server (scanare, pregătire, citire, verificare) și, pentru documentele multipagină, numărul de pagini procesate din total. Nu estimează procente în interiorul unei singure citiri PaddleOCR. La eșec, nu afișează succes; utilizatorul poate reîncerca sau completa din original.

English: all new UI uploads request OCR; historical manual originals remain accessible. Progress is based on persisted worker states and completed pages, never a timer-based simulated percentage. Report identification details are static text; confirmed general details stay locked during creation.

## Moneda și starea documentelor / Receipt currency and live status

Selectorul de monedă este disponibil tuturor rolurilor din editorul de bonuri, independent de permisiunea de a selecta textul OCR. Lista include monede uzuale, codurile standard recunoscute de browser, monedele configurate și codul existent al bonului. Alegerea monedei nu creează un curs de schimb; validarea financiară a cursului rămâne neschimbată. Starea documentelor și verificările decontului sunt recitite automat de pe server; în timpul unei citiri OCR se folosesc intervale de 1,5 secunde, iar în rest 15 secunde. Actualizarea se suspendă în timpul editării bonului, salvării și modificărilor de antet sau plan de aprobare. Starea operațiunilor și livrărilor e-mail se actualizează automat la 5 secunde, iar verificările de sănătate ale sistemului la 30 de secunde, numai în paginile vizibile. Acțiunile explicite de reîncercare, confirmare și finalizare rămân separate de citirea stării.
