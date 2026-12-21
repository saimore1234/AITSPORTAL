/* Realistic made-up Service data for a DEMO COPY of the portal database (never production).
   - Every row it creates is tagged CreatedBy = 'demo-seed' so SeedServiceDemoData_Remove.sql can take it out again.
   - Pure SQL: it queues no message of any kind. Phone numbers are invalid made-up numbers (+9190000xxxxx) and WhatsApp consent is OFF.
   - Safe to run twice: it stops if the demo customers already exist.
   Usage: sqlcmd -S localhost -E -C -d SapB1Portal_ServiceDemo -I -b -i SeedServiceDemoData.sql */
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @co nvarchar(20)='AOPL', @tag nvarchar(50)='demo-seed', @now datetime2=SYSUTCDATETIME(), @today date=CAST(SYSUTCDATETIME() AS date);
IF EXISTS(SELECT 1 FROM dbo.SvcCustomers WHERE Company=@co AND CreatedBy=@tag) BEGIN PRINT 'Demo data already present - nothing done.'; RETURN; END
BEGIN TRAN;

/* regions */
INSERT dbo.SvcRegions(Company,Code,Name,BranchCode,AdminUser,BackupAdminUser,EscalationUser,WorkStart,WorkEnd,WeeklyOff,Active,CreatedBy,CreatedAt,Version)
VALUES(@co,'MUMBAI','Mumbai Metro',NULL,'regionadmin',NULL,'Neha','09:00','18:00','Sun',1,@tag,@now,1),(@co,'NASHIK','Nashik',NULL,'regionadmin',NULL,'Neha','09:00','18:00','Sun',1,@tag,@now,1);
DECLARE @rMum int=(SELECT Id FROM dbo.SvcRegions WHERE Company=@co AND Code='MUMBAI'), @rNsk int=(SELECT Id FROM dbo.SvcRegions WHERE Company=@co AND Code='NASHIK'), @rPune int=(SELECT Id FROM dbo.SvcRegions WHERE Company=@co AND Code='PUNE');
INSERT dbo.SvcRegionAreas(Company,RegionId,Country,State,District,City,PostalCode,Priority,Active,CreatedBy,CreatedAt)
VALUES(@co,@rMum,'India','Maharashtra','Mumbai','Mumbai',NULL,100,1,@tag,@now),(@co,@rMum,'India','Maharashtra','Thane','Thane',NULL,100,1,@tag,@now),(@co,@rNsk,'India','Maharashtra','Nashik','Nashik',NULL,100,1,@tag,@now);

/* technicians (made-up) */
INSERT dbo.SvcTechnicians(Company,Username,DisplayName,Mobile,WhatsApp,Available,MaxVisitsPerDay,Active,CreatedBy,CreatedAt,Version) VALUES
(@co,'demo.rahul','Rahul Patil','+919000000101','+919000000101',1,6,1,@tag,@now,1),(@co,'demo.amit','Amit Deshmukh','+919000000102','+919000000102',1,6,1,@tag,@now,1),
(@co,'demo.priya','Priya Nair','+919000000103','+919000000103',1,5,1,@tag,@now,1),(@co,'demo.vikram','Vikram Shinde','+919000000104','+919000000104',1,6,1,@tag,@now,1),
(@co,'demo.sana','Sana Khan','+919000000105','+919000000105',0,4,1,@tag,@now,1);
INSERT dbo.SvcTechnicianRegions(Company,Username,RegionId) VALUES(@co,'demo.rahul',@rPune),(@co,'demo.amit',@rPune),(@co,'demo.priya',@rMum),(@co,'demo.vikram',@rMum),(@co,'demo.sana',@rNsk),(@co,'demo.amit',@rNsk);

/* items and spares */
INSERT dbo.SvcItems(Company,ItemCode,Name,ItemGroup,Category,Brand,Manufacturer,Model,Uom,TracksSerial,TracksBatch,WarrantyMonths,AmcMonths,PmFrequency,InstallRequired,Serviceable,IsSparePart,SellingPrice,ServiceCharge,TaxPercent,Active,CreatedBy,CreatedAt,Version) VALUES
(@co,'IT-100001','Screw Air Compressor 15 HP','Compressors','Machinery','Atlas Pro','Atlas Pro India','AP-15S','Nos',1,0,12,12,'Quarterly',1,1,0,385000,4500,18,1,@tag,@now,1),
(@co,'IT-100002','Industrial Chiller 20 TR','Chillers','Machinery','CoolTech','CoolTech Systems','CT-20W','Nos',1,0,12,12,'Quarterly',1,1,0,640000,6000,18,1,@tag,@now,1),
(@co,'IT-100003','Centrifugal Pump Set 5 HP','Pumps','Machinery','Hydroflow','Hydroflow Ltd','HF-5C','Nos',1,0,12,12,'HalfYearly',1,1,0,48000,1800,18,1,@tag,@now,1),
(@co,'IT-100004','RO Water Plant 1000 LPH','Water treatment','Machinery','AquaPure','AquaPure Engineering','AQ-1000','Nos',1,0,12,12,'Quarterly',1,1,0,215000,3200,18,1,@tag,@now,1),
(@co,'IT-100005','Diesel Generator 125 kVA','Power','Machinery','PowerGen','PowerGen India','PG-125D','Nos',1,0,24,12,'Quarterly',1,1,0,1150000,7500,18,1,@tag,@now,1),
(@co,'IT-100006','Pouch Sealing Machine','Packaging','Machinery','SealMaster','SealMaster Works','SM-400','Nos',1,0,12,12,'HalfYearly',1,1,0,92000,2200,18,1,@tag,@now,1),
(@co,'SP-100001','Air Filter Element','Spares','Spare part','Atlas Pro',NULL,'AF-15','Nos',0,0,0,0,'None',0,0,1,2400,0,18,1,@tag,@now,1),
(@co,'SP-100002','Oil Separator','Spares','Spare part','Atlas Pro',NULL,'OS-15','Nos',0,0,0,0,'None',0,0,1,6800,0,18,1,@tag,@now,1),
(@co,'SP-100003','Mechanical Seal','Spares','Spare part','Hydroflow',NULL,'MS-5','Nos',0,0,0,0,'None',0,0,1,3100,0,18,1,@tag,@now,1),
(@co,'SP-100004','RO Membrane 4040','Spares','Spare part','AquaPure',NULL,'RM-4040','Nos',0,0,0,0,'None',0,0,1,18500,0,18,1,@tag,@now,1);
INSERT dbo.SvcItemSpares(Company,ItemId,SpareItemId)
SELECT @co,i.Id,s.Id FROM dbo.SvcItems i JOIN dbo.SvcItems s ON s.Company=i.Company AND s.CreatedBy=@tag AND s.IsSparePart=1 AND s.Brand=i.Brand WHERE i.Company=@co AND i.CreatedBy=@tag AND i.IsSparePart=0;

/* customers and sites */
CREATE TABLE #C(k int, code varchar(20) COLLATE DATABASE_DEFAULT, name nvarchar(150) COLLATE DATABASE_DEFAULT, cat nvarchar(40) COLLATE DATABASE_DEFAULT, contact nvarchar(100) COLLATE DATABASE_DEFAULT, mobile varchar(20) COLLATE DATABASE_DEFAULT, gst varchar(20) COLLATE DATABASE_DEFAULT);
INSERT #C VALUES(1,'C-100001',N'Sahyadri Pharma Pvt Ltd','Company',N'Meera Kulkarni','+919000010001','27AABCS1234A1Z5'),(2,'C-100002',N'Bharat Foods & Beverages','Company',N'Sanjay Joshi','+919000010002','27AAECB5678B1Z2'),
(3,'C-100003',N'Konkan Cold Storage LLP','Company',N'Prakash Naik','+919000010003','27AAGFK9012C1Z8'),(4,'C-100004',N'Deccan Textile Mills','Company',N'Ritu Agarwal','+919000010004','27AABCD3456D1Z1'),
(5,'C-100005',N'Western Plastics Industries','Company',N'Nilesh Gawande','+919000010005','27AAEFW7890E1Z4'),(6,'C-100006',N'Ganga Water Technologies','Company',N'Farhan Sheikh','+919000010006','27AABCG2345F1Z7'),
(7,'C-100007',N'Metro Hospital & Research Centre','Company',N'Dr. Anjali Rao','+919000010007','27AAATM6789G1Z3'),(8,'C-100008',N'Shivneri Packaging Co','Company',N'Omkar Pawar','+919000010008','27AAHFS0123H1Z9');
INSERT dbo.SvcCustomers(Company,Name,Category,BillingAddress,Gstin,Terms,Active,Version,ChangedBy,ChangedAt,CreatedBy,CreatedAt,CustomerCode,PrimaryContact,Mobile,WhatsApp,Email,WhatsAppConsent,PortalAccess)
SELECT @co,name,cat,N'Plot '+CAST(k*12 AS nvarchar)+N', MIDC Industrial Area, Maharashtra',gst,N'30 days',1,1,@tag,@now,@tag,@now,code,contact,mobile,mobile,N'contact'+CAST(k AS nvarchar)+N'@example.invalid',0,0 FROM #C;
CREATE TABLE #S(code varchar(20) COLLATE DATABASE_DEFAULT, k int, site nvarchar(120) COLLATE DATABASE_DEFAULT, city nvarchar(60) COLLATE DATABASE_DEFAULT, district nvarchar(60) COLLATE DATABASE_DEFAULT, pin varchar(10) COLLATE DATABASE_DEFAULT, reg int, contact nvarchar(100) COLLATE DATABASE_DEFAULT, phone varchar(20) COLLATE DATABASE_DEFAULT);
INSERT #S VALUES
('SAHY-PUN',1,N'Sahyadri Pharma - Hinjewadi Plant',N'Pune',N'Pune','411057',@rPune,N'Meera Kulkarni','+919000020001'),
('BHAR-PUN',2,N'Bharat Foods - Chakan Unit',N'Pune',N'Pune','410501',@rPune,N'Sanjay Joshi','+919000020002'),
('BHAR-MUM',2,N'Bharat Foods - Andheri Depot',N'Mumbai',N'Mumbai','400093',@rMum,N'Kiran Shah','+919000020003'),
('KONK-MUM',3,N'Konkan Cold Storage - Vashi',N'Mumbai',N'Mumbai','400703',@rMum,N'Prakash Naik','+919000020004'),
('DECC-NSK',4,N'Deccan Textile - Satpur Mill',N'Nashik',N'Nashik','422007',@rNsk,N'Ritu Agarwal','+919000020005'),
('WEST-THN',5,N'Western Plastics - Wagle Estate',N'Thane',N'Thane','400604',@rMum,N'Nilesh Gawande','+919000020006'),
('GANG-PUN',6,N'Ganga Water - Pimpri Works',N'Pune',N'Pune','411018',@rPune,N'Farhan Sheikh','+919000020007'),
('METR-MUM',7,N'Metro Hospital - Powai Campus',N'Mumbai',N'Mumbai','400076',@rMum,N'Dr. Anjali Rao','+919000020008'),
('SHIV-NSK',8,N'Shivneri Packaging - Ambad',N'Nashik',N'Nashik','422010',@rNsk,N'Omkar Pawar','+919000020009');
INSERT dbo.SvcSites(Company,CustomerId,Code,Site,Address,Contact,Phone,WhatsApp,Email,City,Region,Country,PostalCode,CreatedBy,CreatedAt,Active,Version,District,RegionId)
SELECT @co,c.Id,s.code,s.site,s.site+N', '+s.city+N', Maharashtra',s.contact,s.phone,s.phone,NULL,s.city,N'Maharashtra',N'India',s.pin,@tag,@now,1,1,s.district,s.reg
FROM #S s JOIN #C k ON k.k=s.k JOIN dbo.SvcCustomers c ON c.Company=@co AND c.CustomerCode=k.code;

/* machines (the last two sit at the owner's existing test customer site 400013) */
CREATE TABLE #A(serial varchar(40) COLLATE DATABASE_DEFAULT, site varchar(20) COLLATE DATABASE_DEFAULT, item varchar(20) COLLATE DATABASE_DEFAULT, ago int, cond varchar(10) COLLATE DATABASE_DEFAULT);
INSERT #A VALUES
('ACP15-2201','SAHY-PUN','IT-100001',420,'Good'),('CHL20-3310','SAHY-PUN','IT-100002',410,'Good'),('PMP5C-4402','SAHY-PUN','IT-100003',200,'New'),
('ACP15-2210','BHAR-PUN','IT-100001',380,'Fair'),('ROP10-5503','BHAR-PUN','IT-100004',300,'Good'),('SEAL4-6604','BHAR-PUN','IT-100006',150,'New'),
('CHL20-3321','BHAR-MUM','IT-100002',260,'Good'),('DG125-7705','KONK-MUM','IT-100005',500,'Fair'),('CHL20-3330','KONK-MUM','IT-100002',495,'Poor'),
('ACP15-2234','DECC-NSK','IT-100001',700,'Fair'),('PMP5C-4430','DECC-NSK','IT-100003',690,'Poor'),('ACP15-2240','WEST-THN','IT-100001',90,'New'),
('ROP10-5530','GANG-PUN','IT-100004',330,'Good'),('PMP5C-4455','GANG-PUN','IT-100003',325,'Good'),('DG125-7740','METR-MUM','IT-100005',600,'Good'),
('CHL20-3355','METR-MUM','IT-100002',590,'Good'),('ROP10-5560','METR-MUM','IT-100004',280,'Good'),('SEAL4-6650','SHIV-NSK','IT-100006',220,'Good'),('ACP15-2260','SHIV-NSK','IT-100001',215,'Good'),
('ACP15-9001','400013','IT-100001',240,'Good'),('PMP5C-9002','400013','IT-100003',230,'Good');
DECLARE @eq int=(SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(EquipmentCode,4,10) AS int)),0) FROM dbo.SvcAssets WHERE Company=@co);
INSERT dbo.SvcAssets(Company,Customer,Mobile,OrderNo,Site,Code,Address,SubLocation,Serial,Item,Model,ItemGroup,Description,Coverage,Starts,Ends,CreatedBy,CreatedAt,Active,Version,EquipmentCode,ItemId,Brand,InstallDate,PurchaseDate,WarrantyStart,WarrantyEnd,Condition,Status,QrToken)
SELECT @co,cu.Name,cu.Mobile,'ORD-'+a.serial,st.Site,a.site,st.Address,N'',a.serial,i.Name,i.Model,i.ItemGroup,i.Name+N' ('+a.serial+N')','None',DATEADD(day,-a.ago,@today),DATEADD(day,365-a.ago,@today),@tag,@now,1,1,
 'EQ-'+FORMAT(@eq+ROW_NUMBER() OVER(ORDER BY a.serial),'000000'),i.Id,i.Brand,DATEADD(day,-a.ago,@today),DATEADD(day,-a.ago-7,@today),DATEADD(day,-a.ago,@today),DATEADD(month,i.WarrantyMonths,DATEADD(day,-a.ago,@today)),a.cond,'Active',LOWER(REPLACE(CAST(NEWID() AS varchar(36)),'-',''))
FROM #A a JOIN dbo.SvcSites st ON st.Company=@co AND st.Code=a.site JOIN dbo.SvcCustomers cu ON cu.Company=@co AND cu.Id=st.CustomerId JOIN dbo.SvcItems i ON i.Company=@co AND i.ItemCode=a.item;

/* AMC contracts */
CREATE TABLE #M(no varchar(20) COLLATE DATABASE_DEFAULT, site varchar(20) COLLATE DATABASE_DEFAULT, typ varchar(20) COLLATE DATABASE_DEFAULT, st varchar(20) COLLATE DATABASE_DEFAULT, s int, e int, fr varchar(12) COLLATE DATABASE_DEFAULT, amt decimal(12,2), pay varchar(10) COLLATE DATABASE_DEFAULT, sla int);
INSERT #M VALUES
('AMC-D-0001','SAHY-PUN','Comprehensive','Active',-120,245,'Quarterly',148000,'Paid',8),('AMC-D-0002','BHAR-PUN','Comprehensive','Active',-200,165,'Quarterly',126000,'Paid',8),
('AMC-D-0003','KONK-MUM','NonComprehensive','Active',-345,20,'Quarterly',88000,'Partial',24),('AMC-D-0004','METR-MUM','Comprehensive','Active',-60,305,'Quarterly',212000,'Paid',4),
('AMC-D-0005','GANG-PUN','LabourOnly','Approved',5,370,'HalfYearly',54000,'Unpaid',24),('AMC-D-0006','SHIV-NSK','Comprehensive','PendingApproval',10,375,'Quarterly',92000,'Unpaid',NULL),
('AMC-D-0007','DECC-NSK','NonComprehensive','Expired',-400,-35,'HalfYearly',64000,'Paid',24),('AMC-D-0008','WEST-THN','Paid','Draft',15,380,'Yearly',36000,'Unpaid',NULL);
INSERT dbo.SvcAmcContracts(Company,AmcNumber,CustomerId,SiteCode,RegionId,ContractType,Status,StartDate,EndDate,Frequency,IncludedVisits,Amount,TaxPercent,TaxAmount,Total,PaymentTerms,PaymentStatus,SlaResponseHours,Terms,SubmittedBy,SubmittedAt,ApprovedBy,ApprovedAt,CreatedBy,CreatedAt,Version)
SELECT @co,m.no,st.CustomerId,m.site,st.RegionId,m.typ,m.st,DATEADD(day,m.s,@today),DATEADD(day,m.e,@today),m.fr,CASE m.fr WHEN 'Monthly' THEN 12 WHEN 'Quarterly' THEN 4 WHEN 'HalfYearly' THEN 2 ELSE 1 END,m.amt,18,ROUND(m.amt*.18,2),ROUND(m.amt*1.18,2),N'50% advance, balance on completion',m.pay,m.sla,
 N'Preventive visits as per schedule. Breakdown response within the stated hours on working days. Consumables are excluded unless listed.',
 CASE WHEN m.st='Draft' THEN NULL ELSE 'Admin' END,CASE WHEN m.st='Draft' THEN NULL ELSE @now END,CASE WHEN m.st IN ('Active','Approved','Expired') THEN 'Admin' END,CASE WHEN m.st IN ('Active','Approved','Expired') THEN @now END,@tag,@now,1
FROM #M m JOIN dbo.SvcSites st ON st.Company=@co AND st.Code=m.site;
INSERT dbo.SvcAmcEquipment(Company,AmcId,AssetId,Coverage,Frequency,IncludedSpares,ExcludedSpares,Active)
SELECT @co,c.Id,a.Id,c.ContractType,c.Frequency,
 CASE c.ContractType WHEN 'Comprehensive' THEN N'Air filter, oil filter, belts, mechanical seals, gaskets' WHEN 'NonComprehensive' THEN N'Gaskets, belts' ELSE NULL END,
 CASE c.ContractType WHEN 'Comprehensive' THEN N'Motor rewinding, damage by misuse, consumables' ELSE N'All other spare parts, motor rewinding, consumables' END,1
FROM dbo.SvcAmcContracts c JOIN dbo.SvcAssets a ON a.Company=@co AND a.Code=c.SiteCode WHERE c.Company=@co AND c.CreatedBy=@tag;
UPDATE a SET Coverage='AMC',AmcStart=c.StartDate,AmcEnd=c.EndDate FROM dbo.SvcAssets a JOIN dbo.SvcAmcContracts c ON c.Company=a.Company AND c.SiteCode=a.Code AND c.CreatedBy=@tag AND c.Status IN('Active','Approved') WHERE a.Company=@co;
/* the two machines at the owner's test site join its existing contract */
INSERT dbo.SvcAmcEquipment(Company,AmcId,AssetId,Coverage,Frequency,IncludedSpares,ExcludedSpares,Active)
SELECT @co,c.Id,a.Id,'Comprehensive','Quarterly',N'Air filter, oil filter, belts, gaskets',N'Motor rewinding, damage by misuse, consumables',1
FROM dbo.SvcAmcContracts c JOIN dbo.SvcAssets a ON a.Company=@co AND a.Code='400013' AND a.CreatedBy=@tag WHERE c.Company=@co AND c.AmcNumber='AMC-000001';

/* visits */
CREATE TABLE #V(n int identity, site varchar(20) COLLATE DATABASE_DEFAULT, serial varchar(40) COLLATE DATABASE_DEFAULT, d int, kind varchar(12) COLLATE DATABASE_DEFAULT, st varchar(20) COLLATE DATABASE_DEFAULT, tech varchar(30) COLLATE DATABASE_DEFAULT, prio varchar(10) COLLATE DATABASE_DEFAULT, cat nvarchar(60) COLLATE DATABASE_DEFAULT, descr nvarchar(300) COLLATE DATABASE_DEFAULT, rating int, raisedBy varchar(12) COLLATE DATABASE_DEFAULT);
INSERT #V(site,serial,d,kind,st,tech,prio,cat,descr,rating,raisedBy) VALUES
('SAHY-PUN','ACP15-2201',-80,'Preventive','Closed','demo.rahul','Medium',NULL,N'Quarterly preventive service',5,'Staff'),
('SAHY-PUN','CHL20-3310',-79,'Preventive','Closed','demo.rahul','Medium',NULL,N'Quarterly preventive service',4,'Staff'),
('SAHY-PUN','ACP15-2201',-34,'Corrective','Closed','demo.amit','High',N'Not working',N'Compressor tripping after 10 minutes of running',5,'Customer'),
('SAHY-PUN','ACP15-2201',9,'Preventive','Planned',NULL,'Medium',NULL,N'Quarterly preventive service',NULL,'Staff'),
('SAHY-PUN','PMP5C-4402',-3,'Corrective','Closed','demo.amit','Low',N'General query',N'Pump pressure gauge reading check',5,'Customer'),
('BHAR-PUN','ACP15-2210',-70,'Preventive','Closed','demo.amit','Medium',NULL,N'Quarterly preventive service',4,'Staff'),
('BHAR-PUN','ROP10-5503',-18,'Corrective','Closed','demo.rahul','Medium',N'Noise or vibration',N'Pump vibrating heavily during start-up',3,'Customer'),
('BHAR-PUN','ACP15-2210',-2,'Corrective','Awaiting OTP','demo.amit','High',N'Leakage',N'Oil leakage near the separator',NULL,'Customer'),
('BHAR-MUM','CHL20-3321',0,'Corrective','In progress','demo.priya','Critical',N'Not working',N'Chiller not cooling, stock at risk',NULL,'Customer'),
('KONK-MUM','DG125-7705',-5,'Corrective','Work completed','demo.vikram','High',N'Not working',N'DG set failed to start on mains failure',NULL,'Customer'),
('KONK-MUM','CHL20-3330',1,'Corrective','Assigned','demo.priya','High',N'Performance issue',N'Cooling takes much longer than before',NULL,'Customer'),
('KONK-MUM','DG125-7705',22,'Preventive','Planned',NULL,'Medium',NULL,N'Quarterly preventive service',NULL,'Staff'),
('DECC-NSK','ACP15-2234',-60,'Preventive','Closed','demo.sana','Medium',NULL,N'Half-yearly preventive service',4,'Staff'),
('DECC-NSK','PMP5C-4430',3,'Corrective','Assigned','demo.sana','Medium',N'Noise or vibration',N'Bearing noise from pump set',NULL,'Customer'),
('WEST-THN','ACP15-2240',0,'Corrective','Planned',NULL,'Low',N'General query',N'Need guidance on pressure setting',NULL,'Customer'),
('GANG-PUN','ROP10-5530',-45,'Corrective','Closed','demo.rahul','Medium',N'Performance issue',N'Low permeate output',5,'Customer'),
('GANG-PUN','PMP5C-4455',6,'Preventive','Assigned','demo.amit','Medium',NULL,N'Half-yearly preventive service',NULL,'Staff'),
('METR-MUM','DG125-7740',-58,'Preventive','Closed','demo.vikram','High',NULL,N'Quarterly preventive service',5,'Staff'),
('METR-MUM','CHL20-3355',-57,'Preventive','Closed','demo.vikram','High',NULL,N'Quarterly preventive service',5,'Staff'),
('METR-MUM','ROP10-5560',-12,'Corrective','Closed','demo.priya','Critical',N'Not working',N'RO plant tripped, supply affected',4,'Customer'),
('METR-MUM','DG125-7740',31,'Preventive','Planned',NULL,'High',NULL,N'Quarterly preventive service',NULL,'Staff'),
('SHIV-NSK','SEAL4-6650',-8,'Corrective','Closed','demo.sana','Low',N'Spare parts request',N'Heating element replacement',4,'Customer'),
('SHIV-NSK','ACP15-2260',2,'Corrective','In progress','demo.sana','Medium',N'Leakage',N'Air leakage at the outlet valve',NULL,'Customer'),
('400013','ACP15-9001',-75,'Preventive','Closed','demo.rahul','Medium',NULL,N'Quarterly preventive service',5,'Staff'),
('400013','PMP5C-9002',-74,'Preventive','Closed','demo.rahul','Medium',NULL,N'Quarterly preventive service',4,'Staff'),
('400013','ACP15-9001',-20,'Corrective','Closed','demo.amit','High',N'Noise or vibration',N'Loud noise from the compressor',NULL,'Customer'),
('400013','PMP5C-9002',3,'Corrective','Assigned','demo.rahul','Medium',N'Leakage',N'Water leakage at the pump seal',NULL,'Customer'),
('400013','ACP15-9001',15,'Preventive','Planned',NULL,'Medium',NULL,N'Quarterly preventive service',NULL,'Staff');

/* visit number = SR-<site code>-<running number after the ones that already exist> */
ALTER TABLE #V ADD num nvarchar(60) COLLATE DATABASE_DEFAULT;
UPDATE v SET num='SR-'+v.site+'-'+FORMAT(ISNULL((SELECT COUNT(*) FROM dbo.SvcVisits x WHERE x.Company=@co AND x.Code=v.site),0)+r.seq,'0000')
FROM #V v JOIN (SELECT n,ROW_NUMBER() OVER(PARTITION BY site ORDER BY n) seq FROM #V) r ON r.n=v.n;
INSERT dbo.SvcVisits(Company,Number,Customer,Site,Code,VisitDate,Kind,State,Reason,Technician,TechPhone,CheckIn,CheckOut,ClosedAt,Failures,Version,CreatedBy,CreatedAt,Active,RegionId,Priority,Category,Description,RaisedBy,OwnerUser,RoutedAt,ContactName,ContactPhone,AmcId,TechResponse,TechRespondedAt,TravelStatus,TravelAt)
SELECT @co,v.num,cu.Name,st.Site,v.site,DATEADD(day,v.d,@today),v.kind,v.st,
 CASE WHEN v.kind='Preventive' THEN N'AMC preventive maintenance' ELSE v.descr END,v.tech,t.Mobile,
 CASE WHEN r.rk>=3 THEN DATEADD(hour,10,CAST(DATEADD(day,v.d,@today) AS datetime2)) END,
 CASE WHEN r.rk>=4 THEN DATEADD(hour,13,CAST(DATEADD(day,v.d,@today) AS datetime2)) END,
 CASE WHEN r.rk>=6 THEN DATEADD(hour,14,CAST(DATEADD(day,v.d,@today) AS datetime2)) END,
 0,1,@tag,DATEADD(day,CASE WHEN v.kind='Preventive' THEN -3 ELSE -1 END,CAST(DATEADD(day,v.d,@today) AS datetime2)),1,st.RegionId,v.prio,v.cat,v.descr,v.raisedBy,'regionadmin',DATEADD(day,-1,CAST(DATEADD(day,v.d,@today) AS datetime2)),st.Contact,st.Phone,
 (SELECT TOP 1 c.Id FROM dbo.SvcAmcContracts c WHERE c.Company=@co AND c.SiteCode=v.site AND c.Status IN('Active','Approved','Expired') AND v.kind='Preventive' ORDER BY c.Id),
 CASE WHEN r.rk>=2 THEN 'Accepted' END,CASE WHEN r.rk>=2 THEN DATEADD(hour,-20,CAST(DATEADD(day,v.d,@today) AS datetime2)) END,
 CASE WHEN r.rk>=3 THEN 'Arrived' END,CASE WHEN r.rk>=3 THEN DATEADD(hour,9,CAST(DATEADD(day,v.d,@today) AS datetime2)) END
FROM #V v CROSS APPLY(SELECT CASE v.st WHEN 'Planned' THEN 1 WHEN 'Assigned' THEN 2 WHEN 'In progress' THEN 3 WHEN 'Work completed' THEN 4 WHEN 'Awaiting OTP' THEN 5 ELSE 6 END rk) r
JOIN dbo.SvcSites st ON st.Company=@co AND st.Code=v.site JOIN dbo.SvcCustomers cu ON cu.Company=@co AND cu.Id=st.CustomerId LEFT JOIN dbo.SvcTechnicians t ON t.Company=@co AND t.Username=v.tech;

INSERT dbo.SvcLines(Company,VisitId,AssetId,VisitDate,Frequency,Outcome,Notes,AmcId)
SELECT @co,vi.Id,a.Id,vi.VisitDate,CASE WHEN vi.Kind='Preventive' THEN 'Quarterly' ELSE 'Once' END,CASE WHEN vi.State='Closed' THEN 'Serviced' ELSE 'Pending' END,NULL,vi.AmcId
FROM #V v JOIN dbo.SvcVisits vi ON vi.Company=@co AND vi.Number=v.num JOIN dbo.SvcAssets a ON a.Company=@co AND a.Serial=v.serial;
INSERT dbo.SvcInspections(Company,VisitId,AssetId,Observed,RootCause,WorkPerformed,Result,RecordedBy,RecordedAt,Version)
SELECT @co,l.VisitId,l.AssetId,CASE WHEN vi.Kind='Preventive' THEN N'Machine running normally. Minor dust on filters.' ELSE vi.Description END,CASE WHEN vi.Kind='Preventive' THEN NULL ELSE N'Worn component identified during inspection' END,
 CASE WHEN vi.Kind='Preventive' THEN N'Cleaned filters, checked oil level, belt tension and electrical connections, recorded readings.' ELSE N'Replaced the worn part, tested under load for 30 minutes, customer satisfied.' END,
 CASE WHEN vi.State='Closed' THEN 'Serviced' ELSE 'Pending' END,vi.Technician,vi.CheckOut,1
FROM dbo.SvcLines l JOIN dbo.SvcVisits vi ON vi.Id=l.VisitId WHERE vi.Company=@co AND vi.CreatedBy=@tag AND vi.State IN('Work completed','Awaiting OTP','Closed');

CREATE TABLE #E(ev nvarchar(40) COLLATE DATABASE_DEFAULT, minrk int, hrs int, who nvarchar(20) COLLATE DATABASE_DEFAULT);
INSERT #E VALUES('Registered',1,-30,'C'),('Routed',1,-29,'A'),('Assign',2,-24,'A'),('Accept',2,-20,'T'),('Start travel',3,8,'T'),('Arrived',3,9,'T'),('Check in',3,10,'T'),('Check out',4,13,'T'),('Request OTP',5,13,'T'),('Verify',6,14,'C');
INSERT dbo.SvcHistory(Company,VisitId,Event,Actor,Recorded,Details)
SELECT @co,vi.Id,e.ev,CASE e.who WHEN 'T' THEN ISNULL(vi.Technician,'Admin') WHEN 'A' THEN 'Admin' ELSE CASE WHEN vi.RaisedBy='Customer' THEN 'customer:'+CAST(vi.Id AS varchar) ELSE 'Admin' END END,
 DATEADD(hour,e.hrs,CAST(vi.VisitDate AS datetime2)),NULL
FROM dbo.SvcVisits vi CROSS APPLY(SELECT CASE vi.State WHEN 'Planned' THEN 1 WHEN 'Assigned' THEN 2 WHEN 'In progress' THEN 3 WHEN 'Work completed' THEN 4 WHEN 'Awaiting OTP' THEN 5 ELSE 6 END rk) r
JOIN #E e ON e.minrk<=r.rk WHERE vi.Company=@co AND vi.CreatedBy=@tag AND NOT(e.ev IN('Assign','Accept') AND vi.Technician IS NULL);

INSERT dbo.SvcFeedback(Company,VisitId,CustomerId,Rating,Comment,SubmittedAt)
SELECT @co,vi.Id,st.CustomerId,v.rating,CASE v.rating WHEN 5 THEN N'Prompt and professional service.' WHEN 4 THEN N'Good work, slightly late arrival.' ELSE N'Issue fixed but it took two visits.' END,DATEADD(hour,20,CAST(vi.VisitDate AS datetime2))
FROM #V v JOIN dbo.SvcVisits vi ON vi.Company=@co AND vi.Number=v.num JOIN dbo.SvcSites st ON st.Company=@co AND st.Code=v.site
WHERE v.rating IS NOT NULL AND vi.State='Closed';

COMMIT;
SELECT (SELECT COUNT(*) FROM dbo.SvcCustomers WHERE CreatedBy=@tag) customers,(SELECT COUNT(*) FROM dbo.SvcSites WHERE CreatedBy=@tag) sites,(SELECT COUNT(*) FROM dbo.SvcAssets WHERE CreatedBy=@tag) machines,
 (SELECT COUNT(*) FROM dbo.SvcAmcContracts WHERE CreatedBy=@tag) contracts,(SELECT COUNT(*) FROM dbo.SvcVisits WHERE CreatedBy=@tag) visits,(SELECT COUNT(*) FROM dbo.SvcFeedback f JOIN dbo.SvcVisits v ON v.Id=f.VisitId WHERE v.CreatedBy=@tag) ratings;
