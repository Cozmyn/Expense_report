using System.Globalization;
using System.Text.RegularExpressions;

namespace Decont;

public record StatementRowError(int Row,string Code,string Ro,string En);
public record StatementReview(List<CardTransaction> Rows,List<StatementRowError> Errors);
public record StatementImportPlan(List<CardTransaction> New,List<CardTransaction> Unchanged,List<string> Conflicts);

/// <summary>Conservative, explicit statement parsing. Preserve the bank reference,
/// original currency and signed amount, and actual booked RON independently.</summary>
public static class BankStatementImport
{
    private static readonly HashSet<string> Currencies = new(
        ("RON EUR USD GBP CHF JPY CAD AUD NZD SEK NOK DKK PLN CZK HUF BGN RSD TRY MDL UAH " +
         "AED SAR QAR KWD BHD OMR ILS EGP MAD TND ZAR KES NGN GHS INR PKR BDT LKR NPR CNY HKD SGD " +
         "TWD KRW THB IDR MYR PHP VND RUB GEL AMD AZN KZT UZS BRL MXN ARS CLP COP PEN UYU CRC DOP " +
         "ISK ALL BAM MKD RWF UGX TZS BWP MUR MVR BOB PYG GTQ HNL NIO PAB BZD XAF XOF XPF").Split(' '),
        StringComparer.OrdinalIgnoreCase);
    private static readonly string CurrencyPattern=string.Join("|",Currencies.Order());
    private static readonly string Numeric=@"[+-]?\d(?:[\d.,\u00a0\u202f ]*\d)?";
    private static readonly Regex CurrencyAmount=new(
        $@"(?<![\p{{L}}\d])(?:(?<currency>{CurrencyPattern})\s*(?<amount>{Numeric})|(?<amount>{Numeric})\s*(?<currency>{CurrencyPattern}))(?![\p{{L}}\d])",
        RegexOptions.IgnoreCase|RegexOptions.CultureInvariant,TimeSpan.FromSeconds(1));
    private static readonly Regex ForeignCode=new($@"(?<![\p{{L}}\d])(?:{string.Join("|",Currencies.Where(c=>c!="RON").Order())})(?![\p{{L}}\d])",
        RegexOptions.IgnoreCase|RegexOptions.CultureInvariant,TimeSpan.FromSeconds(1));

    public static bool TryNumber(string raw,string format,out decimal number)
    {
        number=0;
        var s=raw.Trim().Replace('\u00a0',' ').Replace('\u202f',' ');
        var comma=format=="comma";
        var separator=comma?",":@"\.";
        var group=comma?@"\.":",";
        // Never allow loose grouping (e.g. 12,34 interpreted as 1234).
        var regex=$@"^[+-]?(?:\d+|\d{{1,3}}(?:{group}\d{{3}})+|\d{{1,3}}(?: \d{{3}})+)(?:{separator}\d{{1,6}})?$";
        if(!Regex.IsMatch(s,regex,RegexOptions.CultureInvariant,TimeSpan.FromSeconds(1)))return false;
        s=s.Replace(" ","").Replace(comma?".":",","");
        if(comma)s=s.Replace(',','.');
        return decimal.TryParse(s,NumberStyles.AllowLeadingSign|NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out number)
            &&Math.Abs(number)<1000000000000m;
    }

    private static (decimal Amount,string Currency)? Original(string description,string format)
    {
        // Euro has a unique currency code; dollar/yen symbols are ambiguous.
        // Never silently fall back to a RON-only receipt when a foreign symbol is present.
        description=description.Replace("€"," EUR ").Replace("£"," GBP ");
        List<(decimal Amount,string Currency)> found=[];
        foreach(System.Text.RegularExpressions.Match m in CurrencyAmount.Matches(description))
        {
            var currency=m.Groups["currency"].Value.ToUpperInvariant();
            if(currency=="RON")continue; // Ignore an explicitly labelled RON equivalent.
            var raw=m.Groups["amount"].Value;
            bool preferred=TryNumber(raw,format,out var amount);
            bool alternate=TryNumber(raw,format=="dot"?"comma":"dot",out var other);
            Guard.Require(preferred||alternate,"bank_description_amount","Suma din descriere nu poate fi citită. Folosește coloanele de sumă și monedă.","The description amount cannot be read. Use explicit amount and currency columns.");
            Guard.Require(!(preferred&&alternate&&amount!=other),"bank_description_amount","Suma din descriere este ambiguă. Folosește coloanele de sumă și monedă.","The description amount is ambiguous. Use explicit amount and currency columns.");
            var value=preferred?amount:other;
            Guard.Require(value!=0,"bank_description_amount","Suma în valută nu poate fi zero.","The foreign amount cannot be zero.");
            found.Add((value,currency));
        }
        var unique=found.Distinct().ToList();
        Guard.Require(unique.Count<=1,"bank_description_ambiguous","Descrierea conține mai multe sume în valută. Specifică suma originală în coloane separate.","The description contains multiple foreign amounts. Specify the original amount in separate columns.");
        Guard.Require(unique.Count>0||(!ForeignCode.IsMatch(description)&&!description.Contains('"bank_description_amount","Descrierea indică o valută, dar suma nu poate fi identificată sigur.","The description identifies a foreign currency but its amount cannot be identified safely.");
        return unique.Count==1?unique[0]:null;
    }

    public static StatementReview Review(BankInput i)
    {
        Guard.Require(i.Csv.Length<=5*1024*1024,"size","Fișier prea mare.","File too large.");
        Guard.Require((i.Mode is "columns" or "description")&&(i.NumberFormat is "dot" or "comma"),"bank_format","Alege modul de import și formatul numeric.","Choose the import mode and number format.");
        // Upload converts source CSV/XLSX to quoted comma CSV. Pasted
        // semicolon CSV is also accepted when the header has no commas.
        var first=i.Csv.Split('\n')[0];
        var parsed=Csv.Read(i.Csv.TrimStart('\uFEFF'),first.Contains(';')&&!first.Contains(',')?';':',',true);
        Guard.Require(parsed.Count is >1 and <=10001&&parsed.All(r=>r.Length<=40),"rows","Maximum 10.000 de rânduri și 40 de coloane.","Maximum 10,000 rows and 40 columns.");
        var headers=parsed[0].Select(h=>h.Trim()).ToArray();
        Guard.Require(headers.Where(h=>h!="").Distinct(StringComparer.OrdinalIgnoreCase).Count()==headers.Count(h=>h!=""),"headers","Anteturi duplicate.","Duplicate column headers.");
        var required=i.Mode=="description"?new[]{"reference","date","merchant","settledRon"}:new[]{"reference","date","merchant","amount","currency","settledRon"};
        var indexes=new Dictionary<string,int>();
        foreach(var name in required)
        {
            var mapped=i.Columns.GetValueOrDefault(name)??name;
            var index=Array.FindIndex(headers,h=>h.Equals(mapped,StringComparison.OrdinalIgnoreCase));
            Guard.Require(index>=0&&mapped.Trim()!="","column","Coloană lipsă: "+name,"Missing column: "+name);
            indexes[name]=index;
        }
        Guard.Require(indexes.Values.Distinct().Count()==indexes.Count,"column","Alege o coloană distinctă pentru fiecare câmp.","Choose a distinct column for each field.");
        List<CardTransaction> rows=[];List<StatementRowError> errors=[];
        for(int n=1;n<parsed.Count;n++)
        {
            var row=parsed[n];
            if(row.All(string.IsNullOrWhiteSpace))continue;
            try
            {
                string Get(string key)=>indexes[key]<row.Length?row[indexes[key]].Trim():"";
                var reference=Get("reference");var description=Get("merchant");
                Guard.Require(reference.Length is >0 and <=200&&description.Length<=4000,"row","Referința este obligatorie; verifică lungimea descrierii.","Reference is required; check description length.");
                Guard.Require(!row.Where((v,j)=>j>=headers.Length||headers[j]=="").Any(v=>!string.IsNullOrWhiteSpace(v)),"headers","Există valori fără antet.","Values have no column header.");
                Guard.Require(DateOnly.TryParseExact(Get("date"),new[]{"yyyy-MM-dd","dd.MM.yyyy","dd/MM/yyyy","d.M.yyyy","d/M/yyyy"},CultureInfo.InvariantCulture,DateTimeStyles.None,out var date),"date","Folosește data AAAA-LL-ZZ sau ZZ.LL.AAAA.","Use YYYY-MM-DD or DD.MM.YYYY dates.");
                Guard.Require(TryNumber(Get("settledRon"),i.NumberFormat,out var booked)&&booked!=0&&booked==Rules.Money(booked),"amount","Suma efectivă RON trebuie să fie nenulă, cu maximum două zecimale și format numeric corect.","Actual RON must be nonzero, at most two decimals, in the selected number format.");
                var ron=i.DebitNegative?-booked:booked;
                decimal amount;string currency;
                if(i.Mode=="description")
                {
                    var original=Original(description,i.NumberFormat);
                    amount=original.HasValue?Math.Abs(original.Value.Amount)*Math.Sign(ron):ron;
                    currency=original?.Currency??"RON";
                }
                else
                {
                    Guard.Require(TryNumber(Get("amount"),i.NumberFormat,out var raw)&&raw!=0&&Math.Sign(raw)==Math.Sign(booked),"amount","Suma originală și RON trebuie să fie nenule și să aibă același semn.","Original and RON amounts must be nonzero and have the same sign.");
                    amount=i.DebitNegative?-raw:raw;
                    currency=Get("currency").ToUpperInvariant();
                    Guard.Require(currency.Length==3&&currency.All(char.IsAsciiLetter),"currency","Monedă invalidă. Folosește codul ISO.","Invalid currency. Use the ISO code.");
                }
                Guard.Require(!i.ConfirmPrincipal||currency!="RON"||amount==ron,"bank_principal","Suma originală RON diferă de suma debitată. Separă eventualele costuri înainte de reconciliere automată.","Original RON differs from booked RON. Separate any charges before automatic reconciliation.");
                rows.Add(new CardTransaction{CardId=i.CardId,Reference=reference,Date=date.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture),Merchant=description,Amount=amount,Currency=currency,SettledRon=ron});
            }
            catch(DomainException e){errors.Add(new(n+1,e.Code,e.Message,e.En));}
            catch(RegexMatchTimeoutException){errors.Add(new(n+1,"bank_description","Descriere prea complexă. Folosește coloane separate.","Description is too complex. Use separate columns."));}
        }
        Guard.Require(rows.Count+errors.Count>0,"rows","Extrasul nu conține tranzacții.","The statement has no transactions.");
        return new(rows,errors);
    }

    public static List<CardTransaction> Parse(BankInput i)
    {
        var result=Review(i);
        if(result.Errors.FirstOrDefault() is {} e)throw new DomainException(e.Code,$"Rândul {e.Row}: {e.Ro}",$"Row {e.Row}: {e.En}");
        return result.Rows;
    }

    public static StatementImportPlan Compare(List<CardTransaction> rows,List<CardTransaction> existing)
    {
        var known=existing.ToDictionary(t=>t.Reference,StringComparer.Ordinal);
        List<CardTransaction> added=[];List<CardTransaction> unchanged=[];HashSet<string> conflicts=new(StringComparer.Ordinal);
        foreach(var group in rows.GroupBy(t=>t.Reference,StringComparer.Ordinal))
        {
            var row=group.First();
            if(group.Count()!=1){conflicts.Add(row.Reference);continue;}
            if(!known.TryGetValue(row.Reference,out var old)){added.Add(row);continue;}
            if(BankTreatments.Fingerprint(old)==BankTreatments.Fingerprint(row))unchanged.Add(old);
            else conflicts.Add(row.Reference);
        }
        return new(added,unchanged,conflicts.Order().ToList());
    }
}
)&&!description.Contains('¥')&&!description.Contains('₹')),"bank_description_amount","Descrierea indică o valută, dar suma nu poate fi identificată sigur.","The description identifies a foreign currency but its amount cannot be identified safely.");
        return unique.Count==1?unique[0]:null;
    }

    public static StatementReview Review(BankInput i)
    {
        Guard.Require(i.Csv.Length<=5*1024*1024,"size","Fișier prea mare.","File too large.");
        Guard.Require((i.Mode is "columns" or "description")&&(i.NumberFormat is "dot" or "comma"),"bank_format","Alege modul de import și formatul numeric.","Choose the import mode and number format.");
        // Upload converts source CSV/XLSX to quoted comma CSV. Pasted
        // semicolon CSV is also accepted when the header has no commas.
        var first=i.Csv.Split('\n')[0];
        var parsed=Csv.Read(i.Csv.TrimStart('\uFEFF'),first.Contains(';')&&!first.Contains(',')?';':',',true);
        Guard.Require(parsed.Count is >1 and <=10001&&parsed.All(r=>r.Length<=40),"rows","Maximum 10.000 de rânduri și 40 de coloane.","Maximum 10,000 rows and 40 columns.");
        var headers=parsed[0].Select(h=>h.Trim()).ToArray();
        Guard.Require(headers.Where(h=>h!="").Distinct(StringComparer.OrdinalIgnoreCase).Count()==headers.Count(h=>h!=""),"headers","Anteturi duplicate.","Duplicate column headers.");
        var required=i.Mode=="description"?new[]{"reference","date","merchant","settledRon"}:new[]{"reference","date","merchant","amount","currency","settledRon"};
        var indexes=new Dictionary<string,int>();
        foreach(var name in required)
        {
            var mapped=i.Columns.GetValueOrDefault(name)??name;
            var index=Array.FindIndex(headers,h=>h.Equals(mapped,StringComparison.OrdinalIgnoreCase));
            Guard.Require(index>=0&&mapped.Trim()!="","column","Coloană lipsă: "+name,"Missing column: "+name);
            indexes[name]=index;
        }
        Guard.Require(indexes.Values.Distinct().Count()==indexes.Count,"column","Alege o coloană distinctă pentru fiecare câmp.","Choose a distinct column for each field.");
        List<CardTransaction> rows=[];List<StatementRowError> errors=[];
        for(int n=1;n<parsed.Count;n++)
        {
            var row=parsed[n];
            if(row.All(string.IsNullOrWhiteSpace))continue;
            try
            {
                string Get(string key)=>indexes[key]<row.Length?row[indexes[key]].Trim():"";
                var reference=Get("reference");var description=Get("merchant");
                Guard.Require(reference.Length is >0 and <=200&&description.Length<=4000,"row","Referința este obligatorie; verifică lungimea descrierii.","Reference is required; check description length.");
                Guard.Require(!row.Where((v,j)=>j>=headers.Length||headers[j]=="").Any(v=>!string.IsNullOrWhiteSpace(v)),"headers","Există valori fără antet.","Values have no column header.");
                Guard.Require(DateOnly.TryParseExact(Get("date"),new[]{"yyyy-MM-dd","dd.MM.yyyy","dd/MM/yyyy","d.M.yyyy","d/M/yyyy"},CultureInfo.InvariantCulture,DateTimeStyles.None,out var date),"date","Folosește data AAAA-LL-ZZ sau ZZ.LL.AAAA.","Use YYYY-MM-DD or DD.MM.YYYY dates.");
                Guard.Require(TryNumber(Get("settledRon"),i.NumberFormat,out var booked)&&booked!=0&&booked==Rules.Money(booked),"amount","Suma efectivă RON trebuie să fie nenulă, cu maximum două zecimale și format numeric corect.","Actual RON must be nonzero, at most two decimals, in the selected number format.");
                var ron=i.DebitNegative?-booked:booked;
                decimal amount;string currency;
                if(i.Mode=="description")
                {
                    var original=Original(description,i.NumberFormat);
                    amount=original.HasValue?Math.Abs(original.Value.Amount)*Math.Sign(ron):ron;
                    currency=original?.Currency??"RON";
                }
                else
                {
                    Guard.Require(TryNumber(Get("amount"),i.NumberFormat,out var raw)&&raw!=0&&Math.Sign(raw)==Math.Sign(booked),"amount","Suma originală și RON trebuie să fie nenule și să aibă același semn.","Original and RON amounts must be nonzero and have the same sign.");
                    amount=i.DebitNegative?-raw:raw;
                    currency=Get("currency").ToUpperInvariant();
                    Guard.Require(currency.Length==3&&currency.All(char.IsAsciiLetter),"currency","Monedă invalidă. Folosește codul ISO.","Invalid currency. Use the ISO code.");
                }
                Guard.Require(!i.ConfirmPrincipal||currency!="RON"||amount==ron,"bank_principal","Suma originală RON diferă de suma debitată. Separă eventualele costuri înainte de reconciliere automată.","Original RON differs from booked RON. Separate any charges before automatic reconciliation.");
                rows.Add(new CardTransaction{CardId=i.CardId,Reference=reference,Date=date.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture),Merchant=description,Amount=amount,Currency=currency,SettledRon=ron});
            }
            catch(DomainException e){errors.Add(new(n+1,e.Code,e.Message,e.En));}
            catch(RegexMatchTimeoutException){errors.Add(new(n+1,"bank_description","Descriere prea complexă. Folosește coloane separate.","Description is too complex. Use separate columns."));}
        }
        Guard.Require(rows.Count+errors.Count>0,"rows","Extrasul nu conține tranzacții.","The statement has no transactions.");
        return new(rows,errors);
    }

    public static List<CardTransaction> Parse(BankInput i)
    {
        var result=Review(i);
        if(result.Errors.FirstOrDefault() is {} e)throw new DomainException(e.Code,$"Rândul {e.Row}: {e.Ro}",$"Row {e.Row}: {e.En}");
        return result.Rows;
    }

    public static StatementImportPlan Compare(List<CardTransaction> rows,List<CardTransaction> existing)
    {
        var known=existing.ToDictionary(t=>t.Reference,StringComparer.Ordinal);
        List<CardTransaction> added=[];List<CardTransaction> unchanged=[];HashSet<string> conflicts=new(StringComparer.Ordinal);
        foreach(var group in rows.GroupBy(t=>t.Reference,StringComparer.Ordinal))
        {
            var row=group.First();
            if(group.Count()!=1){conflicts.Add(row.Reference);continue;}
            if(!known.TryGetValue(row.Reference,out var old)){added.Add(row);continue;}
            if(BankTreatments.Fingerprint(old)==BankTreatments.Fingerprint(row))unchanged.Add(old);
            else conflicts.Add(row.Reference);
        }
        return new(added,unchanged,conflicts.Order().ToList());
    }
}
