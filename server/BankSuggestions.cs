namespace Decont;

public record BankCandidate(Guid Id,Guid ReportId,string EmployeeId,decimal Amount,decimal OriginalAmount,int Score,int DateDistance,bool MerchantMatch);
public record StatementSuggestion(CardTransaction Transaction,decimal Remaining,string Fingerprint,bool Ambiguous,List<BankCandidate> Candidates);

public static class BankSuggestions
{
    public static List<StatementSuggestion> Build(List<Line> lines,List<CardTransaction> transactions,List<Match> matches,Dictionary<Guid,string> employees)
    {
        var byLine=matches.GroupBy(m=>m.LineId).ToDictionary(g=>g.Key,g=>g.Sum(m=>m.Amount));
        var byTransaction=matches.GroupBy(m=>m.TransactionId).ToDictionary(g=>g.Key,g=>g.Sum(m=>m.Amount));
        var index=lines.Where(l=>!l.Archived&&employees.ContainsKey(l.ReportId))
            .Select(l=>new{Line=l,Data=l.Data()})
            .Where(x=>x.Data.Payment=="CompanyCard"&&x.Data.CardId.HasValue&&DateOnly.TryParseExact(x.Data.Date,"yyyy-MM-dd",out _))
            .ToLookup(x=>(x.Data.CardId!.Value,x.Data.Currency));
        return transactions.Select(t=>{
            var remaining=t.Amount-byTransaction.GetValueOrDefault(t.Id);
            List<BankCandidate> candidates=[];
            if(remaining!=0&&DateOnly.TryParseExact(t.Date,"yyyy-MM-dd",out var date))
            {
                foreach(var x in index[(t.CardId,t.Currency)])
                {
                    var amount=x.Data.Amount-byLine.GetValueOrDefault(x.Line.Id);
                    var days=Math.Abs(DateOnly.ParseExact(x.Data.Date,"yyyy-MM-dd").DayNumber-date.DayNumber);
                    if(amount==0||Math.Sign(amount)!=Math.Sign(remaining)||days>7)continue;
                    var merchant=!string.IsNullOrWhiteSpace(x.Data.Supplier)&&t.Merchant.Contains(x.Data.Supplier,StringComparison.OrdinalIgnoreCase);
                    candidates.Add(new(x.Line.Id,x.Line.ReportId,employees[x.Line.ReportId],amount,x.Data.Amount,
                        (amount==remaining?60:0)+(days==0?20:0)+(merchant?20:0),days,merchant));
                }
            }
            var ordered=candidates.OrderByDescending(c=>c.Score).ThenBy(c=>c.DateDistance).ThenBy(c=>c.Id).Take(5).ToList();
            return new StatementSuggestion(t,remaining,BankTreatments.Fingerprint(t),candidates.Count(c=>c.Amount==remaining)>1||
                ordered.Count>1&&ordered[0].Score==ordered[1].Score,ordered);
        }).ToList();
    }
}
