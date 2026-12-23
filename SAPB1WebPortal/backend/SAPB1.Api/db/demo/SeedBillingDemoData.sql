/* Billing & payment demo scenarios for a DEMO COPY of the portal database (never production).
   - Adds 6 made-up customers, one per billing scenario, each with machine(s) and ONE open service call in 'Assigned' state, ready to be worked and closed.
   - Adds opening stock for two portal spares so parts can be issued on the calls.
   - Every row is tagged CreatedBy = 'demo-billing'. Queues no message of any kind; phone numbers are invalid made-up numbers and WhatsApp consent is OFF.
   - Does NOT touch the billing settings (switch billing on in Control Tower > Billing & payment settings).
   - Safe to run twice: it stops if the scenario customers already exist. Needs SeedServiceDemoData.sql to have been run first (items, region, technicians).
   Usage: sqlcmd -S localhost -E -C -d SapB1Portal_ServiceDemo -I -b -i SeedBillingDemoData.sql */
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @co nvarchar(20)='AOPL', @tag nvarchar(50)='demo-billing', @now datetime2=SYSUTCDATETIME(), @today date=CAST(SYSUTCDATETIME() AS date);
IF EXISTS(SELECT 1 FROM dbo.SvcCustomers WHERE Company=@co AND CreatedBy=@tag) BEGIN PRINT 'Billing demo data already present - nothing done.'; RETURN; END
IF NOT EXISTS(SELECT 1 FROM dbo.SvcItems WHERE Company=@co AND ItemCode='IT-100001') BEGIN RAISERROR('Run SeedServiceDemoData.sql first.',16,1); RETURN; END
DECLARE @rPune int=(SELECT TOP 1 Id FROM dbo.SvcRegions WHERE Company=@co AND Code='PUNE');
BEGIN TRAN;

/* opening stock for two portal spares (warehouse SVC) */
INSERT dbo.SvcStockMovements(Company,ItemId,Warehouse,MovementType,Quantity,UnitCost,Note,RequestKey,CreatedBy)
SELECT @co,i.Id,'SVC','Receipt',50,i.SellingPrice*0.6,N'Opening stock (billing demo)','bd-open-'+i.ItemCode,@tag FROM dbo.SvcItems i WHERE i.Company=@co AND i.ItemCode IN('SP-100001','SP-100003')
 AND NOT EXISTS(SELECT 1 FROM dbo.SvcStockMovements m WHERE m.Company=@co AND m.RequestKey='bd-open-'+i.ItemCode);

CREATE TABLE #C(k int, code varchar(20) COLLATE DATABASE_DEFAULT, name nvarchar(150) COLLATE DATABASE_DEFAULT, site varchar(20) COLLATE DATABASE_DEFAULT, mobile varchar(20) COLLATE DATABASE_DEFAULT);
INSERT #C VALUES
(1,'C-BILL01',N'Billing Demo 1 - No AMC Traders','BILL-1','+919000030001'),
(2,'C-BILL02',N'Billing Demo 2 - Full AMC Foods','BILL-2','+919000030002'),
(3,'C-BILL03',N'Billing Demo 3 - AMC excl. spares Pharma','BILL-3','+919000030003'),
(4,'C-BILL04',N'Billing Demo 4 - Expired AMC Textiles','BILL-4','+919000030004'),
(5,'C-BILL05',N'Billing Demo 5 - Warranty Plastics','BILL-5','+919000030005'),
(6,'C-BILL06',N'Billing Demo 6 - Mixed Hospital','BILL-6','+919000030006');
INSERT dbo.SvcCustomers(Company,Name,Category,BillingAddress,Gstin,Terms,Active,Version,ChangedBy,ChangedAt,CreatedBy,CreatedAt,CustomerCode,PrimaryContact,Mobile,WhatsApp,Email,WhatsAppConsent,PortalAccess)
SELECT @co,name,'Company',N'Plot '+CAST(k AS nvarchar)+N', Bhosari MIDC, Pune',NULL,N'30 days',1,1,@tag,@now,@tag,@now,code,N'Contact '+CAST(k AS nvarchar),mobile,mobile,N'billing'+CAST(k AS nvarchar)+N'@example.invalid',0,0 FROM #C;
INSERT dbo.SvcSites(Company,CustomerId,Code,Site,Address,Contact,Phone,WhatsApp,Email,City,Region,Country,PostalCode,CreatedBy,CreatedAt,Active,Version,District,RegionId)
SELECT @co,cu.Id,c.site,c.name+N' - Plant',c.name+N', Bhosari, Pune, Maharashtra',N'Contact '+CAST(c.k AS nvarchar),c.mobile,c.mobile,NULL,N'Pune',N'Maharashtra',N'India','411026',@tag,@now,1,1,N'Pune',@rPune
FROM #C c JOIN dbo.SvcCustomers cu ON cu.Company=@co AND cu.CustomerCode=c.code;

/* machines: serial, site, item, warranty end (past = out of warranty) */
CREATE TABLE #A(serial varchar(40) COLLATE DATABASE_DEFAULT, site varchar(20) COLLATE DATABASE_DEFAULT, item varchar(20) COLLATE DATABASE_DEFAULT, wend date);
INSERT #A VALUES
('BD-CHL-0101','BILL-1','IT-100002','20230101'),
('BD-ACP-0201','BILL-2','IT-100001','20230101'),
('BD-PMP-0301','BILL-3','IT-100003','20230101'),
('BD-ACP-0401','BILL-4','IT-100001','20230101'),
('BD-PMP-0501','BILL-5','IT-100003','20991231'),
('BD-ACP-0601','BILL-6','IT-100001','20230101'),
('BD-PMP-0602','BILL-6','IT-100003','20991231'),
('BD-CHL-0603','BILL-6','IT-100002','20230101');
DECLARE @eq int=(SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(EquipmentCode,4,10) AS int)),0) FROM dbo.SvcAssets WHERE Company=@co);
INSERT dbo.SvcAssets(Company,Customer,Mobile,OrderNo,Site,Code,Address,SubLocation,Serial,Item,Model,ItemGroup,Description,Coverage,Starts,Ends,CreatedBy,CreatedAt,Active,Version,EquipmentCode,ItemId,Brand,InstallDate,PurchaseDate,WarrantyStart,WarrantyEnd,Condition,Status,QrToken)
SELECT @co,cu.Name,cu.Mobile,'ORD-'+a.serial,st.Site,a.site,st.Address,N'',a.serial,i.Name,i.Model,i.ItemGroup,i.Name+N' ('+a.serial+N')','None',DATEADD(year,-3,@today),DATEADD(year,-2,@today),@tag,@now,1,1,
 'EQ-'+FORMAT(@eq+ROW_NUMBER() OVER(ORDER BY a.serial),'000000'),i.Id,i.Brand,DATEADD(year,-3,@today),DATEADD(year,-3,@today),DATEADD(year,-3,@today),a.wend,'Good','Active',LOWER(REPLACE(CAST(NEWID() AS varchar(36)),'-',''))
FROM #A a JOIN dbo.SvcSites st ON st.Company=@co AND st.Code=a.site JOIN dbo.SvcCustomers cu ON cu.Company=@co AND cu.Id=st.CustomerId JOIN dbo.SvcItems i ON i.Company=@co AND i.ItemCode=a.item;

/* AMC contracts: 2 = fully covered, 3 = excludes the Mechanical Seal, 4 = expired, 6 = covers only the compressor */
CREATE TABLE #M(no varchar(20) COLLATE DATABASE_DEFAULT, site varchar(20) COLLATE DATABASE_DEFAULT, st varchar(20) COLLATE DATABASE_DEFAULT, s int, e int, serial varchar(40) COLLATE DATABASE_DEFAULT, excl nvarchar(200) COLLATE DATABASE_DEFAULT);
INSERT #M VALUES
('AMC-BD-02','BILL-2','Active',-90,275,'BD-ACP-0201',NULL),
('AMC-BD-03','BILL-3','Active',-90,275,'BD-PMP-0301','SP-100003'),
('AMC-BD-04','BILL-4','Expired',-500,-135,'BD-ACP-0401',NULL),
('AMC-BD-06','BILL-6','Active',-90,275,'BD-ACP-0601',NULL);
INSERT dbo.SvcAmcContracts(Company,AmcNumber,CustomerId,SiteCode,RegionId,ContractType,Status,StartDate,EndDate,Frequency,IncludedVisits,Amount,TaxPercent,TaxAmount,Total,PaymentTerms,PaymentStatus,SlaResponseHours,Terms,SubmittedBy,SubmittedAt,ApprovedBy,ApprovedAt,CreatedBy,CreatedAt,Version)
SELECT @co,m.no,st.CustomerId,m.site,st.RegionId,'Comprehensive',m.st,DATEADD(day,m.s,@today),DATEADD(day,m.e,@today),'Quarterly',4,100000,18,18000,118000,N'Advance','Paid',8,N'Billing demo contract.','Admin',@now,'Admin',@now,@tag,@now,1
FROM #M m JOIN dbo.SvcSites st ON st.Company=@co AND st.Code=m.site;
INSERT dbo.SvcAmcEquipment(Company,AmcId,AssetId,Coverage,Frequency,IncludedSpares,ExcludedSpares,Active)
SELECT @co,c.Id,a.Id,'Comprehensive','Quarterly',NULL,m.excl,1
FROM #M m JOIN dbo.SvcAmcContracts c ON c.Company=@co AND c.AmcNumber=m.no JOIN dbo.SvcAssets a ON a.Company=@co AND a.Serial=m.serial;
UPDATE a SET Coverage='AMC',AmcStart=c.StartDate,AmcEnd=c.EndDate FROM dbo.SvcAssets a JOIN dbo.SvcAmcEquipment e ON e.AssetId=a.Id JOIN dbo.SvcAmcContracts c ON c.Id=e.AmcId AND c.Status='Active' WHERE a.Company=@co AND a.CreatedBy=@tag;

/* one open breakdown call per customer, assigned to demo.rahul and waiting to be accepted */
CREATE TABLE #V(n int identity, site varchar(20) COLLATE DATABASE_DEFAULT, num nvarchar(60) COLLATE DATABASE_DEFAULT, descr nvarchar(200) COLLATE DATABASE_DEFAULT);
INSERT #V(site,num,descr) SELECT site,'SR-'+site+'-0001',N'Machine not working - billing demo' FROM #C;
INSERT dbo.SvcVisits(Company,Number,Customer,Site,Code,VisitDate,Kind,State,Reason,Technician,TechPhone,Failures,Version,CreatedBy,CreatedAt,Active,RegionId,Priority,Category,Description,RaisedBy,OwnerUser,RoutedAt,ContactName,ContactPhone)
SELECT @co,v.num,cu.Name,st.Site,v.site,@today,'Corrective','Assigned',v.descr,'demo.rahul',t.Mobile,0,1,@tag,@now,1,st.RegionId,'High',N'Not working',v.descr,'Staff','regionadmin',@now,st.Contact,st.Phone
FROM #V v JOIN dbo.SvcSites st ON st.Company=@co AND st.Code=v.site JOIN dbo.SvcCustomers cu ON cu.Company=@co AND cu.Id=st.CustomerId LEFT JOIN dbo.SvcTechnicians t ON t.Company=@co AND t.Username='demo.rahul';
INSERT dbo.SvcLines(Company,VisitId,AssetId,VisitDate,Frequency,Outcome,Notes,AmcId)
SELECT @co,vi.Id,a.Id,vi.VisitDate,'Once','Pending',NULL,NULL FROM dbo.SvcVisits vi JOIN dbo.SvcAssets a ON a.Company=@co AND a.Code=vi.Code AND a.CreatedBy=@tag WHERE vi.Company=@co AND vi.CreatedBy=@tag;
INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Recorded,Details)
SELECT @co,vi.Id,e.ev,'Admin',@now,NULL FROM dbo.SvcVisits vi CROSS JOIN (VALUES('Registered'),('Routed'),('Assign')) e(ev) WHERE vi.Company=@co AND vi.CreatedBy=@tag;
COMMIT;
SELECT v.Customer,a.Serial machine,v.Number [call],v.State FROM dbo.SvcVisits v JOIN dbo.SvcLines l ON l.VisitId=v.Id JOIN dbo.SvcAssets a ON a.Id=l.AssetId WHERE v.CreatedBy=@tag ORDER BY v.Number,a.Serial;
