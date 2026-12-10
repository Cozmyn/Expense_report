using Microsoft.EntityFrameworkCore;

namespace Decont;

public record ReceiptCountCommand(long Version, int Count, string? Reason = null);

/// <summary>Explicit receipt count, with whole-document evidence for manual
/// slots instead of invented coordinates. Group IDs remain idempotent.</summary>
public static class ReceiptCountReview
{
    public const string Mode = "Counted";
    public const string EventType = "ReceiptCountConfirmed";
    public const string SlotPrefix = "counted-manual:";
    public record Evidence(int Count, Guid[] Groups);

    public static bool WholeDocument(DocumentGroup group) =>
        group.SourceKey.StartsWith(SlotPrefix, StringComparison.Ordinal);

    public static async Task<Evidence?> Latest(Db db, Guid document)
    {
        var entry = await db.DocumentEvents.AsNoTracking()
            .Where(e => e.DocumentId == document && e.Type == EventType)
            .OrderByDescending(e => e.Created).ThenByDescending(e => e.Id).FirstOrDefaultAsync();
        return entry == null ? null : Serialization.Read<Evidence>(entry.Payload);
    }

    // Stable across individual saves, never across a replaced/removed slot.
    public static int? ValidCount(Evidence? evidence, IEnumerable<DocumentGroup> groups)
    {
        if (evidence == null || evidence.Count < 1 || evidence.Count > 50 ||
            evidence.Groups == null || evidence.Groups.Length != evidence.Count ||
            evidence.Groups.Distinct().Count() != evidence.Count) return null;
        return groups.Where(OcrReviews.Active).Select(g => g.Id).ToHashSet().SetEquals(evidence.Groups)
            ? evidence.Count : null;
    }

    public static bool Reliable(OcrResult extraction, DocumentReview review, List<DocumentGroup> groups, int count)
    {
        if (extraction.Candidates.Count != count || groups.Count != count ||
            extraction.Pages.Any(p => p.Error != null || p.BoundaryReview) ||
            OcrReviews.Unassigned(review, groups).Length > 0 ||
            groups.Any(g => Serialization.Read<List<string>>(g.Warnings).Any(w =>
                w.StartsWith("MULTIPLE_SECTIONS_SINGLE:") || w.StartsWith("BOUNDARY_REVIEW:")))) return false;
        for (int i = 0; i < groups.Count; i++)
            for (int j = i + 1; j < groups.Count; j++)
                if (OcrReviews.Regions(groups[i]).Any(a => OcrReviews.Regions(groups[j]).Any(b => OcrReviews.Overlap(a, b))))
                    return false;
        return true;
    }

    // An explicitly confirmed one-page, one-candidate receipt can keep
    // editable suggestions even if paper boundaries were uncertain. This is
    // NOT a reliable geometric assignment and must never train a template.
    internal static bool CanRetainSingleSuggestion(OcrResult extraction, DocumentReview review, List<DocumentGroup> groups)
        => review.PageCount == 1 && extraction.Pages.Count == 1
            && extraction.Pages[0].Error == null && !string.IsNullOrWhiteSpace(extraction.Pages[0].Text)
            && extraction.Candidates.Count == 1 && groups.Count == 1
            && extraction.Pages[0].DetectedRegions is not { Count: > 1 }
            && !extraction.Candidates[0].Warnings.Any(w => w.StartsWith("MULTIPLE_SECTIONS_SINGLE:"))
            && groups[0].ExpenseId == null && groups[0].State == "ReviewRequired"
            && groups[0].CorrectedExpense == null
            && OcrReviews.Regions(groups[0]).All(r => r.Page == extraction.Pages[0].Number)
            && !Serialization.Read<List<string>>(groups[0].Warnings).Any(w => w.StartsWith("MULTIPLE_SECTIONS_SINGLE:"));

    // A higher count is not evidence that previously ambiguous regions are
    // separate receipts. Retain safe groups and already manual slots only;
    // otherwise use the existing protected count-replacement path.
    static bool CanAppendSlots(OcrResult extraction, List<DocumentGroup> active)
    {
        var geometric = active.Where(g => !WholeDocument(g)).ToList();
        foreach (var group in geometric)
        {
            var regions = OcrReviews.Regions(group);
            if (regions.Count == 0 || Serialization.Read<List<string>>(group.Warnings).Any(w =>
                    w.StartsWith("MULTIPLE_SECTIONS_SINGLE:") || w.StartsWith("BOUNDARY_REVIEW:"))
                || regions.Any(r => !extraction.Pages.Any(p => p.Number == r.Page && p.Error == null &&
                    !p.BoundaryReview && p.FailureReason == null))) return false;
        }
        for (int i = 0; i < geometric.Count; i++)
            for (int j = i + 1; j < geometric.Count; j++)
                if (OcrReviews.Regions(geometric[i]).Any(a =>
                    OcrReviews.Regions(geometric[j]).Any(b => OcrReviews.Overlap(a, b)))) return false;
        return true;
    }

    public static void Map(RouteGroupBuilder api)
    {
        api.MapPost("/reports/{id:guid}/documents/{document:guid}/receipt-count",
            async (Guid id, Guid document, ReceiptCountCommand input, Db db, Reports svc, HttpContext c) =>
                await Api.Atomic(db, c, input, async () =>
                {
                    var report = await svc.Version(id, input.Version, c.User);
                    OcrAccess.RequireIntake(report, c.User, Mode);
                    svc.Edit(report, c.User, input.Reason);
                    var source = report.Attachments.SingleOrDefault(a => a.Id == document && !a.Archived);
                    Guard.Require(source != null && source.Capture && source.ReceiptMode == Mode && source.Scan == "Clean",
                        "source", "Documentul OCR nu este disponibil sau verificat.",
                        "The OCR document is unavailable or unscanned.", 409);
                    var review = await db.DocumentReviews.SingleOrDefaultAsync(r => r.Id == document && r.ReportId == id);
                    Guard.Require(review != null, "ocr_pending",
                        "Așteaptă OCR sau pornește verificarea manuală.", "Wait for OCR or start manual review.", 409);
                    var groups = await db.DocumentGroups.Where(g => g.BundleId == document).ToListAsync();
                    var active = groups.Where(OcrReviews.Active).ToList();
                    var retained = active.Where(g => g.ExpenseId != null || g.State == "Verified").ToList();
                    Guard.Require(input.Count >= Math.Max(1, retained.Count) && input.Count <= 50 &&
                        input.Count - retained.Count <= 50 - report.Lines.Count(l => !l.Archived),
                        "receipt_count", "Numărul trebuie să includă bonurile salvate și să respecte limita de 50 pe decont.",
                        "The count must include saved receipts and stay within the 50-expense report limit.");
                    var previous = await Latest(db, document);
                    var attempt = await db.ExtractionAttempts.Where(a => a.BundleId == document)
                        .OrderByDescending(a => a.Created).ThenByDescending(a => a.Id).FirstOrDefaultAsync();
                    var extraction = Serialization.Read<OcrResult>(attempt?.Json ?? review!.OriginalExtraction);
                    var before = active.Select(g => new { g.Id, g.State }).ToList();
                    // When the user confirms a larger count than the currently
                    // active OCR groups, keep those suggestions and add only
                    // the missing whole-document manual slots. The OCR groups
                    // remain editable and their values are not copied elsewhere.
                    var addMissingSlots = input.Count > active.Count && CanAppendSlots(extraction, active);
                    var keep = addMissingSlots || ValidCount(previous, groups) == input.Count ||
                        (previous == null && Reliable(extraction, review!, active, input.Count));
                    if (!keep && previous == null && input.Count == 1 && CanRetainSingleSuggestion(extraction, review!, active))
                    {
                        // Same group, same suggestions and human selections.
                        // Whole-document scope avoids claiming precise receipt
                        // geometry; all financial validation still happens on save.
                        var group = active[0];
                        group.SourceKey = SlotPrefix + Guid.NewGuid().ToString("N") + ":01";
                        group.Regions = Serialization.Write(new[] { new SourceRegion(1) });
                        var warnings = Serialization.Read<List<string>>(group.Warnings);
                        warnings.Add("Numărul de bonuri a fost confirmat manual. Verifică toate valorile propuse pe original. / Receipt count was confirmed manually. Check every suggested value against the original.");
                        group.Warnings = Serialization.Write(warnings.Distinct().ToList());
                        keep = true;
                    }
                    if (!keep)
                    {
                        var pending = active.Where(g => !retained.Contains(g)).ToList();
                        var keepManual = pending.Count == input.Count - retained.Count && pending.All(WholeDocument);
                        // Never silently erase a saved draft when changing the count.
                        Guard.Require(keepManual || !pending.Any(g => g.CorrectedExpense != null),
                            "receipt_count_drafts", "Există ciorne salvate. Finalizează-le înainte de a schimba numărul.",
                            "Saved drafts exist. Finish them before changing the count.", 409);
                        if (!keepManual)
                        {
                            foreach (var group in pending) group.State = "CountReplaced";
                            var parents = pending.Select(g => g.Id).ToList();
                            active = retained.ToList();
                            // Full-page references are evidence scope, not receipt coordinates.
                            // No OCR field or tax data is copied into these slots.
                            var regions = Serialization.Write(Enumerable.Range(1, review!.PageCount)
                                .Select(page => new SourceRegion(page)).ToList());
                            var batch = Guid.NewGuid().ToString("N");
                            for (int n = retained.Count + 1; n <= input.Count; n++)
                            {
                                var slot = new DocumentGroup
                                {
                                    BundleId = document,
                                    SourceKey = SlotPrefix + batch + ":" + n.ToString("D2"),
                                    Regions = regions,
                                    Parents = Serialization.Write(parents),
                                    Warnings = Serialization.Write(new[] {
                                        "Completează manual din documentul original. / Enter manually from the original document." }),
                                };
                                db.DocumentGroups.Add(slot);
                                active.Add(slot);
                            }
                        }
                    }
                    else if (addMissingSlots)
                    {
                        var parents = active.Select(g => g.Id).ToList();
                        // Whole-document references are evidence scope, never
                        // estimated receipt boundaries. New slots carry no OCR
                        // fields or taxes, so the recognized groups stay intact.
                        var regions = Serialization.Write(Enumerable.Range(1, review!.PageCount)
                            .Select(page => new SourceRegion(page)).ToList());
                        var batch = Guid.NewGuid().ToString("N");
                        for (int n = active.Count + 1; n <= input.Count; n++)
                        {
                            var slot = new DocumentGroup
                            {
                                BundleId = document,
                                SourceKey = SlotPrefix + batch + ":" + n.ToString("D2"),
                                Regions = regions,
                                Parents = Serialization.Write(parents),
                                Warnings = Serialization.Write(new[] {
                                    "Completează manual din documentul original. / Enter manually from the original document." }),
                            };
                            db.DocumentGroups.Add(slot);
                            active.Add(slot);
                        }
                    }
                    var evidence = new Evidence(input.Count, active.Select(g => g.Id).ToArray());
                    DocumentEvents.Emit(db, id, document, EventType, Reports.Actor(c.User),
                        report.Version.ToString(), evidence);
                    Reports.Touch(report);
                    svc.Log(c.User, id, document.ToString(), EventType,
                        new { detected = extraction.Candidates.Count, groups = before, previous },
                        new { evidence.Count, evidence.Groups, manualSlots = active.Count(WholeDocument) },
                        input.Reason ?? "User confirmed the total receipt count after visual review");
                    return Api.View(report);
                }));
    }
}
