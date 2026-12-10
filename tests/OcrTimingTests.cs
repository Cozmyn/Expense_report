using System.Text.Json;
using Decont;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace Decont.Tests;

[CollectionDefinition("OCR timing process state", DisableParallelization = true)]
public sealed class OcrTimingProcessStateCollection { }

[Collection("OCR timing process state")]
public class OcrTimingTests
{
    [Fact]
    public async Task FlagsPreserveParserAdapterAndNoRetryResult()
    {
        const string marker = "SYNTHETIC_TEST_MARKER";
        const string flag = "OCR_TIMING_LOGS";
        var prior = Environment.GetEnvironmentVariable(flag);
        var output = Console.Out;
        using var log = new StringWriter();
        Console.SetOut(log);
        try
        {
            async Task<string> Snapshot(string mode)
            {
                Environment.SetEnvironmentVariable(flag, mode);
                var page = new OcrPage(1,
                    marker + "\nFACTURA NR TEST-1\nDATA EMITERII 15.01.2026\nTOTAL 10.00 RON");
                var parsed = ReceiptParser.Parse([page], null);
                Assert.Single(parsed.Candidates);
                var recovered = await DocumentOrientation.Recover(page, "unused.png",
                    new ConfigurationBuilder().Build(), CancellationToken.None, singleRegion: true);
                var converted = PaddleOcrClient.ConvertResult(1, JsonSerializer.Serialize(new
                {
                    width = 100, height = 100,
                    words = new[] { new { text = marker, x = .1, y = .1, width = .5, height = .1, confidence = .9 } },
                }));
                return JsonSerializer.Serialize(new { parsed, recovered, converted });
            }

            var baseline = await Snapshot("off");
            Assert.Empty(log.ToString());
            foreach (var mode in new[] { "shadow", "on", "1" })
            {
                log.GetStringBuilder().Clear();
                Assert.Equal(baseline, await Snapshot(mode));
                Assert.DoesNotContain(marker, log.ToString());
                var events = log.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries)
                    .Select(line => JsonSerializer.Deserialize<JsonElement>(line)).ToList();
                Assert.All(events, e => Assert.Equal(2, e.GetProperty("schemaVersion").GetInt32()));
                var rotation = Assert.Single(events.Where(e =>
                    e.GetProperty("event").GetString() == "ocr_orientation_timing"));
                Assert.Equal(0, rotation.GetProperty("rotationAttempts").GetInt32());
                Assert.Equal(0, rotation.GetProperty("rotationRankWins").GetInt32());
                Assert.Contains(events, e => e.TryGetProperty("stage", out var stage) && stage.GetString() == "Parser");
                Assert.Contains(events, e => e.TryGetProperty("stage", out var stage) && stage.GetString() == "ClientConvert");
            }

            log.GetStringBuilder().Clear();
            Assert.Equal(baseline, await Snapshot(marker));
            Assert.DoesNotContain(marker, log.ToString());
            Assert.Equal("INVALID_TIMING_MODE", JsonSerializer.Deserialize<JsonElement>(log.ToString())
                .GetProperty("code").GetString());
        }
        finally
        {
            Environment.SetEnvironmentVariable(flag, prior);
            Console.SetOut(output);
        }
    }
}
