using MailKit.Net.Smtp;
using MailKit.Security;
using MimeKit;
using Microsoft.EntityFrameworkCore;

namespace Decont;

// SMTP credentials remain deployment secrets. The Admin page never returns
// the password or changes the host to which an existing secret is sent.
public static class EmailAdministration
{
    static bool Configured(IConfiguration config) =>
        !string.IsNullOrWhiteSpace(config["Smtp:Host"]) &&
        MailboxAddress.TryParse(config["Smtp:From"] ?? "", out _) &&
        (config.GetValue<int?>("Smtp:Port") ?? 587) is > 0 and <= 65535 &&
        (string.IsNullOrWhiteSpace(config["Smtp:Username"]) || !string.IsNullOrWhiteSpace(config["Smtp:Password"]));

    static void RequireConfiguration(IConfiguration config) =>
        Guard.Require(Configured(config), "smtp_configuration",
            "Configurează SMTP în fișierul de configurare al instalării înainte de test.",
            "Configure SMTP in the deployment configuration before testing.", 409);

    public static void Map(RouteGroupBuilder api)
    {
        var admin = api.MapGroup("/admin/email").RequireAuthorization(p => p.RequireRole("Admin"));
        admin.MapGet("", async (Db db, IConfiguration config, HttpContext c) =>
        {
            var actor = await db.Users.FindAsync(Reports.Actor(c.User));
            return new
            {
                host = config["Smtp:Host"] ?? "",
                port = config.GetValue<int?>("Smtp:Port") ?? 587,
                sender = config["Smtp:From"] ?? "",
                authentication = !string.IsNullOrWhiteSpace(config["Smtp:Username"]),
                passwordConfigured = !string.IsNullOrWhiteSpace(config["Smtp:Password"]),
                configured = Configured(config),
                managedByDeployment = true,
                security = "STARTTLS",
                baseUrl = config["Application:BaseUrl"] ?? "",
                testRecipient = actor?.Email ?? "",
                // Never return Json, subject/body, credentials, or raw provider errors.
                deliveries = await db.Jobs.AsNoTracking().Where(j => j.Kind == "Email")
                    .OrderByDescending(j => j.Due).Take(50)
                    .Select(j => new { j.Id, j.State, j.Due, j.CompletedAt, j.Attempts, j.FailureCode })
                    .ToListAsync()
            };
        });
        admin.MapPost("/test-connection", async (ReasonInput i, Db db, Reports svc, HttpContext c, IConfiguration config) =>
        {
            Guard.Reason(i.Reason);
            RequireConfiguration(config);
            bool connected = false;
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(c.RequestAborted);
            timeout.CancelAfter(TimeSpan.FromSeconds(12));
            using var smtp = new SmtpClient();
            try
            {
                await smtp.ConnectAsync(config["Smtp:Host"]!, config.GetValue<int?>("Smtp:Port") ?? 587,
                    SecureSocketOptions.StartTls, timeout.Token);
                if (config["Smtp:Username"] is string username && !string.IsNullOrWhiteSpace(username))
                    await smtp.AuthenticateAsync(username, config["Smtp:Password"]!, timeout.Token);
                connected = smtp.IsConnected && smtp.IsSecure;
                await smtp.DisconnectAsync(true, timeout.Token);
            }
            catch (OperationCanceledException) when (c.RequestAborted.IsCancellationRequested) { throw; }
            catch (Exception) { connected = false; } // Do not expose SMTP replies or credentials.
            svc.Log(c.User, null, "Email", "SmtpConnectionTested", after: new { connected }, reason: i.Reason);
            await db.SaveChangesAsync(c.RequestAborted);
            return Results.Ok(new { connected });
        });
        admin.MapPost("/test-message", async (ReasonInput i, Db db, Reports svc, HttpContext c, IConfiguration config) =>
            await Api.Atomic(db, c, i, async () =>
            {
                Guard.Reason(i.Reason);
                RequireConfiguration(config);
                var actor = await db.Users.FindAsync(Reports.Actor(c.User));
                Guard.Require(actor != null && MailboxAddress.TryParse(actor.Email ?? "", out _),
                    "test_recipient", "Contul administratorului nu are o adresă de e-mail validă.",
                    "The administrator account has no valid email address.", 409);
                // One explicitly requested, idempotent test message to the
                // authenticated administrator's own configured address.
                var job = new Job { Kind = "Email", Json = Serialization.Write(new
                {
                    to = actor!.Email,
                    subject = "DECONT — e-mail de test / test email",
                    text = "Mesaj de test solicitat de administrator. / Test message requested by the administrator."
                }) };
                db.Jobs.Add(job);
                svc.Log(c.User, null, job.Id.ToString(), "SmtpTestQueued", after: new { job.Id, job.State }, reason: i.Reason);
                return new { job.Id, job.State };
            }));
    }
}
