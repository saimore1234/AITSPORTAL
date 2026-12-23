-- Run with:  sqlcmd ... -v OwnWhatsApp="+91XXXXXXXXXX" -i SeedBillingOwnCustomer.sql   (the tester's own number is deliberately not stored in the repo)
/* Billing test calls for the owner's own test customer (AOPL customer Id 1, site 400013). Demo DB only. Turns WhatsApp consent ON for that customer. */
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @co nvarchar(20)='AOPL', @tag nvarchar(50)='demo-billing', @now datetime2=SYSUTCDATETIME(), @today date=CAST(SYSUTCDATETIME() AS date);
IF EXISTS(SELECT 1 FROM dbo.SvcAssets WHERE Company=@co AND Serial='BD-CHL-9003') BEGIN PRINT 'already added'; RETURN; END
BEGIN TRAN;
DECLARE @eq int=(SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(EquipmentCode,4,10) AS int)),0) FROM dbo.SvcAssets WHERE Company=@co);
INSERT dbo.SvcAssets(Company,Customer,Mobile,OrderNo,Site,Code,Address,SubLocation,Serial,Item,Model,ItemGroup,Description,Coverage,Starts,Ends,CreatedBy,CreatedAt,Active,Version,EquipmentCode,ItemId,Brand,InstallDate,PurchaseDate,WarrantyStart,WarrantyEnd,Condition,Status,QrToken)
SELECT @co,cu.Name,cu.Mobile,'ORD-'+a.serial,st.Site,st.Code,st.Address,N'',a.serial,i.Name,i.Model,i.ItemGroup,i.Name+N' ('+a.serial+N')','None',DATEADD(year,-3,@today),DATEADD(year,-2,@today),@tag,@now,1,1,
 'EQ-'+FORMAT(@eq+ROW_NUMBER() OVER(ORDER BY a.serial),'000000'),i.Id,i.Brand,DATEADD(year,-3,@today),DATEADD(year,-3,@today),DATEADD(year,-3,@today),'20230101','Good','Active',LOWER(REPLACE(CAST(NEWID() AS varchar(36)),'-',''))
FROM (VALUES('BD-CHL-9003','IT-100002'),('BD-PMP-9004','IT-100003')) a(serial,item)
JOIN dbo.SvcSites st ON st.Company=@co AND st.Code='400013' AND st.CustomerId=1 JOIN dbo.SvcCustomers cu ON cu.Id=1 JOIN dbo.SvcItems i ON i.Company=@co AND i.ItemCode=a.item;
UPDATE dbo.SvcCustomers SET WhatsApp='$(OwnWhatsApp)',WhatsAppConsent=1 WHERE Id=1 AND Company=@co;
DECLARE @n int=(SELECT COUNT(*) FROM dbo.SvcVisits WHERE Company=@co AND Code='400013');
CREATE TABLE #V(num nvarchar(60) COLLATE DATABASE_DEFAULT, serials nvarchar(100) COLLATE DATABASE_DEFAULT);
INSERT #V VALUES('SR-400013-'+FORMAT(@n+1,'0000'),'ACP15-9001,BD-CHL-9003'),('SR-400013-'+FORMAT(@n+2,'0000'),'BD-PMP-9004');
INSERT dbo.SvcVisits(Company,Number,Customer,Site,Code,VisitDate,Kind,State,Reason,Technician,TechPhone,Failures,Version,CreatedBy,CreatedAt,Active,RegionId,Priority,Category,Description,RaisedBy,OwnerUser,RoutedAt,ContactName,ContactPhone)
SELECT @co,v.num,cu.Name,st.Site,st.Code,@today,'Corrective','Assigned',N'Machine not working - billing test','demo.rahul',t.Mobile,0,1,@tag,@now,1,st.RegionId,'High',N'Not working',N'Machine not working - billing test','Staff','regionadmin',@now,st.Contact,st.Phone
FROM #V v JOIN dbo.SvcSites st ON st.Company=@co AND st.Code='400013' AND st.CustomerId=1 JOIN dbo.SvcCustomers cu ON cu.Id=1 LEFT JOIN dbo.SvcTechnicians t ON t.Company=@co AND t.Username='demo.rahul';
INSERT dbo.SvcLines(Company,VisitId,AssetId,VisitDate,Frequency,Outcome,Notes,AmcId)
SELECT @co,vi.Id,a.Id,vi.VisitDate,'Once','Pending',NULL,NULL FROM #V v JOIN dbo.SvcVisits vi ON vi.Company=@co AND vi.Number=v.num
JOIN dbo.SvcAssets a ON a.Company=@co AND a.Code='400013' AND a.CreatedBy IN('demo-seed','demo-billing') AND ','+v.serials+',' LIKE '%,'+a.Serial+',%';
INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Recorded,Details)
SELECT @co,vi.Id,e.ev,'Admin',@now,NULL FROM #V v JOIN dbo.SvcVisits vi ON vi.Company=@co AND vi.Number=v.num CROSS JOIN (VALUES('Registered'),('Routed'),('Assign')) e(ev);
COMMIT;
SELECT v.Number,v.State,a.Serial FROM dbo.SvcVisits v JOIN dbo.SvcLines l ON l.VisitId=v.Id JOIN dbo.SvcAssets a ON a.Id=l.AssetId WHERE v.CreatedBy=@tag AND v.Code='400013';
