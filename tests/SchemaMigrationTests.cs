using Decont;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

public class SchemaMigrationTests
{
    [Fact]
    public async Task FreshDatabaseUsesPinnedBaselineAndImmutableTriggers()
    {
        await using var factory = new Factory();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();

        await SchemaUpgrades.Apply(db);
        await SchemaUpgrades.VerifyRuntime(db);
        Assert.True(await db.SchemaReleases.AnyAsync(x => x.Id == 14));
        Assert.True(await db.SchemaReleases.AnyAsync(x => x.Id == 15));
        Assert.True(await db.SchemaReleases.AnyAsync(x => x.Id == 16));
        Assert.True(await db.SchemaReleases.AnyAsync(x => x.Id == 17));
        Assert.True(await db.SchemaReleases.AnyAsync(x => x.Id == 13));
        // Re-running the privileged job is harmless and does not touch data.
        await SchemaUpgrades.Apply(db);
        await SchemaUpgrades.VerifyRuntime(db);
    }

    [Fact]
    public async Task Release14UpgradesWithoutChangingReportOrEvidence()
    {
        await using var factory = new Factory();
        await factory.Seed();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        await SchemaUpgrades.Apply(db);
        var report = new Report { Purpose = "preserved release 14 report", EmployeeId = "historical", ManagerId = "historical manager" };
        db.Reports.Add(report);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        await db.Database.ExecuteSqlRawAsync("DELETE FROM \"SchemaReleases\" WHERE \"Id\" IN (15,16,17)");
        await db.Database.ExecuteSqlRawAsync("DROP TABLE \"PaymentItems\"");
        await db.Database.ExecuteSqlRawAsync("DROP TABLE \"EmployeeBankAccounts\"");
        await db.Database.ExecuteSqlRawAsync("ALTER TABLE \"Reports\" DROP COLUMN \"ApprovalOverrideManagerId\"");
        await db.Database.ExecuteSqlRawAsync("ALTER TABLE \"Lines\" DROP COLUMN \"ApprovalManagerId\"");
        await db.Database.ExecuteSqlRawAsync("ALTER TABLE \"Decisions\" DROP COLUMN \"ApprovalManagerId\"");
        await Assert.ThrowsAsync<InvalidOperationException>(() => SchemaUpgrades.VerifyRuntime(db));
        await SchemaUpgrades.Apply(db);
        await SchemaUpgrades.VerifyRuntime(db);
        var restored = await db.Reports.AsNoTracking().SingleAsync(r => r.Id == report.Id);
        Assert.Equal(report.Purpose, restored.Purpose);
        Assert.Equal(report.ManagerId, restored.ManagerId);
        Assert.Null(restored.ApprovalOverrideManagerId);
    }

    [Fact]
    public async Task LegacyUpgradeRestoresMissingTablesColumnsAndIndexesWithoutChangingUsers()
    {
        await using var factory = new Factory();
        await factory.Seed();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var userBefore = await db.Users.AsNoTracking()
            .OrderBy(u => u.UserName).Select(u => new { u.Id, u.UserName, u.PasswordHash }).ToListAsync();

        await db.Database.ExecuteSqlRawAsync("DROP TABLE \"Preferences\"");
        await db.Database.ExecuteSqlRawAsync("ALTER TABLE \"ReportAttachments\" DROP COLUMN \"ReceiptMode\"");
        await db.Database.ExecuteSqlRawAsync("DROP INDEX \"IX_DocumentGroups_BundleId_SourceKey\"");

        await SchemaUpgrades.Apply(db);
        await SchemaUpgrades.VerifyRuntime(db);
        var userAfter = await db.Users.AsNoTracking()
            .OrderBy(u => u.UserName).Select(u => new { u.Id, u.UserName, u.PasswordHash }).ToListAsync();
        Assert.Equal(userBefore, userAfter);
        Assert.Equal(17, await db.SchemaReleases.MaxAsync(x => x.Id));
        await SchemaUpgrades.Apply(db);
        await SchemaUpgrades.VerifyRuntime(db);
    }

    [Fact]
    public async Task UnexpectedPartialSchemaIsRejectedAndReleaseNotStamped()
    {
        await using var factory = new Factory();
        await factory.Seed();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        // The bridge must never mark an incomplete legacy table as healthy.
        await db.Database.ExecuteSqlRawAsync("DROP TABLE \"Preferences\"");
        await db.Database.ExecuteSqlRawAsync(
            "CREATE TABLE \"Preferences\" (\"Id\" TEXT NOT NULL PRIMARY KEY)");
        await Assert.ThrowsAnyAsync<Exception>(() => SchemaUpgrades.Apply(db));
        Assert.False(await db.SchemaReleases.AnyAsync(x => x.Id == 13));
        Assert.False(await db.SchemaReleases.AnyAsync(x => x.Id == 14));
    }

    [Fact]
    public async Task PostgreSqlMissingFinancialCheckIsDetected()
    {
        await using var factory = new Factory();
        await factory.Seed();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        if (!db.Database.IsNpgsql()) return; // SQLite ALTER TABLE cannot drop named checks.
        await SchemaUpgrades.Apply(db);
        await db.Database.ExecuteSqlRawAsync(
            "ALTER TABLE \"PostingLines\" DROP CONSTRAINT \"CK_Posting_Money\"");
        var error = await Assert.ThrowsAsync<InvalidOperationException>(
            () => SchemaUpgrades.VerifyModel(db));
        Assert.Contains("missing check constraints", error.Message);
        Assert.Contains("CK_Posting_Money", error.Message);
    }

    [Fact]
    public async Task PostgreSqlMissingSourceForeignKeyIsDetected()
    {
        await using var factory = new Factory();
        await factory.Seed();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        if (!db.Database.IsNpgsql()) return;
        await SchemaUpgrades.Apply(db);
        await db.Database.ExecuteSqlRawAsync(
            "ALTER TABLE \"ReportAttachments\" DROP CONSTRAINT \"FK_ReportAttachments_Reports_ReportId\"");
        var error = await Assert.ThrowsAsync<InvalidOperationException>(
            () => SchemaUpgrades.VerifyModel(db));
        Assert.Contains("missing foreign keys", error.Message);
    }

    [Fact]
    public async Task ReviewedBaselineMatchesTheEFModelWithoutDynamicProductionDDL()
    {
        await using var factory = new Factory();
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var provider = db.Database.IsNpgsql() ? "postgres" : "sqlite";
        var resource = typeof(SchemaUpgrades).Assembly.GetManifestResourceStream(
            "decont.migrations.001-baseline." + provider + ".sql");
        Assert.NotNull(resource);
        using var reader = new StreamReader(resource!);
        var baseline = await reader.ReadToEndAsync();
        // The release-14 baseline is immutable. Compare its historical
        // columns exactly, excluding only the three new nullable columns
        // installed by the separately pinned release-15 migration.
        var generated = db.Database.GenerateCreateScript().Replace("\r\n", "\n");
        var additional = new[] { "ApprovalOverrideManagerId", "ApprovalManagerId" };
        var newColumns = generated.Split('\n').Where(line => additional.Any(name =>
            line.TrimStart().StartsWith("\"" + name + "\" ", StringComparison.Ordinal))).ToList();
        Assert.Equal(3, newColumns.Count);
        foreach (var column in newColumns)
            Assert.DoesNotContain("NOT NULL", column);
        foreach (var column in newColumns.Distinct())
            generated = generated.Replace(column + "\n", "");
        // Remove only the new release-16 table and index statements; the
        // historical baseline remains byte-for-byte checked.
        generated = System.Text.RegularExpressions.Regex.Replace(generated,
            @"(?ms)^CREATE TABLE ""(?:EmployeeBankAccounts|PaymentItems)"" \(.*?^\);\n\n", "");
        generated = System.Text.RegularExpressions.Regex.Replace(generated,
            @"(?m)^CREATE (?:UNIQUE )?INDEX ""IX_PaymentItems_[^""]+""[^;]*;\n\n", "");
        // Compare all historical SQL tokens and statement order; removing the
        // new tables may leave a different number of separator blank lines.
        static string Normalize(string sql) => System.Text.RegularExpressions.Regex.Replace(
            sql.Replace("\r\n","\n").Trim(), @"(?<=;)\n{2,}(?=CREATE )", "\n\n");
        Assert.Equal(Normalize(generated), Normalize(baseline));
        await SchemaUpgrades.Apply(db);
        await SchemaUpgrades.VerifyRuntime(db);
    }

    [Fact]
    public async Task Release16PaymentRowsSurviveResolutionMigration()
    {
        await using var f=new Factory();await f.Seed();
        using var scope=f.Services.CreateScope();
        var db=scope.ServiceProvider.GetRequiredService<Db>();
        await SchemaUpgrades.Apply(db);
        // Recreate exactly the old pinned payment table, then upgrade a real
        // rejected record with its immutable financial and protected evidence.
        var provider=db.Database.IsNpgsql()?"postgres":"sqlite";
        using var stream=typeof(SchemaUpgrades).Assembly.GetManifestResourceStream("decont.migrations.016-reimbursements."+provider+".sql")!;
        using var reader=new StreamReader(stream);
        var original=await reader.ReadToEndAsync();
        await db.Database.ExecuteSqlRawAsync("DROP TABLE \"PaymentItems\"");
        await db.Database.ExecuteSqlRawAsync(original[original.IndexOf("CREATE TABLE \"PaymentItems\"",StringComparison.Ordinal)..]);
        await db.Database.ExecuteSqlRawAsync("DELETE FROM \"SchemaReleases\" WHERE \"Id\"=17");
        var p=new PaymentItem{ReportId=Guid.NewGuid(),LotId=Guid.NewGuid(),Sequence=1,AmountMinor=1234,
            State="Rejected",BankCipher="protected-test",FileHash="test-hash",BankReference="BANK-REJECT"};
        db.PaymentItems.Add(p);await db.SaveChangesAsync();db.ChangeTracker.Clear();
        await Assert.ThrowsAsync<InvalidOperationException>(()=>SchemaUpgrades.VerifyRuntime(db));
        await SchemaUpgrades.Apply(db);await SchemaUpgrades.VerifyRuntime(db);
        var saved=await db.PaymentItems.SingleAsync(x=>x.Id==p.Id);
        Assert.Equal("Rejected",saved.State);Assert.Equal(1234L,saved.AmountMinor);
        Assert.Equal("protected-test",saved.BankCipher);Assert.Equal("test-hash",saved.FileHash);
        Assert.Equal("BANK-REJECT",saved.BankReference);
        saved.State="Released";await db.SaveChangesAsync();
        db.PaymentItems.Add(new PaymentItem{ReportId=p.ReportId,LotId=Guid.NewGuid(),Sequence=1,AmountMinor=1234});
        await db.SaveChangesAsync();
        Assert.Equal(2,await db.PaymentItems.CountAsync(x=>x.ReportId==p.ReportId));
        await SchemaUpgrades.Apply(db);await SchemaUpgrades.VerifyRuntime(db);
    }
}
