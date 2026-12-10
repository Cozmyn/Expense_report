using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace Decont;

// Kept for legacy clients; ManagerId is never authoritative.
public record RoutingInput(long Version, string EmployeeId, string? ManagerId, string Reason);

public static class FinanceRouting
{
    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet(
                "/directory",
                async (Db db) =>
                {
                    var users = await db
                        .Users.Where(u => u.Active)
                        .Select(u => new
                        {
                            u.Id,
                            u.Name,
                            u.Worker,
                        })
                        .ToListAsync();
                    var memberships = await db
                        .UserRoles.Join(db.Roles, x => x.RoleId, y => y.Id, (x, y) => new { x.UserId, y.Name })
                        .ToListAsync();
                    return users.Select(u => new
                    {
                        u.Id,
                        u.Name,
                        u.Worker,
                        roles = memberships.Where(x => x.UserId == u.Id).Select(x => x.Name),
                    });
                }
            )
            .RequireAuthorization(p => p.RequireRole("Finance", "Admin"));
        api.MapPost(
                "/finance/reports/{id:guid}/routing",
                async (Guid id, RoutingInput i, Db db, Reports svc, UserManager<User> users, HttpContext c) =>
                    await Api.Atomic(
                        db,
                        c,
                        i,
                        async () =>
                        {
                            var r = await svc.Version(id, i.Version, c.User);
                            Guard.Require(
                                States.FinanceEdit(r.State) && r.State != States.FinanceCorrection,
                                "state",
                                "Corecția se face în verificarea Finance.",
                                "Routing can be corrected during Finance review."
                            );
                            Guard.Require(r.ApprovalOverrideManagerId == null && !r.Lines.Any(l=>!l.Archived && l.ApprovalManagerId != null),
                                "approval_plan", "Folosește planul de aprobare Finance pentru acest decont.",
                                "Use the Finance approval plan for this report.",409);
                            svc.Edit(r, c.User, i.Reason);
                            Guard.Reason(i.Reason);
                            var employee = await users.FindByIdAsync(i.EmployeeId);
                            Guard.Require(
                                employee != null
                                    && await PlatformFeatures.Active(db, employee,
                                        DateOnly.FromDateTime(DateTime.UtcNow))
                                    && await users.IsInRoleAsync(employee, "Employee"),
                                "employee", "Selectează un angajat activ.", "Select an active employee."
                            );
                            var previous = new { r.EmployeeId, r.ManagerId, r.CostCenter };
                            r.EmployeeId = employee!.Id;
                            r.EmployeeName = employee.Name;
                            r.EmployeeWorker = employee.Worker;
                            var defaultCostCenter = await svc.EmployeeCostCenter(r);
                            // Preserve a previously validated report allocation if
                            // the corrected employee has no active default yet.
                            if (!string.IsNullOrWhiteSpace(defaultCostCenter))
                                r.CostCenter = defaultCostCenter;
                            var route = await CostCenterRouting.Preview(db, r);
                            Guard.Require(route.Ready, route.ErrorCode ?? "approval_route",
                                route.MessageRo ?? "Lipsește managerul centrului de cost.",
                                route.MessageEn ?? "Cost centre manager is missing.");
                            Guard.Require(
                                previous.EmployeeId != r.EmployeeId || previous.ManagerId != route.ManagerId,
                                "unchanged", "Alocarea nu s-a modificat.", "Routing did not change."
                            );
                            r.ManagerId = route.ManagerId!;
                            svc.Snapshot(r, c.User);
                            r.State = States.Reapproval;
                            Reports.Touch(r);
                            svc.Log(
                                c.User,
                                id,
                                "Report",
                                "ReportRoutingCorrected",
                                previous,
                                new { r.EmployeeId, r.ManagerId, r.CostCenter, route.DominantCostCenter },
                                i.Reason
                            );
                            await FinanceApprovalPlan.Notify(db, svc, r, "ReapprovalRequired");
                            return Api.View(r);
                        }
                    )
            )
            .RequireAuthorization(p => p.RequireRole("Finance"));
    }
}
