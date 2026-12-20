using SAPB1.Api.Services.Field;
using Xunit;

public class ServiceWhatsAppCopyTests
{
    [Theory]
    [InlineData("Dispatched", "Technician on the way")]
    [InlineData("Started", "Service started")]
    [InlineData("Completed", "Work completed")]
    [InlineData("Closed", "Service closed")]
    public void StatusMessagesIncludeBrandAndReference(string kind, string title)
    {
        var text=ServiceWhatsAppCopy.Format(kind,"SR-1","old",null,5,null);
        Assert.Contains("*AITS Service*",text);
        Assert.Contains("Service request: SR-1",text);
        Assert.Contains(title,text);
    }

    [Fact]
    public void VerificationIncludesExpiryAndSharingGuidance()
    {
        var text=ServiceWhatsAppCopy.Format("Verification","SR-1","", "123456",5,null);
        Assert.Contains("*123456*",text);
        Assert.Contains("5 minutes",text);
        Assert.Contains("only after",text);
    }
}
