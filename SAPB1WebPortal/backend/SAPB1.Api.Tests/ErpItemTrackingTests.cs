using System.Text.Json;
using SAPB1.Api.Services.Erp;
using Xunit;

public class ErpItemTrackingTests
{
    static ErpMeta Meta()
    {
        static ErpField F(string key, string type) =>
            new(key, key, type, "", "", false, false, false, "", "", false, "", "", 0);
        return new ErpMeta("Item", false, "", "", [
            F("is_stock_item", "Check"), F("has_batch_no", "Check"),
            F("has_serial_no", "Check"), F("item_name", "Data")
        ], [], [], null);
    }

    [Fact]
    public void ExistingItemOmitsUnchangedTrackingFlags()
    {
        var remote = JsonSerializer.SerializeToElement(new { is_stock_item = 1, has_batch_no = 0, has_serial_no = false });
        var input = JsonSerializer.SerializeToElement(new { is_stock_item = true, has_batch_no = "0", has_serial_no = 0, item_name = "Updated" });
        var body = ErpPayload.Build(Meta(), input, false, "", remote, null, null);
        Assert.Single(body);
        Assert.Equal("Updated", body["item_name"]);
    }

    [Fact]
    public void ActualChangesAndNewItemFlagsArePreserved()
    {
        var remote = JsonSerializer.SerializeToElement(new { is_stock_item = 1, has_batch_no = 0 });
        var input = JsonSerializer.SerializeToElement(new { is_stock_item = 1, has_batch_no = 1 });
        var update = ErpPayload.Build(Meta(), input, false, "", remote, null, null);
        Assert.False(update.ContainsKey("is_stock_item"));
        Assert.Equal(1, update["has_batch_no"]);
        var create = ErpPayload.Build(Meta(), input, true, "", null, null, null);
        Assert.Equal(1, create["is_stock_item"]);
        Assert.Equal(1, create["has_batch_no"]);
    }
}
