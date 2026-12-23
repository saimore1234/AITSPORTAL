/* Professional customer names for the DEMO COPY (never production).
   1) Renames the six 'Billing Demo n' customers to realistic company names everywhere the portal keeps the name (customer, site, machines, calls).
   2) Adds six more realistic customers with a contact person, GSTIN and one site each (no machines, no calls).
   Made-up phone numbers (+9190000 4xxxx), WhatsApp consent OFF, nothing is sent. Safe to run twice.
   Usage: sqlcmd -S localhost -E -C -d SapB1Portal_ServiceDemo -I -b -i SeedCustomerNames.sql */
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @co nvarchar(20)='AOPL', @tag nvarchar(50)='demo-names', @now datetime2=SYSUTCDATETIME();
BEGIN TRAN;
CREATE TABLE #R(code varchar(20) COLLATE DATABASE_DEFAULT, oldn nvarchar(150) COLLATE DATABASE_DEFAULT, newn nvarchar(150) COLLATE DATABASE_DEFAULT, contact nvarchar(100) COLLATE DATABASE_DEFAULT);
INSERT #R VALUES
('C-BILL01',N'Billing Demo 1 - No AMC Traders',N'Sunrise Engineering Works',N'Rajesh Kulkarni'),
('C-BILL02',N'Billing Demo 2 - Full AMC Foods',N'Maharashtra Dairy Products Pvt Ltd',N'Anita Deshpande'),
('C-BILL03',N'Billing Demo 3 - AMC excl. spares Pharma',N'Lifeline Pharmaceuticals Pvt Ltd',N'Dr. Suresh Menon'),
('C-BILL04',N'Billing Demo 4 - Expired AMC Textiles',N'Orient Textile Mills Ltd',N'Pooja Agarwal'),
('C-BILL05',N'Billing Demo 5 - Warranty Plastics',N'Polyplast Industries',N'Imran Shaikh'),
('C-BILL06',N'Billing Demo 6 - Mixed Hospital',N'City Care Multispeciality Hospital',N'Dr. Kavita Joshi');
UPDATE v SET Customer=r.newn,Site=r.newn+N' - Plant' FROM dbo.SvcVisits v JOIN #R r ON v.Company=@co AND v.Customer=r.oldn;
UPDATE a SET Customer=r.newn,Site=r.newn+N' - Plant' FROM dbo.SvcAssets a JOIN #R r ON a.Company=@co AND a.Customer=r.oldn;
UPDATE s SET Site=r.newn+N' - Plant',Address=r.newn+N', Bhosari MIDC, Pune, Maharashtra',Contact=r.contact FROM dbo.SvcSites s JOIN dbo.SvcCustomers c ON c.Id=s.CustomerId JOIN #R r ON r.code=c.CustomerCode WHERE s.Company=@co;
UPDATE c SET Name=r.newn,PrimaryContact=r.contact,Gstin=CASE WHEN c.Gstin IS NULL OR c.Gstin='' THEN '27AABCS'+RIGHT(c.CustomerCode,2)+'34A1Z5' ELSE c.Gstin END FROM dbo.SvcCustomers c JOIN #R r ON r.code=c.CustomerCode WHERE c.Company=@co;

IF NOT EXISTS(SELECT 1 FROM dbo.SvcCustomers WHERE Company=@co AND CreatedBy=@tag)
BEGIN
 DECLARE @rPune int=(SELECT TOP 1 Id FROM dbo.SvcRegions WHERE Company=@co AND Code='PUNE'), @rMum int=(SELECT TOP 1 Id FROM dbo.SvcRegions WHERE Company=@co AND Code='MUMBAI');
 CREATE TABLE #N(k int, code varchar(20) COLLATE DATABASE_DEFAULT, name nvarchar(150) COLLATE DATABASE_DEFAULT, contact nvarchar(100) COLLATE DATABASE_DEFAULT, gst varchar(20) COLLATE DATABASE_DEFAULT, mobile varchar(20) COLLATE DATABASE_DEFAULT, city nvarchar(60) COLLATE DATABASE_DEFAULT, district nvarchar(60) COLLATE DATABASE_DEFAULT, pin varchar(10) COLLATE DATABASE_DEFAULT, reg int, scode varchar(20) COLLATE DATABASE_DEFAULT);
 INSERT #N VALUES
 (1,'C-NAME01',N'Apex Auto Components Pvt Ltd',N'Vivek Patwardhan','27AAACA4521M1Z6','+919000040001',N'Pune',N'Pune','411019',@rPune,'NM-APEX'),
 (2,'C-NAME02',N'Greenfield Agro Foods LLP',N'Sneha Bhosale','27AAFFG7788K1Z2','+919000040002',N'Pune',N'Pune','412101',@rPune,'NM-GREEN'),
 (3,'C-NAME03',N'Vertex Steel & Alloys Ltd',N'Harish Thakur','27AABCV9012P1Z9','+919000040003',N'Thane',N'Thane','400604',@rMum,'NM-VERTX'),
 (4,'C-NAME04',N'Nirmal Chemicals Pvt Ltd',N'Dr. Deepa Rao','27AACCN3344L1Z4','+919000040004',N'Mumbai',N'Mumbai','400072',@rMum,'NM-NIRML'),
 (5,'C-NAME05',N'Horizon Logistics Park',N'Mahesh Gaikwad','27AAEFH5566Q1Z1','+919000040005',N'Navi Mumbai',N'Raigad','400705',@rMum,'NM-HORZN'),
 (6,'C-NAME06',N'Royal Bakers & Confectioners',N'Farah Khan','27AAGFR1122R1Z8','+919000040006',N'Pune',N'Pune','411001',@rPune,'NM-ROYAL');
 INSERT dbo.SvcCustomers(Company,Name,Category,BillingAddress,Gstin,Terms,Active,Version,ChangedBy,ChangedAt,CreatedBy,CreatedAt,CustomerCode,PrimaryContact,Mobile,WhatsApp,Email,WhatsAppConsent,PortalAccess)
 SELECT @co,name,'Company',name+N', '+city+N', Maharashtra',gst,N'30 days',1,1,@tag,@now,@tag,@now,code,contact,mobile,mobile,N'accounts'+CAST(k AS nvarchar)+N'@example.invalid',0,0 FROM #N;
 INSERT dbo.SvcSites(Company,CustomerId,Code,Site,Address,Contact,Phone,WhatsApp,Email,City,Region,Country,PostalCode,CreatedBy,CreatedAt,Active,Version,District,RegionId)
 SELECT @co,c.Id,n.scode,n.name+N' - Main Plant',n.name+N', '+n.city+N', Maharashtra',n.contact,n.mobile,n.mobile,NULL,n.city,N'Maharashtra',N'India',n.pin,@tag,@now,1,1,n.district,n.reg FROM #N n JOIN dbo.SvcCustomers c ON c.Company=@co AND c.CustomerCode=n.code;
END
COMMIT;
SELECT CustomerCode,Name,PrimaryContact,Gstin FROM dbo.SvcCustomers WHERE Company=@co AND CreatedBy IN('demo-billing','demo-names') ORDER BY CustomerCode;
