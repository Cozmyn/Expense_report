using Microsoft.EntityFrameworkCore;

namespace Decont;

/// <summary>Personal inbox. Report metadata is resolved only inside the current report-access scope.</summary>
public static class NotificationInbox
{
    static IQueryable<Notice> Visible(Db db, Reports svc, HttpContext c)
    {
        var actor = Reports.Actor(c.User);
        var accessible = svc.Scope(c.User).Select(r => r.Id);
        return db.Notices.Where(n => n.UserId == actor && !n.Hidden
            && (n.ReportId == Guid.Empty || accessible.Contains(n.ReportId)));
    }

    public static void Map(RouteGroupBuilder api)
    {
        api.MapGet("/notices", async (Db db, Reports svc, HttpContext c) =>
        {
            var visible = Visible(db, svc, c).AsNoTracking();
            // Always include every unread notification, even beyond the recent
            // history window. The counter and mark-all must not silently stop at 100.
            var unread = await visible.Where(n => !n.Read).OrderByDescending(n => n.At).ToListAsync();
            var history = await visible.Where(n => n.Read).OrderByDescending(n => n.At)
                .ThenByDescending(n => n.Id).Take(100).ToListAsync();
            var rows = unread.Concat(history).DistinctBy(n => n.Id)
                .OrderByDescending(n => n.At).ThenByDescending(n => n.Id).ToList();
            var ids = rows.Select(n => n.ReportId).Where(id => id != Guid.Empty).Distinct().ToList();
            var details = await svc.Scope(c.User).AsNoTracking().Where(r => ids.Contains(r.Id))
                .Select(r => new { r.Id, r.Number, r.Purpose, r.EmployeeName, r.State })
                .ToDictionaryAsync(r => r.Id);
            return rows.Where(n => n.ReportId == Guid.Empty || details.ContainsKey(n.ReportId)).Select(n =>
            {
                var report = details.GetValueOrDefault(n.ReportId);
                return new
                {
                    n.Id, n.ReportId, n.Event, n.Read, n.Hidden, n.At,
                    reportNumber = report?.Number,
                    reportPurpose = report?.Purpose,
                    employeeName = report?.EmployeeName,
                    reportState = report?.State,
                };
            });
        });

        api.MapPost("/notices/{id:guid}/read", async (Guid id, Db db, Reports svc, HttpContext c) =>
        {
            // Idempotent and owner-scoped. Do not reveal whether someone else's ID exists.
            await Visible(db, svc, c).Where(n => n.Id == id && !n.Read)
                .ExecuteUpdateAsync(s => s.SetProperty(n => n.Read, true));
            return Results.NoContent();
        });

        api.MapPost("/notices/read-all", async (Db db, Reports svc, HttpContext c) =>
        {
            await Visible(db, svc, c).Where(n => !n.Read)
                .ExecuteUpdateAsync(s => s.SetProperty(n => n.Read, true));
            return Results.NoContent();
        });
    }
}
