using System.Globalization;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace Decont;

public record StatementPrincipalProof(string Fingerprint,string Hash);
public record ExactBankPair(Guid TransactionId,Guid LineId,Guid ReportId);

public static class BankStatementReconciliation
{
    private const string ProofAction="StatementPrincipalConfirmed";
    private static string Entity(Guid id)=>"BankTransaction:"+id.ToString("N");

    public static async Task<List<Audit>> Proofs(Db db,IEnumerable<CardTransaction> transactions)
    {
        var ids=transactions.Select(t=>Entity(t.Id)).Distinct().ToList();
        return await db.Audits.AsNoTracking().Where(a=>a.Action==ProofAction&&ids.Contains(a.Entity)).ToListAsync();
    }

    private static bool Proven(CardTransaction t,ILookup<string,Audit> proofs)=>
        proofs[Entity(t.Id)].Any(a=>a.After!=null&&Serialization.Read<StatementPrincipalProof>(a.After).Fingerprint==BankStatementImport.Fingerprint(t));

    public static async Task ConfirmPrincipal(Db db,Reports svc,ClaimsPrincipal actor,List<CardTransaction> transactions,string hash)
    {
        Guard.Require(actor.IsInRole("Finance"),"forbidden","Este necesar rolul Finance.","Finance role required.",403);
        var proofs=(await Proofs(db,transactions)).ToLookup(a=>a.Entity);
        foreach(var t in transactions)
        {
            if(Proven(t,proofs))continue;
            svc.Log(actor,null,Entity(t.Id),ProofAction,after:new StatementPrincipalProof(BankStatementImport.Fingerprint(t),hash),
                reason:"Principal RON verificat la import / Booked purchase principal verified at import");
        }
    }

    /// <summary>No score-based automatic assignment. The pair must be unique in
    /// both directions, on the same card/currency/signed amount and within seven
    /// calendar days. Include competing drafts and locked receipts in the graph.</summary>
    public static List<ExactBankPair> ExactPairs(IEnumerable<Line> lines,IEnumerable<CardTransaction> transactions,IEnumerable<Match> matches)
    {
        var allocations=matches.ToList();
        var usedLines=allocations.Select(m=>m.LineId).ToHashSet();
        var usedTransactions=allocations.Select(m=>m.TransactionId).ToHashSet();
        var index=lines.Where(l=>!l.Archived&&!usedLines.Contains(l.Id)&&!l.Reconciled)
            .Select(l=>new{Line=l,Data=l.Data()})
            .Where(x=>x.Data.Payment=="CompanyCard"&&x.Data.CardId.HasValue&&x.Data.Amount!=0)
            .Where(x=>DateOnly.TryParseExact(x.Data.Date,"yyyy-MM-dd",out _))
            .ToLookup(x=>(x.Data.CardId!.Value,x.Data.Currency,x.Data.Amount));
        List<ExactBankPair> edges=[];
        foreach(var t in transactions.Where(t=>!usedTransactions.Contains(t.Id)&&t.Amount!=0))
        {
            if(!DateOnly.TryParseExact(t.Date,"yyyy-MM-dd",out var date))continue;
            foreach(var l in index[(t.CardId,t.Currency,t.Amount)])
                if(Math.Abs(DateOnly.ParseExact(l.Data.Date,"yyyy-MM-dd").DayNumber-date.DayNumber)<=7)
                    edges.Add(new(t.Id,l.Line.Id,l.Line.ReportId));
        }
        var transactionDegree=edges.ToLookup(x=>x.TransactionId);
        var lineDegree=edges.ToLookup(x=>x.LineId);
        return edges.Where(x=>transactionDegree[x.TransactionId].Count()==1&&lineDegree[x.LineId].Count()==1).ToList();
    }

    public static async Task<int> AutoMatch(Db db,Reports svc,ClaimsPrincipal actor,Guid? cardId=null,Guid? reportId=null)
    {
        Guard.Require(actor.IsInRole("Finance"),"forbidden","Este necesar rolul Finance.","Finance role required.",403);
        var transactions=await db.Transactions.AsNoTracking().Where(t=>!cardId.HasValue||t.CardId==cardId.Value).ToListAsync();
        if(transactions.Count==0)return 0;
        var matches=await db.Matches.AsNoTracking().ToListAsync();
        var used=matches.Select(m=>m.TransactionId).ToHashSet();
        var pending=transactions.Where(t=>!used.Contains(t.Id)).ToList();
        if(pending.Count==0)return 0;
        var proofs=(await Proofs(db,pending)).ToLookup(a=>a.Entity);
        var pendingIds=pending.Select(t=>t.Id).ToList();
        var treatments=await db.BankTreatments.AsNoTracking().Where(t=>pendingIds.Contains(t.TransactionId)&&!db.BankTreatmentRevocations.Any(v=>v.TreatmentId==t.Id)).ToListAsync();
        // Classified exceptions are intentionally left for manual allocation.
        var classified=treatments.Select(t=>t.TransactionId).ToHashSet();
        var allowed=pending.Where(t=>Proven(t,proofs)&&!classified.Contains(t.Id)&&(t.Currency!="RON"||t.Amount==t.SettledRon)).Select(t=>t.Id).ToHashSet();
        if(allowed.Count==0)return 0;
        var cards=pending.Select(t=>t.CardId).ToHashSet();
        var lines=(await db.Lines.AsNoTracking().Where(l=>!l.Archived).ToListAsync())
            .Where(l=>l.Data().CardId is Guid id&&cards.Contains(id)).ToList();
        var reportIds=lines.Select(l=>l.ReportId).Distinct().ToList();
        var reports=await db.Reports.Where(r=>reportIds.Contains(r.Id)).ToDictionaryAsync(r=>r.Id);
        var locked=(await db.Batches.AsNoTracking().Where(b=>reportIds.Contains(b.ReportId)&&(b.State=="Exported"||b.State=="Posted")).Select(b=>b.ReportId).ToListAsync()).ToHashSet();
        var byLine=lines.ToDictionary(l=>l.Id);
        var byTransaction=pending.ToDictionary(t=>t.Id);
        var pairs=ExactPairs(lines,pending,matches);
        // An explicitly undone pairing must not reappear on the next import or
        // Finance completion. Manual allocation remains available after review.
        var candidateLineIds=pairs.Select(p=>p.LineId.ToString()).Distinct().ToList();
        var undoneAudits=await db.Audits.AsNoTracking().Where(a=>a.Action=="CardMatchUndone"&&candidateLineIds.Contains(a.Entity)&&a.Before!=null).Select(a=>a.Before!).ToListAsync();
        var undone=undoneAudits.Select(a=>Serialization.Read<Match>(a)).Select(m=>(m.TransactionId,m.LineId)).ToHashSet();
        var actorId=Reports.Actor(actor);
        var count=0;
        foreach(var pair in pairs.OrderBy(x=>x.ReportId).ThenBy(x=>x.LineId))
        {
            if(!allowed.Contains(pair.TransactionId)||undone.Contains((pair.TransactionId,pair.LineId))||reportId.HasValue&&reportId!=pair.ReportId)continue;
            var r=reports[pair.ReportId];var l=byLine[pair.LineId];var t=byTransaction[pair.TransactionId];
            if(r.EmployeeId==actorId||locked.Contains(r.Id)||!string.IsNullOrWhiteSpace(l.OverrideReason)||
                !(States.FinanceEdit(r.State)||r.State is States.Manager or States.Reapproval))continue;
            await Finance.Allocate(db,svc,actor,new(r.Id,r.Version,l.Id,t.Id,t.Amount),true);
            count++;
        }
        return count;
    }

    /// <summary>Only a fully allocated card receipt with verified immutable
    /// statement data (or an existing explicit bank treatment) can set the final
    /// financial amount. Separate bank costs still use their classified principal.</summary>
    public static async Task<decimal?> VerifiedBankValue(Db db,Line line)
    {
        var d=line.Data();
        if(d.Payment!="CompanyCard"||!line.Reconciled||!line.SettledRon.HasValue)return null;
        var allocations=await db.Matches.AsNoTracking().Where(m=>m.LineId==line.Id).ToListAsync();
        if(allocations.Count==0||allocations.Sum(m=>m.Amount)!=d.Amount||allocations.Sum(m=>m.Ron)!=line.SettledRon)return null;
        var ids=allocations.Select(m=>m.TransactionId).Distinct().ToList();
        var transactions=await db.Transactions.AsNoTracking().Where(t=>ids.Contains(t.Id)).ToListAsync();
        if(transactions.Count!=ids.Count||transactions.Any(t=>t.CardId!=d.CardId||t.Currency!=d.Currency))return null;
        var proofs=(await Proofs(db,transactions)).ToLookup(a=>a.Entity);
        var treatments=await db.BankTreatments.AsNoTracking().Where(t=>ids.Contains(t.TransactionId)&&!db.BankTreatmentRevocations.Any(v=>v.TreatmentId==t.Id)).ToListAsync();
        foreach(var t in transactions)
        {
            var treatment=treatments.SingleOrDefault(x=>x.TransactionId==t.Id);
            if(treatment!=null)
            {
                if(treatment.Fingerprint!=BankTreatments.Fingerprint(t))return null;
            }
            else if(!Proven(t,proofs))return null;
        }
        var final=allocations.Sum(m=>m.Ron);
        return final!=0&&Math.Sign(final)==Math.Sign(d.Amount)&&final==Rules.Money(final)?final:null;
    }

    public static async Task ApplyBankValue(Db db,Reports svc,Report r,Line l,ClaimsPrincipal actor,string reason,bool importOnly=false)
    {
        if(!States.FinanceEdit(r.State)||r.EmployeeId==Reports.Actor(actor)||l.Data().Currency=="RON")return;
        var value=await VerifiedBankValue(db,l);
        if(!value.HasValue)return;
        if(importOnly)
        {
            var ids=await db.Matches.AsNoTracking().Where(m=>m.LineId==l.Id).Select(m=>m.TransactionId).Distinct().ToListAsync();
            var transactions=await db.Transactions.AsNoTracking().Where(t=>ids.Contains(t.Id)).ToListAsync();
            var proof=(await Proofs(db,transactions)).ToLookup(a=>a.Entity);
            if(transactions.Any(t=>!Proven(t,proof)))return;
        }
        var existing=l.FxDecisionId.HasValue?await db.FxDecisions.FindAsync(l.FxDecisionId):null;
        if(existing?.Source=="BANK_STATEMENT"&&existing.InputHash==FinancialCalculations.SourceHash(l)&&existing.FinalRon==value&&l.FinanceRon==value)return;
        var transaction=await db.Matches.AsNoTracking().Where(m=>m.LineId==l.Id).OrderBy(m=>m.Id).Select(m=>m.TransactionId).FirstAsync();
        var proposal=new ExpenseFxProposal{LineId=l.Id,InputHash=FinancialCalculations.SourceHash(l),Source="BANK_STATEMENT",RonAmount=value.Value.ToString(CultureInfo.InvariantCulture),
            TransactionId=transaction,Actor=Reports.Actor(actor),Reason=reason};
        var decision=new ExpenseFxDecision{LineId=l.Id,ProposalId=proposal.Id,InputHash=proposal.InputHash,FinalRon=value.Value,Source=proposal.Source,Actor=proposal.Actor,Reason=reason};
        db.FxProposals.Add(proposal);db.FxDecisions.Add(decision);
        FinancialCalculations.Invalidate(l);
        l.FinanceRon=value;l.FxDecisionId=decision.Id;
        svc.Log(actor,r.Id,l.Id.ToString(),"BankFxConfirmed",after:new{proposal.Id,decisionId=decision.Id,finalRon=value,transaction},reason:reason);
    }
}
