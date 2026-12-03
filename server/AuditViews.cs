using Microsoft.EntityFrameworkCore;

namespace Decont;

// Add readable display metadata without changing the audit rows or raw export schema.
public static class AuditViews
{
    public static async Task<object[]> Read(Db db, List<Audit> rows)
    {
        var actors = rows.Select(a => a.Actor).Distinct().ToList();
        var reports = rows.Where(a => a.ReportId.HasValue).Select(a => a.ReportId!.Value).Distinct().ToList();
        var names = await db.Users.AsNoTracking().Where(u => actors.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.Name);
        var numbers = await db.Reports.AsNoTracking().Where(r => reports.Contains(r.Id))
            .ToDictionaryAsync(r => r.Id, r => r.Number);
        return rows.Select(a => (object)new
        {
            a.Id, a.ReportId, a.Actor, a.Entity, a.Action, a.Before, a.After, a.Reason, a.At,
            actorName = names.GetValueOrDefault(a.Actor),
            reportNumber = a.ReportId.HasValue ? numbers.GetValueOrDefault(a.ReportId.Value) : null,
        }).ToArray();
    }
}
