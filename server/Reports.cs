using System.Security.Claims;
using Microsoft.EntityFrameworkCore;

namespace Decont;

public class Reports(Db db, Posting? posting = null)
{
    public Task<Dictionary<string, string>> Names() => db.Users.ToDictionaryAsync(u => u.Id, u => u.Name);

    public static string Actor(ClaimsPrincipal u) =>
        u.FindFirstValue(ClaimTypes.NameIdentifier)
        ?? throw new DomainException("unauthorized", "Autentificare necesară.", "Authentication required.", 401);

    public void Log(
        ClaimsPrincipal u,
        Guid? report,
        string entity,
        string action,
        object? before = null,
        object? after = null,
        string? reason = null
    ) =>
        db.Audits.Add(
            new()
            {
                Actor = Actor(u),
                ReportId = report,
                Entity = entity,
                Action = action,
                Before = before == null ? null : Serialization.Write(before),
                After = after == null ? null : Serialization.Write(after),
                Reason = reason,
            }
        );

    public IQueryable<Report> Scope(ClaimsPrincipal u)
    {
        var id = Actor(u);
        if (u.IsInRole("Finance") || u.IsInRole("Admin") || u.IsInRole("Auditor"))
            return db.Reports;
        var employee = u.IsInRole("Employee");
        var manager = u.IsInRole("Manager");
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        return db.Reports.Where(r =>
            (employee && r.EmployeeId == id)
            || (
                manager
                && r.State != States.Draft
                && (
                    r.Lines.Any(l => !l.Archived && (
                        (l.ApprovalManagerId ?? r.ManagerId) == id
                        || db.Delegations.Any(d => d.ManagerId == (l.ApprovalManagerId ?? r.ManagerId)
                            && d.DelegateId == id && d.From <= today && d.To >= today)))
                    || (!r.Lines.Any(l => !l.Archived) && (
                        r.ManagerId == id || db.Delegations.Any(d =>
                            d.ManagerId == r.ManagerId && d.DelegateId == id && d.From <= today && d.To >= today)))
                )
            )
        );
    }

    public async Task<Report> Get(Guid id, ClaimsPrincipal u) =>
        await Scope(u)
            .Include(r => r.Attachments)
            .Include(r => r.Lines)
                .ThenInclude(l => l.Evidence)
            .SingleOrDefaultAsync(r => r.Id == id)
        ?? throw new DomainException("not_found", "Decontul nu există.", "Report not found.", 404);

    public async Task<Report> Version(Guid id, long version, ClaimsPrincipal u)
    {
        var r = await Get(id, u);
        Guard.Require(
            r.Version == version,
            "conflict",
            "Datele au fost modificate. Reîncarcă.",
            "Data changed. Reload.",
            409
        );
        return r;
    }

    public static void Touch(Report r)
    {
        r.Version++;
        r.Updated = DateTime.UtcNow;
    }

    public static bool CanFinanceEdit(Report r, ClaimsPrincipal u) =>
        u.IsInRole("Finance") && States.FinanceEdit(r.State)
        && (r.EmployeeId != Actor(u) || r.State == States.FinanceCorrection);

    public void Edit(Report r, ClaimsPrincipal u, string? reason)
    {
        if (u.IsInRole("Employee") && r.EmployeeId == Actor(u) && States.EmployeeEdit(r.State))
            return;
        Guard.Require(
            CanFinanceEdit(r, u),
            "forbidden",
            "Nu poți modifica acest decont.",
            "You cannot edit this report.",
            403
        );
        Guard.Reason(reason);
        if (r.State == States.Ready)
        {
            r.State = States.Finance;
            Log(u, r.Id, "Report", "FinanceReviewInvalidated", States.Ready, States.Finance, reason);
        }
    }

    public static string NextReportNumber(string? last)
    {
        long sequence = 0;
        if (last != null && (!last.StartsWith("Lant", StringComparison.Ordinal)
            || !long.TryParse(last.AsSpan(4), System.Globalization.NumberStyles.None,
                System.Globalization.CultureInfo.InvariantCulture, out sequence) || sequence < 1))
            throw new InvalidOperationException("Invalid stored report sequence.");
        return "Lant" + checked(sequence + 1).ToString("D5", System.Globalization.CultureInfo.InvariantCulture);
    }

    public async Task<Report> Create(ClaimsPrincipal u, string purpose)
    {
        Guard.Require(
            u.IsInRole("Employee"),
            "forbidden",
            "Rolul Employee este necesar.",
            "Employee role required.",
            403
        );
        var user = await db.Users.SingleAsync(x => x.Id == Actor(u));
        var day = DateOnly.FromDateTime(DateTime.UtcNow);
        var assignment = await db.Assignments.SingleOrDefaultAsync(a =>
            a.UserId == user.Id && a.Active && a.From <= day && (a.To == null || a.To >= day)
        );
        // Report creation is inside Api.Atomic's serializable transaction.
        // The unique Number index prevents a concurrent allocation from committing
        // twice; the losing transaction is rolled back and may retry its same key.
        var last = await db.Reports.AsNoTracking()
            .Where(x => x.Number.StartsWith("Lant"))
            .OrderByDescending(x => x.Number.Length)
            .ThenByDescending(x => x.Number)
            .Select(x => x.Number)
            .FirstOrDefaultAsync();
        var r = new Report
        {
            Number = NextReportNumber(last),
            EmployeeId = user.Id,
            EmployeeName = user.Name,
            EmployeeWorker = user.Worker,
            DepartmentCode = assignment?.OrganizationCode ?? "",
            Purpose = purpose.Trim(),
        };
        r.CostCenter = await EmployeeCostCenter(r);
        var initialRoute = await CostCenterRouting.Preview(db, r);
        r.ManagerId = initialRoute.Ready ? initialRoute.ManagerId! : "";
        db.Reports.Add(r);
        Log(u, r.Id, "Report", "Created", after: new { r.Number, r.Purpose });
        return r;
    }

    /// <summary>Current active employee allocation, independent of report/line overrides.</summary>
    public async Task<string> EmployeeCostCenter(Report report)
    {
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var employee = await db.Users.FindAsync(report.EmployeeId);
        if (!string.IsNullOrWhiteSpace(employee?.CostCenter))
        {
            var entries = await db.Masters.Where(m => m.Kind == "costCenters"
                && m.Code == employee.CostCenter).ToListAsync();
            return entries.Any(m => Rules.Effective(m, today)) ? employee.CostCenter : "";
        }
        // Read-only compatibility for existing employees until their account is assigned.
        return DocumentAssistance.Defaults(await db.Masters.ToListAsync(), report, today).CostCenter ?? "";
    }

    public async Task<bool> RefreshApprovalManager(Report r, ClaimsPrincipal u, string? reason = null)
    {
        var route = await CostCenterRouting.Preview(db, r);
        // Historical Finance records may predate the owner migration.
        // Do not silently erase an existing approver before Admin configures
        // the mandatory owner. Submission/approval remain blocked by validation.
        if (!route.Ready) return false;
        var target = route.ManagerId!;
        if (r.ManagerId == target) return false;
        var previous = r.ManagerId;
        r.ManagerId = target;
        Log(u, r.Id, "Report", "ApprovalManagerRecalculated",
            new { managerId = previous },
            new { managerId = r.ManagerId, route.DominantCostCenter, route.TotalRon },
            reason);
        return true;
    }

    public async Task ConfigureHeader(Report r, string payment, Guid? card, bool financeCorrection = false)
    {
        Guard.Require(
            payment is "Personal" or "CompanyCard",
            "payment",
            "Metodă de plată invalidă.",
            "Invalid payment method."
        );
        if (payment == "Personal")
            Guard.Require(
                card == null,
                "card",
                "Plata personală nu are card de companie.",
                "Personal payment has no company card."
            );
        else
        {
            var day = DateOnly.FromDateTime(DateTime.UtcNow);
            var master = await db.Masters.SingleOrDefaultAsync(m => m.Kind == "cards" && m.Id == card);
            Guard.Require(
                master != null && Rules.Effective(master, day),
                "card",
                "Selectează un card de companie activ.",
                "Select an active company card."
            );
        }
        if (financeCorrection && r.State == States.FinanceCorrection)
        {
            var changed = r.Lines.Where(l => !l.Archived
                && (l.Data().Payment != payment || l.Data().CardId != card)).ToList();
            var changedIds = changed.Select(l => l.Id).ToList();
            Guard.Require(!await db.Matches.AnyAsync(m => changedIds.Contains(m.LineId)),
                "matched", "Anulează alocările bancare înainte de schimbarea plății/cardului.",
                "Undo bank allocations before changing payment/card.");
            foreach (var line in changed)
            {
                line.Json = Serialization.Write(line.Data() with { Payment = payment, CardId = card });
                line.Reconciled = false;
                line.SettledRon = null;
                line.OverrideReason = null;
                FinancialCalculations.Invalidate(line, true);
            }
        }
        Guard.Require(
            r.Lines.Where(l => !l.Archived).All(l => l.Data().Payment == payment && l.Data().CardId == card),
            "header_in_use",
            "Există bonuri cu alte date de plată. Folosește un decont separat.",
            "Receipts use different payment details. Use a separate report."
        );
        r.Payment = payment;
        r.CardId = card;
    }

    public static void RequireHeader(Report r)
    {
        Guard.Require(r.Payment is "Personal" or "CompanyCard", "payment_required",
            "Selectează metoda de plată a decontului.", "Select the report payment method.");
        Guard.Require(r.Payment == "Personal" ? r.CardId == null : r.CardId != null, "card",
            "Verifică datele cardului de companie.", "Check the company card details.");
        Guard.Require(!string.IsNullOrWhiteSpace(r.CostCenter), "cost_center_required",
            "Centrul de cost al decontului este obligatoriu.", "Report cost centre is required.");
        Guard.Require(!string.IsNullOrWhiteSpace(r.Purpose), "purpose",
            "Scopul decontului este obligatoriu.", "Report business purpose is required.");
    }

    public async Task ConfigureCostCenter(Report r, string code)
    {
        var value = (code ?? "").Trim();
        Guard.Require(value != "", "cost_center_required",
            "Centrul de cost al decontului este obligatoriu.", "Report cost centre is required.");
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var masters = await db.Masters.Where(m => m.Kind == "costCenters" && m.Code == value).ToListAsync();
        Guard.Require(
            masters.Any(m => Rules.Effective(m, today)),
            "cost_center",
            "Selectează un centru de cost activ.",
            "Select an active cost centre."
        );
        // The header is a suggested/default allocation, NOT a bulk edit.
        // Each expense keeps its own independently editable cost centre.
        r.CostCenter = value;
    }

    public async Task Apply(Line l, ExpenseData input, bool financeSupplierCorrection = false)
    {
        var header = await db.Reports.FindAsync(l.ReportId);
        if (header?.Payment != null)
            Guard.Require(
                input.Payment == header.Payment && input.CardId == header.CardId,
                "report_payment",
                "Folosește metoda de plată și cardul din antetul decontului.",
                "Use the payment method and card selected in the report header."
            );
        var siblings = await db.Lines.Where(x => x.ReportId == l.ReportId && x.Id != l.Id && !x.Archived).ToListAsync();
        Guard.Require(
            siblings.All(x => x.Data().Payment == input.Payment),
            "mixed_payment",
            "Folosește deconturi separate pentru plata personală și cardul companiei.",
            "Use separate reports for personal payments and company-card expenses."
        );
        Guard.Require(
            input.Supplier.Length <= 256 && input.Invoice.Length <= 128 && input.Description.Length <= 1000,
            "length",
            "Textul depășește limita permisă.",
            "Text exceeds the permitted length."
        );
        Guard.Require(input.Amount != 0, "amount", "Suma nu poate fi zero.", "Amount cannot be zero.");
        Guard.Require(DateOnly.TryParse(input.Date, out var date), "date", "Data nu este validă.", "Invalid date.");
        Guard.Require(
            !await db.Matches.AnyAsync(m => m.LineId == l.Id),
            "matched",
            "Anulează asocierea înainte de modificare.",
            "Undo the match before editing."
        );
        var currencyPolicy = (await FinancialCalculations.Policy(db, input.Currency, date)).Policy;
        Guard.Require(
            InvoiceArithmetic.Quantize(input.Amount, currencyPolicy.Exponent, currencyPolicy.Rounding) == input.Amount,
            "currency_precision",
            "Totalul are prea multe zecimale pentru politica monedei. Verifică documentul sau contactează Finance.",
            "Gross exceeds the currency precision. Check the document or contact Finance."
        );
        var identifiesSupplier = Rules.DomesticCompanyCui(input);
        if (identifiesSupplier && (!string.IsNullOrWhiteSpace(input.Cui) || input.SupplierVatRegistered.HasValue))
        {
            Guard.Require(Rules.ValidReceiptCui(input.Cui), "cui", Rules.ReceiptCuiFormatRo, Rules.ReceiptCuiFormatEn);
            Guard.Require(Rules.SupplierVatChoiceMatches(input), "supplier_vat_status",
                "Prefixul RO nu corespunde statutului TVA. Verifică documentul.",
                "The RO prefix does not match the VAT status. Check the original.");
            var companyPolicies = await db.Masters.Where(m => m.Kind == "policies" && m.Code == "company" && m.Active).ToListAsync();
            Guard.Require(!companyPolicies.Any(m => Rules.Effective(m, date) && Rules.Cui(Rules.Text(m, "cui")) == Rules.Cui(input.Cui)),
                "supplier_company_cui", "CUI-ul companiei nu poate fi CUI-ul furnizorului. Alege codul fiscal al furnizorului.",
                "The company tax ID cannot be the supplier's tax ID. Select the supplier's ID.");
            if (input.SupplierVatRegistered == false)
            {
                Guard.Require(input.SupplierConfirmed, "supplier_vat_confirmation",
                    "Confirmă CUI-ul furnizorului de pe document.",
                    "Confirm the supplier tax ID printed on the document.");
                // Retain printed paid VAT even when the printed code lacks RO.
                // Finance receives a non-blocking fiscal-status warning.
            }
        }
        if (input.CalculateVatBases)
            input = ReceiptVatEntry.Calculate(input, await db.Masters.ToListAsync(), currencyPolicy);
        var applicable = Rules.DomesticVat(input);
        var d = input with
        {
            Cui = identifiesSupplier
                ? input.SupplierVatRegistered.HasValue ? Rules.ReceiptCui(input.Cui) : Rules.Cui(input.Cui)
                : null,
            SupplierVatRegistered = identifiesSupplier ? input.SupplierVatRegistered : null,
            Taxes = applicable ? input.Taxes : [],
            VatTreatment = applicable ? input.VatTreatment : "STANDARD",
            VatExplanation = applicable ? input.VatExplanation : null,
            HasCompanyCui = input.Country == "RO" ? input.HasCompanyCui : false,
            Amount = input.Amount,
        };
        if (identifiesSupplier)
        {
            var suppliers = await db
                .Masters.Where(m => m.Kind == "suppliers" && m.Code == Rules.Cui(d.Cui))
                .ToListAsync();
            var found = suppliers.SingleOrDefault(m => Rules.Effective(m, date));
            if (found != null && !string.IsNullOrWhiteSpace(found.NameRo))
                d = d with { Supplier = found.NameRo };
            else
            {
                var checks=await SupplierValidation.LatestChecks(db,new[]{Rules.Cui(d.Cui)});
                var check=checks.GetValueOrDefault((Rules.Cui(d.Cui),date));
                if(check?.Valid==true && !string.IsNullOrWhiteSpace(check.Name))
                    d=d with { Supplier=check.Name };
            }
        }
        FinancialCalculations.Invalidate(l, true);
        l.Json = Serialization.Write(d);
        l.DuplicateDisposition = null;
        l.VatOverrideReason = null;
        if (d.Currency == "RON")
        {
            l.EstimatedRon = d.Amount;
            l.FxVersion = null;
        }
        else
        {
            var estimate = await FinancialCalculations.Estimate(db, d.Currency);
            l.EstimatedRon = Rules.Money(d.Amount * estimate.Rate);
            l.FxVersion = estimate.Reference;
        }
    }

    public void Snapshot(Report r, ClaimsPrincipal u)
    {
        r.Revision++;
        var sourceIds = r.Attachments.Select(a => a.Id).ToList();
        var groups = db.DocumentGroups.Where(g => sourceIds.Contains(g.BundleId)).ToList();
        var json = Serialization.Write(
            new
            {
                r.Id,
                r.Number,
                r.EmployeeId,
                r.EmployeeName,
                r.EmployeeWorker,
                r.DepartmentCode,
                r.CostCenter,
                r.Payment,
                r.CardId,
                r.ManagerId,
                r.ApprovalOverrideManagerId,
                r.Purpose,
                r.Revision,
                sourceGroups = groups
                    .Where(OcrReviews.Active)
                    .Select(g => new
                    {
                        g.Id,
                        g.BundleId,
                        g.State,
                        g.Regions,
                        g.ExpenseId,
                        g.VerifiedBy,
                        g.VerifiedAt,
                        g.CorrectedExpense,
                        wholeDocumentReference = ReceiptCountReview.WholeDocument(g),
                    }),
                Attachments = r
                    .Attachments.Where(e => !e.Archived)
                    .Select(e => new
                    {
                        e.Id,
                        e.Hash,
                        e.Name,
                        e.CoveredLines,
                    }),
                Lines = r
                    .Lines.Where(l => !l.Archived)
                    .Select(l => new
                    {
                        l.Id,
                        l.ApprovalManagerId,
                        l.Json,
                        l.EstimatedRon,
                        l.SettledRon,
                        l.FxVersion,
                        Evidence = l
                            .Evidence.Where(e => !e.Archived)
                            .Select(e => new
                            {
                                e.Id,
                                e.Hash,
                                e.Name,
                            }),
                    }),
            }
        );
        db.Snapshots.Add(
            new()
            {
                ReportId = r.Id,
                Revision = r.Revision,
                Json = json,
                Hash = Serialization.Hash(json),
                Actor = Actor(u),
            }
        );
    }

    public async Task<List<Problem>> Validate(Report r, bool erp = false, ISet<Guid>? pendingIntake = null)
    {
        var masters = await db.Masters.ToListAsync();
        var problems = Rules.Validate(r, masters, erp, await db.SupplierAccounts.ToListAsync());
        if (r.State is not (States.Posted or States.Closed))
        {
            var route = await CostCenterRouting.Preview(db, r);
            if (!route.Ready)
                problems.Add(new(route.ErrorCode!, route.MessageRo!, route.MessageEn!));
            problems.AddRange(await FinanceApprovalPlan.Problems(db, r, route.ManagerId));
        }
        foreach (var l in r.Lines.Where(l => !l.Archived && DateOnly.TryParse(l.Data().Date, out _)))
        {
            var defaults = Rules.VatIssues(l, masters);
            problems.RemoveAll(p => p.LineId == l.Id && defaults.Any(x => x.Code == p.Code));
            problems.AddRange((await FinancialCalculations.Preview(db, l)).Issues
                .Where(p => p.Code != "vat_mapping" || Rules.ShowFinanceVatMapping(r.State, erp)));
        }
        problems.AddRange(await OcrReviews.Problems(db, r, pendingIntake));
        var otherLines = await db.Lines.Where(l => !l.Archived).ToListAsync();
        var hashes = (await db.Evidence.Where(e => !e.Archived).ToListAsync())
            .GroupBy(e => e.Hash)
            .ToDictionary(g => g.Key, g => g.Select(e => e.LineId).ToList());
        var otherBundleHashes = (await db.ReportAttachments
            .Where(e => !e.Archived && e.ReportId != r.Id)
            .Select(e => e.Hash)
            .ToListAsync()).ToHashSet();
        var repeatedLocalHashes = r.Attachments.Where(a => !a.Archived && !string.IsNullOrWhiteSpace(a.Hash))
            .GroupBy(a => a.Hash).Where(g => g.Select(a => a.Id).Distinct().Count() > 1)
            .Select(g => g.Key).ToHashSet();
        var otherReportLineIds = otherLines.Where(x => x.ReportId != r.Id).Select(x => x.Id).ToHashSet();
        // Preserve lazy parsing so unrelated malformed history does not change validation outcomes.
        var parsedLines = new Dictionary<Guid, ExpenseData>();
        ExpenseData CachedData(Line line)
        {
            if (parsedLines.TryGetValue(line.Id, out var value))
                return value;
            value = line.Data();
            parsedLines.Add(line.Id, value);
            return value;
        }
        foreach (var l in r.Lines.Where(l => !l.Archived && l.DuplicateDisposition == null))
        {
            var d = l.Data();
            var exact =
                otherLines
                    .Where(x => x.Id != l.Id)
                    .Any(x =>
                    {
                        var o = CachedData(x);
                        return !string.IsNullOrWhiteSpace(d.Invoice)
                            && Rules.Cui(d.Cui) != ""
                            && Rules.Cui(o.Cui) == Rules.Cui(d.Cui)
                            && o.Invoice == d.Invoice;
                    })
                || l.Evidence.Any(e => !e.Archived && hashes.GetValueOrDefault(e.Hash)?.Any(id => id != l.Id) == true);
            exact =
                exact
                || l.Evidence.Any(e => !e.Archived && otherBundleHashes.Contains(e.Hash))
                || r.Attachments.Where(e => !e.Archived && e.Covers(l.Id))
                    .Any(e =>
                        otherBundleHashes.Contains(e.Hash) || repeatedLocalHashes.Contains(e.Hash)
                        || hashes.GetValueOrDefault(e.Hash)?.Any(id => otherReportLineIds.Contains(id)) == true
                    );
            if (exact)
                problems.Add(
                    new(
                        "duplicate_exact",
                        "Posibil document duplicat. Verifică în Finance.",
                        "Possible duplicate document. Review in Finance.",
                        l.Id,
                        false
                    )
                );
            else if (
                otherLines
                    .Where(x => x.Id != l.Id)
                    .Any(x =>
                    {
                        var o = CachedData(x);
                        return !string.IsNullOrWhiteSpace(d.Supplier)
                            && o.Supplier.Equals(d.Supplier, StringComparison.OrdinalIgnoreCase)
                            && o.Amount == d.Amount
                            && o.Currency == d.Currency
                            && o.Date == d.Date;
                    })
            )
                problems.Add(
                    new(
                        "duplicate_probable",
                        "Posibil duplicat. Necesită verificare.",
                        "Possible duplicate. Review in Finance.",
                        l.Id,
                        false
                    )
                );
        }
        return problems;
    }

    public async Task Notify(Report r, string userId, string action, Guid? paymentId = null)
    {
        var (inApp, email) = await NotificationPolicies.Channels(db, action);
        if (inApp)
            db.Notices.Add(
                new()
                {
                    UserId = userId,
                    ReportId = r.Id,
                    Event = action,
                }
            );
        if (email && userId == r.EmployeeId && WorkflowEmails.EmployeeEvent(action))
            await WorkflowEmails.Employee(db, r, action, paymentId);
        if (!inApp && (action.StartsWith("Reminder:") || action.StartsWith("Escalation:") || action.StartsWith("PaymentReminder:")))
            db.Notices.Add(
                new()
                {
                    UserId = userId,
                    ReportId = r.Id,
                    Event = action,
                    Read = true,
                    Hidden = true,
                }
            );
    }

    public async Task Submit(Report r, ClaimsPrincipal u)
    {
        Guard.Require(
            r.EmployeeId == Actor(u) && u.IsInRole("Employee") && States.EmployeeEdit(r.State),
            "forbidden",
            "Decontul nu poate fi trimis.",
            "Cannot submit this report.",
            403
        );
        RequireHeader(r);
        // Route at submission from line-level allocations, not the employee
        // manager or the header centre when actual expenses exist.
        var route = await CostCenterRouting.Preview(db, r);
        Guard.Require(route.Ready, route.ErrorCode ?? "approval_route",
            route.MessageRo ?? "Lipsește managerul centrului de cost.",
            route.MessageEn ?? "Cost centre approval owner is missing.");
        await RefreshApprovalManager(r, u);
        var issues = await Validate(r);
        Guard.Require(
            !issues.Any(p => p.Blocking),
            "validation",
            Serialization.Write(issues),
            Serialization.Write(issues)
        );
        var manager = await db.Users.FindAsync(r.ManagerId);
        Guard.Require(
            manager != null && manager.Active && r.ManagerId != r.EmployeeId,
            "manager",
            "Managerul trebuie să fie activ și diferit de angajat.",
            "Manager must be active and different from employee."
        );
        Guard.Require(
            await db
                .UserRoles.Join(db.Roles, x => x.RoleId, y => y.Id, (x, y) => new { x.UserId, y.Name })
                .AnyAsync(x => x.UserId == r.ManagerId && x.Name == "Manager"),
            "manager",
            "Managerul nu are rolul necesar.",
            "Assigned manager lacks the Manager role."
        );
        Snapshot(r, u);
        r.State = States.Manager;
        Touch(r);
        Log(u, r.Id, "Report", "Submitted", after: new { r.State, r.Revision });
        await FinanceApprovalPlan.Notify(db, this, r, "Submitted");
        await EnsureVendorRequests(r);
    }

    public async Task EnsureVendorRequests(Report r)
    {
        var masters = await db.Masters.ToListAsync();
        foreach (var l in r.Lines.Where(l => !l.Archived))
        {
            var d = l.Data();
            if (!Rules.DomesticCompanyCui(d))
                continue;
            var supplier = masters.SingleOrDefault(m =>
                m.Kind == "suppliers" && m.Code == Rules.Cui(d.Cui) && Rules.Effective(m, DateOnly.Parse(d.Date))
            );
            if (
                (
                    supplier == null
                    || Rules.Text(supplier, "vendorAccount") == ""
                        && !await db.SupplierAccounts.AnyAsync(a =>
                            a.Cui == Rules.Cui(d.Cui)
                            && a.From <= DateOnly.Parse(d.Date)
                            && (a.To == null || a.To >= DateOnly.Parse(d.Date))
                        )
                )
                && !db.Vendors.Local.Any(v => v.ReportId == r.Id && v.Cui == Rules.Cui(d.Cui))
                && !await db.Vendors.AnyAsync(v => v.ReportId == r.Id && v.Cui == Rules.Cui(d.Cui))
            )
            {
                db.Vendors.Add(
                    new()
                    {
                        ReportId = r.Id,
                        Cui = Rules.Cui(d.Cui),
                        Supplier = d.Supplier,
                    }
                );
                var finances = await db
                    .UserRoles.Join(db.Roles, x => x.RoleId, y => y.Id, (x, y) => new { x.UserId, y.Name })
                    .Where(x => x.Name == "Finance")
                    .Select(x => x.UserId)
                    .ToListAsync();
                foreach (var finance in finances)
                    await Notify(r, finance, "VendorRequired");
            }
        }
    }

    public async Task<bool> Manager(Report r, ClaimsPrincipal u) =>
        (await FinanceApprovalPlan.Authorized(db, r, u)).Count != 0;

    public async Task Action(Report r, ClaimsPrincipal u, string action, string? reason, string? approvalManagerId = null,
        string? externalPaymentReference = null, bool checkedExternalPayment = false)
    {
        var before = r.State;
        if (action is "approve" or "reject")
        {
            Guard.Require(r.State is States.Manager or States.Reapproval,
                "forbidden", "Nu poți decide această aprobare.", "Cannot decide this approval.", 403);
            var pending = await FinanceApprovalPlan.PendingAuthorized(db, r, u);
            var assigned = approvalManagerId ?? (pending.Count == 1 ? pending[0] : null);
            Guard.Require(assigned != null && pending.Contains(assigned),
                "forbidden", "Alege o aprobare în așteptare care îți este atribuită.",
                "Choose a pending approval assigned to you.", 403);
            if (action == "approve")
            {
                var issues = await Validate(r);
                Guard.Require(
                    !issues.Any(p => p.Blocking),
                    "validation",
                    Serialization.Write(issues),
                    Serialization.Write(issues)
                );
                var route = await CostCenterRouting.Preview(db, r);
                Guard.Require(route.Ready && route.ManagerId == r.ManagerId,
                    "approval_route_changed",
                    "Managerul responsabil s-a schimbat sau alocarea este incompletă. Actualizează aprobarea prin Admin.",
                    "The responsible manager has changed or allocation is incomplete. Ask Admin to refresh the approval route.",
                    409);
            }
            if (action == "reject")
                Guard.Reason(reason);
            db.Decisions.Add(
                new()
                {
                    ReportId = r.Id,
                    Revision = r.Revision,
                    Actor = Actor(u),
                    ApprovalManagerId = assigned,
                    Action = action,
                    Reason = reason,
                    RevisionHash = (
                        await db.Snapshots.SingleAsync(s => s.ReportId == r.Id && s.Revision == r.Revision)
                    ).Hash,
                }
            );
            if (action == "reject")
            {
                r.State = States.Rejected;
                await Notify(r, r.EmployeeId, action);
            }
            else if (await FinanceApprovalPlan.AllApproved(db, r, assigned))
            {
                r.State = States.Finance;
                r.ApprovedPersonal = Rules.Personal(r);
                await Notify(r, r.EmployeeId, action);
            }
            else
                await Notify(r, r.EmployeeId, "PartialApproval");
        }
        else
        {
            Guard.Require(
                u.IsInRole("Finance"),
                "forbidden",
                "Rolul Finance este necesar.",
                "Finance role required.",
                403
            );
            if (action == "close")
            {
                Guard.Require(r.State == States.Posted, "state", "Decontul nu este postat.", "Report is not posted.");
                Guard.Require(r.EmployeeId!=Actor(u),"forbidden","Un alt utilizator Finance trebuie să închidă decontul propriu.","Another Finance user must close your own report.",403);
                var externalReference=await Reimbursements.RequireCanClose(db,r.Id,externalPaymentReference,checkedExternalPayment);
                if(externalReference!=null)
                    Log(u,r.Id,"Reimbursement","ExternalPaymentConfirmed",after:new{reference=externalReference,amount=Rules.Personal(r)},reason:reason);
                r.State = States.Closed;
            }
            else if (action == "return")
            {
                Guard.Require(r.EmployeeId!=Actor(u),"self_approval",
                    "Un alt operator Finance trebuie să returneze decontul propriu.","Another Finance operator must return your own report.",403);
                Guard.Require(!await db.Batches.AnyAsync(b=>b.ReportId==r.Id && (b.State=="Exported" || b.State=="Posted")),
                    "batch","Există un export activ.","There is an active export.",409);
                Guard.Require(
                    States.FinanceEdit(r.State) || r.State is States.Manager or States.Reapproval,
                    "state",
                    "Decontul nu este în verificare.",
                    "Report is not in review."
                );
                Guard.Reason(reason);
                r.State = States.Returned;
                await Notify(r, r.EmployeeId, "Returned");
            }
            else if (action == "complete")
            {
                Guard.Require(r.EmployeeId != Actor(u), "forbidden",
                    "Verificarea finală Finance trebuie făcută de alt utilizator.", "Final Finance review must be completed by another user.", 403);
                Guard.Require(
                    States.FinanceEdit(r.State) && r.State != States.FinanceCorrection,
                    "state",
                    "Decontul nu este în verificare.",
                    "Report is not in review."
                );
                // An earlier statement may have arrived before these receipts.
                // Match only uniquely eligible exact pairs, inside this review transaction.
                if(r.Lines.Any(l=>!l.Archived&&l.Data().Payment=="CompanyCard"))
                    await BankStatementReconciliation.AutoMatch(db,this,u,null,r.Id);
                foreach (var line in r.Lines.Where(l => !l.Archived))
                    await FinancialCalculations.Accept(
                        db,
                        this,
                        r,
                        line,
                        u,
                        string.IsNullOrWhiteSpace(reason)
                            ? "Confirmare verificare Finance / Finance review confirmed"
                            : reason
                    );
                var issues = await Validate(r, true);
                issues.AddRange(await FinancialCalculations.ExportProblems(db, r));
                Guard.Require(
                    await FinanceApprovalPlan.AllApproved(db, r),
                    "approval",
                    "Lipsește aprobarea curentă.",
                    "Current approval missing."
                );
                Guard.Require(
                    !issues.Any(p => p.Blocking),
                    "preflight",
                    Serialization.Write(issues),
                    Serialization.Write(issues)
                );
                var postingResult = (posting ?? new Posting()).Build(
                    r,
                    await db.Users.SingleAsync(x => x.Id == r.EmployeeId),
                    await db.Masters.ToListAsync(),
                    await db.SupplierAccounts.ToListAsync()
                );
                PostingWorkflow.Accept(
                    db,
                    r,
                    postingResult,
                    u,
                    string.IsNullOrWhiteSpace(reason)
                        ? "Verificare Finance finalizată / Finance review completed"
                        : reason
                );
                db.Reviews.Add(
                    new()
                    {
                        ReportId = r.Id,
                        Revision = r.Revision,
                        Actor = Actor(u),
                        Checks = Serialization.Write(issues),
                    }
                );
                r.State = States.Ready;
                await Notify(r, r.EmployeeId, "ERPReady");
            }
            else
                throw new DomainException("action", "Acțiunea nu este validă.", "Invalid action.");
        }
        Touch(r);
        Log(u, r.Id, "Report", action, before, new { r.State, r.Revision }, reason);
    }

    public async Task Reapproval(Report r, ClaimsPrincipal u)
    {
        var managerChanged = await RefreshApprovalManager(r, u);
        // Keep the correction workspace open until Finance submits the new
        // revision. Editing a manually routed approved report starts a fresh
        // approval cycle so prior decisions cannot cover newly changed lines.
        if (r.State == States.FinanceCorrection) return;
        var manualPlan = r.ApprovalOverrideManagerId != null
            || r.Lines.Any(l => !l.Archived && l.ApprovalManagerId != null);
        var amountIncreased = Rules.Personal(r) > r.ApprovedPersonal;
        var approved = await db.Snapshots.SingleOrDefaultAsync(s => s.ReportId == r.Id && s.Revision == r.Revision);
        if (approved != null)
        {
            var source = System.Text.Json.JsonDocument.Parse(approved.Json).RootElement.GetProperty("lines");
            var old = source.EnumerateArray().ToDictionary(x => x.GetProperty("id").GetGuid(), x => x);
            decimal baseline = 0,
                current = 0;
            foreach (var x in old.Values)
            {
                var data = Serialization.Read<ExpenseData>(x.GetProperty("json").GetString()!);
                if (data.Payment == "Personal")
                    baseline += x.GetProperty("estimatedRon").GetDecimal();
            }
            foreach (var line in r.Lines.Where(l => !l.Archived && l.Data().Payment == "Personal"))
            {
                var data = line.Data();
                if (old.TryGetValue(line.Id, out var prior))
                {
                    var before = Serialization.Read<ExpenseData>(prior.GetProperty("json").GetString()!);
                    current +=
                        before.Currency == data.Currency && before.Amount != 0
                            ? data.Amount * prior.GetProperty("estimatedRon").GetDecimal() / before.Amount
                            : line.EstimatedRon;
                }
                else
                    current += line.EstimatedRon;
            }
            amountIncreased = Rules.Money(current) > Rules.Money(baseline);
        }
        if (u.IsInRole("Finance") && States.FinanceEdit(r.State) && (amountIncreased || managerChanged || manualPlan))
        {
            var policies = await db.Masters.Where(m => m.Kind == "policies" && m.Code == "workflow").ToListAsync();
            var policy = policies.FirstOrDefault(m => Rules.Effective(m, DateOnly.FromDateTime(DateTime.UtcNow)));
            if (
                !manualPlan && !managerChanged && policy != null
                && Rules.Data(policy).TryGetProperty("requireReapprovalOnPersonalIncrease", out var flag)
                && !flag.GetBoolean()
            )
                return;
            Guard.Require(
                !string.IsNullOrWhiteSpace(r.ManagerId),
                "approval_route", "Configurează proprietarii centrelor de cost înainte de modificare.",
                "Configure cost centre owners before changing the approval route."
            );
            Snapshot(r, u);
            r.State = States.Reapproval;
            await FinanceApprovalPlan.Notify(db, this, r, "ReapprovalRequired");
        }
    }
}
