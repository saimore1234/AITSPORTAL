using SAPB1.Api.Services.Ppc;
using Xunit;

namespace SAPB1.Api.Tests;

public class ManufacturingTransferMappingTests
{
    [Theory]
    [InlineData("JobCard", false, "Job Card", 0)]
    [InlineData("WorkOrder", false, "Work Order", 0)]
    [InlineData("WorkOrder", true, "Work Order", 1)]
    public void WorkOrderCarriesTransferConfigurationToErpNext(string mode, bool skip, string against, int skipFlag)
    {
        var order = new PpcErpMapper.OrderRow(1, "FG-TEST", 10, "Portal", "B-TEST", "B-TEST", 1,
            "Finished", "WIP", "Stores", null, null, "Draft", true, skip, mode, 1);
        var fields = PpcErpMapper.WorkOrderFields(order, "BOM-TEST");
        Assert.Equal(against, fields.GetProperty("transfer_material_against").GetString());
        Assert.Equal(skipFlag, fields.GetProperty("skip_transfer").GetInt32());
        Assert.Equal("BOM-TEST", fields.GetProperty("bom_no").GetString());
        Assert.Equal("WIP", fields.GetProperty("wip_warehouse").GetString());
        Assert.Equal(10, fields.GetProperty("qty").GetInt32());
    }
}