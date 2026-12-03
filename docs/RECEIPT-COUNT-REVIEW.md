# Bonuri normale — confirmarea numărului de bonuri (RO/EN)

Pentru utilizatorii cu acces OCR, opțiunea implicită este **Detectare automată · fără delimitare**.
După scanare/extragere, aplicația afișează numărul propus de OCR și originalul.
Confirmă numărul exact sau introdu numărul real (minimum 1, maximum limita rămasă din 50/decont).
Dacă OCR a identificat corect bonurile și propunerile nu sunt ambigue, păstrează câmpurile propuse.
Dacă numărul diferă ori propunerile sunt nesigure, creează exact numărul confirmat de formulare manuale, fără a copia valori între bonuri.
Completează **Bonul 1 din N**, apoi **Salvează și următorul**. Originalul rămâne același; nu desena regiuni.
Ciornele și bonurile salvate rămân pe server; la revenire, continuă de la următorul bon.
Trimiterea rămâne blocată până când numărul confirmat corespunde grupurilor active și toate au bonuri verificate. Înregistrările manuale au referință la întregul original, nu delimitează artificial un bon și nu antrenează OCR.
Accesul OCR și validările financiare existente nu se schimbă. Modurile avansate Single/Multiple rămân pentru verificări tehnice explicite; modurile manuale existente nu se schimbă.

**English:** The default authorized OCR intake proposes a receipt count. Confirm it or enter the real count after inspecting the original. Reliable matching proposals are retained; mismatched or ambiguous proposals become blank, uniquely identified receipt slots sharing the original. Save each receipt sequentially. There is no drawing step or fabricated bounding box. The server records count evidence, blocks incomplete submission, preserves saved receipts and excludes unaligned slots from OCR training. Legacy advanced modes and role restrictions remain available.
