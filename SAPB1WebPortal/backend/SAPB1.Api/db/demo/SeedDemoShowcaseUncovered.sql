/* DEMO ONLY (SapB1Portal_ServiceDemo): adds an out-of-warranty machine that is NOT in any AMC and a corrective call on it (SR-SIS-0004), so the demo can show a billed visit next to a covered one. Needs SeedDemoShowcaseCustomer.sql first. */
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @co nvarchar(20)='AOPL', @tag nvarchar(50)='demo-showcase', @now datetime2=SYSUTCDATETIME(), @today date=CAST(SYSUTCDATETIME() AS date);
IF EXISTS(SELECT 1 FROM dbo.SvcAssets WHERE Company=@co AND Serial='SIS-RC-0009') BEGIN PRINT 'already added'; RETURN; END
DECLARE @tech nvarchar(60)=(SELECT TOP 1 Technician FROM dbo.SvcVisits WHERE Company=@co AND Number='SR-SIS-0001'), @techPhone nvarchar(30)=(SELECT TOP 1 TechPhone FROM dbo.SvcVisits WHERE Company=@co AND Number='SR-SIS-0001');
DECLARE @eq int=(SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(EquipmentCode,4,10) AS int)),0) FROM dbo.SvcAssets WHERE Company=@co);
BEGIN TRAN;
INSERT dbo.SvcAssets(Company,Customer,Mobile,OrderNo,Site,Code,Address,SubLocation,Serial,Item,Model,ItemGroup,Description,Coverage,Starts,Ends,CreatedBy,CreatedAt,Active,Version,EquipmentCode,ItemId,Brand,InstallDate,PurchaseDate,WarrantyStart,WarrantyEnd,Condition,Status,QrToken)
SELECT @co,cu.Name,cu.Mobile,'ORD-SIS-RC-0009',st.Site,st.Code,st.Address,N'Workshop (add-on unit - not under AMC)','SIS-RC-0009',i.Name,ISNULL(i.Model,N''),ISNULL(i.ItemGroup,N''),i.Name+N' (SIS-RC-0009)','None',DATEADD(year,-3,@today),DATEADD(year,-2,@today),@tag,@now,1,1,
 'EQ-'+FORMAT(@eq+1,'000000'),i.Id,ISNULL(i.Brand,N''),DATEADD(year,-3,@today),DATEADD(year,-3,@today),DATEADD(year,-3,@today),DATEADD(year,-1,@today),'Fair','Active',LOWER(REPLACE(CAST(NEWID() AS varchar(36)),'-',''))
FROM dbo.SvcSites st JOIN dbo.SvcCustomers cu ON cu.Id=st.CustomerId JOIN dbo.SvcItems i ON i.Company=@co AND i.ItemCode='IT-300003' WHERE st.Company=@co AND st.Code='SIS-CHAKAN';
INSERT dbo.SvcVisits(Company,Number,Customer,Site,Code,VisitDate,Kind,State,Reason,Technician,TechPhone,Failures,Version,CreatedBy,CreatedAt,Active,RegionId,Priority,Category,Description,RaisedBy,OwnerUser,RoutedAt,ContactName,ContactPhone)
SELECT @co,'SR-SIS-0004',cu.Name,st.Site,st.Code,@today,'Corrective','Assigned',N'Compressor not building pressure',@tech,@techPhone,0,1,@tag,@now,1,st.RegionId,'High',N'Not working',N'Reciprocating compressor in the workshop is not reaching set pressure; suspected worn valve plates and oil seal.','Staff','regionadmin',@now,st.Contact,st.Phone
FROM dbo.SvcSites st JOIN dbo.SvcCustomers cu ON cu.Id=st.CustomerId WHERE st.Company=@co AND st.Code='SIS-CHAKAN';
INSERT dbo.SvcLines(Company,VisitId,AssetId,VisitDate,Frequency,Outcome,Notes,AmcId)
SELECT @co,vi.Id,a.Id,vi.VisitDate,'Once','Pending',NULL,NULL FROM dbo.SvcVisits vi JOIN dbo.SvcAssets a ON a.Company=@co AND a.Serial='SIS-RC-0009' WHERE vi.Company=@co AND vi.Number='SR-SIS-0004';
INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Recorded,Details)
SELECT @co,vi.Id,e.ev,'Admin',@now,NULL FROM dbo.SvcVisits vi CROSS JOIN (VALUES('Registered'),('Routed'),('Assign')) e(ev) WHERE vi.Company=@co AND vi.Number='SR-SIS-0004';
COMMIT;
SELECT i.ItemCode,i.ServiceCharge,i.TaxPercent FROM dbo.SvcItems i WHERE i.Company=@co AND i.ItemCode='IT-300003';
SELECT TOP 4 ItemCode,Name,SellingPrice FROM dbo.SvcItems WHERE Company=@co AND ItemCode LIKE 'SP-300003-%';
