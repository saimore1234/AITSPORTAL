using System.Text.Json;
using SAPB1.Api.Services.Erp;
using Xunit;

namespace SAPB1.Api.Tests;

public class ManufacturingWritePolicyTests
{
    static ErpSite Site(string origin = "https://staging.example.com", string company = "Test Co") =>
        new(origin, "user", company, "token", true, "ReadWrite");

    [Fact]
    public void RequiresExplicitMatchingIsolatedConfiguration()
    {
        Assert.False(ManufacturingWritePolicy.Allows(Site(), "TEST", null, "Test Co", "TEST"));
        Assert.False(ManufacturingWritePolicy.Allows(Site(), "AOPL", "https://staging.example.com", "Test Co", "AOPL"));
        Assert.False(ManufacturingWritePolicy.Allows(Site(company: "AOPL"), "TEST", "https://staging.example.com", "AOPL", "TEST"));
        Assert.False(ManufacturingWritePolicy.Allows(Site(), "TEST", "https://other.example.com", "Test Co", "TEST"));
        Assert.False(ManufacturingWritePolicy.Allows(Site("https://gubbi.m.erpnext.com"), "TEST", "https://gubbi.m.erpnext.com", "Test Co", "TEST"));
        Assert.True(ManufacturingWritePolicy.Allows(Site(), "TEST", "https://staging.example.com", "Test Co", "TEST"));
    }

    [Fact]
    public void ConnectedTestOptInStillRequiresExactSiteAndCompany()
    {
        var site = Site("https://gubbi.m.erpnext.com", "Tint Tech Coatings Private Limited");
        Assert.True(ManufacturingWritePolicy.Allows(site, "AOPL", site.Origin, site.ExternalCompany, "AOPL", true));
        Assert.False(ManufacturingWritePolicy.Allows(site, "AOPL", "https://other.example.com", site.ExternalCompany, "AOPL", true));
        Assert.False(ManufacturingWritePolicy.Allows(site, "AOPL", site.Origin, "Other Company", "AOPL", true));
        Assert.False(ManufacturingWritePolicy.Allows(site, "AOPL", site.Origin, site.ExternalCompany, "OTHER", true));
    }
    [Theory]
    [InlineData("BOM")]
    [InlineData("Work Order")]
    [InlineData("Job Card")]
    [InlineData("Production Plan")]
    [InlineData("Stock Entry")]
    [InlineData("Quality Inspection")]
    public void ProtectsManufacturingDocuments(string type)
    {
        using var doc = JsonDocument.Parse("{}");
        Assert.True(ManufacturingWritePolicy.Protects(type, "erp:" + type, doc.RootElement));
    }

    [Fact]
    public void ProtectsLinkedMaterialRequests()
    {
        using var linked = JsonDocument.Parse("{\"work_order\":\"WO-1\"}");
        using var normal = JsonDocument.Parse("{}");
        Assert.True(ManufacturingWritePolicy.Protects("Material Request", "erp:Material Request", linked.RootElement));
        Assert.False(ManufacturingWritePolicy.Protects("Material Request", "erp:Material Request", normal.RootElement));
    }

    [Theory]
    [InlineData("{\"stock_entry_type\":\"Material Receipt\"}", false)]
    [InlineData("{\"purpose\":\"Material Issue\"}", false)]
    [InlineData("{\"purpose\":\"Material Transfer\"}", false)]
    [InlineData("{\"purpose\":\"Manufacture\"}", true)]
    [InlineData("{\"purpose\":\"Material Transfer for Manufacture\"}", true)]
    [InlineData("{\"purpose\":\"Material Transfer\",\"work_order\":\"WO-1\"}", true)]
    [InlineData("{\"purpose\":\"Material Receipt\",\"items\":[{\"job_card_item\":\"ROW-1\"}]}", true)]
    [InlineData("{\"stock_entry_type\":\"Material Receipt\",\"purpose\":\"Manufacture\"}", true)]
    [InlineData("{}", true)]
    public void ProtectsManufacturingStockEntries(string json, bool protectedWrite)
    {
        using var doc = JsonDocument.Parse(json);
        Assert.Equal(protectedWrite, ManufacturingWritePolicy.Protects("Stock Entry", "erp:Stock Entry", doc.RootElement));
    }
}
