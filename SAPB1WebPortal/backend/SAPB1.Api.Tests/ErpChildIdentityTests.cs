using System.Text.Json;
using SAPB1.Api.Services.Erp;
using Xunit;

public class ErpChildIdentityTests
{
    static ErpMeta Meta()
    {
        static ErpField F(string key, string type, string table = "") =>
            new(key, key, type, "", "", false, false, false, "", "", false, "", table, 0);
        return new ErpMeta("Sales Order", true, "", "", [
            F("items", "Table"), F("item_code", "Data", "items"), F("qty", "Float", "items")
        ], [], [], null);
    }
    [Fact]
    public void ReorderedAndNewRowsKeepOnlyTheirOwnRemoteFields()
    {
        var remote = JsonSerializer.SerializeToElement(new { items = new[] {
            new { name = "ROW-A", item_code = "A", custom_batch = "BATCH-A" },
            new { name = "ROW-B", item_code = "B", custom_batch = "BATCH-B" }
        }});
        var input = JsonSerializer.SerializeToElement(new { items = new object[] {
            new { name = "ROW-B", item_code = "B", qty = 3 },
            new { item_code = "C", qty = 1 }
        }});
        var body = ErpPayload.Build(Meta(), input, false, "", remote, null, null);
        var result = JsonSerializer.SerializeToElement(body).GetProperty("items");
        Assert.Equal("ROW-B", result[0].GetProperty("name").GetString());
        Assert.Equal("BATCH-B", result[0].GetProperty("custom_batch").GetString());
        Assert.False(result[1].TryGetProperty("name", out _));
        Assert.False(result[1].TryGetProperty("custom_batch", out _));
    }
    [Fact]
    public void UnknownAndDuplicateRowIdentitiesAreRejected()
    {
        var remote = JsonSerializer.SerializeToElement(new { items = new[] { new { name = "ROW-A", item_code = "A" } }});
        var input = JsonSerializer.SerializeToElement(new { items = new[] {
            new { name = "ROW-A", item_code = "A" }, new { name = "ROW-A", item_code = "A" },
            new { name = "OTHER-DOC", item_code = "B" }
        }});
        var error = Assert.Throws<ErpInvalid>(() => ErpPayload.Build(Meta(), input, false, "", remote, null, null));
        Assert.Equal(2, error.Issues.Count);
    }
}
