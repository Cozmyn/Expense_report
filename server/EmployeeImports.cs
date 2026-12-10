using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Decont;

public record EmployeeRow(
    string? Username,
    string Name,
    string Email,
    string Worker,
    string? ManagerUsername,
    bool Active,
    string? CostCenter = null,
    string Role = "Employee",
    string ApprovalMode = "CostCenter",
    string? FixedApproverUsername = null
);

public record EmployeeBatch(List<EmployeeRow> Rows, string Reason, string TemporaryPassword);

public static class EmployeeImports
{
    public static async Task Validate(EmployeeRow row, UserManager<User> users, List<EmployeeRow> prior, Db? db = null)
    {
        Guard.Require(row.Worker is { Length: >= 1 and <= 100 }
            && row.Worker == row.Worker.Trim()
            && row.Worker.All(c => char.IsAsciiLetterOrDigit(c) || "._@+-".Contains(c)),
            "user_identifier", "Cod Worker: introdu un cod valid, fără spații.",
            "Worker code: enter a valid code without spaces.");
        Guard.Require(string.IsNullOrWhiteSpace(row.Username) || string.Equals(row.Username, row.Worker, StringComparison.Ordinal),
            "user_identifier", "Codul Worker trebuie să fie singurul identificator.",
            "The Worker code must be the only identifier.");
        Guard.Require(!string.IsNullOrWhiteSpace(row.Name), "user_name", "Nume complet: completează numele.", "Full name: enter the name.");
        Guard.Require(System.Net.Mail.MailAddress.TryCreate(row.Email, out _),
            "user_email", "E-mail: introdu o adresă validă.", "Email: enter a valid address.");
        Guard.Require(await users.FindByNameAsync(row.Worker) == null
            && !prior.Any(r=>r.Worker.Equals(row.Worker, StringComparison.OrdinalIgnoreCase)),
            "user_identifier", "Cod Worker: codul există deja.", "Worker code: this code already exists.");
        Guard.Require(await users.FindByEmailAsync(row.Email) == null
            && !prior.Any(r=>r.Email.Equals(row.Email,StringComparison.OrdinalIgnoreCase)),
            "user_email", "E-mail: adresa există deja.", "Email: this address already exists.");
        if (!string.IsNullOrWhiteSpace(row.CostCenter) && db != null)
        {
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var options = await db.Masters.Where(m => m.Kind == "costCenters" && m.Code == row.CostCenter.Trim())
                .ToListAsync();
            Guard.Require(
                options.Any(m => Rules.Effective(m, today)),
                "cost_center",
                "Centrul de cost al angajatului trebuie să existe și să fie activ.",
                "Employee cost centre must exist and be active."
            );
        }
        Guard.Require(row.Role is "Employee" or "Manager",
            "role", "Importă numai angajați sau manageri.", "Import only employees or managers.");
        Guard.Require(row.ApprovalMode is "CostCenter" or "Fixed",
            "approval_mode", "Mod de aprobare invalid.", "Invalid approval mode.");
        if (row.ApprovalMode == "Fixed")
        {
            Guard.Require(!string.IsNullOrWhiteSpace(row.FixedApproverUsername)
                && !row.FixedApproverUsername.Equals(row.Worker, StringComparison.OrdinalIgnoreCase),
                "fixed_approver", "Excepția necesită un alt utilizator, manager activ.",
                "Fixed approval requires a different active Manager.");
            var fixedManager = await users.FindByNameAsync(row.FixedApproverUsername!);
            Guard.Require(fixedManager != null && fixedManager.Active
                && await users.IsInRoleAsync(fixedManager, "Manager"),
                "fixed_approver", "Managerul fix trebuie să existe și să fie activ.",
                "Fixed approver must already exist and be active.");
        }
        if (!string.IsNullOrWhiteSpace(row.ManagerUsername))
        {
            var manager = await users.FindByNameAsync(row.ManagerUsername);
            Guard.Require(
                manager != null && manager.Active && await users.IsInRoleAsync(manager, "Manager"),
                "manager",
                "Managerul trebuie să existe și să fie activ.",
                "Manager must already exist and be active."
            );
        }
    }

    public static void Map(RouteGroupBuilder api)
    {
        var admin = api.MapGroup("/admin/employee-import").RequireAuthorization(p => p.RequireRole("Admin"));
        admin.MapGet("/template", () => ImportExamples.Download("employees"));
        admin.MapGet("/template/{kind}/xlsx", (string kind) =>
            kind is "employees" or "managers" ? ImportExamples.Excel(kind) : Results.NotFound());
        admin.MapGet("/template/{kind}", (string kind) =>
            kind is "employees" or "managers"
                ? ImportExamples.Download(kind)
                : Results.NotFound());
        admin.MapPost(
            "/preview",
            async (HttpContext c, UserManager<User> users, Db db) =>
            {
                var (rows, hash) = await SpreadsheetImports.Upload(c,preserveEmptyRows:true);
                Guard.Require(rows.Count > 1&&rows.Count<=10001&&rows.All(r=>r.Length<=40), "rows",
                    "Fișierul trebuie să conțină între 1 și 10.000 de înregistrări și cel mult 40 de coloane.",
                    "The file must contain 1 to 10,000 records and at most 40 columns.");
                var headers=rows[0].Select(h=>h.Trim()).ToArray();
                var allowed=new[]{"worker","name","email","managerWorker","active","costCenter","role","approvalMode","fixedApproverWorker","username","managerUsername","fixedApproverUsername"};
                Guard.Require(headers.Where(h=>h!="").Distinct(StringComparer.OrdinalIgnoreCase).Count()==headers.Count(h=>h!="")&&
                    headers.All(h=>h==""||allowed.Contains(h,StringComparer.OrdinalIgnoreCase))&&
                    new[]{"name","email"}.All(h=>headers.Contains(h,StringComparer.OrdinalIgnoreCase)) &&
                    (headers.Contains("worker",StringComparer.OrdinalIgnoreCase) || headers.Contains("username",StringComparer.OrdinalIgnoreCase)) &&
                    !(headers.Contains("managerWorker",StringComparer.OrdinalIgnoreCase) && headers.Contains("managerUsername",StringComparer.OrdinalIgnoreCase)) &&
                    !(headers.Contains("fixedApproverWorker",StringComparer.OrdinalIgnoreCase) && headers.Contains("fixedApproverUsername",StringComparer.OrdinalIgnoreCase)),
                    "headers","Anteturi lipsă, duplicate sau neacceptate. Folosește șablonul de import angajați.",
                    "Missing, duplicate or unsupported headers. Use the employee import template.");
                List<EmployeeRow> valid = [];
                List<object> errors = [];
                for (int n = 1; n < rows.Count; n++)
                {
                    if(rows[n].All(string.IsNullOrWhiteSpace))continue;
                    try
                    {
                        Guard.Require(!rows[n].Where((v,j)=>j>=headers.Length||headers[j]=="").Any(v=>!string.IsNullOrWhiteSpace(v)),
                            "headers","Există valori fără antet. Verifică șablonul.","Values have no header. Check the template.");
                        string Get(string k, string fallback = "")
                        {
                            var index=Array.FindIndex(headers,h=>h.Equals(k,StringComparison.OrdinalIgnoreCase));
                            var value=index>=0&&index<rows[n].Length?rows[n][index].Trim():"";
                            return value==""?fallback:value;
                        }
                        var activeText=Get("active","true").ToLowerInvariant();
                        Guard.Require(activeText is "true" or "false" or "da" or "nu" or "yes" or "no" or "1" or "0",
                            "active","Valoarea Activ trebuie să fie Da/Nu sau true/false.","Active must be Yes/No or true/false.");
                        var row = new EmployeeRow(
                            Get("username"),
                            Get("name"),
                            Get("email"),
                            Get("worker", Get("username")),
                            Get("managerWorker", Get("managerUsername")),
                            activeText is "true" or "da" or "yes" or "1",
                            Get("costCenter"),
                            Get("role", "Employee"),
                            Get("approvalMode", "CostCenter"),
                            Get("fixedApproverWorker", Get("fixedApproverUsername"))
                        );
                        await Validate(row, users, valid, db);
                        valid.Add(row);
                    }
                    catch (DomainException ex)
                    {
                        errors.Add(new { row = n + 1, message = ex.Message, ro = ex.Message, en = ex.En, code = ex.Code });
                    }
                }
                Guard.Require(valid.Count+errors.Count>0,"rows","Fișierul nu conține date.","The file contains no data.");
                return new
                {
                    hash,
                    rows = valid,
                    errors,
                    count = valid.Count,
                };
            }
        );
        admin.MapPost(
            "/confirm",
            async (EmployeeBatch input, UserManager<User> users, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(
                    db,
                    c,
                    new
                    {
                        input.Rows,
                        input.Reason,
                        passwordHash = Serialization.Hash(input.TemporaryPassword),
                    },
                    async () =>
                    {
                        Guard.Reason(input.Reason);
                        Guard.Require(
                            input.Rows.Count is > 0 and <= 10000,
                            "rows",
                            "Import gol sau prea mare.",
                            "Empty or oversized import."
                        );
                        List<EmployeeRow> prior = [];
                        foreach (var row in input.Rows)
                        {
                            await Validate(row, users, prior, db);
                            prior.Add(row);
                        }
                        List<object> created = [];
                        foreach (var row in input.Rows)
                        {
                            var manager = string.IsNullOrEmpty(row.ManagerUsername)
                                ? null
                                : await users.FindByNameAsync(row.ManagerUsername);
                            var fixedApprover = row.ApprovalMode == "Fixed"
                                ? await users.FindByNameAsync(row.FixedApproverUsername!)
                                : null;
                            var user = new User
                            {
                                UserName = row.Worker,
                                Name = row.Name,
                                Email = row.Email,
                                Worker = row.Worker,
                                CostCenter = (row.CostCenter ?? "").Trim(),
                                ApprovalMode = row.ApprovalMode,
                                FixedApproverId = fixedApprover?.Id,
                                ManagerId = manager?.Id,
                                Active = row.Active,
                                ChangePassword = true,
                            };
                            var password = input.TemporaryPassword;
                            var result = await users.CreateAsync(user, password);
                            AccountValidation.RequireIdentity(result, "temporary_password");
                            result = await users.AddToRoleAsync(user, row.Role);
                            Guard.Require(
                                result.Succeeded,
                                "identity",
                                "Rolul de import lipsește.",
                                "Import role is unavailable."
                            );
                            svc.Log(
                                c.User,
                                null,
                                user.Id,
                                "EmployeeImported",
                                after: new
                                {
                                    row.Name,
                                    row.Worker,
                                    row.CostCenter,
                                    row.Role,
                                    row.ApprovalMode,
                                    fixedApproverId = fixedApprover?.Id,
                                    managerId = manager?.Id,
                                },
                                reason: input.Reason
                            );
                            created.Add(new { row.Worker, user.Id });
                        }
                        svc.Log(c.User, null, "Employees", "EmployeeBatchImported",
                            after: new { count = input.Rows.Count }, reason: input.Reason);
                        return new { count = input.Rows.Count, created };
                    }
                )
        );
    }
}
