using System.Text.Json;
using SAPB1.Api.Services.Erp;
using Xunit;

namespace SAPB1.Api.Tests;

public class ManufacturingTransferFlowTests
{
    [Theory]
    [InlineData("Work Order", "Material Transfer for Manufacture", """{"transfer_material_against":"Job Card","operations":[{}],"skip_transfer":0}""", true)]
    [InlineData("Work Order", "Material Transfer for Manufacture", """{"transfer_material_against":"Work Order","operations":[{}],"skip_transfer":0}""", false)]
    [InlineData("Job Card", "Stock Entry", """{"items":[{"item_code":"RM1","required_qty":10}]}""", false)]
    [InlineData("Job Card", "Stock Entry", """{"items":[]}""", true)]
    [InlineData("Work Order", "Material Transfer for Manufacture", """{"skip_transfer":1}""", true)]
    public void SelectsTransferPath(string source, string action, string json, bool blocked)
    {
        using var doc = JsonDocument.Parse(json);
        Assert.Equal(blocked, ManufacturingTransferRules.Validate(source, action, doc.RootElement) != null);
    }
}