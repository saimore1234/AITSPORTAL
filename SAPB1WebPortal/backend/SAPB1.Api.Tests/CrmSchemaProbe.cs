using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Data.SqlClient;
using Dapper;
using System.Text.Json;
using Xunit;
public class CrmSchemaProbe {
 [Fact] public async Task ReadSchema(){
 var file=Environment.GetEnvironmentVariable("AITS_PROBE_FILE");if(file==null)return;
 using var db=new SqlConnection(Environment.GetEnvironmentVariable("AITS_ERP_TEST_DB"));
 var c=db.QuerySingle("select * from PortalErpNext where Company='AOPL' and Enabled=1 and Origin='https://gubbi.m.erpnext.com'");
 var provider=DataProtectionProvider.Create(new DirectoryInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),"SAPB1WebPortal","DataProtection-Keys")),b=>b.SetApplicationName("SAPB1WebPortal"));
 using var http=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false});
 http.DefaultRequestHeaders.Authorization=new("token",provider.CreateProtector("Portal.ErpNext.v1","AOPL",(string)c.Origin,(string)c.LoginName).Unprotect((string)c.ProtectedToken));
 foreach(var type in new[]{"Lead","Opportunity","Customer","Contact","Prospect","Campaign","Appointment","Contract","Sales Stage","Lead Source","Email Group","Territory","Customer Group","Newsletter","Maintenance Schedule","Maintenance Visit","Warranty Claim"}){
 using var r=await http.GetAsync("https://gubbi.m.erpnext.com/api/method/frappe.desk.form.load.getdoctype?doctype="+Uri.EscapeDataString(type)+"&with_parent=1");
 var line=type+" "+(int)r.StatusCode;
 if(r.IsSuccessStatusCode){
 using var json=JsonDocument.Parse(await r.Content.ReadAsStringAsync());
 var doc=json.RootElement.GetProperty("docs").EnumerateArray().First(x=>x.GetProperty("name").GetString()==type);
 line+=" "+string.Join(" ",doc.GetProperty("fields").EnumerateArray().Where(x=>x.TryGetProperty("reqd",out var req)&&req.ToString()=="1").Select(x=>x.GetProperty("fieldname").GetString()));
 }
 File.AppendAllText(file,line+"\n");
 }
 }
}
