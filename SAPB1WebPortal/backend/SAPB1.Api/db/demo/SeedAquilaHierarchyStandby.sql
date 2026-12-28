SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
IF DB_NAME()<>'SapB1Portal_ServiceDemo' THROW 50001,'Demo only',1;
BEGIN TRAN;
DECLARE @co varchar(10)='AOPL',@tag varchar(30)='AquilaTreeDemo1',@now datetime2=SYSUTCDATETIME(),@day date=GETDATE();
IF EXISTS(SELECT 1 FROM SvcCustomers WITH(UPDLOCK,HOLDLOCK) WHERE Company=@co AND CreatedBy=@tag)
BEGIN ROLLBACK; PRINT 'Demo already installed'; RETURN; END;
DECLARE @c TABLE(n int,parent int,branch varchar(35),phone varchar(18),contact varchar(50));
INSERT @c VALUES(1,NULL,'Head Office','+12025550181','Anita Shah'),(2,1,'Maharashtra','+12025550182','Ajay Patil'),(3,2,'Pune','+12025550183','Neha Rao'),(4,2,'Mumbai','+12025550184','Dev Shah'),(5,1,'Gujarat','+12025550185','Kiran Joshi');
IF EXISTS(SELECT 1 FROM @c x JOIN SvcCustomers c ON c.Company=@co AND (c.Mobile=x.phone OR c.WhatsApp=x.phone OR c.Name='TEST Aquila '+x.branch OR c.CustomerCode=concat('DEMAQ',x.n))) OR EXISTS(SELECT 1 FROM @c x JOIN SvcSites s ON s.Company=@co AND (s.Phone=x.phone OR s.WhatsApp=x.phone)) THROW 50002,'Demo contact collision',1;
INSERT SvcCustomers(Company,Name,Category,BillingAddress,Terms,Active,Version,ChangedBy,ChangedAt,CreatedBy,CreatedAt,CustomerCode,PrimaryContact,Mobile,WhatsApp,Email,WhatsAppConsent,PortalAccess)
SELECT @co,'TEST Aquila '+branch,'Company','Demo campus, '+branch,'30 days',1,1,@tag,@now,@tag,@now,concat('DEMAQ',n),contact,phone,phone,concat('aquila',n,'@example.invalid'),0,1 FROM @c;
INSERT SvcParent SELECT @co,c.Id,p.Id FROM @c x JOIN SvcCustomers c ON c.Company=@co AND c.CustomerCode=concat('DEMAQ',x.n) JOIN SvcCustomers p ON p.Company=@co AND p.CustomerCode=concat('DEMAQ',x.parent);
INSERT SvcSupportLog(Company,Actor,EventName,RefId,Note) SELECT @co,@tag,'Link',h.ChildId,concat('Parent ',h.ParentId) FROM SvcParent h JOIN SvcCustomers c ON c.Id=h.ChildId WHERE h.Company=@co AND c.CreatedBy=@tag;
DECLARE @s TABLE(n int,c int,site varchar(40),city varchar(30),stage varchar(30),days int);
INSERT @s VALUES(1,1,'Corporate tower','Delhi','Requested',7),(2,2,'Regional office','Nashik','Approved',6),(3,3,'Chakan plant','Pune','Dispatched',3),(4,3,'Hinjawadi campus','Pune','On site',-3),(5,4,'Andheri office','Mumbai','Collect standby',2),(6,4,'Powai depot','Mumbai','Inspection',-1),(7,5,'Ahmedabad factory','Ahmedabad','Under repair',-2),(8,5,'Surat warehouse','Surat','Returned',-1);
INSERT SvcSites(Company,CustomerId,Code,Site,Address,Contact,Phone,WhatsApp,Email,City,Region,Country,CreatedBy,CreatedAt,Active,Version)
SELECT @co,c.Id,concat('AQD0',s.n),s.site,concat('Demo road ',s.n,', ',s.city),c.PrimaryContact,c.Mobile,c.Mobile,c.Email,s.city,case when s.n>6 then 'Gujarat' when s.n=1 then 'Delhi' else 'Maharashtra' end,'India',@tag,@now,1,1 FROM @s s JOIN SvcCustomers c ON c.Company=@co AND c.CustomerCode=concat('DEMAQ',s.c);
INSERT SvcAssets(Company,Customer,Mobile,OrderNo,Site,Code,Address,SubLocation,Serial,Item,Model,ItemGroup,Description,Coverage,Starts,Ends,CreatedBy,CreatedAt,Active,Version,EquipmentCode,ItemId,Brand,InstallDate,WarrantyStart,WarrantyEnd,Condition,Status,QrToken)
SELECT @co,c.Name,c.Mobile,concat('DEMO-AQ-',x.n),s.Site,s.Code,s.Address,case when k=1 then 'Cooling room' else 'Utilities' end,concat('DEMO-AQ-',x.n,'-',k),i.Name,i.Model,i.ItemGroup,i.Name,'None',dateadd(year,-2,@day),dateadd(year,-1,@day),@tag,@now,1,1,concat('EQ-AQD-',x.n,k),i.Id,i.Brand,dateadd(year,-2,@day),dateadd(year,-2,@day),dateadd(year,-1,@day),'Good','Active',replace(convert(varchar(36),newid()),'-','')
FROM @s x JOIN SvcSites s ON s.Company=@co AND s.Code=concat('AQD0',x.n) JOIN SvcCustomers c ON c.Id=s.CustomerId AND c.Company=@co CROSS JOIN (VALUES(1),(2)) t(k) JOIN SvcItems i ON i.Company=@co AND i.ItemCode=case when k=1 then 'IT-100002' else 'IT-100003' end;
IF @@ROWCOUNT<>16 THROW 50003,'Equipment mismatch',1;
INSERT SvcAmcContracts(Company,AmcNumber,CustomerId,SiteCode,ContractType,Status,StartDate,EndDate,Frequency,IncludedVisits,Amount,TaxPercent,TaxAmount,Total,PaymentTerms,PaymentStatus,SlaResponseHours,Terms,SubmittedBy,SubmittedAt,ApprovedBy,ApprovedAt,CreatedBy,CreatedAt,Version)
SELECT @co,concat('AMC-',s.Code),s.CustomerId,s.Code,'Comprehensive','Active',dateadd(day,-60,@day),dateadd(day,305,@day),'Quarterly',4,12000,18,2160,14160,'Advance','Paid',8,'Demo pump coverage',@tag,@now,@tag,@now,@tag,@now,1 FROM SvcSites s WHERE s.Company=@co AND s.CreatedBy=@tag;
INSERT SvcAmcEquipment(Company,AmcId,AssetId,Coverage,Frequency,Active)
SELECT @co,m.Id,a.Id,'Comprehensive','Quarterly',1 FROM SvcAmcContracts m JOIN SvcAssets a ON a.Company=m.Company AND a.Code=m.SiteCode AND a.Serial like 'DEMO-AQ-%-2' WHERE m.Company=@co AND m.CreatedBy=@tag;
INSERT SvcVisits(Company,Number,Customer,Site,Code,VisitDate,Kind,State,Reason,Technician,Failures,Version,CreatedBy,CreatedAt,Active,Priority,Category,Description,RaisedBy,ContactName,ContactPhone)
SELECT @co,concat('DEMO-AQ-',x.n,'-',k),c.Name,s.Site,s.Code,dateadd(day,case when k=2 then x.n+4 when x.n<=2 then 0 else -x.n end,@day),case when k=1 then 'Corrective' else 'Preventive' end,case when k=2 then 'Planned' when x.n=8 then 'Closed' when x.n<=2 then 'Assigned' else 'In progress' end,case when k=1 then 'Chiller compressor fault' else 'Quarterly maintenance' end,case when k=1 then 'tech1' end,0,1,@tag,dateadd(day,-x.n,@now),1,case when k=1 then 'High' else 'Medium' end,case when k=1 then 'Not working' else 'Preventive maintenance' end,case when k=1 then 'Temperature rising. Temporary chiller requested.' else 'Check pump seals and pressure.' end,'Staff',s.Contact,s.Phone FROM @s x JOIN SvcSites s ON s.Company=@co AND s.Code=concat('AQD0',x.n) JOIN SvcCustomers c ON c.Company=@co AND c.Id=s.CustomerId CROSS JOIN (VALUES(1),(2)) t(k);
INSERT SvcLines(Company,VisitId,AssetId,VisitDate,Frequency,Outcome,Notes,AmcId)
SELECT @co,v.Id,a.Id,v.VisitDate,case when v.Kind='Preventive' then 'Quarterly' else 'Once' end,case when v.State='Closed' then 'Serviced' else 'Pending' end,case when v.State='Closed' then 'Compressor repaired and tested' end,m.AmcId FROM SvcVisits v JOIN SvcAssets a ON a.Company=v.Company AND a.Serial=v.Number LEFT JOIN SvcAmcEquipment m ON m.Company=a.Company AND m.AssetId=a.Id WHERE v.Company=@co AND v.CreatedBy=@tag;
IF @@ROWCOUNT<>16 THROW 50004,'Lines mismatch',1;
INSERT SvcHistory(Company,VisitId,Event,Actor,Recorded,Details) SELECT @co,v.Id,'Registered',@tag,v.CreatedAt,'Demo service request' FROM SvcVisits v WHERE v.Company=@co AND v.CreatedBy=@tag;
INSERT SvcStandbyUnit(Company,Model,Serial) SELECT @co,'CT-20W',concat('STB-AQD-0',n) FROM @s;
INSERT SvcLoan(Company,VisitId,AssetId,UnitId,Due,Stage,Finished)
SELECT @co,v.Id,l.AssetId,case when x.n>2 then u.Id end,dateadd(day,x.days,@day),x.stage,case when x.n=8 then @now end FROM @s x JOIN SvcVisits v ON v.Company=@co AND v.Number=concat('DEMO-AQ-',x.n,'-1') JOIN SvcLines l ON l.Company=v.Company AND l.VisitId=v.Id JOIN SvcStandbyUnit u ON u.Company=@co AND u.Serial=concat('STB-AQD-0',x.n);
IF @@ROWCOUNT<>8 THROW 50005,'Loan mismatch',1;
INSERT SvcSupportLog(Company,Actor,EventName,RefId,Note,Recorded)
SELECT @co,@tag,e.ev,l.Id,concat('Demo ',v.Number,' / ',e.ev),dateadd(hour,e.i-10,@now) FROM SvcLoan l JOIN SvcVisits v ON v.Id=l.VisitId AND v.Company=l.Company CROSS JOIN (VALUES(1,'Request'),(2,'Approve'),(3,'Dispatch'),(4,'Acknowledge'),(5,'Reinstall'),(6,'Return'),(7,'Repair'),(8,'Retest'),(9,'Pass')) e(i,ev) WHERE v.CreatedBy=@tag AND v.Company=@co AND e.i<=case l.Stage when 'Requested' then 1 when 'Approved' then 2 when 'Dispatched' then 3 when 'On site' then 4 when 'Collect standby' then 5 when 'Inspection' then 6 when 'Under repair' then 7 else 9 end;
COMMIT;
PRINT 'Aquila demo installed';

