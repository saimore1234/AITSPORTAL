SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
IF DB_NAME()<>'SapB1Portal_ServiceDemo' THROW 50001,'Demo only',1;
BEGIN TRAN;
DECLARE @co varchar(10)='AOPL',@tag varchar(30)='NovaTreeDemo1',@now datetime2=SYSUTCDATETIME(),@day date=GETDATE();
IF EXISTS(SELECT 1 FROM SvcCustomers WITH(UPDLOCK,HOLDLOCK) WHERE Company=@co AND CreatedBy=@tag)
BEGIN ROLLBACK; PRINT 'Demo already installed'; RETURN; END;
DECLARE @c TABLE(n int,parent int,branch varchar(35),phone varchar(18),contact varchar(50));
INSERT @c VALUES(1,NULL,'Head Office','+12025550191','Nina Shah'),(2,1,'West Region','+12025550192','Amar Rao'),(3,1,'South Region','+12025550193','Isha Roy'),(4,2,'Pune','+12025550194','Amit Patil'),(5,2,'Mumbai','+12025550195','Mira Jain'),(6,3,'Chennai','+12025550196','Vijay Iyer');
IF EXISTS(SELECT 1 FROM @c x JOIN SvcCustomers c ON c.Company=@co AND (c.Mobile=x.phone OR c.WhatsApp=x.phone OR c.Name='TEST Nova '+x.branch OR c.CustomerCode=concat('DEMNV',x.n))) OR EXISTS(SELECT 1 FROM @c x JOIN SvcSites s ON s.Company=@co AND (s.Phone=x.phone OR s.WhatsApp=x.phone)) THROW 50002,'Demo contact collision',1;
INSERT SvcCustomers(Company,Name,Category,BillingAddress,Terms,Active,Version,ChangedBy,ChangedAt,CreatedBy,CreatedAt,CustomerCode,PrimaryContact,Mobile,WhatsApp,Email,WhatsAppConsent,PortalAccess)
SELECT @co,'TEST Nova '+branch,'Company','Demo campus, '+branch,'30 days',1,1,@tag,@now,@tag,@now,concat('DEMNV',n),contact,phone,phone,concat('nova',n,'@example.invalid'),0,1 FROM @c;
INSERT SvcParent SELECT @co,c.Id,p.Id FROM @c x JOIN SvcCustomers c ON c.Company=@co AND c.CustomerCode=concat('DEMNV',x.n) JOIN SvcCustomers p ON p.Company=@co AND p.CustomerCode=concat('DEMNV',x.parent);
INSERT SvcSupportLog(Company,Actor,EventName,RefId,Note) SELECT @co,@tag,'Link',h.ChildId,concat('Parent ',h.ParentId) FROM SvcParent h JOIN SvcCustomers c ON c.Id=h.ChildId WHERE h.Company=@co AND c.CreatedBy=@tag;
DECLARE @s TABLE(n int,c int,site varchar(40),city varchar(30),stage varchar(30),days int);
INSERT @s(n,c,site,city) VALUES(1,1,'Corporate office','Delhi'),(2,2,'West office','Nashik'),(3,3,'South office','Bengaluru'),(4,4,'Pune factory','Pune'),(5,5,'Mumbai warehouse','Mumbai'),(6,6,'Chennai plant','Chennai');
INSERT SvcSites(Company,CustomerId,Code,Site,Address,Contact,Phone,WhatsApp,Email,City,Region,Country,CreatedBy,CreatedAt,Active,Version)
SELECT @co,c.Id,concat('NVD0',s.n),s.site,concat('Demo road ',s.n,', ',s.city),c.PrimaryContact,c.Mobile,c.Mobile,c.Email,s.city,case s.n when 3 then 'Karnataka' when 6 then 'Tamil Nadu' when 1 then 'Delhi' else 'Maharashtra' end,'India',@tag,@now,1,1 FROM @s s JOIN SvcCustomers c ON c.Company=@co AND c.CustomerCode=concat('DEMNV',s.c);
IF @@ROWCOUNT<>6 THROW 50009,'Site mismatch',1;
IF (SELECT COUNT(*) FROM SvcParent h JOIN SvcCustomers c ON c.Company=h.Company AND c.Id=h.ChildId WHERE h.Company=@co AND c.CreatedBy=@tag)<>5 THROW 50010,'Link mismatch',1;
COMMIT;
SELECT c.Name,p.Name parent,s.Site FROM SvcCustomers c JOIN SvcSites s ON s.Company=c.Company AND s.CustomerId=c.Id LEFT JOIN SvcParent h ON h.Company=c.Company AND h.ChildId=c.Id LEFT JOIN SvcCustomers p ON p.Company=c.Company AND p.Id=h.ParentId WHERE c.Company=@co AND c.CreatedBy=@tag;