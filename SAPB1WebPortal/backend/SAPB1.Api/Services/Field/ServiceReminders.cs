using System.Data;
using Dapper;

namespace SAPB1.Api.Services.Field;

/// <summary>
/// One place that decides whether a customer may be messaged and queues the message through the normal outbox. Only a customer who gave WhatsApp consent, or who raised the call
/// themselves, is ever messaged; the company's messaging switches are applied inside <see cref="ServiceDelivery.Enqueue"/>. A dedupe key makes a repeat harmless.
/// </summary>
public static class CustomerNotify
{
    public static bool ForVisit(ServiceDelivery delivery, IDbConnection db, IDbTransaction tx, string company, int visitId, string eventName, string text, string? dedupeKey = null)
    {
        var who = db.QuerySingleOrDefault(@"SELECT v.RaisedBy,cu.WhatsAppConsent consent,COALESCE(v.ContactPhone,s.WhatsApp,cu.WhatsApp) phone,s.Phone sms
            FROM dbo.SvcVisits v JOIN dbo.SvcCustomers cu ON cu.Company=v.Company AND cu.Name=v.Customer
            LEFT JOIN dbo.SvcSites s ON s.Company=cu.Company AND s.CustomerId=cu.Id AND s.Code=v.Code
            WHERE v.Company=@company AND v.Id=@visitId", new { company, visitId }, tx);
        if (who == null || who.phone == null || !((bool)who.consent || (string?)who.RaisedBy == "Customer")) return false;
        return delivery.Enqueue(db, tx, company, visitId, (string)who.phone, "Customer", eventName, text, null, (string?)who.sms, dedupeKey);
    }
}

public record ReminderResult(int VisitReminders, int PreventiveReminders, int FeedbackRequests, int AmcReminders);

/// <summary>
/// Scheduled customer messages: a reminder the day before a visit, a heads-up a week before preventive maintenance, a feedback request after closure, and AMC expiry reminders.
/// Each is queued at most once (dedupe key) and only for consenting customers. Safe to run as often as wanted; the hosted worker runs it every 30 minutes.
/// </summary>
public sealed class ServiceReminders(ServiceDelivery delivery)
{
    public ReminderResult Run(string? company = null, DateTime? today = null)
    {
        var day = (today ?? DateTime.UtcNow).Date;
        using var db = delivery.Connect();
        db.Open();
        int visits = 0, prev = 0, feedback = 0, amc = 0;
        var p = new { company, day };

        // the day before (or the day of) a visit that has not started
        foreach (var v in db.Query(@"SELECT Id,Company,Number,VisitDate FROM dbo.SvcVisits WHERE Active=1 AND State IN ('Planned','Assigned') AND VisitDate BETWEEN @day AND DATEADD(day,1,@day) AND (@company IS NULL OR Company=@company)", p).ToList())
            using (var tx = db.BeginTransaction())
            {
                var d = (DateTime)v.VisitDate;
                if (CustomerNotify.ForVisit(delivery, db, tx, (string)v.Company, (int)v.Id, "VisitReminder",
                    $"{(string)v.Number}: your service visit is on {d:dd MMM yyyy}. Open your service portal to confirm the date or ask for another.", $"VR:{(int)v.Id}:{d:yyyyMMdd}")) visits++;
                tx.Commit();
            }
        // preventive maintenance: a week of notice
        foreach (var v in db.Query(@"SELECT Id,Company,Number,VisitDate FROM dbo.SvcVisits WHERE Active=1 AND Kind='Preventive' AND State IN ('Planned','Assigned') AND VisitDate BETWEEN DATEADD(day,2,@day) AND DATEADD(day,7,@day) AND (@company IS NULL OR Company=@company)", p).ToList())
            using (var tx = db.BeginTransaction())
            {
                var d = (DateTime)v.VisitDate;
                if (CustomerNotify.ForVisit(delivery, db, tx, (string)v.Company, (int)v.Id, "PmReminder",
                    $"Scheduled maintenance {(string)v.Number} is due on {d:dd MMM yyyy}. Please confirm the date or ask for another in your service portal.", $"PM7:{(int)v.Id}:{d:yyyyMMdd}")) prev++;
                tx.Commit();
            }
        // feedback after closure, once, for a week
        foreach (var v in db.Query(@"SELECT v.Id,v.Company,v.Number FROM dbo.SvcVisits v WHERE v.Active=1 AND v.State='Closed' AND v.ClosedAt>=DATEADD(day,-7,@day) AND (@company IS NULL OR v.Company=@company)
            AND NOT EXISTS(SELECT 1 FROM dbo.SvcFeedback f WHERE f.Company=v.Company AND f.VisitId=v.Id)", p).ToList())
            using (var tx = db.BeginTransaction())
            {
                if (CustomerNotify.ForVisit(delivery, db, tx, (string)v.Company, (int)v.Id, "FeedbackRequest",
                    $"Thank you. Please rate service visit {(string)v.Number} in your service portal. It takes a few seconds.", $"FB:{(int)v.Id}")) feedback++;
                tx.Commit();
            }
        // AMC contracts ending within 30 days (and again within 7)
        foreach (var c in db.Query(@"SELECT c.Id,c.Company,c.AmcNumber,c.EndDate,DATEDIFF(day,@day,c.EndDate) DaysLeft,cu.WhatsAppConsent Consent,COALESCE(s.WhatsApp,cu.WhatsApp) Phone
            FROM dbo.SvcAmcContracts c JOIN dbo.SvcCustomers cu ON cu.Company=c.Company AND cu.Id=c.CustomerId
            LEFT JOIN dbo.SvcSites s ON s.Company=c.Company AND s.CustomerId=c.CustomerId AND s.Code=c.SiteCode
            WHERE c.Status IN ('Active','Approved') AND c.EndDate BETWEEN @day AND DATEADD(day,30,@day) AND (@company IS NULL OR c.Company=@company)", p).ToList())
        {
            if (!(bool)c.Consent || c.Phone == null) continue;
            int left = (int)c.DaysLeft; var end = (DateTime)c.EndDate;
            using var tx = db.BeginTransaction();
            if (delivery.Enqueue(db, tx, (string)c.Company, 0, (string)c.Phone, "Customer", "AmcRenewal",
                    $"Your AMC {(string)c.AmcNumber} ends on {end:dd MMM yyyy}. Please contact us to renew.", null, null, $"{(left <= 7 ? "AMC7" : "AMC30")}:{(int)c.Id}:{end:yyyyMMdd}"))
            {
                amc++;
                db.Execute("UPDATE dbo.SvcAmcContracts SET RenewalReminderAt=SYSUTCDATETIME() WHERE Company=@co AND Id=@id", new { co = (string)c.Company, id = (int)c.Id }, tx);
            }
            tx.Commit();
        }
        return new ReminderResult(visits, prev, feedback, amc);
    }
}

public sealed class ServiceReminderWorker(IServiceScopeFactory scopes, ILogger<ServiceReminderWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(30));
        do
        {
            try { using var scope = scopes.CreateScope(); scope.ServiceProvider.GetRequiredService<ServiceReminders>().Run(); }
            catch (Exception ex) { log.LogError("Service reminders failed ({Kind})", ex.GetType().Name); }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
