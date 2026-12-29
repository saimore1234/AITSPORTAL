using System.Data;
using System.Net;
using System.Net.Http.Json;
using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using SAPB1.Api.DTOs.Customers;
using SAPB1.Api.DTOs.Items;
using SAPB1.Api.Interfaces;
using SAPB1.Api.Services.Erp;
using Xunit;

public class ErpMasterProvisionerTests
{
    sealed class Context : ICompanyContext, IPortalConnectionFactory
    {
        public string CompanyCode => "AOPL";
        public string Username => "test";
        public IDbConnection CreateConnection() => throw new InvalidOperationException("No database access in these tests.");
    }

    public class Source : DispatchProxy
    {
        protected override object? Invoke(MethodInfo? method, object?[]? args) => method!.Name switch
        {
            "GetCustomerByCardCodeAsync" => Task.FromResult<CustomerDetailDto?>(new() { CardCode = "C00730", CardName = "Kantesh Mulage", Active = true, GroupName = "Commercial", Territory = "India" }),
            "GetItemByCodeAsync" => Task.FromResult<ItemDetailDto?>(new() { ItemCode = args![0]!.ToString()!, ItemName = "Finished item", Active = true, InventoryItem = true, ItemGroup = "Finished Goods", InventoryUom = "Nos" }),
            _ => throw new NotSupportedException()
        };
    }

    sealed class Fake : HttpMessageHandler, IHttpClientFactory
    {
        public int ItemQueries;
        public HttpClient CreateClient(string name) => new(this, false);
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var uri = request.RequestUri!;
            object response;
            if (uri.AbsolutePath.EndsWith("getdoctype"))
            {
                var type = System.Web.HttpUtility.ParseQueryString(uri.Query)["doctype"]!;
                response = new { docs = new[] { new { name = type, fields = Array.Empty<object>() } } };
            }
            else
            {
                var q = System.Web.HttpUtility.ParseQueryString(uri.Query);
                using var json = JsonDocument.Parse(q["filters"]!);
                var operand = json.RootElement[0][2];
                if (operand.ValueKind == JsonValueKind.Array)
                {
                    ItemQueries++;
                    response = new { data = operand.EnumerateArray().Select(x => new { name = x.GetString() }).ToArray() };
                }
                else response = new { data = new[] { new { name = operand.GetString() } } };
            }
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(response) });
        }
    }

    static (ErpMasterProvisioner Masters, ErpNextGateway Gateway, ErpSite Site, Fake Http) Setup()
    {
        var ctx = new Context();
        var keys = new EphemeralDataProtectionProvider();
        var http = new Fake();
        var gw = new ErpNextGateway(ctx, ctx, keys, http, new MemoryCache(new MemoryCacheOptions()));
        var origin = "https://erp.example.invalid";
        var token = keys.CreateProtector("Portal.ErpNext.v1", "AOPL", origin, "test").Protect("key:secret");
        var site = new ErpSite(origin, "test", "Demo Co", token, true, "ReadWrite");
        var source = DispatchProxy.Create<ISapB1Service, Source>();
        return (new(source, gw, new ErpSyncEngine(ctx, gw), new ConfigurationBuilder().Build()), gw, site, http);
    }

    [Fact]
    public async Task PreparesCustomerAndStockItemWithoutWriting()
    {
        var (masters, _, site, _) = Setup();
        var customer = await masters.Prepare(site, "Customer", "C00730", default);
        Assert.Equal("customer-master", customer.Kind);
        Assert.Equal("Kantesh Mulage", customer.Fields.GetProperty("customer_name").GetString());
        Assert.Equal("India", customer.Fields.GetProperty("territory").GetString());
        var item = await masters.Prepare(site, "Item", "FG0200823", default);
        Assert.Equal("FG0200823", item.Fields.GetProperty("item_code").GetString());
        Assert.Equal(1, item.Fields.GetProperty("is_stock_item").GetInt32());
    }

    [Fact]
    public async Task ItemLookupChecksEveryBatch()
    {
        var (_, gateway, site, http) = Setup();
        var codes = Enumerable.Range(0, 205).Select(i => "ITEM" + i).ToArray();
        var found = await gateway.ExistingItems(site, codes, default);
        Assert.Equal(205, found.Count);
        Assert.Equal(3, http.ItemQueries);
    }
}
