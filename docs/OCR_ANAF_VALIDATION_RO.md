# OCR adaptiv și validare ANAF

## Învățare și verificare
- Bon fiscal românesc: regulile tipizate după etichete și poziții relative se transferă între furnizori; facturile păstrează regulile pe furnizor. Configurarea explicită a șabloanelor furnizorului are prioritate.
- Folosește numai valori verificate și originale OCR; nu reutilizează sume, numere de document sau date istorice. Etichetele noi cu separator necesită două documente distincte selectate explicit și confirmate. Un rezultat ambiguu nu devine verificat automat.
- Descrierea tipărită este o sugestie; justificarea profesională este completată sau acceptată explicit de angajat.
- CUI-ul companiei este propus numai dacă valoarea din documentul nou corespunde configurației actuale. Absența se confirmă manual.
- Limita de istoric pentru recuperarea regulilor este 120 bonuri fiscale recente, plus exemplele furnizorilor. Nu este o limită de număr de furnizori sau tipuri de bon. Nu este un model neuronal reantrenat.
- Pentru pilot, păstrează un set de documente distinct de cele folosite la învățare; măsoară exactitatea pe câmp, procentul de câmpuri precompletate și numărul corecțiilor, separat pe bonuri/facturi. Nu considera exemplele sintetice o măsurătoare a acurateței pe producție.

Surse: https://docs.cloud.google.com/document-ai/docs/custom-extractor-overview și https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/concept-custom?view=doc-intel-4.0.0

## ANAF
Endpoint oficial: https://static.anaf.ro/static/10/Anaf/Informatii_R/Servicii_web/servicii_sincron.html
Configurația Docker folosește SUPPLIER_VALIDATION_PROVIDER=ANAF. Nu este necesară cheie API pentru registrul public.
CI determinist validează răspunsul înregistrat, inclusiv 404 și erori DNS/TLS. Workflow separat ANAF live registry smoke rulează solicitarea publică folosind chiar clientul aplicației. Nu transmite bonuri, CUI-uri private sau alte date din deconturi.

Verificare din mediul aplicației, dacă este disponibil SDK .NET:
```powershell
$env:ANAF_LIVE_SMOKE = '1'
dotnet test tests/Decont.Tests.csproj --configuration Release --filter FullyQualifiedName~LiveAnafPublicRegistrySmoke
Remove-Item Env:ANAF_LIVE_SMOKE
```

Dacă aplicația și PowerShell rulează în rețele diferite (de exemplu Docker), verifică accesul HTTPS din rețeaua serverului, DNS, proxy, certificate și ora sistemului. Nu dezactiva validarea certificatelor. O eroare de transport nu invalidează fiscal furnizorul.
