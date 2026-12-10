using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Decont;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Decont.Tests;

public class OcrReviewTests
{
    static async Task<HttpClient> Login(Factory f, string name, bool trainer = true)
    {
        if (trainer && name == "alice") await OcrTestAccess.Grant(f, name);
        var c = f.CreateClient(new() { HandleCookies = true, AllowAutoRedirect = false });
        var csrf = await c.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        c.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf.GetProperty("token").GetString());
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await c.PostAsJsonAsync("/api/auth/login", new { username = name, password = "Valid-test-Password1!" })
            ).StatusCode
        );
        csrf = await c.GetFromJsonAsync<JsonElement>("/api/auth/csrf");
        c.DefaultRequestHeaders.Remove("X-CSRF-TOKEN");
        c.DefaultRequestHeaders.Add("X-CSRF-TOKEN", csrf.GetProperty("token").GetString());
        return c;
    }

    static void Key(HttpClient c)
    {
        c.DefaultRequestHeaders.Remove("Idempotency-Key");
        c.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString());
    }

    static ExpenseData Data() =>
        new(
            "Vendor",
            null,
            "TEST",
            "2026-01-01",
            "DE",
            "InvoiceWithoutCui",
            "GENERAL",
            "Verified receipt",
            "Personal",
            null,
            "CC",
            null,
            10,
            "RON",
            []
        );

    static async Task<(Guid Report, Guid Document)> Fixture(Factory f, int pages = 2, string? sourceText = null, string receiptMode = "Auto")
    {
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var employee = await db.Users.SingleAsync(u => u.UserName == "alice");
        var manager = await db.Users.SingleAsync(u => u.UserName == "manager");
        var report = new Report
        {
            EmployeeId = employee.Id,
            ManagerId = manager.Id,
            Purpose = "OCR review",
        };
        var source = new ReportAttachment
        {
            ReportId = report.Id,
            Name = "synthetic.pdf",
            Mime = "application/pdf",
            Key = "test",
            Scan = "Clean",
            Hash = "SYNTHETIC",
            ReceiptMode = receiptMode,
            Capture = receiptMode == ReceiptCountReview.Mode,
        };
        report.Attachments.Add(source);
        db.Reports.Add(report);
        db.Masters.AddRange(
            new Master
            {
                Kind = "expenseTypes",
                Code = "GENERAL",
                From = new(2020, 1, 1),
            },
            new Master
            {
                Kind = "costCenters",
                Code = "CC",
                From = new(2020, 1, 1),
            }
        );
        await db.SaveChangesAsync();
        var result = ReceiptParser.Parse(
            Enumerable
                .Range(1, pages)
                .Select(p => new OcrPage(p, sourceText ?? ("INVOICE NO A" + p + "\n01.01.2026\nTOTAL 10.00 RON")))
                .ToList(),
            null
        );
        source.Ocr = Serialization.Write(result);
        await OcrReviews.Import(db, report.Id, source.Id, result);
        await db.SaveChangesAsync();
        return (report.Id, source.Id);
    }

    static async Task<JsonElement> View(HttpClient c, Guid report, Guid source) =>
        await c.GetFromJsonAsync<JsonElement>($"/api/reports/{report}/documents/{source}/review");

    [Fact]
    public async Task DiscardOnlyReceiptArchivesSourceAndClearsPendingGroup()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1);
        var alice = await Login(f, "alice");
        var review = (await View(alice, r, d)).GetProperty("review");
        var group = Assert.Single(review.GetProperty("candidates").EnumerateArray());
        Key(alice);
        var discarded = await alice.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/groups",
            new GroupCommand(review.GetProperty("version").GetInt64(), "discard",
                [group.GetProperty("id").GetGuid()], Reason: "Explicitly cancelled unsaved receipt"));
        Assert.True(discarded.IsSuccessStatusCode, await discarded.Content.ReadAsStringAsync());
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        Assert.True((await db.ReportAttachments.SingleAsync(a => a.Id == d)).Archived);
        Assert.Equal("Deleted", (await db.DocumentGroups.SingleAsync(g => g.BundleId == d)).State);
    }

    [Fact]
    public async Task DiscardOneReceiptPreservesOtherVerifiedReceiptAndOriginal()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 2);
        var alice = await Login(f, "alice");
        var review = (await View(alice, r, d)).GetProperty("review");
        var groups = review.GetProperty("candidates").EnumerateArray().ToArray();
        Assert.Equal(2, groups.Length);
        var first = groups[0].GetProperty("id").GetGuid();
        var second = groups[1].GetProperty("id").GetGuid();
        Key(alice);
        var saved = await alice.PostAsJsonAsync($"/api/reports/{r}/lines",
            new LineEdit(review.GetProperty("version").GetInt64(), Data(), null, d, first));
        Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync());
        review = (await View(alice, r, d)).GetProperty("review");
        Key(alice);
        var discarded = await alice.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/groups",
            new GroupCommand(review.GetProperty("version").GetInt64(), "discard", [second],
                Reason: "Explicitly cancelled second receipt"));
        Assert.True(discarded.IsSuccessStatusCode, await discarded.Content.ReadAsStringAsync());
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var source = await db.ReportAttachments.SingleAsync(a => a.Id == d);
        Assert.False(source.Archived);
        Assert.Equal("Verified", (await db.DocumentGroups.SingleAsync(g => g.Id == first)).State);
        Assert.Equal("Deleted", (await db.DocumentGroups.SingleAsync(g => g.Id == second)).State);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(3)]
    public async Task CountCorrectionPreservesDetectedSuggestionsAndAddsMissingSlots(int count)
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 2, receiptMode: ReceiptCountReview.Mode);
        var alice = await Login(f, "alice");
        var review = (await View(alice, r, d)).GetProperty("review");
        Assert.Equal(2, review.GetProperty("receiptCount").GetProperty("detected").GetInt32());
        Assert.Equal(JsonValueKind.Null, review.GetProperty("receiptCount").GetProperty("confirmed").ValueKind);
        var initial = review.GetProperty("candidates").EnumerateArray().ToArray();
        Key(alice);
        var rejected = await alice.PostAsJsonAsync($"/api/reports/{r}/lines",
            new LineEdit(review.GetProperty("version").GetInt64(), Data(), null, d, initial[0].GetProperty("id").GetGuid()));
        Assert.Equal(HttpStatusCode.Conflict, rejected.StatusCode);
        Key(alice);
        var accepted = await alice.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/receipt-count",
            new ReceiptCountCommand(review.GetProperty("version").GetInt64(), count));
        Assert.True(accepted.IsSuccessStatusCode, await accepted.Content.ReadAsStringAsync());
        review = (await View(alice, r, d)).GetProperty("review");
        Assert.Equal(count, review.GetProperty("receiptCount").GetProperty("confirmed").GetInt32());
        var slots = review.GetProperty("candidates").EnumerateArray().ToArray();
        Assert.Equal(count, slots.Length);
        foreach (var slot in slots)
        {
            if (count == 3 && !slot.GetProperty("manualCountSlot").GetBoolean())
            {
                Assert.True(slot.GetProperty("fields").TryGetProperty("amount", out _));
                Assert.Equal(1, slot.GetProperty("pages").GetArrayLength());
            }
            else
            {
                Assert.True(slot.GetProperty("manualCountSlot").GetBoolean());
                Assert.Empty(slot.GetProperty("fields").EnumerateObject());
                Assert.Empty(slot.GetProperty("taxes").EnumerateArray());
                Assert.Equal(2, slot.GetProperty("pages").GetArrayLength());
            }
        }
        if (count == 3)
        {
            Assert.Equal(2, slots.Count(s => !s.GetProperty("manualCountSlot").GetBoolean()));
            Assert.All(slots.Take(2), g => Assert.False(g.GetProperty("manualCountSlot").GetBoolean()));
            Assert.True(slots[^1].GetProperty("manualCountSlot").GetBoolean());
            Assert.Equal(initial.Select(g => g.GetProperty("id").GetGuid()).Order(),
                slots.Where(g => !g.GetProperty("manualCountSlot").GetBoolean())
                    .Select(g => g.GetProperty("id").GetGuid()).Order());
            foreach (var original in initial)
            {
                var preserved = slots.Single(g => g.GetProperty("id").GetGuid() == original.GetProperty("id").GetGuid());
                Assert.Equal(original.GetProperty("fields").GetRawText(), preserved.GetProperty("fields").GetRawText());
                Assert.Equal(original.GetProperty("taxes").GetRawText(), preserved.GetProperty("taxes").GetRawText());
            }
        }
        // Reconfirming the same count must keep the existing groups, not create slots again.
        Key(alice);
        var repeated = await alice.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/receipt-count",
            new ReceiptCountCommand(review.GetProperty("version").GetInt64(), count));
        Assert.True(repeated.IsSuccessStatusCode, await repeated.Content.ReadAsStringAsync());
        review = (await View(alice, r, d)).GetProperty("review");
        Assert.Equal(slots.Select(g => g.GetProperty("id").GetGuid()).Order(),
            review.GetProperty("candidates").EnumerateArray().Select(g => g.GetProperty("id").GetGuid()).Order());
        // Correcting the count must not hide OCR text or contaminate other slots.
        var manualSlot = Assert.Single(slots.Where(g => g.GetProperty("manualCountSlot").GetBoolean()));
        var textPath = $"/api/reports/{r}/documents/{d}/groups/{manualSlot.GetProperty("id").GetGuid()}";
        var textSource = await alice.GetFromJsonAsync<JsonElement>(textPath + "/text-lines");
        var totalRow = textSource.GetProperty("lines").EnumerateArray()
            .First(l => l.GetProperty("text").GetString()!.Contains("TOTAL"));
        var attempt = textSource.GetProperty("attemptId");
        Key(alice);
        var selection = await alice.PostAsJsonAsync(textPath + "/select-text",
            new OcrTextChoice(textSource.GetProperty("version").GetInt64(), "amount",
                totalRow.GetProperty("page").GetInt32(), totalRow.GetProperty("number").GetInt32(), 0,
                attempt.ValueKind == JsonValueKind.Null ? null : attempt.GetGuid(), null));
        Assert.True(selection.IsSuccessStatusCode, await selection.Content.ReadAsStringAsync());
        review = (await View(alice, r, d)).GetProperty("review");
        var editedManual = review.GetProperty("candidates").EnumerateArray()
            .Single(g => g.GetProperty("id").GetGuid() == manualSlot.GetProperty("id").GetGuid());
        var mapped = editedManual.GetProperty("fields").GetProperty("amount");
        Assert.Equal("10.00", mapped.GetProperty("value").GetString());
        Assert.Equal("HumanTextSelected", mapped.GetProperty("source").GetString());
        Assert.False(mapped.TryGetProperty("textAnchor", out var anchor) && anchor.ValueKind != JsonValueKind.Null);
        foreach (var other in review.GetProperty("candidates").EnumerateArray()
                     .Where(g => g.GetProperty("id").GetGuid() != manualSlot.GetProperty("id").GetGuid()))
            Assert.Equal("10.00", other.GetProperty("fields").GetProperty("amount").GetProperty("value").GetString());
        var denied = await Login(f, "bob");
        Assert.Equal(HttpStatusCode.NotFound, (await denied.GetAsync(textPath + "/text-lines")).StatusCode);
        Key(denied);
        Assert.Equal(HttpStatusCode.NotFound, (await denied.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/receipt-count",
            new ReceiptCountCommand(review.GetProperty("version").GetInt64(), 2))).StatusCode);
        for (var n = 0; n < count; n++)
        {
            var id = slots[n].GetProperty("id").GetGuid();
            Key(alice);
            var saved = await alice.PostAsJsonAsync($"/api/reports/{r}/lines",
                new LineEdit(review.GetProperty("version").GetInt64(), Data() with { Invoice = "MANUAL-" + n, Amount = 10 + n }, null, d, id));
            Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync());
            review = (await View(alice, r, d)).GetProperty("review");
            Assert.Equal(n + 1, review.GetProperty("receiptCount").GetProperty("saved").GetInt32());
        }
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var report = await db.Reports.Include(x => x.Lines).Include(x => x.Attachments).SingleAsync(x => x.Id == r);
        Assert.Equal(count, report.Lines.Count(l => !l.Archived));
        Assert.Equal(count, Serialization.Read<List<Guid>>(report.Attachments.Single().CoveredLines).Count);
        Assert.Empty(await OcrReviews.Problems(db, report));
        Assert.Equal(0, await db.Audits.CountAsync(a => a.ReportId == r && a.Action == OcrAccess.TrainingAction));
    }

    [Fact]
    public async Task IncreasingCountDoesNotRetainOverlappingUnverifiedGroups()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 2, receiptMode: ReceiptCountReview.Mode);
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var groups = await db.DocumentGroups.Where(g => g.BundleId == d).ToListAsync();
            Assert.Equal(2, groups.Count);
            groups[1].Regions = groups[0].Regions;
            await db.SaveChangesAsync();
        }
        var alice = await Login(f, "alice");
        var review = (await View(alice, r, d)).GetProperty("review");
        Key(alice);
        var accepted = await alice.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/receipt-count",
            new ReceiptCountCommand(review.GetProperty("version").GetInt64(), 3));
        Assert.True(accepted.IsSuccessStatusCode, await accepted.Content.ReadAsStringAsync());
        review = (await View(alice, r, d)).GetProperty("review");
        var slots = review.GetProperty("candidates").EnumerateArray().ToArray();
        Assert.Equal(3, slots.Length);
        Assert.All(slots, slot =>
        {
            Assert.True(slot.GetProperty("manualCountSlot").GetBoolean());
            Assert.Empty(slot.GetProperty("fields").EnumerateObject());
            Assert.Empty(slot.GetProperty("taxes").EnumerateArray());
        });
    }

    [Fact]
    public async Task ReadableTextWithoutDetectedReceiptsRemainsSelectableAfterManualCount()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1, "MAGAZIN TEST\nMULTUMIM PENTRU VIZITA", ReceiptCountReview.Mode);
        var alice = await Login(f, "alice");
        var review = (await View(alice, r, d)).GetProperty("review");
        Assert.Equal(0, review.GetProperty("receiptCount").GetProperty("detected").GetInt32());
        Assert.Equal(1, review.GetProperty("receiptCount").GetProperty("readablePages").GetInt32());
        Assert.Equal(0, review.GetProperty("receiptCount").GetProperty("failedPages").GetInt32());
        Key(alice);
        var confirmed = await alice.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/receipt-count",
            new ReceiptCountCommand(review.GetProperty("version").GetInt64(), 2));
        Assert.True(confirmed.IsSuccessStatusCode, await confirmed.Content.ReadAsStringAsync());
        review = (await View(alice, r, d)).GetProperty("review");
        foreach (var slot in review.GetProperty("candidates").EnumerateArray())
        {
            Assert.True(slot.GetProperty("manualCountSlot").GetBoolean());
            Assert.Empty(slot.GetProperty("fields").EnumerateObject());
            var lines = await alice.GetFromJsonAsync<JsonElement>(
                $"/api/reports/{r}/documents/{d}/groups/{slot.GetProperty("id").GetGuid()}/text-lines");
            Assert.Contains(lines.GetProperty("lines").EnumerateArray(),
                line => line.GetProperty("text").GetString() == "MAGAZIN TEST");
        }
    }

    [Fact]
    public async Task ConfirmedSingleReceiptKeepsSuggestionsDespiteUncertainPaperBoundary()
    {
        await using var f = new Factory();
        await f.Seed();
        var (report, document) = await Fixture(f, 1, receiptMode: ReceiptCountReview.Mode);
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var attempt = await db.ExtractionAttempts.SingleAsync(a => a.BundleId == document);
            var source = Serialization.Read<OcrResult>(attempt.Json);
            var marked = source with { Pages = source.Pages.Select(p => p with { BoundaryReview = true }).ToList() };
            // Append a new immutable extraction attempt rather than altering the original.
            await OcrReviews.Import(db, report, document, marked);
            await db.SaveChangesAsync();
        }
        var alice = await Login(f, "alice", trainer: false);
        var review = (await View(alice, report, document)).GetProperty("review");
        var group = review.GetProperty("candidates")[0].GetProperty("id").GetGuid();
        Key(alice);
        var response = await alice.PostAsJsonAsync($"/api/reports/{report}/documents/{document}/receipt-count",
            new ReceiptCountCommand(review.GetProperty("version").GetInt64(), 1));
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
        review = (await View(alice, report, document)).GetProperty("review");
        var slot = review.GetProperty("candidates")[0];
        Assert.Equal(group, slot.GetProperty("id").GetGuid());
        Assert.True(slot.GetProperty("manualCountSlot").GetBoolean());
        Assert.Equal("10.00", slot.GetProperty("fields").GetProperty("amount").GetProperty("value").GetString());
        Assert.Equal(1, review.GetProperty("receiptCount").GetProperty("confirmed").GetInt32());
    }

    [Theory]
    [InlineData("Single")]
    [InlineData(ReceiptCountReview.Mode)]
    public async Task RetryPopulatesOnlyEmptySingleReceiptSlot(string mode)
    {
        await using var f = new Factory();
        await f.Seed();
        var (report, document) = await Fixture(f, 1, "UNREADABLE DOCUMENT", mode);
        if (mode == ReceiptCountReview.Mode)
        {
            var alice = await Login(f, "alice", trainer:false);
            var review = (await View(alice, report, document)).GetProperty("review");
            Key(alice);
            var response = await alice.PostAsJsonAsync($"/api/reports/{report}/documents/{document}/receipt-count",
                new ReceiptCountCommand(review.GetProperty("version").GetInt64(), 1));
            Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
        }
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var slot = await db.DocumentGroups.SingleAsync(g => g.BundleId == document);
        Assert.Empty(Serialization.Read<Dictionary<string,OcrField>>(slot.Fields));
        var originalId = slot.Id;
        var retry = ReceiptParser.Parse([new OcrPage(1,"BON FISCAL NR 77\nTOTAL 12.50 RON")],null);
        await OcrReviews.Import(db, report, document, retry);
        await db.SaveChangesAsync();
        Assert.Equal(originalId, slot.Id);
        Assert.Equal("12.50", Serialization.Read<Dictionary<string,OcrField>>(slot.Fields)["amount"].Value);
        var subsequent = ReceiptParser.Parse([new OcrPage(1,"BON FISCAL NR 77\nTOTAL 99.00 RON")],null);
        await OcrReviews.Import(db, report, document, subsequent);
        await db.SaveChangesAsync();
        Assert.Equal("12.50", Serialization.Read<Dictionary<string,OcrField>>(slot.Fields)["amount"].Value);
        Assert.Single(await db.DocumentGroups.Where(g=>g.BundleId==document).ToListAsync());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task MatchingReceiptCountPreservesReliableOcrSuggestions(bool trainer)
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 2, receiptMode: ReceiptCountReview.Mode);
        var alice = await Login(f, "alice", trainer: trainer);
        var review = (await View(alice, r, d)).GetProperty("review");
        var ids = review.GetProperty("candidates").EnumerateArray().Select(g => g.GetProperty("id").GetGuid()).ToArray();
        Key(alice);
        var accepted = await alice.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/receipt-count",
            new ReceiptCountCommand(review.GetProperty("version").GetInt64(), 2));
        Assert.True(accepted.IsSuccessStatusCode, await accepted.Content.ReadAsStringAsync());
        review = (await View(alice, r, d)).GetProperty("review");
        Assert.Equal(2, review.GetProperty("receiptCount").GetProperty("confirmed").GetInt32());
        Assert.Equal(ids, review.GetProperty("candidates").EnumerateArray().Select(g => g.GetProperty("id").GetGuid()).ToArray());
        Assert.All(review.GetProperty("candidates").EnumerateArray(), g => Assert.True(g.GetProperty("fields").TryGetProperty("amount", out _)));
        if (!trainer)
        {
            foreach (var g in review.GetProperty("candidates").EnumerateArray())
                Assert.Equal(0, g.GetProperty("alternatives").GetArrayLength());
            var path = $"/api/reports/{r}/documents/{d}/groups/{ids[0]}";
            Assert.Equal(HttpStatusCode.Forbidden, (await alice.GetAsync(path + "/text-lines")).StatusCode);
            Key(alice);
            Assert.Equal(HttpStatusCode.Forbidden, (await alice.PostAsJsonAsync(path + "/select-text",
                new OcrTextChoice(review.GetProperty("version").GetInt64(), "amount", 1, 0, 0, null, null, "12.00"))).StatusCode);
            Key(alice);
            var saved = await alice.PostAsJsonAsync($"/api/reports/{r}/lines",
                new LineEdit(review.GetProperty("version").GetInt64(), Data() with { Amount = 12m }, null, d, ids[0]));
            Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync());
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            Assert.False(await db.Audits.AnyAsync(a => a.Action == OcrAccess.TrainingAction));
        }
    }

    [Theory]
    [InlineData(1)]
    [InlineData(3)]
    public async Task OrdinaryOwnerCanCorrectCountAndEnterReceiptsWithoutRawText(int count)
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 2, receiptMode: ReceiptCountReview.Mode);
        var owner = await Login(f, "alice", trainer: false);
        var review = (await View(owner, r, d)).GetProperty("review");
        Key(owner);
        var confirmed = await owner.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/receipt-count",
            new ReceiptCountCommand(review.GetProperty("version").GetInt64(), count));
        Assert.True(confirmed.IsSuccessStatusCode, await confirmed.Content.ReadAsStringAsync());
        review = (await View(owner, r, d)).GetProperty("review");
        var slots = review.GetProperty("candidates").EnumerateArray().ToArray();
        Assert.Equal(count, slots.Length);
        foreach (var slot in slots)
        {
            if (count == 3 && !slot.GetProperty("manualCountSlot").GetBoolean())
                Assert.True(slot.GetProperty("fields").TryGetProperty("amount", out _));
            else
            {
                Assert.True(slot.GetProperty("manualCountSlot").GetBoolean());
                Assert.Empty(slot.GetProperty("fields").EnumerateObject());
            }
            var group = slot.GetProperty("id").GetGuid();
            Assert.Equal(HttpStatusCode.Forbidden, (await owner.GetAsync(
                $"/api/reports/{r}/documents/{d}/groups/{group}/text-lines")).StatusCode);
            Key(owner);
            var saved = await owner.PostAsJsonAsync($"/api/reports/{r}/lines",
                new LineEdit(review.GetProperty("version").GetInt64(), Data() with {
                    Invoice = "STANDARD-" + group.ToString("N"), Amount = 10m + review.GetProperty("receiptCount").GetProperty("saved").GetInt32()
                }, null, d, group));
            Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync());
            review = (await View(owner, r, d)).GetProperty("review");
        }
        Assert.Equal(count, review.GetProperty("receiptCount").GetProperty("saved").GetInt32());
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        Assert.False(await db.Audits.AnyAsync(a => a.Action == OcrAccess.TrainingAction));
    }

    [Fact]
    public async Task SingleUploadWithTwoReceiptsRequiresSeparationAndPreservesCandidates()
    {
        await using var f = new Factory();
        await f.Seed();
        var text = "BON FISCAL NR A1\nTOTAL 10.00 RON\nBON FISCAL NR B2\nTOTAL 20.00 RON";
        var (r, d) = await Fixture(f, 1, text, "Single");
        var alice = await Login(f, "alice");
        var view = await View(alice, r, d);
        var review = view.GetProperty("review");
        var group = Assert.Single(review.GetProperty("candidates").EnumerateArray());
        Assert.False(group.GetProperty("fields").TryGetProperty("amount",out _));
        Assert.False(group.GetProperty("fields").TryGetProperty("invoice",out _));
        Assert.Empty(group.GetProperty("taxes").EnumerateArray());
        Assert.Contains(group.GetProperty("warnings").EnumerateArray(),
            w => w.GetString()!.StartsWith("MULTIPLE_SECTIONS_SINGLE:"));
        var version = review.GetProperty("version").GetInt64();
        Key(alice);
        var rejected = await alice.PostAsJsonAsync($"/api/reports/{r}/lines",
            new LineEdit(version, Data(), null, d, group.GetProperty("id").GetGuid()));
        Assert.Equal(HttpStatusCode.Conflict, rejected.StatusCode);

        Key(alice);
        var expanded = await alice.PostAsJsonAsync(
            $"/api/reports/{r}/documents/{d}/groups",
            new GroupCommand(version, "expand", [group.GetProperty("id").GetGuid()],
                Reason: "Separate the two different fiscal receipts"));
        Assert.True(expanded.IsSuccessStatusCode, await expanded.Content.ReadAsStringAsync());
        view = await View(alice, r, d);
        Assert.Equal(2, view.GetProperty("review").GetProperty("candidates").GetArrayLength());
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        Assert.Equal("Single", (await db.ReportAttachments.SingleAsync()).ReceiptMode); // Upload intent stays immutable.
        Assert.Equal(3, await db.DocumentGroups.CountAsync());
        Assert.Equal("Split", (await db.DocumentGroups.SingleAsync(g => g.Id == group.GetProperty("id").GetGuid())).State);
    }

    [Fact]
    public async Task AmbiguousSingleReceiptCanBeConfirmedWithoutCreatingAnotherReceipt()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1, "BON FISCAL NR A1\nTOTAL 10.00 RON\nBON FISCAL NR B2\nTOTAL 20.00 RON", "Single");
        var alice = await Login(f, "alice");
        var review = (await View(alice, r, d)).GetProperty("review");
        var group = Assert.Single(review.GetProperty("candidates").EnumerateArray());
        var id = group.GetProperty("id").GetGuid();
        Key(alice);
        var confirmed = await alice.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/groups",
            new GroupCommand(review.GetProperty("version").GetInt64(), "confirm-single", [id], Reason: "Visually confirmed one receipt"));
        Assert.True(confirmed.IsSuccessStatusCode, await confirmed.Content.ReadAsStringAsync());
        review = (await View(alice, r, d)).GetProperty("review");
        var after = Assert.Single(review.GetProperty("candidates").EnumerateArray());
        Assert.Equal(id, after.GetProperty("id").GetGuid());
        Assert.False(after.GetProperty("fields").TryGetProperty("amount",out _));
        Assert.False(after.GetProperty("fields").TryGetProperty("invoice",out _));
        Assert.Empty(after.GetProperty("taxes").EnumerateArray());
        Assert.DoesNotContain(after.GetProperty("warnings").EnumerateArray(), w =>
            w.GetString()!.StartsWith("MULTIPLE_SECTIONS_SINGLE:") || w.GetString()!.StartsWith("BOUNDARY_REVIEW:"));
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        Assert.Single(await db.DocumentGroups.Where(g=>g.BundleId == d).ToListAsync());
        Assert.Equal("Single", (await db.ReportAttachments.SingleAsync(a=>a.Id == d)).ReceiptMode);
        Assert.Contains("TOTAL 20.00 RON", (await db.DocumentReviews.SingleAsync(x=>x.Id == d)).OriginalExtraction);
    }

    [Fact]
    public async Task ManualRegionSplitReplacesOneGroupAtomicallyWithoutMixingValues()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1, "BON FISCAL NR A1\nTOTAL 10.00 RON", "Single");
        var alice = await Login(f, "alice");
        var review = (await View(alice, r, d)).GetProperty("review");
        var parent = Assert.Single(review.GetProperty("candidates").EnumerateArray()).GetProperty("id").GetGuid();
        var version = review.GetProperty("version").GetInt64();
        var endpoint = $"/api/reports/{r}/documents/{d}/groups";
        Key(alice);
        var overlap = await alice.PostAsJsonAsync(endpoint, new GroupCommand(version, "split-regions", [parent],
            [new(1, 0, 0, .6m, 1), new(1, .5m, 0, .5m, 1)], Reason:"Overlapping manual regions"));
        Assert.Equal(HttpStatusCode.Conflict, overlap.StatusCode);
        review = (await View(alice, r, d)).GetProperty("review");
        Assert.Equal(version, review.GetProperty("version").GetInt64());
        Assert.Equal(parent, Assert.Single(review.GetProperty("candidates").EnumerateArray()).GetProperty("id").GetGuid());
        Key(alice);
        var split = await alice.PostAsJsonAsync(endpoint, new GroupCommand(version, "split-regions", [parent],
            [new(1, 0, 0, .5m, 1), new(1, .5m, 0, .5m, 1)], Reason:"Two separate receipts on same page"));
        Assert.True(split.IsSuccessStatusCode, await split.Content.ReadAsStringAsync());
        review = (await View(alice, r, d)).GetProperty("review");
        var children = review.GetProperty("candidates").EnumerateArray().ToArray();
        Assert.Equal(2, children.Length);
        foreach (var child in children)
        {
            Assert.Equal(parent, Assert.Single(child.GetProperty("parents").EnumerateArray()).GetGuid());
            Assert.Empty(child.GetProperty("fields").EnumerateObject());
            Assert.Empty(child.GetProperty("taxes").EnumerateArray());
            Assert.Equal(1, child.GetProperty("regions").GetArrayLength());
        }
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        Assert.Equal("Split", (await db.DocumentGroups.SingleAsync(g => g.Id == parent)).State);
        Assert.False((await db.ReportAttachments.SingleAsync(a => a.Id == d)).Archived);
        Assert.Equal(3, await db.DocumentGroups.CountAsync(g => g.BundleId == d));
    }

    [Fact]
    public async Task DuplicateUploadAllowsSavingAndReportsFinanceWarning()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 2);
        var alice = await Login(f, "alice");
        var review = (await View(alice, r, d)).GetProperty("review");
        var first = review.GetProperty("candidates")[0].GetProperty("id").GetGuid();
        Key(alice);
        var saved = await alice.PostAsJsonAsync($"/api/reports/{r}/lines",
            new LineEdit(review.GetProperty("version").GetInt64(), Data(), null, d, first));
        Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync());
        Guid copy, lineId;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var original = await db.ReportAttachments.SingleAsync(x=>x.Id==d);
            lineId = (await db.DocumentGroups.SingleAsync(g=>g.Id==first)).ExpenseId!.Value;
            var duplicate = new ReportAttachment
            {
                ReportId=r, Hash=original.Hash, Name="copy.pdf", Mime=original.Mime,
                Key=original.Key, Scan="Clean", ReceiptMode=original.ReceiptMode, Ocr=original.Ocr,
            };
            db.ReportAttachments.Add(duplicate);
            await db.SaveChangesAsync();
            copy=duplicate.Id;
            await OcrReviews.Import(db,r,copy,Serialization.Read<OcrResult>(original.Ocr!));
            await db.SaveChangesAsync();
        }
        review=(await View(alice,r,copy)).GetProperty("review");
        Assert.True(review.GetProperty("duplicateUpload").GetBoolean());
        var candidates=review.GetProperty("candidates").EnumerateArray().ToArray();
        Assert.Equal(2,candidates.Length);
        Assert.True(candidates[0].GetProperty("duplicateSource").GetBoolean());
        Assert.Equal(lineId,candidates[0].GetProperty("existingReceiptId").GetGuid());
        Assert.False(candidates[1].GetProperty("duplicateSource").GetBoolean());
        Assert.Equal(JsonValueKind.Null,candidates[1].GetProperty("existingReceiptId").ValueKind);
        Key(alice);
        var savedCopy=await alice.PostAsJsonAsync($"/api/reports/{r}/lines",
            new LineEdit(review.GetProperty("version").GetInt64(),Data(),null,copy,candidates[0].GetProperty("id").GetGuid()));
        Assert.True(savedCopy.IsSuccessStatusCode,await savedCopy.Content.ReadAsStringAsync());
        using var finalScope=f.Services.CreateScope();
        var finalDb=finalScope.ServiceProvider.GetRequiredService<Db>();
        Assert.Equal(2,await finalDb.Lines.CountAsync(l=>l.ReportId==r && !l.Archived));
        var finance=await Login(f,"finance");
        var financeView=await finance.GetFromJsonAsync<JsonElement>($"/api/reports/{r}");
        Assert.Contains(financeView.GetProperty("issues").EnumerateArray(), p =>
            p.GetProperty("code").GetString()=="duplicate_exact" && !p.GetProperty("blocking").GetBoolean());
        var employeeView=await alice.GetFromJsonAsync<JsonElement>($"/api/reports/{r}");
        Assert.DoesNotContain(employeeView.GetProperty("issues").EnumerateArray(), p =>
            p.GetProperty("code").GetString()=="duplicate_exact");
        Assert.False((await finalDb.ReportAttachments.SingleAsync(x=>x.Id==d)).Archived);
    }

    [Fact]
    public async Task ReselectAllUnsavedRegionsCanCorrectTheCountWithoutReplacingVerifiedReceipt()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 2);
        var alice = await Login(f, "alice");
        var review = (await View(alice, r, d)).GetProperty("review");
        var groups = review.GetProperty("candidates").EnumerateArray().ToArray();
        var first = groups[0].GetProperty("id").GetGuid();
        var second = groups[1].GetProperty("id").GetGuid();
        Key(alice);
        var saved = await alice.PostAsJsonAsync($"/api/reports/{r}/lines",
            new LineEdit(review.GetProperty("version").GetInt64(), Data(), null, d, first));
        Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync());
        review = (await View(alice, r, d)).GetProperty("review");
        var version = review.GetProperty("version").GetInt64();
        var endpoint = $"/api/reports/{r}/documents/{d}/groups";
        Key(alice);
        var rejected = await alice.PostAsJsonAsync(endpoint, new GroupCommand(version, "reselect-regions", [second],
            [new(1, .1m, .1m, .4m, .4m)], Reason:"Would overlap verified receipt"));
        Assert.Equal(HttpStatusCode.Conflict, rejected.StatusCode);
        Key(alice);
        var split = await alice.PostAsJsonAsync(endpoint, new GroupCommand(version, "reselect-regions", [second],
            [new(2, 0, 0, .5m, 1),new(2,.5m,0,.5m,1)], Reason:"New selection"));
        Assert.True(split.IsSuccessStatusCode, await split.Content.ReadAsStringAsync());
        review = (await View(alice,r,d)).GetProperty("review");
        var pending = review.GetProperty("candidates").EnumerateArray().Where(g=>g.GetProperty("state").GetString()=="ReviewRequired").ToArray();
        Assert.Equal(2,pending.Length);
        Key(alice);
        var combined = await alice.PostAsJsonAsync(endpoint, new GroupCommand(review.GetProperty("version").GetInt64(), "reselect-regions",
            pending.Select(g=>g.GetProperty("id").GetGuid()).ToArray(), [new(2)], Reason:"Actually one receipt"));
        Assert.True(combined.IsSuccessStatusCode, await combined.Content.ReadAsStringAsync());
        review = (await View(alice,r,d)).GetProperty("review");
        var current = review.GetProperty("candidates").EnumerateArray().ToArray();
        Assert.Equal(2,current.Length);
        Assert.Contains(current,g=>g.GetProperty("id").GetGuid()==first && g.GetProperty("state").GetString()=="Verified");
        var replacement = Assert.Single(current.Where(g=>g.GetProperty("state").GetString()=="ReviewRequired"));
        Assert.Empty(replacement.GetProperty("fields").EnumerateObject());
        Assert.Equal(2,replacement.GetProperty("parents").GetArrayLength());
    }

    [Fact]
    public async Task GroupsAreScopedVersionedAndSupportSplitMergeAndDisposition()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f);
        var alice = await Login(f, "alice");
        var bob = await Login(f, "bob");
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await bob.GetAsync($"/api/reports/{r}/documents/{d}/review")).StatusCode
        );
        var view = await View(alice, r, d);
        var ids = view.GetProperty("review")
            .GetProperty("candidates")
            .EnumerateArray()
            .Select(g => g.GetProperty("id").GetGuid())
            .ToArray();
        Key(alice);
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await alice.PostAsJsonAsync(
                    $"/api/reports/{r}/documents/{d}/groups",
                    new GroupCommand(2, "merge", ids, Reason: "Same invoice pages")
                )
            ).StatusCode
        );
        view = await View(alice, r, d);
        var merged = Assert.Single(view.GetProperty("review").GetProperty("candidates").EnumerateArray());
        Assert.Equal(2, merged.GetProperty("pages").GetArrayLength());
        Key(alice);
        Assert.Equal(
            HttpStatusCode.Conflict,
            (
                await alice.PostAsJsonAsync(
                    $"/api/reports/{r}/documents/{d}/groups",
                    new GroupCommand(
                        1,
                        "split",
                        [merged.GetProperty("id").GetGuid()],
                        Pages: [1],
                        Reason: "Separate receipts"
                    )
                )
            ).StatusCode
        );
        Key(alice);
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await alice.PostAsJsonAsync(
                    $"/api/reports/{r}/documents/{d}/groups",
                    new GroupCommand(
                        3,
                        "split",
                        [merged.GetProperty("id").GetGuid()],
                        Pages: [1],
                        Reason: "Separate receipts"
                    )
                )
            ).StatusCode
        );
        view = await View(alice, r, d);
        var active = view.GetProperty("review").GetProperty("candidates").EnumerateArray().ToArray();
        Assert.Equal(2, active.Length);
        Key(alice);
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await alice.PostAsJsonAsync(
                    $"/api/reports/{r}/documents/{d}/groups",
                    new GroupCommand(4, "delete", [active[0].GetProperty("id").GetGuid()], Reason: "Mistaken proposal")
                )
            ).StatusCode
        );
        view = await View(alice, r, d);
        Assert.Single(view.GetProperty("review").GetProperty("unassignedPages").EnumerateArray());
        Key(alice);
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await alice.PostAsJsonAsync(
                    $"/api/reports/{r}/documents/{d}/pages",
                    new PageCommand(5, active[0].GetProperty("pages")[0].GetInt32(), true, "Supporting cover page")
                )
            ).StatusCode
        );
        view = await View(alice, r, d);
        Assert.Empty(view.GetProperty("review").GetProperty("unassignedPages").EnumerateArray());
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        Assert.Equal(5, await db.DocumentGroups.CountAsync());
        Assert.Equal(3, await db.DocumentGroups.CountAsync(g => g.State == "Merged" || g.State == "Split"));
        Assert.True(await db.Audits.CountAsync(a => a.Entity == d.ToString()) >= 4);
    }

    [Fact]
    public async Task SourceSelectionUsesLatestOcrAttemptAndCanChooseEarlierAttempt()
    {
        await using var f = new Factory();
        await f.Seed();
        var (report, document) = await Fixture(f, 1, "INVOICE NO A1\nTOTAL 10.00 RON");
        Guid originalAttempt;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            originalAttempt = (await db.ExtractionAttempts.SingleAsync()).Id;
            var retry = ReceiptParser.Parse(
                [new OcrPage(1, "INVOICE NO A1\nTOTAL 99.00 RON")], null);
            await OcrReviews.Import(db, report, document, retry);
            await db.SaveChangesAsync();
            Assert.Equal(2, await db.ExtractionAttempts.CountAsync());
        }
        var alice = await Login(f, "alice");
        var view = await View(alice, report, document);
        var review = view.GetProperty("review");
        var id = review.GetProperty("candidates")[0].GetProperty("id").GetGuid();
        Key(alice);
        var select = await alice.PostAsJsonAsync(
            $"/api/reports/{report}/documents/{document}/groups/{id}/select-field",
            new OcrSourceSelection(review.GetProperty("version").GetInt64(),
                "amount", new SourceRegion(1), "Choose the latest OCR attempt"));
        Assert.True(select.IsSuccessStatusCode, await select.Content.ReadAsStringAsync());
        view = await View(alice, report, document);
        review = view.GetProperty("review");
        Assert.Equal("99.00", review.GetProperty("candidates")[0]
            .GetProperty("fields").GetProperty("amount").GetProperty("value").GetString());
        Key(alice);
        select = await alice.PostAsJsonAsync(
            $"/api/reports/{report}/documents/{document}/groups/{id}/select-field",
            new OcrSourceSelection(review.GetProperty("version").GetInt64(),
                "amount", new SourceRegion(1), "Compare with original attempt",
                AttemptId: originalAttempt));
        Assert.True(select.IsSuccessStatusCode, await select.Content.ReadAsStringAsync());
        view = await View(alice, report, document);
        Assert.Equal("10.00", view.GetProperty("review").GetProperty("candidates")[0]
            .GetProperty("fields").GetProperty("amount").GetProperty("value").GetString());
    }

    [Fact]
    public async Task VerificationCreatesOnlyOneExpenseAndRetryPreservesHumanCorrections()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1);
        var alice = await Login(f, "alice");
        var view = await View(alice, r, d);
        var g = view.GetProperty("review").GetProperty("candidates")[0].GetProperty("id").GetGuid();
        Key(alice);
        var created = await alice.PostAsJsonAsync($"/api/reports/{r}/lines", new LineEdit(2, Data(), null, d, g));
        Assert.True(created.IsSuccessStatusCode, await created.Content.ReadAsStringAsync());
        Key(alice);
        Assert.Equal(
            HttpStatusCode.OK,
            (await alice.PostAsJsonAsync($"/api/reports/{r}/lines", new LineEdit(3, Data(), null, d, g))).StatusCode
        );
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            Assert.Single(await db.Lines.ToListAsync());
            var group = await db.DocumentGroups.SingleAsync();
            Assert.Equal("Verified", group.State);
            var expense = group.ExpenseId;
            var corrected = group.CorrectedExpense;
            var raw = (await db.DocumentReviews.SingleAsync()).OriginalExtraction;
            var retry = ReceiptParser.Parse([new(1, "INVOICE NO A1\nTOTAL 999.00 RON")], null);
            await OcrReviews.Import(db, r, d, retry);
            await db.SaveChangesAsync();
            Assert.Equal(expense, group.ExpenseId);
            Assert.Equal(corrected, group.CorrectedExpense);
            Assert.Equal(raw, (await db.DocumentReviews.SingleAsync()).OriginalExtraction);
            Assert.Equal(2, await db.ExtractionAttempts.CountAsync());
            var report = await new Reports(db).Get(
                r,
                new System.Security.Claims.ClaimsPrincipal(
                    new System.Security.Claims.ClaimsIdentity(
                        [
                            new(
                                System.Security.Claims.ClaimTypes.NameIdentifier,
                                (await db.Users.SingleAsync(u => u.UserName == "alice")).Id
                            ),
                            new(System.Security.Claims.ClaimTypes.Role, "Employee"),
                        ],
                        "test"
                    )
                )
            );
            Assert.Empty(await OcrReviews.Problems(db, report));
        }
    }

    sealed class SingleReceiptExtractor : IDocumentExtractor
    {
        public Task<OcrResult> Extract(byte[] bytes, string name, string mime, string? companyCui, CancellationToken ct) =>
            Task.FromResult(ReceiptParser.Parse(
                [new OcrPage(1, "INVOICE NO A1\n01.01.2026\nTOTAL 10.00 RON")], companyCui));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task FinanceOcrOnManualOriginalPreservesSavedExpenseAndRejectsSharedDocuments(bool shared)
    {
        await using var f = new Factory { TestExtractor = new SingleReceiptExtractor() };
        await f.Seed();
        Guid id, line, doc;
        var bytes = System.Text.Encoding.UTF8.GetBytes("synthetic original");
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var alice = await db.Users.SingleAsync(u => u.UserName == "alice");
            var manager = await db.Users.SingleAsync(u => u.UserName == "manager");
            var report = new Report { EmployeeId = alice.Id, ManagerId = manager.Id,
                Purpose = "Manual receipt", State = States.Finance };
            var expense = new Line { Position = 1, ReportId = report.Id,
                EstimatedRon = 42, Json = Serialization.Write(Data() with { Amount = 42 }) };
            report.Lines.Add(expense);
            if (shared) report.Lines.Add(new Line { Position = 2, ReportId = report.Id,
                EstimatedRon = 42, Json = Serialization.Write(Data() with { Amount = 42 }) });
            var source = new ReportAttachment { ReportId = report.Id, ReceiptMode = "Manual",
                Name = "manual.pdf", Key = "finance-manual", Mime = "application/pdf", Scan = "Clean",
                Size = bytes.Length, Hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes)),
                CoveredLines = Serialization.Write(report.Lines.Select(l => l.Id).ToList()) };
            report.Attachments.Add(source);
            db.Reports.Add(report);
            await db.SaveChangesAsync();
            await scope.ServiceProvider.GetRequiredService<IStore>().Put(source.Key, bytes, source.Mime);
            id = report.Id; line = expense.Id; doc = source.Id;
        }
        var path = $"/api/reports/{id}/lines/{line}/ocr-prepare";
        var owner = await Login(f, "alice", trainer: false);
        Key(owner);
        Assert.Equal(HttpStatusCode.Forbidden, (await owner.PostAsJsonAsync(path,
            new FinanceOcrPrepare(1, doc, "Verify original"))).StatusCode);
        var finance = await Login(f, "finance");
        Key(finance);
        var response = await finance.PostAsJsonAsync(path, new FinanceOcrPrepare(1, doc, "Verify original"));
        Assert.True(response.StatusCode == (shared ? HttpStatusCode.Conflict : HttpStatusCode.OK),
            await response.Content.ReadAsStringAsync());
        using var check = f.Services.CreateScope();
        var verify = check.ServiceProvider.GetRequiredService<Db>();
        Assert.Equal(42m, (await verify.Lines.SingleAsync(l => l.Id == line)).Data().Amount);
        Assert.Equal(shared ? 2 : 1, await verify.Lines.CountAsync());
        Assert.Equal("Manual", (await verify.ReportAttachments.SingleAsync(a => a.Id == doc)).ReceiptMode);
        if (shared) Assert.False(await verify.DocumentGroups.AnyAsync());
        else
        {
            var group = await verify.DocumentGroups.SingleAsync();
            Assert.Equal(line, group.ExpenseId);
            Assert.Equal("ReviewRequired", group.State);
            Assert.Null(group.VerifiedAt);
            Assert.False(await verify.Audits.AnyAsync(a => a.Action == OcrAccess.TrainingAction));
            Assert.Equal(HttpStatusCode.OK, (await finance.GetAsync(
                $"/api/reports/{id}/documents/{doc}/groups/{group.Id}/text-lines")).StatusCode);
        }
    }

    [Fact]
    public async Task OrdinaryOwnerCanSaveExistingOcrProposalWithoutAccessToTrainingTools()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1);
        var owner = await Login(f, "alice", trainer: false);
        var reportDetail = await owner.GetFromJsonAsync<JsonElement>($"/api/reports/{r}");
        using var status = JsonDocument.Parse(reportDetail.GetProperty("report").GetProperty("attachments")[0]
            .GetProperty("ocr").GetString()!);
        Assert.True(status.RootElement.TryGetProperty("state", out _));
        Assert.False(status.RootElement.TryGetProperty("text", out _));
        Assert.False(status.RootElement.TryGetProperty("pages", out _));
        var view = await View(owner, r, d);
        var candidate = view.GetProperty("review").GetProperty("candidates")[0];
        Assert.Equal(0, candidate.GetProperty("alternatives").GetArrayLength());
        Assert.Equal("10.00", candidate.GetProperty("fields").GetProperty("amount").GetProperty("value").GetString());
        var group = view.GetProperty("review").GetProperty("candidates")[0].GetProperty("id").GetGuid();
        var path = $"/api/reports/{r}/documents/{d}/groups/{group}";
        Assert.Equal(HttpStatusCode.Forbidden, (await owner.GetAsync(path + "/text-lines")).StatusCode);
        Key(owner);
        Assert.Equal(HttpStatusCode.Forbidden, (await owner.PostAsJsonAsync(path + "/select-text",
            new OcrTextChoice(2, "amount", 1, 0, 0, null, null, "12.00"))).StatusCode);
        Key(owner);
        var created = await owner.PostAsJsonAsync($"/api/reports/{r}/lines",
            new LineEdit(2, Data(), null, d, group));
        Assert.True(created.IsSuccessStatusCode, await created.Content.ReadAsStringAsync());
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        Assert.False(await OcrAccess.TrainingGroups(db).AnyAsync());
        Assert.False(await db.Audits.AnyAsync(a => a.Action == OcrAccess.TrainingAction));
    }

    [Fact]
    public async Task TrainerCanRemapAlreadySavedReceiptInOwnDraft()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1);
        var employee = await Login(f, "alice");
        var view = await View(employee, r, d);
        var group = view.GetProperty("review").GetProperty("candidates")[0].GetProperty("id").GetGuid();
        Key(employee);
        var created = await employee.PostAsJsonAsync($"/api/reports/{r}/lines", new LineEdit(2, Data(), null, d, group));
        Assert.True(created.IsSuccessStatusCode, await created.Content.ReadAsStringAsync());
        var path = $"/api/reports/{r}/documents/{d}/groups/{group}";
        var source = await employee.GetFromJsonAsync<JsonElement>(path + "/text-lines");
        var line = source.GetProperty("lines").EnumerateArray().Single(l => l.GetProperty("text").GetString()!.Contains("TOTAL"));
        var attempt = source.GetProperty("attemptId");
        var choice = new OcrTextChoice(source.GetProperty("version").GetInt64(), "amount",
            line.GetProperty("page").GetInt32(), line.GetProperty("number").GetInt32(), 0,
            attempt.ValueKind == JsonValueKind.Null ? null : attempt.GetGuid(), null, "12.00");
        Key(employee);
        var selected = await employee.PostAsJsonAsync(path + "/select-text", choice);
        Assert.True(selected.IsSuccessStatusCode, await selected.Content.ReadAsStringAsync());
        var selectedResult = await selected.Content.ReadFromJsonAsync<JsonElement>();
        var newVersion = selectedResult.GetProperty("version").GetInt64();
        Guid lineId;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var receipt = await db.Lines.SingleAsync();
            lineId = receipt.Id;
            Assert.Equal(10m, receipt.Data().Amount);
            var savedGroup = await db.DocumentGroups.SingleAsync();
            var mapped = Serialization.Read<Dictionary<string, OcrField>>(savedGroup.Fields)["amount"];
            Assert.Equal("12.00", mapped.Value);
            Assert.Equal("HumanTextCorrected", mapped.Source);
            Assert.Null(mapped.TextAnchor);
            Assert.Equal(10m, Serialization.Read<ExpenseData>(savedGroup.CorrectedExpense!).Amount);
        }
        Key(employee);
        var saved = await employee.PatchAsJsonAsync($"/api/reports/{r}/lines/{lineId}",
            new LineEdit(newVersion, Data() with { Amount = 12m }, null, d, group));
        Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync());
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            Assert.Equal(12m, (await db.Lines.SingleAsync()).Data().Amount);
            Assert.Equal(12m, Serialization.Read<ExpenseData>((await db.DocumentGroups.SingleAsync()).CorrectedExpense!).Amount);
        }
        // The same receipt later enters Finance review. Unlike employee
        // drafting, this mutation must still have a real correction reason.
        long financeVersion;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var report = await db.Reports.SingleAsync();
            report.State = States.Finance;
            Reports.Touch(report);
            financeVersion = report.Version;
            await db.SaveChangesAsync();
        }
        var finance = await Login(f, "finance");
        var financeChoice = choice with { Version = financeVersion, CorrectedValue = null };
        Key(finance);
        Assert.Equal(HttpStatusCode.UnprocessableEntity,
            (await finance.PostAsJsonAsync(path + "/select-text", financeChoice)).StatusCode);
        Key(finance);
        var correction = await finance.PostAsJsonAsync(path + "/select-text",
            financeChoice with { Reason = "Verified printed total during Finance review" });
        Assert.True(correction.IsSuccessStatusCode, await correction.Content.ReadAsStringAsync());
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var mapped = Serialization.Read<Dictionary<string, OcrField>>((await db.DocumentGroups.SingleAsync()).Fields)["amount"];
            Assert.Equal("FinanceCorrected", mapped.State);
            Assert.Equal("10.00", mapped.Value);
            Assert.Equal(12m, (await db.Lines.SingleAsync()).Data().Amount);
        }
    }

    [Fact]
    public async Task FinanceRetainsGroupingRightsWhileEmployeeCannotEditFinancialReview()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1);
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            (await db.Reports.SingleAsync()).State = States.Finance;
            await db.SaveChangesAsync();
        }
        var finance = await Login(f, "finance");
        var alice = await Login(f, "alice");
        var view = await View(finance, r, d);
        var group = view.GetProperty("review").GetProperty("candidates")[0].GetProperty("id").GetGuid();
        var command = new GroupCommand(2, "regions", [group], [new(1)], Reason: "Review original page");
        Key(alice);
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await alice.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/groups", command)).StatusCode
        );
        Key(finance);
        Assert.Equal(
            HttpStatusCode.OK,
            (await finance.PostAsJsonAsync($"/api/reports/{r}/documents/{d}/groups", command)).StatusCode
        );
    }

    [Fact]
    public async Task MissingInvoiceNumberRollsBackVerificationAndLineCreation()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1);
        Guid rate;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var vat = new Master
            {
                Kind = "vat",
                Code = "21",
                From = new(2020, 1, 1),
                Json = Serialization.Write(new { rate = 21 }),
            };
            db.Masters.Add(vat);
            await db.SaveChangesAsync();
            rate = vat.Id;
        }
        var alice = await Login(f, "alice");
        var view = await View(alice, r, d);
        var group = view.GetProperty("review").GetProperty("candidates")[0].GetProperty("id").GetGuid();
        var data = Data() with
        {
            Country = "RO",
            Cui = "18546294",
            HasCompanyCui = true,
            SupplierConfirmed = true,
            DocumentType = "InvoiceWithCui",
            Invoice = "",
            Amount = 121,
            Taxes = [new(rate, 100, 21)],
        };
        Key(alice);
        Assert.Equal(
            HttpStatusCode.UnprocessableEntity,
            (await alice.PostAsJsonAsync($"/api/reports/{r}/lines", new LineEdit(2, data, null, d, group))).StatusCode
        );
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            Assert.Empty(await db.Lines.ToListAsync());
            Assert.Null((await db.DocumentGroups.SingleAsync()).ExpenseId);
        }
    }

    [Fact]
    public async Task PagePreviewChecksScopeAndOriginalIntegrity()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1);
        var bytes = Convert.FromBase64String(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a16kAAAAASUVORK5CYII="
        );
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var source = await db.ReportAttachments.SingleAsync();
            db.Entry(source).State = EntityState.Detached;
            await db.Database.ExecuteSqlInterpolatedAsync(
                $"UPDATE \"ReportAttachments\" SET \"Mime\" = {"image/png"}, \"Hash\" = {Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes))} WHERE \"Id\" = {d}"
            );
            await scope.ServiceProvider.GetRequiredService<IStore>().Put("test", bytes, "image/png");
        }
        var alice = await Login(f, "alice");
        var bob = await Login(f, "bob");
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await bob.GetAsync($"/api/reports/{r}/documents/{d}/pages/1/preview")).StatusCode
        );
        var info = await alice.GetFromJsonAsync<JsonElement>($"/api/reports/{r}/documents/{d}/preview-info");
        Assert.Equal(1, info.GetProperty("pages").GetInt32());
        var response = await alice.GetAsync($"/api/reports/{r}/documents/{d}/pages/1/preview");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(bytes, await response.Content.ReadAsByteArrayAsync());
        Assert.True(response.Headers.CacheControl!.NoStore);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await alice.GetAsync($"/api/reports/{r}/documents/{d}/pages/2/preview")).StatusCode
        );
    }

    [Fact]
    public async Task VatCorrectionsKeepOriginalPreviousAndVerifiedValues()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1, "INVOICE NO A1\n01.01.2026\nTVA 21% 100.00 21.00\nTOTAL 121.00 RON");
        Guid rate;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var master = new Master
            {
                Kind = "vat",
                Code = "21",
                From = new(2020, 1, 1),
                Json = Serialization.Write(new { rate = 21 }),
            };
            db.Masters.Add(master);
            await db.SaveChangesAsync();
            rate = master.Id;
        }
        var alice = await Login(f, "alice");
        var view = await View(alice, r, d);
        var group = view.GetProperty("review").GetProperty("candidates")[0].GetProperty("id").GetGuid();
        var input = Data() with
        {
            Country = "RO",
            DocumentType = "InvoiceWithCui",
            HasCompanyCui = true,
            Cui = "18546294",
            SupplierConfirmed = true,
            Amount = 12.10m,
            Taxes = [new(rate, 10, 2.10m)],
        };
        Key(alice);
        var result = await alice.PostAsJsonAsync($"/api/reports/{r}/lines", new LineEdit(2, input, null, d, group));
        Assert.True(result.IsSuccessStatusCode, await result.Content.ReadAsStringAsync());
        var line = (await result.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("lines")[0]
            .GetProperty("id")
            .GetGuid();
        var changed = input with { Amount = 12.16m, Taxes = [new(rate, 10.05m, 2.11m)] };
        Key(alice);
        result = await alice.PatchAsJsonAsync($"/api/reports/{r}/lines/{line}", new LineEdit(3, changed, null));
        Assert.True(result.IsSuccessStatusCode, await result.Content.ReadAsStringAsync());
        var feedback = await alice.GetFromJsonAsync<JsonElement>($"/api/reports/{r}/documents/{d}/feedback");
        Assert.Equal(2, feedback.GetArrayLength());
        var first = feedback[0]
            .GetProperty("fields")
            .EnumerateArray()
            .Single(v => v.GetProperty("field").GetString() == "vat.21.vat");
        var second = feedback[1]
            .GetProperty("fields")
            .EnumerateArray()
            .Single(v => v.GetProperty("field").GetString() == "vat.21.vat");
        decimal Amount(JsonElement row, string field) =>
            decimal.Parse(row.GetProperty(field).GetString()!, System.Globalization.CultureInfo.InvariantCulture);
        Assert.Equal(21m, Amount(first, "raw"));
        Assert.Equal(2.10m, Amount(first, "verified"));
        Assert.Equal(21m, Amount(second, "raw"));
        Assert.Equal(2.10m, Amount(second, "previous"));
        Assert.Equal(2.11m, Amount(second, "verified"));
        var bob = await Login(f, "bob");
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await bob.GetAsync($"/api/reports/{r}/documents/{d}/feedback")).StatusCode
        );
    }

    [Fact]
    public async Task CapturedBatchCannotBypassReviewByConfirmingSharedCoverage()
    {
        await using var f = new Factory();
        await f.Seed();
        Guid id;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var alice = await db.Users.SingleAsync(u => u.UserName == "alice");
            var manager = await db.Users.SingleAsync(u => u.UserName == "manager");
            var line = new Line
            {
                Position = 1,
                EstimatedRon = 10,
                Json = Serialization.Write(Data()),
            };
            var report = new Report
            {
                EmployeeId = alice.Id,
                ManagerId = manager.Id,
                Purpose = "Capture review gate",
                Payment = "Personal",
                CostCenter = "CC",
                Lines = [line],
            };
            report.Attachments.Add(
                new()
                {
                    ReportId = report.Id,
                    Capture = true,
                    Scan = "Clean",
                    CoveredLines = Serialization.Write(new[] { line.Id }),
                    Ocr = Serialization.Write(new { state = "Pending" }),
                }
            );
            db.Reports.Add(report);
            db.Masters.AddRange(
                new Master
                {
                    Kind = "expenseTypes",
                    Code = "GENERAL",
                    From = new(2020, 1, 1),
                },
                new Master
                {
                    Kind = "costCenters",
                    Code = "CC",
                    From = new(2020, 1, 1),
                }
            );
            await db.SaveChangesAsync();
            id = report.Id;
        }
        var client = await Login(f, "alice");
        Key(client);
        var response = await client.PostAsJsonAsync($"/api/reports/{id}/submit", new VersionRequest(1, null));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Contains("ocr_review_required", await response.Content.ReadAsStringAsync());
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            Assert.Empty(await db.Snapshots.ToListAsync());
            Assert.Equal(States.Draft, (await db.Reports.SingleAsync()).State);
        }
    }

    [Fact]
    public async Task ManualReviewAfterOcrFailureAccountsForActualImagePage()
    {
        await using var f = new Factory();
        await f.Seed();
        Guid id,
            doc;
        var bytes = Convert.FromBase64String(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a16kAAAAASUVORK5CYII="
        );
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var alice = await db.Users.SingleAsync(u => u.UserName == "alice");
            var report = new Report { EmployeeId = alice.Id, Purpose = "Manual source review" };
            var file = new ReportAttachment
            {
                ReportId = report.Id,
                Capture = true,
                Key = "manual-source",
                Mime = "image/png",
                Hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes)),
                Scan = "Clean",
                Ocr = Serialization.Write(new { state = "Failed" }),
            };
            report.Attachments.Add(file);
            db.Reports.Add(report);
            await db.SaveChangesAsync();
            await scope.ServiceProvider.GetRequiredService<IStore>().Put(file.Key, bytes, file.Mime);
            id = report.Id;
            doc = file.Id;
        }
        var client = await Login(f, "alice");
        Key(client);
        Assert.Equal(
            HttpStatusCode.UnprocessableEntity,
            (
                await client.PostAsJsonAsync(
                    $"/api/reports/{id}/documents/{doc}/review/start",
                    new VersionRequest(1, null)
                )
            ).StatusCode
        );
        Key(client);
        var started = await client.PostAsJsonAsync(
            $"/api/reports/{id}/documents/{doc}/review/start",
            new VersionRequest(1, "Manual review after OCR outage")
        );
        Assert.True(started.IsSuccessStatusCode, await started.Content.ReadAsStringAsync());
        var view = await View(client, id, doc);
        Assert.True(view.GetProperty("available").GetBoolean());
        Assert.Equal(1, view.GetProperty("review").GetProperty("pageCount").GetInt32());
        Assert.Single(view.GetProperty("review").GetProperty("unassignedPages").EnumerateArray());
    }

    [Fact]
    public async Task ExtractionEvidenceIsAppendOnly()
    {
        await using var f = new Factory();
        await f.Seed();
        await Fixture(f, 1);
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        (await db.ExtractionAttempts.SingleAsync()).Json = "changed";
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.SaveChangesAsync());
    }

    [Fact]
    public void SharedPageRegionsMustNotOverlap()
    {
        Assert.False(OcrReviews.Overlap(new(1, 0, 0, .5m, 1), new(1, .5m, 0, .5m, 1)));
        Assert.True(OcrReviews.Overlap(new(1), new(1, .5m, 0, .5m, 1)));
        Assert.Throws<DomainException>(() => OcrReviews.ValidateRegions([new(1, .8m, 0, .5m, 1)], 1));
    }

    [Theory]
    [InlineData(5)]
    [InlineData(19)]
    public void DisabledRatesCannotBeOverriddenOrPosted(int percent)
    {
        var rate = new Master
        {
            Kind = "vat",
            Code = percent.ToString(),
            From = new(2020, 1, 1),
            Json = Serialization.Write(new { rate = percent }),
        };
        var data = Data() with
        {
            Country = "RO",
            HasCompanyCui = true,
            Amount = 100 + percent,
            Taxes = [new(rate.Id, 100, percent)],
        };
        var line = new Line
        {
            Json = Serialization.Write(data),
            EstimatedRon = data.Amount,
            VatOverrideReason = "Finance checked",
        };
        Assert.Contains(Rules.VatIssues(line, [rate]), p => p.Code == "vat_rate" && p.Blocking);
        Assert.Equal(
            "vat_rate",
            Assert
                .Throws<DomainException>(() =>
                    new Posting().Build(new() { Lines = [line] }, new() { Worker = "employee" }, [rate])
                )
                .Code
        );
    }

    [Fact]
    public async Task SharedDraftCorrectionIsVersionedUnverifiedAndPreservesRawEvidence()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1);
        var alice = await Login(f, "alice");
        var bob = await Login(f, "bob");
        var view = await View(alice, r, d);
        var g = view.GetProperty("review").GetProperty("candidates")[0].GetProperty("id").GetGuid();
        var command = new OcrDraftCommand(2, Data() with { Amount = 12, Description = "Human draft" });
        Key(bob);
        Assert.Equal(
            HttpStatusCode.NotFound,
            (await bob.PatchAsJsonAsync($"/api/reports/{r}/documents/{d}/groups/{g}/fields", command)).StatusCode
        );
        Key(alice);
        Assert.Equal(
            HttpStatusCode.OK,
            (await alice.PatchAsJsonAsync($"/api/reports/{r}/documents/{d}/groups/{g}/fields", command)).StatusCode
        );
        Key(alice);
        Assert.Equal(
            HttpStatusCode.Conflict,
            (await alice.PatchAsJsonAsync($"/api/reports/{r}/documents/{d}/groups/{g}/fields", command)).StatusCode
        );
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<Db>();
        var group = await db.DocumentGroups.SingleAsync();
        Assert.Equal("ReviewRequired", group.State);
        Assert.Null(group.ExpenseId);
        Assert.Empty(await db.Lines.ToListAsync());
        Assert.Equal("10.00", Serialization.Read<Dictionary<string, OcrField>>(group.Fields)["amount"].Value);
        Assert.Equal(12, Serialization.Read<ExpenseData>(group.CorrectedExpense!).Amount);
        Assert.True(await db.Audits.AnyAsync(a => a.Action == "OcrDraftCorrected"));
        Assert.True(await db.DocumentEvents.AnyAsync(e => e.Type == "HumanCorrectionApplied"));
    }

    [Fact]
    public async Task PreviewTokensAreUserBoundAndStorageKeysAreNeverExposed()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1);
        var alice = await Login(f, "alice");
        var response = await alice.GetFromJsonAsync<JsonElement>($"/api/reports/{r}");
        Assert.False(response.GetProperty("report").GetProperty("attachments")[0].TryGetProperty("key", out _));
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await alice.GetAsync($"/api/reports/{r}/documents/{d}/pages/1/preview?viewer=invalid-token")).StatusCode
        );
    }

    [Fact]
    public async Task RegroupedDraftsCannotKeepFieldsFromOutsideTheirSourceRegion()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 2);
        var c = await Login(f, "alice");
        var first = (await View(c, r, d))
            .GetProperty("review")
            .GetProperty("candidates")[0]
            .GetProperty("id")
            .GetGuid();
        Key(c);
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await c.PostAsJsonAsync(
                    $"/api/reports/{r}/documents/{d}/groups",
                    new GroupCommand(2, "regions", [first], [new(2)], Reason: "Move to the second source page")
                )
            ).StatusCode
        );
        var groups = (await View(c, r, d)).GetProperty("review").GetProperty("candidates").EnumerateArray();
        Assert.Equal(
            "A2",
            groups
                .Single(g => g.GetProperty("id").GetGuid() == first)
                .GetProperty("fields")
                .GetProperty("invoice")
                .GetProperty("value")
                .GetString()
        );
        Key(c);
        Assert.Equal(
            HttpStatusCode.OK,
            (
                await c.PostAsJsonAsync(
                    $"/api/reports/{r}/documents/{d}/groups",
                    new GroupCommand(
                        3,
                        "regions",
                        [first],
                        [new(2, 0, 0, .25m, .25m)],
                        Reason: "Tight crop without available field boxes"
                    )
                )
            ).StatusCode
        );
        var cropped = (await View(c, r, d))
            .GetProperty("review")
            .GetProperty("candidates")
            .EnumerateArray()
            .Single(g => g.GetProperty("id").GetGuid() == first);
        Assert.Empty(cropped.GetProperty("fields").EnumerateObject());
    }

    [Fact]
    public async Task AdministrativeOcrRetryPreservesTheFailedJobAndAttemptHistory()
    {
        await using var f = new Factory();
        await f.Seed();
        var (r, d) = await Fixture(f, 1);
        Guid job;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var failed = new Job
            {
                Kind = "OcrReport",
                Json = d.ToString(),
                State = "Failed",
                Attempts = 5,
                FailureCode = "processing_failed",
                CompletedAt = DateTime.UtcNow,
            };
            db.Jobs.Add(failed);
            await db.SaveChangesAsync();
            job = failed.Id;
        }
        var admin = await Login(f, "admin");
        Key(admin);
        var response = await admin.PostAsJsonAsync(
            $"/api/admin/jobs/{job}/retry",
            new ReasonInput("Retry after provider recovery")
        );
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var next = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Assert.NotEqual(job, next);
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<Db>();
            var old = await db.Jobs.SingleAsync(j => j.Id == job);
            Assert.Equal(5, old.Attempts);
            Assert.Equal("Retried", old.State);
            Assert.NotNull(old.CompletedAt);
            Assert.Equal("Pending", (await db.Jobs.SingleAsync(j => j.Id == next)).State);
        }
        Key(admin);
        Assert.Equal(
            HttpStatusCode.UnprocessableEntity,
            (await admin.PostAsJsonAsync($"/api/admin/jobs/{job}/retry", new ReasonInput("Duplicate retry"))).StatusCode
        );
    }
}
