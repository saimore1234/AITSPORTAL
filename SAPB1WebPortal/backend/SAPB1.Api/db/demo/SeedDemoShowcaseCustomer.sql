/* DEMO ONLY (SapB1Portal_ServiceDemo, never production): one professional-looking customer for a live demo, with the customer's phone
   passed in at run time so the number is never stored in the repository.
   Adds: customer "Sahyadri Industrial Solutions Pvt Ltd" (2 sites), 8 machines from the item catalogue, 2 AMC contracts (one expiring soon),
         3 service calls (1 corrective assigned today, 1 preventive in 5 days, 1 closed last month with serviced machines).
   WhatsApp consent ON + customer-portal login ON for that number. Queues NO message. Tag: CreatedBy='demo-showcase'.
   Usage: sqlcmd -S localhost -E -C -d SapB1Portal_ServiceDemo -I -b -v DemoPhone="+91XXXXXXXXXX" -i SeedDemoShowcaseCustomer.sql
   Needs SeedItemCatalogue.sql (IT-3000xx items) first. Safe to run twice (stops if the customer exists). */
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @co nvarchar(20)='AOPL', @tag nvarchar(50)='demo-showcase', @now datetime2=SYSUTCDATETIME(), @today date=CAST(SYSUTCDATETIME() AS date), @phone nvarchar(20)=N'$(DemoPhone)';
IF EXISTS(SELECT 1 FROM dbo.SvcCustomers WHERE Company=@co AND CustomerCode='C-SIS01') BEGIN PRINT 'Showcase customer already present - nothing done.'; RETURN; END
IF NOT EXISTS(SELECT 1 FROM dbo.SvcItems WHERE Company=@co AND ItemCode='IT-300008') BEGIN RAISERROR('Run SeedItemCatalogue.sql first.',16,1); RETURN; END
DECLARE @rPune int=(SELECT TOP 1 Id FROM dbo.SvcRegions WHERE Company=@co AND Code='PUNE'), @rNsk int=(SELECT TOP 1 Id FROM dbo.SvcRegions WHERE Company=@co AND Code='NASHIK');
DECLARE @tech nvarchar(60)=ISNULL((SELECT TOP 1 Username FROM dbo.SvcTechnicians WHERE Company=@co AND Username='tech1'),'demo.rahul');
DECLARE @techPhone nvarchar(30)=(SELECT TOP 1 Mobile FROM dbo.SvcTechnicians WHERE Company=@co AND Username=@tech);
BEGIN TRAN;

INSERT dbo.SvcCustomers(Company,Name,Category,BillingAddress,Gstin,Terms,Active,Version,ChangedBy,ChangedAt,CreatedBy,CreatedAt,CustomerCode,PrimaryContact,Mobile,WhatsApp,Email,WhatsAppConsent,PortalAccess)
VALUES(@co,N'Sahyadri Industrial Solutions Pvt Ltd','Company',N'Gat No. 214, Chakan MIDC Phase II, Pune, Maharashtra 410501',N'27AABCS4521M1Z5',N'30 days',1,1,@tag,@now,@tag,@now,'C-SIS01',N'Mr. Rohan Deshmukh',@phone,@phone,N'rohan.deshmukh@sahyadri-industrial.example.invalid',1,1);
DECLARE @cust int=SCOPE_IDENTITY();
INSERT dbo.SvcSites(Company,CustomerId,Code,Site,Address,Contact,Phone,WhatsApp,Email,City,Region,Country,PostalCode,CreatedBy,CreatedAt,Active,Version,District,RegionId) VALUES
(@co,@cust,'SIS-CHAKAN',N'Sahyadri Industrial Solutions - Chakan Plant',N'Gat No. 214, Chakan MIDC Phase II, Pune',N'Mr. Rohan Deshmukh',@phone,@phone,N'rohan.deshmukh@sahyadri-industrial.example.invalid',N'Pune',N'Maharashtra',N'India','410501',@tag,@now,1,1,N'Pune',@rPune),
(@co,@cust,'SIS-NASHIK',N'Sahyadri Industrial Solutions - Nashik Unit',N'Plot 48, Ambad MIDC, Nashik',N'Ms. Priya Kulkarni',@phone,@phone,NULL,N'Nashik',N'Maharashtra',N'India','422010',@tag,@now,1,1,N'Nashik',@rNsk);

CREATE TABLE #A(serial varchar(40) COLLATE DATABASE_DEFAULT, site varchar(20) COLLATE DATABASE_DEFAULT, item varchar(20) COLLATE DATABASE_DEFAULT, wend date, loc nvarchar(80) COLLATE DATABASE_DEFAULT);
INSERT #A VALUES
('SIS-RD-0001','SIS-CHAKAN','IT-300001','20251101',N'Compressor room'),
('SIS-SC-0002','SIS-CHAKAN','IT-300002','20251101',N'Compressor room'),
('SIS-CH-0003','SIS-CHAKAN','IT-300004','20260301',N'Utility yard'),
('SIS-CH-0004','SIS-CHAKAN','IT-300005','20270601',N'Utility yard'),
('SIS-VP-0005','SIS-CHAKAN','IT-300007','20251101',N'Process hall'),
('SIS-RC-0006','SIS-NASHIK','IT-300003','20251101',N'Plant room'),
('SIS-CT-0007','SIS-NASHIK','IT-300006','20260901',N'Roof deck'),
('SIS-BP-0008','SIS-NASHIK','IT-300008','20271201',N'Pump house');
DECLARE @eq int=(SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(EquipmentCode,4,10) AS int)),0) FROM dbo.SvcAssets WHERE Company=@co);
INSERT dbo.SvcAssets(Company,Customer,Mobile,OrderNo,Site,Code,Address,SubLocation,Serial,Item,Model,ItemGroup,Description,Coverage,Starts,Ends,CreatedBy,CreatedAt,Active,Version,EquipmentCode,ItemId,Brand,InstallDate,PurchaseDate,WarrantyStart,WarrantyEnd,Condition,Status,QrToken)
SELECT @co,cu.Name,cu.Mobile,'ORD-'+a.serial,st.Site,a.site,st.Address,a.loc,a.serial,i.Name,ISNULL(i.Model,N''),ISNULL(i.ItemGroup,N''),i.Name+N' ('+a.serial+N')','None',DATEADD(year,-2,@today),DATEADD(year,-1,@today),@tag,@now,1,1,
 'EQ-'+FORMAT(@eq+ROW_NUMBER() OVER(ORDER BY a.serial),'000000'),i.Id,ISNULL(i.Brand,N''),DATEADD(year,-2,@today),DATEADD(year,-2,@today),DATEADD(year,-2,@today),a.wend,'Good','Active',LOWER(REPLACE(CAST(NEWID() AS varchar(36)),'-',''))
FROM #A a JOIN dbo.SvcSites st ON st.Company=@co AND st.Code=a.site JOIN dbo.SvcCustomers cu ON cu.Company=@co AND cu.Id=st.CustomerId JOIN dbo.SvcItems i ON i.Company=@co AND i.ItemCode=a.item;

/* AMC: Chakan = comprehensive, running; Nashik = ends in 40 days (shows as "expiring soon") */
CREATE TABLE #M(no varchar(20) COLLATE DATABASE_DEFAULT, site varchar(20) COLLATE DATABASE_DEFAULT, s int, e int, amt decimal(19,2));
INSERT #M VALUES('AMC-SIS-01','SIS-CHAKAN',-60,305,240000),('AMC-SIS-02','SIS-NASHIK',-325,40,96000);
INSERT dbo.SvcAmcContracts(Company,AmcNumber,CustomerId,SiteCode,RegionId,ContractType,Status,StartDate,EndDate,Frequency,IncludedVisits,Amount,TaxPercent,TaxAmount,Total,PaymentTerms,PaymentStatus,SlaResponseHours,Terms,SubmittedBy,SubmittedAt,ApprovedBy,ApprovedAt,CreatedBy,CreatedAt,Version)
SELECT @co,m.no,st.CustomerId,m.site,st.RegionId,'Comprehensive','Active',DATEADD(day,m.s,@today),DATEADD(day,m.e,@today),'Quarterly',4,m.amt,18,m.amt*0.18,m.amt*1.18,N'Advance','Paid',8,N'Comprehensive annual maintenance contract.','Admin',@now,'Admin',@now,@tag,@now,1
FROM #M m JOIN dbo.SvcSites st ON st.Company=@co AND st.Code=m.site;
INSERT dbo.SvcAmcEquipment(Company,AmcId,AssetId,Coverage,Frequency,IncludedSpares,ExcludedSpares,Active)
SELECT @co,c.Id,a.Id,'Comprehensive','Quarterly',NULL,NULL,1
FROM dbo.SvcAmcContracts c JOIN dbo.SvcAssets a ON a.Company=@co AND a.Code=c.SiteCode AND a.CreatedBy=@tag WHERE c.Company=@co AND c.CreatedBy=@tag;
UPDATE a SET Coverage='AMC',AmcStart=c.StartDate,AmcEnd=c.EndDate FROM dbo.SvcAssets a JOIN dbo.SvcAmcEquipment e ON e.AssetId=a.Id JOIN dbo.SvcAmcContracts c ON c.Id=e.AmcId WHERE a.Company=@co AND a.CreatedBy=@tag;

/* service calls */
CREATE TABLE #V(num nvarchar(60) COLLATE DATABASE_DEFAULT, site varchar(20) COLLATE DATABASE_DEFAULT, kind varchar(20) COLLATE DATABASE_DEFAULT, st varchar(20) COLLATE DATABASE_DEFAULT, d int, prio varchar(10) COLLATE DATABASE_DEFAULT, subj nvarchar(160) COLLATE DATABASE_DEFAULT, descr nvarchar(300) COLLATE DATABASE_DEFAULT, serials nvarchar(200) COLLATE DATABASE_DEFAULT);
INSERT #V VALUES
('SR-SIS-0001','SIS-CHAKAN','Corrective','Assigned',0,'High',N'Chiller not cooling',N'Water-cooled chiller tripping on high pressure; outlet temperature rising since morning.','SIS-CH-0003'),
('SR-SIS-0002','SIS-CHAKAN','Preventive','Assigned',5,'Medium',N'Quarterly preventive service',N'Scheduled quarterly maintenance - air dryer, scroll compressor and vacuum pump.','SIS-RD-0001,SIS-SC-0002,SIS-VP-0005'),
('SR-SIS-0003','SIS-NASHIK','Corrective','Closed',-20,'Medium',N'Unusual noise from booster pump',N'Bearing replaced and alignment corrected. Pump tested and handed over.','SIS-BP-0008');
INSERT dbo.SvcVisits(Company,Number,Customer,Site,Code,VisitDate,Kind,State,Reason,Technician,TechPhone,Failures,Version,CreatedBy,CreatedAt,Active,RegionId,Priority,Category,Description,RaisedBy,OwnerUser,RoutedAt,ContactName,ContactPhone)
SELECT @co,v.num,cu.Name,st.Site,v.site,DATEADD(day,v.d,@today),v.kind,v.st,v.subj,@tech,@techPhone,0,1,@tag,@now,1,st.RegionId,v.prio,CASE v.kind WHEN 'Preventive' THEN N'Preventive maintenance' ELSE N'Not working' END,v.descr,'Staff','regionadmin',@now,st.Contact,st.Phone
FROM #V v JOIN dbo.SvcSites st ON st.Company=@co AND st.Code=v.site JOIN dbo.SvcCustomers cu ON cu.Company=@co AND cu.Id=st.CustomerId;
INSERT dbo.SvcLines(Company,VisitId,AssetId,VisitDate,Frequency,Outcome,Notes,AmcId)
SELECT @co,vi.Id,a.Id,vi.VisitDate,CASE vi.Kind WHEN 'Preventive' THEN 'Quarterly' ELSE 'Once' END,CASE vi.State WHEN 'Closed' THEN 'Serviced' ELSE 'Pending' END,CASE vi.State WHEN 'Closed' THEN N'Bearing replaced, alignment corrected, run test OK.' END,NULL
FROM #V v JOIN dbo.SvcVisits vi ON vi.Company=@co AND vi.Number=v.num JOIN dbo.SvcAssets a ON a.Company=@co AND a.CreatedBy=@tag AND ','+v.serials+',' LIKE '%,'+a.Serial+',%';
INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Recorded,Details)
SELECT @co,vi.Id,e.ev,'Admin',@now,NULL FROM dbo.SvcVisits vi CROSS JOIN (VALUES('Registered'),('Routed'),('Assign')) e(ev) WHERE vi.Company=@co AND vi.CreatedBy=@tag;
COMMIT;
SELECT cu.CustomerCode,cu.Name,(SELECT COUNT(*) FROM dbo.SvcAssets WHERE Company=@co AND CreatedBy=@tag) machines,(SELECT COUNT(*) FROM dbo.SvcAmcContracts WHERE Company=@co AND CreatedBy=@tag) amc,(SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@co AND CreatedBy=@tag) calls FROM dbo.SvcCustomers cu WHERE cu.Company=@co AND cu.CustomerCode='C-SIS01';
