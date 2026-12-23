namespace SAPB1.Api.Services.Field;

/// <summary>WhatsApp-friendly copy. Other channels and delivery gates remain unchanged.</summary>
public static class ServiceWhatsAppCopy
{
    public static string Format(string eventName, string? ticket, string original, string? code, int minutes, string? displayName)
    {
        var brand=string.IsNullOrWhiteSpace(displayName)?"AITS Service":displayName.Trim();
        var heading="*"+brand+"*";
        var reference=string.IsNullOrWhiteSpace(ticket)?"":"\nService request: "+ticket;
        var detail=string.IsNullOrWhiteSpace(ticket)?original:original.Replace(ticket,"",StringComparison.OrdinalIgnoreCase).Trim(' ',':','·','-','\r','\n');
        string body=eventName switch
        {
            "Dispatched" => "*Technician on the way*\nYour technician is travelling to your site. We will update you when they check in.",
            "Arrived" => "*Technician arrived*\nYour technician has arrived at your site.",
            "Started" => "*Service started*\nYour technician has checked in and started the visit.",
            "Completed" => "*Work completed*\nPlease review the completed work. Once you are satisfied, you can share your completion code with the technician.",
            "Verification" when code!=null => "*Service verification*\nYour completion code is *"+code+"*.\nValid for "+minutes+" minutes.\nShare it with your technician only after you are satisfied with the work.",
            "Closed" => "*Service closed*\nYour service visit has been verified and closed. You can view the report and rate the service in your customer portal.",
            "Report" => "*Service report*\nThank you for confirming. Your service report is attached. You can also view it and rate the service in your customer portal.",
            "Assigned" => "*Technician assigned*\n"+detail,
            "Rescheduled" => "*Visit rescheduled*\n"+detail,
            "VisitReminder" or "PmReminder" => "*Upcoming service visit*\n"+detail,
            "FeedbackRequest" => "*Service feedback*\n"+detail,
            "AmcRenewal" => "*Contract renewal reminder*\n"+detail,
            _ => detail
        };
        return heading+reference+"\n\n"+body;
    }
}
