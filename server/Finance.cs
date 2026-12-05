using Microsoft.EntityFrameworkCore;

namespace Decont;

public static class Finance
{
    public static void Map(RouteGroupBuilder api)
    {
        var f = api.MapGroup("/finance").RequireAuthorization(p => p.RequireRole("Finance"));
        f.MapGet(
            "/vendors",
            async (Db db) =>
            {
                var vendors = await db.Vendors.ToListAsync();
                var lines = await db.Lines.Where(l => !l.Archived).ToListAsync();
                return vendors.Select(v => new
                {
                    v.Id,
                    v.ReportId,
                    v.Cui,
                    v.Supplier,
                    v.State,
                    v.Account,
                    documentDate = lines
                        .Where(l => l.ReportId == v.ReportId && Rules.Cui(l.Data().Cui) == v.Cui)
                        .Select(l => l.Data().Date)
                        .Order()
                        .FirstOrDefault(),
                });
            }
        );
        f.MapGet(
            "/vendor-accounts",
            async (Db db) => await db.SupplierAccounts.OrderBy(a => a.Cui).ThenBy(a => a.From).ToListAsync()
        );
        f.MapPost(
            "/vendors/{id:guid}/resolve",
            async (Guid id, VendorInput i, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        Guard.Reason(i.Reason);
                        Guard.Require(
                            !string.IsNullOrWhiteSpace(i.Account),
                            "account",
                            "Completează contul ERP.",
                            "ERP account required."
                        );
                        var v =
                            await db.Vendors.FindAsync(id)
                            ?? throw new DomainException(
                                "missing",
                                "Solicitare inexistentă.",
                                "Request not found.",
                                404
                            );
                        Guard.Require(
                            v.State == "Pending",
                            "state",
                            "Solicitarea a fost rezolvată.",
                            "Request already resolved."
                        );
                        var report = await svc.Get(v.ReportId, c.User);
                        var dates = report
                            .Lines.Where(l =>
                                !l.Archived && Rules.DomesticCompanyCui(l.Data()) && Rules.Cui(l.Data().Cui) == v.Cui
                            )
                            .Select(l => DateOnly.Parse(l.Data().Date))
                            .ToList();
                        Guard.Require(
                            dates.Count > 0,
                            "vendor",
                            "Furnizorul nu mai apare în bonurile active.",
                            "Supplier is no longer used by active receipts."
                        );
                        var first = dates.Min();
                        Guard.Require(
                            i.From <= first,
                            "vendor_date",
                            $"Data de valabilitate trebuie să fie cel târziu {first:yyyy-MM-dd}, data primului bon.",
                            $"Effective date must be no later than {first:yyyy-MM-dd}, the first receipt date."
                        );
                        var masters = await db
                            .Masters.Where(m => m.Kind == "suppliers" && m.Code == v.Cui)
                            .ToListAsync();
                        if (!masters.Any(m => Rules.Effective(m, i.From)))
                        {
                            var next = masters
                                .Where(m => m.Active && m.From > i.From)
                                .OrderBy(m => m.From)
                                .FirstOrDefault();
                            db.Masters.Add(
                                new()
                                {
                                    Kind = "suppliers",
                                    Code = v.Cui,
                                    NameRo = v.Supplier,
                                    NameEn = v.Supplier,
                                    From = i.From,
                                    To = next?.From.AddDays(-1),
                                    Json = "{}",
                                }
                            );
                        }
                        var accounts = await db.SupplierAccounts.Where(a => a.Cui == v.Cui).ToListAsync();
                        Guard.Require(
                            !accounts.Any(a => a.From <= i.From && (a.To == null || a.To >= i.From)),
                            "overlap",
                            "Există o mapare ERP valabilă. Verifică istoricul conturilor furnizorului.",
                            "An ERP account mapping already applies. Check supplier account history."
                        );
                        var nextAccount = accounts.Where(a => a.From > i.From).OrderBy(a => a.From).FirstOrDefault();
                        db.SupplierAccounts.Add(
                            new()
                            {
                                Cui = v.Cui,
                                Account = i.Account.Trim(),
                                From = i.From,
                                To = nextAccount?.From.AddDays(-1),
                                Actor = Reports.Actor(c.User),
                            }
                        );
                        v.State = "Resolved";
                        v.Account = i.Account;
                        svc.Log(
                            c.User,
                            v.ReportId,
                            id.ToString(),
                            "VendorResolved",
                            after: new { i.Account, i.From },
                            reason: i.Reason
                        );
                        await svc.Notify(report, report.EmployeeId, "VendorResolved");
                        return v;
                    }
                )
        );
        f.MapGet(
            "/lines",
            async (Db db,HttpContext c) =>
            {
                var lines = await db.Lines.Where(l => !l.Archived).ToListAsync();
                var reports = await db.Reports.ToDictionaryAsync(r => r.Id);
                var matches = await db.Matches.ToListAsync();
                var locked=(await db.Batches.AsNoTracking().Where(b=>b.State=="Exported"||b.State=="Posted").Select(b=>b.ReportId).ToListAsync()).ToHashSet();
                return lines
                    .Where(l =>
                        (
                            States.FinanceEdit(reports[l.ReportId].State)
                            || reports[l.ReportId].State == States.Manager
                            || reports[l.ReportId].State == States.Reapproval
                        )
                        && l.Data().Payment == "CompanyCard"
                    )
                    .Select(l => new
                    {
                        l.Id,
                        l.ReportId,
                        l.Position,
                        data = l.Data(),
                        reportNumber = reports[l.ReportId].Number,
                        state = reports[l.ReportId].State,
                        version = reports[l.ReportId].Version,
                        reconciled=l.Reconciled,overrideReason=l.OverrideReason,
                        canMatch=reports[l.ReportId].EmployeeId!=Reports.Actor(c.User)&&!locked.Contains(l.ReportId),
                        remaining = l.Data().Amount - matches.Where(m => m.LineId == l.Id).Sum(m => m.Amount),
                    });
            }
        );
        f.MapGet(
            "/transactions",
            async (Db db,HttpContext c) =>
            {
                var transactions=await db.Transactions.AsNoTracking().ToListAsync();
                var matches=await db.Matches.AsNoTracking().ToListAsync();
                var ids=matches.Select(m=>m.LineId).Distinct().ToList();
                var receipts=await db.Lines.AsNoTracking().Where(l=>ids.Contains(l.Id)).ToDictionaryAsync(l=>l.Id);
                var reportIds=receipts.Values.Select(l=>l.ReportId).Distinct().ToList();
                var reports=await db.Reports.AsNoTracking().Where(r=>reportIds.Contains(r.Id)).ToDictionaryAsync(r=>r.Id);
                var locked=(await db.Batches.AsNoTracking().Where(b=>reportIds.Contains(b.ReportId)&&(b.State=="Exported"||b.State=="Posted")).Select(b=>b.ReportId).ToListAsync()).ToHashSet();
                return new {transactions,matches=matches.Select(m=>{
                    var line=receipts.GetValueOrDefault(m.LineId);
                    var report=line==null?null:reports.GetValueOrDefault(line.ReportId);
                    return new {m.Id,m.TransactionId,m.LineId,m.Amount,m.Ron,m.Actor,
                        reportId=report?.Id,reportNumber=report?.Number,position=line?.Position,
                        canUndo=report!=null&&report.EmployeeId!=Reports.Actor(c.User)&&!locked.Contains(report.Id)
                            &&(States.FinanceEdit(report.State)||report.State is States.Manager or States.Reapproval)};
                })};
            }
        );
        f.MapPost("/transactions/preview",async(BankInput i,Db db)=>{
            await Card(db,i.CardId);
            var parsed=BankStatementImport.Review(i);
            var existing=await db.Transactions.AsNoTracking().Where(t=>t.CardId==i.CardId).ToListAsync();
            var plan=BankStatementImport.Compare(parsed.Rows,existing);
            return new{rows=parsed.Rows,errors=parsed.Errors,duplicates=plan.Conflicts,
                count=parsed.Rows.Count,created=plan.New.Count,unchanged=plan.Unchanged.Count};
        });
        f.MapPost("/transactions/import",async(BankInput i,Db db,Reports svc,HttpContext c)=>
            await Api.Atomic(db,c,i,async()=>{
                await Card(db,i.CardId);
                var rows=Parse(i);
                var existing=await db.Transactions.AsNoTracking().Where(t=>t.CardId==i.CardId).ToListAsync();
                var plan=BankStatementImport.Compare(rows,existing);
                Guard.Require(plan.Conflicts.Count==0,"duplicate",
                    "O referință se repetă în fișier sau are alte valori față de extrasul importat. Corectează referința; nu se suprascrie nicio tranzacție.",
                    "A reference repeats in the file or differs from an imported statement. Correct it; no transaction is overwritten.",409);
                db.Transactions.AddRange(plan.New);
                var hash=Serialization.Hash(i.Csv);
                svc.Log(c.User,null,i.CardId.ToString(),"StatementImported",after:new{count=plan.New.Count,unchanged=plan.Unchanged.Count,hash,
                    i.Mode,i.NumberFormat,i.DebitNegative,i.Columns,i.ConfirmPrincipal});
                if(i.ConfirmPrincipal)
                    await BankStatementReconciliation.ConfirmPrincipal(db,svc,c.User,plan.New.Concat(plan.Unchanged).ToList(),hash);
                await db.SaveChangesAsync();
                var matched=i.ConfirmPrincipal?await BankStatementReconciliation.AutoMatch(db,svc,c.User,i.CardId):0;
                return new{count=plan.New.Count,unchanged=plan.Unchanged.Count,matched};
            }));
        f.MapPost("/transactions/auto-match",async(AutoMatchInput i,Db db,Reports svc,HttpContext c)=>
            await Api.Atomic(db,c,i,async()=>{
                return new{matched=await BankStatementReconciliation.AutoMatch(db,svc,c.User,i.CardId)};
            }));
        f.MapGet(
            "/suggestions",
            async (Db db) =>
            {
                var employees = await db.Reports.ToDictionaryAsync(r => r.Id, r => r.EmployeeId);
                var eligible = await db
                    .Reports.Where(r =>
                        r.State == States.Finance
                        || r.State == States.FinanceCorrection
                        || r.State == States.Ready
                        || r.State == States.Manager
                        || r.State == States.Reapproval
                        || r.State == "PENDING_VENDOR" || r.State == "PENDING_CARD_MATCH"
                    )
                    .Select(r => r.Id)
                    .ToListAsync();
                return BankSuggestions.Build(
                    await db.Lines.Where(l => !l.Archived && eligible.Contains(l.ReportId)).ToListAsync(),
                    await db.Transactions.ToListAsync(),
                    await db.Matches.ToListAsync(),
                    employees
                );
            }
        );
        f.MapPost(
            "/matches",
            async (MatchInput i, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        var r = await Allocate(db,svc,c.User,i,false);
                        return Api.View(r);
                    }
                )
        );
        f.MapPost(
            "/matches/{id:guid}/undo",
            async (Guid id, VersionRequest i, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        Guard.Reason(i.Reason);
                        var m =
                            await db.Matches.FindAsync(id)
                            ?? throw new DomainException("missing", "Asociere inexistentă.", "Match not found.", 404);
                        var line = await db.Lines.FindAsync(m.LineId);
                        var r = await svc.Version(line!.ReportId, i.Version, c.User);
                        Guard.Require(
                            States.FinanceEdit(r.State) || r.State is States.Manager or States.Reapproval,
                            "state",
                            "Decontul nu poate fi modificat.",
                            "Cannot change this report."
                        );
                        Guard.Require(r.EmployeeId!=Reports.Actor(c.User)&&!await db.Batches.AnyAsync(b=>b.ReportId==r.Id&&(b.State=="Exported"||b.State=="Posted")),
                            "bank_locked","Un alt utilizator Finance trebuie să anuleze asocierea, iar exportul trebuie să fie inactiv.","Another Finance user must undo the match, and no active export may exist.",409);
                        var l = r.Lines.Single(l => l.Id == m.LineId);
                        if (r.State == States.Ready)
                            r.State = States.Finance;
                        db.Matches.Remove(m);
                        l.Reconciled = false;
                        l.SettledRon = null;
                        FinancialCalculations.Invalidate(l, true);
                        Reports.Touch(r);
                        svc.Log(c.User, r.Id, l.Id.ToString(), "CardMatchUndone", before: m, reason: i.Reason);
                        return Api.View(r);
                    }
                )
        );
        f.MapPost(
            "/reports/{id:guid}/lines/{line:guid}/disposition",
            async (Guid id, Guid line, Disposition i, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        Guard.Reason(i.Reason);
                        var r = await svc.Version(id, i.Version, c.User);
                        Guard.Require(
                            States.FinanceEdit(r.State),
                            "state",
                            "Decontul nu poate fi modificat.",
                            "Cannot change this report."
                        );
                        var l = r.Lines.Single(l => l.Id == line && !l.Archived);
                        if (i.Kind == "cardOverride")
                        {
                            Guard.Require(
                                l.Data().Payment == "CompanyCard",
                                "card",
                                "Cheltuiala nu este plătită cu cardul.",
                                "Expense is not a company card payment."
                            );
                            l.OverrideReason = i.Reason;
                        }
                        else if (i.Kind == "vatOverride")
                        {
                            throw new DomainException(
                                "vat_correction_required",
                                "Corectează baza, TVA-ul sau totalul pe baza documentului; un motiv nu poate înlocui verificarea.",
                                "Correct base, VAT or gross from source evidence; a reason cannot replace validation."
                            );
                        }
                        else if (i.Kind == "notDuplicate" || i.Kind == "duplicateAllowed")
                            l.DuplicateDisposition = i.Reason;
                        else if (i.Kind == "duplicate")
                        {
                            Guard.Require(
                                !await db.Matches.AnyAsync(m => m.LineId == l.Id),
                                "matched",
                                "Anulează alocările înainte de arhivare.",
                                "Undo allocations before archival."
                            );
                            l.Archived = true;
                        }
                        else
                            throw new DomainException("kind", "Decizie invalidă.", "Invalid disposition.");
                        Reports.Touch(r);
                        svc.Log(c.User, id, line.ToString(), i.Kind, after: i.Reason, reason: i.Reason);
                        return Api.View(r);
                    }
                )
        );
        f.MapPost(
            "/reports/{id:guid}/legal-hold",
            async (Guid id, HoldInput i, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        Guard.Reason(i.Reason);
                        var r = await svc.Version(id, i.Version, c.User);
                        var before = r.LegalHold;
                        r.LegalHold = i.Hold;
                        Reports.Touch(r);
                        svc.Log(c.User, id, "Retention", "LegalHoldChanged", before, i.Hold, i.Reason);
                        return Api.View(r);
                    }
                )
        );
        f.MapGet(
            "/batches",
            async (Db db) =>
                await db
                    .Batches.Select(b => new
                    {
                        b.Id,
                        b.ReportId,
                        b.Revision,
                        b.Cycle,
                        b.RuleVersion,
                        b.Hash,
                        b.FileHash,
                        b.State,
                        b.Reference,
                        b.At,
                        b.PostedAt,
                        b.FileName,
                        combined = b.Key.StartsWith(Documents.CombinedPrefix),
                        downloadAvailable=!b.Key.StartsWith(Documents.CombinedPrefix)||!db.Batches.Any(x=>x.Key==b.Key&&(x.State=="Voided"||x.State=="Reversed")),
                        canVoid=b.State=="Exported"&&(!b.Key.StartsWith(Documents.CombinedPrefix)||!db.Batches.Any(x=>x.Key==b.Key&&x.State=="Posted")),
                    })
                    .ToListAsync()
        );
        f.MapPost(
            "/reports/{id:guid}/export",
            async (Guid id, VersionRequest i, Db db, Reports svc, Posting posting, IStore store, HttpContext c) =>
                await Api.Atomic(db, c, i, async () => await PostingWorkflow.Export(id, i, db, svc, posting, store, c))
        );
        f.MapPost("/exports/selected",
            async (ErpExportSelection input, Db db, Reports svc, Posting posting, IStore store, HttpContext c) =>
                await Api.Atomic(db,c,input,async()=>{
                    Guard.Require(input.Items.Count is >0 and <=500 && input.Items.Select(x=>x.Id).Distinct().Count()==input.Items.Count,
                        "selection","Selectează între 1 și 500 de deconturi distincte.","Select between 1 and 500 distinct reports.");
                    Guard.Require(input.Confirmed,"confirmation","Confirmă selecția înainte de export.","Confirm your selection before exporting.");
                    // All selected reports must be eligible. The existing per-report export
                    // handles accepted posting fingerprints and serializable retry semantics.
                    foreach(var item in input.Items)
                    {
                        var r=await svc.Get(item.Id,c.User);
                        Guard.Require(r.EmployeeId!=Reports.Actor(c.User),"self_export","Un alt utilizator Finance trebuie să exporte decontul propriu.","Another Finance user must export your own report.",403);
                        Guard.Require(r.Version==item.Version && r.State==States.Ready &&
                            !await db.Batches.AnyAsync(b=>b.ReportId==item.Id&&b.State!="Voided"&&b.State!="Reversed"),
                            "export_conflict","Selecția s-a modificat sau conține un decont deja exportat. Actualizează lista.","The selection changed or includes an already exported report. Refresh the list.",409);
                    }
                    var results=new List<object>();
                    var combined=new List<Batch>();
                    foreach(var item in input.Items)
                        results.Add(await PostingWorkflow.Export(item.Id,new VersionRequest(item.Version,null,null),db,svc,posting,store,c,combined));
                    Guard.Require(combined.Count==input.Items.Count,"export_conflict",
                        "Selecția nu mai este eligibilă.","Selection is no longer eligible.",409);
                    // The single saved workbook is shared by all immutable per-report batches.
                    var rows=combined.SelectMany(b=>Serialization.Read<List<string[]>>(b.Rows)).ToList();
                    Guard.Require(rows.Count is >0 and <= Documents.MaximumCombinedRows,"export_limit",
                        "Prea multe rânduri pentru un singur export. Redu selecția.","Too many rows in one export. Reduce selection.",413);
                    var first=combined[0];
                    var name=await db.Reports.Where(r=>r.Id==first.ReportId).Select(r=>r.Number).SingleAsync();
                    var safe=new string(name.Where(ch=>char.IsAsciiLetterOrDigit(ch)||ch is '-' or '_').Take(80).ToArray());
                    var fileName=$"Import-{safe}-C{first.Cycle}-{combined.Count}deconturi-{DateTime.UtcNow:yyyyMMdd}.xlsx";
                    var bytes=Documents.Workbook(rows);
                    Guard.Require(bytes.LongLength<=Documents.MaximumCombinedBytes,"export_limit",
                        "Fișierul ERP este prea mare. Redu selecția.","ERP workbook is too large. Reduce selection.",413);
                    var key=Documents.CombinedPrefix+first.Id+".xlsx";
                    var hash=Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes));
                    await store.Put(key,bytes,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",c.RequestAborted);
                    foreach(var batch in combined)
                    {
                        batch.Key=key; batch.FileHash=hash; batch.FileName=fileName;
                        svc.Log(c.User,batch.ReportId,first.Id.ToString(),"ERPCombinedExport",after:new{fileName,count=combined.Count,hash});
                    }
                    return new {count=results.Count,results,batchId=first.Id,fileName};
                }));
        f.MapPost(
            "/batches/{id:guid}/posted",
            async (Guid id, PostingInput i, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        Guard.Require(
                            !string.IsNullOrWhiteSpace(i.Reference),
                            "reference",
                            "Referința ERP este obligatorie.",
                            "ERP posting reference required."
                        );
                        var b =
                            await db.Batches.FindAsync(id)
                            ?? throw new DomainException("missing", "Export inexistent.", "Batch not found.", 404);
                        var r = await svc.Version(b.ReportId, i.Version, c.User);
                        Guard.Require(
                            b.State == "Exported" && r.State == States.Exported,
                            "state",
                            "Exportul nu poate fi postat.",
                            "Batch cannot be posted."
                        );
                        b.State = "Posted";
                        b.Reference = i.Reference;
                        b.PostedAt = DateTime.UtcNow;
                        r.State = States.Posted;
                        // Use the posting calendar year as the default advisory financial year.
                        // Preserve any longer historical deadline; no automatic deletion is performed.
                        r.RetainUntil = AccountingRetention.PreserveMinimum(r.RetainUntil, b.PostedAt ?? DateTime.UtcNow);
                        Reports.Touch(r);
                        svc.Log(c.User, r.Id, b.Id.ToString(), "ERPPosted", after: new { i.Reference, b.Hash });
                        await svc.Notify(r, r.EmployeeId, "Posted");
                        return Api.View(r);
                    }
                )
        );
        f.MapPost(
            "/batches/{id:guid}/reopen",
            async (Guid id, ReopenInput i, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        Guard.Require(
                            c.User.IsInRole("FinanceReopen"),
                            "permission",
                            "Este necesar dreptul FinanceReopen.",
                            "FinanceReopen permission required.",
                            403
                        );
                        Guard.Reason(i.Reason);
                        Guard.Require(
                            i.ReversalReference.Trim().Length >= 3,
                            "reversal",
                            "Completează referința reversării efectuate în ERP.",
                            "Provide the reference of the reversal performed in ERP."
                        );
                        var b =
                            await db.Batches.FindAsync(id)
                            ?? throw new DomainException("missing", "Export inexistent.", "Batch not found.", 404);
                        var r = await svc.Version(b.ReportId, i.Version, c.User);
                        Guard.Require(
                            b.State == "Posted" && r.State is States.Posted or States.Closed,
                            "state",
                            "Se poate redeschide numai un export postat.",
                            "Only a posted export can be reopened."
                        );
                        await Reimbursements.RequireCanReopen(db, r.Id);
                        b.State = "Reversed";
                        svc.Snapshot(r, c.User);
                        r.State = States.Reapproval;
                        Reports.Touch(r);
                        svc.Log(
                            c.User,
                            r.Id,
                            id.ToString(),
                            "PostedBatchReopened",
                            after: new { i.ReversalReference, b.Hash },
                            reason: i.Reason
                        );
                        await FinanceApprovalPlan.Notify(db, svc, r, "ReapprovalRequired");
                        return Api.View(r);
                    }
                )
        );
        f.MapPost(
            "/batches/{id:guid}/void",
            async (Guid id, VersionRequest i, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    i,
                    async () =>
                    {
                        Guard.Require(
                            c.User.IsInRole("FinanceReopen"),
                            "permission",
                            "Este necesar dreptul FinanceReopen.",
                            "FinanceReopen permission required.",
                            403
                        );
                        Guard.Reason(i.Reason);
                        var b =
                            await db.Batches.FindAsync(id)
                            ?? throw new DomainException("missing", "Export inexistent.", "Batch not found.", 404);
                        Guard.Require(
                            b.State == "Exported",
                            "posted",
                            "Exporturile postate necesită reversare ERP externă.",
                            "Posted batches require an external ERP reversal."
                        );
                        var r = await svc.Version(b.ReportId, i.Version, c.User);
                        var members=Documents.IsCombined(b.Key)
                            ? await db.Batches.Where(x=>x.Key==b.Key).ToListAsync()
                            : new List<Batch>{b};
                        Guard.Require(members.All(x=>x.State is "Exported" or "Voided" or "Reversed"),"posted",
                            "Exportul comun conține deconturi încă postate. Înregistrează reversarea în ERP înainte de corecții.",
                            "The combined export includes reports still posted. Record the ERP reversal before corrections.",409);
                        foreach(var member in members.Where(x=>x.State=="Exported"))
                        {
                            var target=member.Id==b.Id?r:await svc.Get(member.ReportId,c.User);
                            Guard.Require(target.State==States.Exported,"export_conflict",
                                "Starea unui decont din fișier s-a modificat.","A report in the workbook changed state.",409);
                            member.State="Voided"; target.State=States.Finance; Reports.Touch(target);
                            svc.Log(c.User,target.Id,member.Id.ToString(),"BatchVoided",after:member.Hash,reason:i.Reason);
                        }
                        return Api.View(r);
                    }
                )
        );
    }

    static async Task Card(Db db, Guid id) =>
        Guard.Require(
            await db.Masters.AnyAsync(m => m.Id == id && m.Kind == "cards" && m.Active),
            "card",
            "Card invalid.",
            "Invalid card."
        );

    public static List<CardTransaction> Parse(BankInput i)=>BankStatementImport.Parse(i);

    internal static async Task<Report> Allocate(Db db,Reports svc,System.Security.Claims.ClaimsPrincipal actor,MatchInput i,bool automatic)
    {
        var r = await svc.Version(i.ReportId, i.Version, actor);
        Guard.Require(r.EmployeeId!=Reports.Actor(actor),"self_match","Un alt utilizator Finance trebuie să reconcilieze decontul propriu.","Another Finance user must reconcile your own report.",403);
        Guard.Require(!await db.Batches.AnyAsync(b=>b.ReportId==r.Id&&(b.State=="Exported"||b.State=="Posted")),"bank_locked","Decontul are un export contabil activ.","The report has an active accounting export.",409);
        Guard.Require(
            States.FinanceEdit(r.State) || r.State is States.Manager or States.Reapproval,
            "state",
            "Decontul nu poate fi reconciliat în această stare.",
            "Cannot reconcile this report state."
        );
        var l = r.Lines.SingleOrDefault(l => l.Id == i.LineId && !l.Archived) ?? throw new DomainException("line","Bon inexistent.","Receipt not found.",404);
        if (r.State == States.Ready)
            r.State = States.Finance;
        var d = l.Data();
        var t =
            await db.Transactions.FindAsync(i.TransactionId)
            ?? throw new DomainException(
                "missing",
                "Tranzacție inexistentă.",
                "Transaction not found.",
                404
            );
        Guard.Require(
            d.Payment == "CompanyCard"
                && d.CardId == t.CardId
                && d.Currency == t.Currency
                && i.Amount != 0 && Math.Abs(i.Amount)<1000000000000m && i.Amount==InvoiceArithmetic.Quantize(i.Amount,6,InvoiceRounding.HalfAwayFromZero)
                && Math.Sign(i.Amount) == Math.Sign(t.Amount)
                && Math.Sign(i.Amount) == Math.Sign(d.Amount),
            "match",
            "Asociere invalidă.",
            "Invalid card match."
        );
        var tm = await db.Matches.Where(m => m.TransactionId == t.Id).ToListAsync();
        var lm = await db.Matches.Where(m => m.LineId == l.Id).ToListAsync();
        Guard.Require(
            Math.Abs(tm.Sum(m => m.Amount) + i.Amount) <= Math.Abs(t.Amount)
                && Math.Abs(lm.Sum(m => m.Amount) + i.Amount) <= Math.Abs(d.Amount),
            "allocation",
            "Suma depășește disponibilul.",
            "Allocation exceeds the remaining amount."
        );
        var principal = await BankTreatments.Principal(db, t);
        var allocationPolicy = (
            await FinancialCalculations.Policy(db, d.Currency, DateOnly.Parse(d.Date))
        ).Policy;
        Guard.Require(!automatic || (tm.Count==0&&lm.Count==0&&i.Amount==t.Amount&&i.Amount==d.Amount&&!l.Reconciled&&string.IsNullOrWhiteSpace(l.OverrideReason)),"auto_match_changed","Potrivirea nu mai este exactă. Actualizează lista.","The match is no longer exact. Refresh the list.",409);
        var allocated = tm.Sum(m => m.Amount) + i.Amount;
        var ron =
            allocated == t.Amount
                ? principal - tm.Sum(m => m.Ron)
                : InvoiceArithmetic.Quantize(
                    principal * i.Amount / t.Amount,
                    2,
                    allocationPolicy.Rounding
                );
        var m = new Match
        {
            LineId = l.Id,
            TransactionId = t.Id,
            Amount = i.Amount,
            Ron = ron,
            Actor = Reports.Actor(actor),
        };
        db.Matches.Add(m);
        l.Reconciled = lm.Sum(x => x.Amount) + i.Amount == d.Amount;
        l.SettledRon = l.Reconciled ? lm.Sum(x => x.Ron) + ron : null;
        l.OverrideReason = null;
        FinancialCalculations.Invalidate(l, true);
        // Persist inside the outer transaction, so the complete allocation is
        // visible to the bank-value proof and to subsequent rows in this batch.
        await db.SaveChangesAsync();
        if(States.FinanceEdit(r.State))await BankStatementReconciliation.ApplyBankValue(db,svc,r,l,actor,"Valoare bancară reconciliată / Reconciled bank value",importOnly:true);
        Reports.Touch(r);
        svc.Log(actor, r.Id, l.Id.ToString(), automatic?"CardMatchedAutomatically":"CardMatched", after: m,reason:automatic?"Exact unique card, currency, amount and date / Potrivire exactă unică":null);
        return r;
    }

}

public record VendorInput(string Account, DateOnly From, string Reason);

public record BankInput(Guid CardId, string Csv, Dictionary<string, string> Columns,
    string Mode="columns", string NumberFormat="dot", bool DebitNegative=false, bool ConfirmPrincipal=false);
public record AutoMatchInput(Guid? CardId=null);

public record MatchInput(Guid ReportId, long Version, Guid LineId, Guid TransactionId, decimal Amount);

public record Disposition(long Version, string Kind, string Reason);

public record HoldInput(long Version, bool Hold, string Reason);

public record PostingInput(long Version, string Reference);

public static class Csv
{
    public static List<string[]> Read(string source, char delimiter = ',', bool preserveEmptyRows = false)
    {
        List<string[]> rows = [];
        List<string> row = [];
        var field = new System.Text.StringBuilder();
        var quoted = false;
        for (int j = 0; j < source.Length; j++)
        {
            var c = source[j];
            if (c == '"')
            {
                if (quoted && j + 1 < source.Length && source[j + 1] == '"')
                {
                    field.Append('"');
                    j++;
                }
                else
                    quoted = !quoted;
            }
            else if (c == delimiter && !quoted)
            {
                row.Add(field.ToString());
                field.Clear();
            }
            else if (c == '\n' && !quoted)
            {
                row.Add(field.ToString().TrimEnd('\r'));
                field.Clear();
                if (preserveEmptyRows || row.Any(x => x != ""))
                    rows.Add(row.ToArray());
                row.Clear();
            }
            else
                field.Append(c);
        }
        Guard.Require(!quoted, "csv", "Ghilimele CSV neînchise.", "Unclosed CSV quote.");
        if (field.Length > 0 || row.Count > 0)
        {
            row.Add(field.ToString().TrimEnd('\r'));
            rows.Add(row.ToArray());
        }
        return rows;
    }

    public static string Cell(object? x)
    {
        var s = Convert.ToString(x, System.Globalization.CultureInfo.InvariantCulture) ?? "";
        if (s.StartsWith('=') || s.StartsWith('+') || s.StartsWith('-') || s.StartsWith('@'))
            s = "'" + s;
        return "\"" + s.Replace("\"", "\"\"") + "\"";
    }
}

public record ReopenInput(long Version, string Reason, string ReversalReference);

public record ErpExportSelectionItem(Guid Id,long Version);
public record ErpExportSelection(List<ErpExportSelectionItem> Items,bool Confirmed);
