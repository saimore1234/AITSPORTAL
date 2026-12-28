using Dapper;
using Microsoft.Data.SqlClient;
using SAPB1.Api.Interfaces;

namespace SAPB1.Api.Services.Erp;

/// <summary>
/// Background runner for "Automatic synchronisation". Per company with AutoSyncMinutes &gt; 0 and mode Read and Write it
/// (1) reconciles creates whose outcome was unknown and (2) retries TRANSIENT failures with back-off (max 5 tries).
/// It never sends new documents, never submits, and never retries validation rejections. Off by default (interval 0).
/// </summary>
public sealed class ErpAutoSyncService(IServiceScopeFactory scopes, IConfiguration config, ILogger<ErpAutoSyncService> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        if (!config.GetValue("ErpNext:AutoSyncRunner", true)) return;
        var lastRun = new Dictionary<string, DateTime>();
        while (!stop.IsCancellationRequested)
        {
            try { await Task.Delay(TimeSpan.FromSeconds(60), stop); } catch (OperationCanceledException) { return; }
            try
            {
                using var scope = scopes.CreateScope();
                var factory = scope.ServiceProvider.GetRequiredService<IPortalConnectionFactory>();
                using var db = factory.CreateConnection();
                var due = db.Query<(string Company, int Minutes)>("SELECT Company,AutoSyncMinutes FROM dbo.PortalErpNext WHERE Enabled=1 AND Mode='ReadWrite' AND AutoSyncMinutes>0").ToList();
                foreach (var (company, minutes) in due)
                {
                    if (lastRun.TryGetValue(company, out var t) && DateTime.UtcNow - t < TimeSpan.FromMinutes(minutes)) continue;
                    lastRun[company] = DateTime.UtcNow;
                    var ctx = new RunnerContext(company, factory);
                    var gw = new ErpNextGateway(ctx, ctx, scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.DataProtection.IDataProtectionProvider>(),
                        scope.ServiceProvider.GetRequiredService<IHttpClientFactory>(), scope.ServiceProvider.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>());
                    var n = await new ErpSyncEngine(ctx, gw).AutoRun(stop);
                    if (n > 0) log.LogInformation("ERPNext auto-sync for {Company}: {Count} record(s) processed", company, n);
                }
            }
            catch (OperationCanceledException) when (stop.IsCancellationRequested) { return; }
            catch (Exception e) { log.LogWarning(e, "ERPNext auto-sync pass failed"); }
        }
    }

    sealed class RunnerContext(string company, IPortalConnectionFactory f) : ICompanyContext, IPortalConnectionFactory
    {
        public string CompanyCode => company;
        public string Username => "erp-auto-sync";
        public System.Data.IDbConnection CreateConnection() => f.CreateConnection();
    }
}
