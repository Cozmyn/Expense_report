using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace Decont;

// A single persisted administrative setting. Snapshot once per OCR operation,
// never mutate process environment variables or share a mutable mode between jobs.
public static class OcrRuntimeSettings
{
    const string RowId = "system:ocr-runtime-mode:v1";
    const string Owner = "$system:ocr";
    const string Key = "ocr-runtime-mode";
    static readonly AsyncLocal<string?> ActiveMode = new();
    public static string? Current => ActiveMode.Value;

    public record Setting(string Mode, string Source);
    public record Update(string Mode, string ExpectedMode, string Reason);

    static bool Valid(string? mode) => mode is "off" or "shadow" or "on";

    // A literal reserved ID is disjoint from the normal per-user preference
    // API's SHA256-derived IDs. No schema, financial master or user record change.
    static Setting Decode(Preference? row)
    {
        if (row == null) return new("on", "default");
        if (row.UserId != Owner || row.Key != Key) return new("off", "invalid");
        try
        {
            using var json = JsonDocument.Parse(row.Json);
            if (json.RootElement.TryGetProperty("mode", out var value)
                && value.ValueKind == JsonValueKind.String && Valid(value.GetString()))
                return new(value.GetString()!, "saved");
        }
        catch (JsonException) { }
        catch (InvalidOperationException) { }
        return new("off", "invalid");
    }

    public static async Task<Setting> Read(Db db, CancellationToken ct = default) =>
        Decode(await db.Preferences.AsNoTracking().SingleOrDefaultAsync(p => p.Id == RowId, ct));

    // An absent setting is the owner-approved ON default. An unreadable or
    // corrupt setting is OFF, never accidentally ON. Cancellation propagates.
    public static async Task<string> ForOperation(Db db, CancellationToken ct = default)
    {
        try
        {
            var setting = await Read(db, ct);
            if (setting.Source != "invalid") return setting.Mode;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            ct.ThrowIfCancellationRequested();
        }
        try
        {
            Console.WriteLine(JsonSerializer.Serialize(new { @event = "ocr_runtime_mode",
                schemaVersion = 1, code = "OCR_RUNTIME_MODE_UNAVAILABLE" }));
        }
        catch (Exception) { }
        return "off";
    }

    // Enter synchronously in the caller, after awaiting the database read.
    // AsyncLocal is scoped to the current execution context; disposal restores
    // the prior value even on cancellation/error.
    public static IDisposable Enter(string mode)
    {
        var previous = Current;
        ActiveMode.Value = Valid(mode) ? mode : "off";
        return new Restore(previous);
    }

    sealed class Restore(string? previous) : IDisposable
    {
        bool disposed;
        public void Dispose()
        {
            if (disposed) return;
            ActiveMode.Value = previous;
            disposed = true;
        }
    }

    public static void Map(RouteGroupBuilder admin)
    {
        // This group already requires the Admin role. All mutations use the
        // existing CSRF, idempotency, serializable transaction and audit path.
        admin.MapGet("/ocr-runtime-mode", async (Db db, HttpContext c) =>
            await Read(db, c.RequestAborted));
        admin.MapPut("/ocr-runtime-mode", async (Update input, Db db, Reports svc, HttpContext c) =>
            await Api.Atomic(db, c, input, async () =>
            {
                Guard.Require(Valid(input.Mode) && Valid(input.ExpectedMode), "ocr_mode",
                    "Alege Oprit, Shadow sau Activ.", "Choose Off, Shadow or On.");
                Guard.Reason(input.Reason);
                var row = await db.Preferences.FindAsync(RowId);
                var before = Decode(row);
                Guard.Require(before.Mode == input.ExpectedMode, "ocr_mode_conflict",
                    "Modul OCR s-a schimbat. Actualizează setarea și încearcă din nou.",
                    "The OCR mode changed. Refresh the setting and retry.", 409);
                if (row == null)
                {
                    row = new Preference { Id = RowId, UserId = Owner, Key = Key };
                    db.Preferences.Add(row);
                }
                Guard.Require(row.UserId == Owner && row.Key == Key, "ocr_mode_storage",
                    "Setarea OCR nu poate fi modificată în siguranță.",
                    "The OCR setting cannot be safely changed.", 409);
                row.Json = Serialization.Write(new { mode = input.Mode });
                var after = new Setting(input.Mode, "saved");
                svc.Log(c.User, null, RowId, "OcrRuntimeModeChanged", before, after, input.Reason);
                return after;
            }));
    }
}
