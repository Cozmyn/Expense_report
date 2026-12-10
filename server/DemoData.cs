using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Decont;

/// <summary>Explicitly enabled Development-only fixtures. No production credentials,
/// real supplier data, bank details, or automatic approval of business transactions.</summary>
public static class DemoData
{
    static readonly DateOnly From = new(2025, 8, 1);
    public const string Center = "DEMO-OPS";
    public const string SupplierCui = "9000000011";
    public const string NonVatSupplierCui = "9000000054";
    // Fictional allocations and supplier identities, not statutory VAT rates.
    public static readonly DateOnly ReceiptMasterFrom = new(2000, 1, 1);
    static bool ReceiptMaster(string kind) =>
        kind is "expenseTypes" or "costCenters" or "projects" or "accounting" or "suppliers";

    public static List<Master> Masters()
    {
        List<Master> rows = [];
        void Add(string kind, string code, string ro, string en, object data) => rows.Add(new()
        {
            Kind = kind, Code = code, NameRo = ro, NameEn = en,
            From = ReceiptMaster(kind) ? ReceiptMasterFrom : From,
            Json = Serialization.Write(data), Active = true,
        });

        Add("organizationUnits", "DEMO-HQ", "DEMO — Sediu", "DEMO — Headquarters", new { parentCode = "" });
        Add("organizationUnits", "DEMO-OPERATIONS", "DEMO — Operațiuni", "DEMO — Operations", new { parentCode = "DEMO-HQ" });
        Add("costCenters", Center, "DEMO — Operațiuni", "DEMO — Operations", new { erpCode = "DEMO-CC-100" });
        Add("costCenters", "DEMO-SALES", "DEMO — Vânzări", "DEMO — Sales", new { erpCode = "DEMO-CC-200" });
        Add("costCenters", "DEMO-ADMIN", "DEMO — Administrativ", "DEMO — Administration", new { erpCode = "DEMO-CC-300" });
        Add("projects", "DEMO-PROJECT", "DEMO — Proiect intern", "DEMO — Internal project", new { erpCode = "DEMO-P01" });
        Add("projects", "DEMO-CLIENT", "DEMO — Vizită client", "DEMO — Customer visit", new { erpCode = "DEMO-P02" });

        foreach (var (code, ro, en, account, vehicle, repair, keywords) in new[]
        {
            ("GENERAL", "Cheltuieli generale", "General expenses", "DEMO-628", false, false, new[] { "diverse", "consumabile" }),
            ("FUEL", "Combustibil", "Fuel", "DEMO-6022", true, false, new[] { "motorina", "benzina", "diesel" }),
            ("PARKING", "Parcare și taxe drum", "Parking and road tolls", "DEMO-624", true, false, new[] { "parcare", "rovinieta" }),
            ("REPAIR", "Reparații auto", "Vehicle repairs", "DEMO-611", true, true, new[] { "service", "reparatie" }),
            ("MEALS", "Mese și protocol", "Meals and hospitality", "DEMO-623", false, false, new[] { "restaurant", "masa" }),
            ("HOTEL", "Cazare", "Accommodation", "DEMO-625", false, false, new[] { "hotel", "cazare" }),
            ("TRANSPORT", "Transport", "Transport", "DEMO-624", false, false, new[] { "taxi", "tren", "transport" }),
            ("OFFICE", "Rechizite și consumabile", "Office supplies", "DEMO-604", false, false, new[] { "papetarie", "rechizite" }),
        })
        {
            var full = "DEMO-" + code;
            Add("expenseTypes", full, "DEMO — " + ro, "DEMO — " + en, new { ocrKeywords = keywords });
            Add("accounting", full, "DEMO — " + ro, "DEMO — " + en,
                new { mainAccount = account, localAccount = account + "-LOCAL", subAccount = "", vehicle, repair });
        }

        foreach (var rate in new[] { 0, 11, 21 })
            Add("vat", "DEMO-VAT-" + rate, rate + "% — DEMO", rate + "% — DEMO", new
            {
                rate, salesTaxGroup = "DEMO-RO", itemTaxGroup = "DEMO-VAT-" + rate,
                deductible50Code = "DEMO-D50-" + rate, nonDeductible50Code = "DEMO-N50-" + rate,
            });
        foreach (var (code, rate) in new[] { ("RON", 1m), ("EUR", 5m), ("USD", 4.5m), ("GBP", 5.8m), ("CHF", 5.2m), ("HUF", .013m), ("PLN", 1.18m), ("CZK", .20m), ("BGN", 2.56m), ("SEK", .45m), ("DKK", .67m), ("NOK", .43m) })
            Add("fx", code, code + " — curs fictiv", code + " — fictional rate", new { ronRate = rate });

        Add("suppliers", SupplierCui, "DEMO Market SRL (fictiv)", "DEMO Market SRL (fictional)", new { vendorAccount = "DEMO-V001" });
        Add("suppliers", "9000000020", "DEMO Fuel SRL (fictiv)", "DEMO Fuel SRL (fictional)", new { vendorAccount = "DEMO-V002" });
        Add("suppliers", "9000000038", "DEMO Hotel SRL (fictiv)", "DEMO Hotel SRL (fictional)", new { vendorAccount = "DEMO-V003" });
        Add("suppliers", NonVatSupplierCui, "DEMO Atelier fără TVA (fictiv)", "DEMO Workshop non-VAT (fictional)", new { vendorAccount = "DEMO-V004" });
        Add("cards", "DEMO-CARD-001", "DEMO card • 0001", "DEMO card • 0001", new { lastFour = "0001", issuer = "DEMO BANK", currency = "RON" });

        foreach (var (code, ro, en) in new[] { ("RO", "România", "Romania"), ("DE", "Germania", "Germany"), ("FR", "Franța", "France"), ("IT", "Italia", "Italy"), ("HU", "Ungaria", "Hungary"), ("GB", "Regatul Unit", "United Kingdom"), ("US", "SUA", "United States"), ("ZZ", "Altă țară", "Other country") })
            Add("countries", code, ro, en, new { });
        foreach (var (code, ro, en) in new[] { ("Receipt", "Bon fiscal", "Receipt"), ("InvoiceWithCui", "Factură cu CUI", "Invoice with VAT ID"), ("InvoiceWithoutCui", "Factură fără CUI", "Invoice without VAT ID") })
            Add("documentTypes", code, ro, en, new { });

        Add("erpSettings", "default", "DEMO — ERP fictiv", "DEMO — fictional ERP", new
        {
            approvalReference = "DEMO-ONLY-NOT-REAL-ERP-APPROVAL",
            clearingAccount = "DEMO-542", clearingLocal = "DEMO-542-LOCAL",
            vatAccount = "DEMO-4426", vatLocal = "DEMO-4426-LOCAL",
            otherCarNonDedAccount = "DEMO-635", repairNonDedAccount = "DEMO-611-ND", repairNonDedLocal = "DEMO-611-ND-LOCAL",
            roundingAccount = "DEMO-6588", roundingLocal = "DEMO-6588-LOCAL",
            filenamePattern = "DEMO-{number}-{cycle}-{date}.xlsx", exportCurrency = "RON",
            businessUnit = "DEMO", objective = "DEMO", site = "DEMO", productionLine = "",
        });
        Add("policies", "company", "DEMO — Companie fictivă", "DEMO — Fictional company", new { cui = "9000000046" });
        Add("policies", "workflow", "DEMO — Flux aprobare", "DEMO — Approval workflow", new
        {
            requireCardMatchBeforeApproval = false, requireReapprovalOnPersonalIncrease = true,
        });
        Add("policies", "expenseDefaults", "DEMO — Alocare implicită", "DEMO — Default allocation", new { workers = new Dictionary<string, object> { ["DEMO-E001"] = new { costCenter = Center, project = "DEMO-PROJECT" } } });
        Add("policies", "vat", "DEMO — Politică TVA", "DEMO — VAT policy", new { vatZeroTolerance = 0 });
        Add("policies", VehicleDeductibility.Code, "DEMO — Deductibilitate auto", "DEMO — Vehicle deductibility", new { percentage = 50, version = 1 });
        Add("fieldRules", "DEMO-GENERAL-PROJECT", "DEMO — Proiect opțional", "DEMO — Optional project",
            new { field = "project", state = "OPTIONAL", priority = 1, category = "DEMO-GENERAL" });
        Add("notificationRules", "default", "DEMO — Notificări locale", "DEMO — Local notifications", new { inApp = true, email = false });
        return rows;
    }

    // VAT mappings are date-versioned. A retired or future mapping does not
    // cover the receipt date. Fill only uncovered intervals in explicit demo
    // mode; never overwrite existing records or create an overlapping rate.
    public static List<Master> MissingVatMappings(IReadOnlyList<Master> existing)
    {
        List<Master> missing = [];
        var codes = existing.Where(m => m.Kind == "vat").Select(m => m.Code).ToHashSet(StringComparer.Ordinal);
        foreach (var template in Masters().Where(m => m.Kind == "vat"))
        {
            var rate = Rules.Number(template, "rate");
            var covered = existing.Where(m => m.Kind == "vat" && m.Active
                && Rules.Number(m, "rate") == rate && (m.To == null || m.To >= From))
                .OrderBy(m => m.From).ToList();
            var cursor = From;
            void AddGap(DateOnly start, DateOnly? end)
            {
                var code = template.Code;
                if (!codes.Add(code))
                {
                    var prefix = template.Code + "-" + start.ToString("yyyyMMdd", System.Globalization.CultureInfo.InvariantCulture);
                    code = prefix;
                    var suffix = 2;
                    while (!codes.Add(code)) code = prefix + "-" + suffix++;
                }
                missing.Add(new Master
                {
                    Kind = "vat", Code = code, NameRo = template.NameRo, NameEn = template.NameEn,
                    From = start, To = end, Json = template.Json, Active = true,
                });
            }
            var openEnded = false;
            foreach (var period in covered)
            {
                if (period.To is DateOnly end && end < cursor) continue;
                if (period.From > cursor) AddGap(cursor, period.From.AddDays(-1));
                if (period.To == null || period.To == DateOnly.MaxValue)
                {
                    openEnded = true;
                    break;
                }
                if (period.To.Value >= cursor) cursor = period.To.Value.AddDays(1);
            }
            if (!openEnded) AddGap(cursor, null);
        }
        return missing;
    }

    // Upgrade old demo installations without overwriting existing records.
    // Only prepend historical coverage to unchanged, active demo templates.
    // Customized/disabled records remain under the administrator's control.
    public static List<Master> MissingReceiptMasters(IReadOnlyList<Master> existing)
    {
        List<Master> missing = [];
        foreach (var template in Masters().Where(m => m.Kind != "vat"))
        {
            var versions = existing.Where(m => m.Kind == template.Kind && m.Code == template.Code).ToList();
            if (versions.Count == 0)
            {
                missing.Add(template);
                continue;
            }
            if (!ReceiptMaster(template.Kind) || versions.Any(m =>
                !m.Active || m.NameRo != template.NameRo || m.NameEn != template.NameEn || m.Json != template.Json))
                continue;
            var first = versions.Min(m => m.From);
            if (first <= template.From) continue;
            template.To = first.AddDays(-1);
            missing.Add(template);
        }
        return missing;
    }

    public static async Task Seed(Db db, UserManager<User> users, string? password)
    {
        if (string.IsNullOrWhiteSpace(password))
            throw new InvalidOperationException("Set a generated DEMO_PASSWORD before enabling local demo data.");
        await using var tx = await db.Database.BeginTransactionAsync();
        var existing = await db.Masters.ToListAsync();
        var rows = MissingReceiptMasters(existing).Concat(MissingVatMappings(existing)).ToList();
        foreach (var row in rows)
        {
            // Preserve all existing configurations and their references.
            db.Masters.Add(row);
            db.Audits.Add(new() { Actor = "local-demo", Entity = row.Id.ToString(), Action = "DemoMasterCreated", After = Serialization.Write(row), Reason = "Fictional local testing data" });
        }
        await db.SaveChangesAsync();

        async Task<User> EnsureUser(string name, string role, string worker, string center, string? manager = null)
        {
            var existingUser = await users.FindByNameAsync(worker);
            if (existingUser != null)
            {
                if (!existingUser.Active || !await users.IsInRoleAsync(existingUser, role))
                    throw new InvalidOperationException("Existing demo Worker code conflicts with another account: " + worker);
                return existingUser;
            }
            var user = new User
            {
                UserName = worker, Email = name + "@demo.invalid", Name = "DEMO " + role,
                Worker = worker, CostCenter = center, ManagerId = manager, ChangePassword = true,
            };
            var result = await users.CreateAsync(user, password);
            if (!result.Succeeded)
                throw new InvalidOperationException("Demo account creation failed: " + string.Join(", ", result.Errors.Select(e => e.Code)));
            var added = await users.AddToRoleAsync(user, role);
            if (!added.Succeeded) throw new InvalidOperationException("Demo role assignment failed.");
            db.Audits.Add(new() { Actor = "local-demo", Entity = user.Id, Action = "DemoUserCreated", After = Serialization.Write(new { user.UserName, role, user.Worker, user.CostCenter }), Reason = "Fictional local testing account" });
            return user;
        }

        var manager = await EnsureUser("demo_manager", "Manager", "DEMO-M001", "DEMO-ADMIN");
        var employee = await EnsureUser("demo_employee", "Employee", "DEMO-E001", Center, manager.Id);
        await EnsureUser("demo_finance", "Finance", "DEMO-F001", "DEMO-ADMIN");
        await EnsureUser("demo_auditor", "Auditor", "DEMO-A001", "DEMO-ADMIN");

        foreach (var center in new[] { Center, "DEMO-SALES", "DEMO-ADMIN" })
            if (!await db.CostCenterOwners.AnyAsync(o => o.CostCenterCode == center))
                db.CostCenterOwners.Add(new() { CostCenterCode = center, ManagerId = manager.Id, UpdatedBy = "local-demo" });

        if (!await db.Assignments.AnyAsync(a => a.UserId == employee.Id))
            db.Assignments.Add(new()
            {
                UserId = employee.Id, ManagerId = manager.Id,
                OrganizationCode = "DEMO-OPERATIONS", From = From, Active = true,
            });

        var card = await db.Masters.SingleOrDefaultAsync(m => m.Kind == "cards" && m.Code == "DEMO-CARD-001" && m.Active);
        if (card != null && !await db.Transactions.AnyAsync(t => t.CardId == card.Id && t.Reference == "DEMO-TXN-121"))
            db.Transactions.Add(new()
            {
                CardId = card.Id, Reference = "DEMO-TXN-121", Date = DateOnly.FromDateTime(DateTime.UtcNow).ToString("yyyy-MM-dd"),
                Merchant = "DEMO Market SRL", Amount = 121m, Currency = "RON", SettledRon = 121m,
            });
        await db.SaveChangesAsync();
        await tx.CommitAsync();
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var all = existing.Concat(rows).ToList();
        var counts = new[] { "expenseTypes", "costCenters", "suppliers" }
            .Select(kind => kind + "=" + all.Count(m => m.Kind == kind && m.NameRo.StartsWith("DEMO", StringComparison.Ordinal) && Rules.Effective(m, today)));
        Console.WriteLine("Local fictional demo data initialized; existing accounts and master data preserved.");
        Console.WriteLine("Active demo receipt masters today: " + string.Join(", ", counts));
        Console.WriteLine("Sample: DEMO-GENERAL / DEMO-OPS / RO" + SupplierCui + "; non-VAT: " + NonVatSupplierCui);
    }
}
