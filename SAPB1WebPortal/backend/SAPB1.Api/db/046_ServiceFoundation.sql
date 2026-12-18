-- 046 Service foundation: audit, concurrency, branch, customer and site profile, entity audit log, new permissions.
-- PORTAL database only. Nothing here reads or writes SAP. Run after 043, 044, 045 (and 040 for number series), after a backup.
-- Idempotent: every column, index, table and permission is checked first, so a re-run changes nothing.
-- Existing columns are reused, never duplicated:
--   SvcCustomers  ChangedBy/ChangedAt = "updated by/at", Version, Active   (kept)
--   SvcAssets     CreatedBy/CreatedAt                                      (kept)
--   SvcVisits     Version                                                  (kept)
-- Rollback: 046_ServiceFoundation_Rollback.sql   Validation: 046_ServiceFoundation_Validation.sql
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;

IF OBJECT_ID('dbo.SvcCustomers','U') IS NULL OR OBJECT_ID('dbo.SvcSites','U') IS NULL
   OR OBJECT_ID('dbo.SvcAssets','U') IS NULL OR OBJECT_ID('dbo.SvcVisits','U') IS NULL
    THROW 50046, '046 needs migrations 043, 044 and 045 first.', 1;
IF COL_LENGTH('dbo.SvcSites','City') IS NULL
    THROW 50046, '046 needs migration 045 (SvcSites.City) first.', 1;

-- ---- A. columns --------------------------------------------------------------------------------
DECLARE @cols TABLE(Tbl sysname, Col sysname, Def nvarchar(400));
INSERT @cols VALUES
 -- customers: profile and consent. Company = portal company code (kept as the tenant key); BranchCode = SAP branch (OUBR.Code) when known.
 ('SvcCustomers','CreatedBy','nvarchar(128) NULL'),
 ('SvcCustomers','CreatedAt','datetime2 NOT NULL CONSTRAINT DF_SvcCustomers_CreatedAt DEFAULT SYSUTCDATETIME()'),
 ('SvcCustomers','BranchCode','nvarchar(20) NULL'),
 ('SvcCustomers','CustomerCode','varchar(20) NULL'),
 ('SvcCustomers','SapCardCode','nvarchar(15) NULL'),            -- link to an existing SAP business partner; NULL = portal-managed customer
 ('SvcCustomers','CustomerGroup','nvarchar(60) NULL'),
 ('SvcCustomers','PrimaryContact','nvarchar(120) NULL'),
 ('SvcCustomers','Mobile','varchar(16) NULL'),
 ('SvcCustomers','WhatsApp','varchar(16) NULL'),
 ('SvcCustomers','AltMobile','varchar(16) NULL'),
 ('SvcCustomers','Email','nvarchar(160) NULL'),
 ('SvcCustomers','ShippingAddress','nvarchar(240) NULL'),
 ('SvcCustomers','WhatsAppConsent','bit NOT NULL CONSTRAINT DF_SvcCustomers_WaConsent DEFAULT 0'),
 ('SvcCustomers','WhatsAppConsentAt','datetime2 NULL'),
 ('SvcCustomers','WhatsAppConsentBy','nvarchar(128) NULL'),
 ('SvcCustomers','PortalAccess','bit NOT NULL CONSTRAINT DF_SvcCustomers_PortalAccess DEFAULT 0'),
 ('SvcCustomers','LogoAttachmentId','bigint NULL'),               -- attachment table arrives in 048
 -- sites
 ('SvcSites','CreatedBy','nvarchar(128) NULL'),
 ('SvcSites','CreatedAt','datetime2 NOT NULL CONSTRAINT DF_SvcSites_CreatedAt DEFAULT SYSUTCDATETIME()'),
 ('SvcSites','UpdatedBy','nvarchar(128) NULL'),
 ('SvcSites','UpdatedAt','datetime2 NULL'),
 ('SvcSites','Active','bit NOT NULL CONSTRAINT DF_SvcSites_Active DEFAULT 1'),
 ('SvcSites','Version','int NOT NULL CONSTRAINT DF_SvcSites_Version DEFAULT 1'),
 ('SvcSites','BranchCode','nvarchar(20) NULL'),
 ('SvcSites','District','nvarchar(100) NULL'),
 ('SvcSites','Latitude','decimal(9,6) NULL'),
 ('SvcSites','Longitude','decimal(9,6) NULL'),
 ('SvcSites','MapUrl','nvarchar(400) NULL'),
 -- assets
 ('SvcAssets','UpdatedBy','nvarchar(128) NULL'),
 ('SvcAssets','UpdatedAt','datetime2 NULL'),
 ('SvcAssets','Active','bit NOT NULL CONSTRAINT DF_SvcAssets_Active DEFAULT 1'),
 ('SvcAssets','Version','int NOT NULL CONSTRAINT DF_SvcAssets_Version DEFAULT 1'),
 ('SvcAssets','BranchCode','nvarchar(20) NULL'),
 -- visits (the service call / ticket)
 ('SvcVisits','CreatedBy','nvarchar(128) NULL'),
 ('SvcVisits','CreatedAt','datetime2 NOT NULL CONSTRAINT DF_SvcVisits_CreatedAt DEFAULT SYSUTCDATETIME()'),
 ('SvcVisits','UpdatedBy','nvarchar(128) NULL'),
 ('SvcVisits','UpdatedAt','datetime2 NULL'),
 ('SvcVisits','Active','bit NOT NULL CONSTRAINT DF_SvcVisits_Active DEFAULT 1'),
 ('SvcVisits','BranchCode','nvarchar(20) NULL');

DECLARE @t sysname, @c sysname, @d nvarchar(400), @sql nvarchar(max);
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT Tbl,Col,Def FROM @cols;
OPEN cur; FETCH NEXT FROM cur INTO @t,@c,@d;
WHILE @@FETCH_STATUS=0
BEGIN
    IF COL_LENGTH('dbo.'+@t,@c) IS NULL
    BEGIN
        SET @sql='ALTER TABLE dbo.'+@t+' ADD '+QUOTENAME(@c)+' '+@d;
        EXEC(@sql);
    END
    FETCH NEXT FROM cur INTO @t,@c,@d;
END
CLOSE cur; DEALLOCATE cur;

-- ---- B. backfill from what the rows already say (only where the new value is still empty) ---------
-- Customers: the earliest we can know is the last change, so that is used for both "created" values.
EXEC('UPDATE dbo.SvcCustomers SET CreatedBy=ChangedBy WHERE CreatedBy IS NULL');
EXEC('UPDATE c SET CreatedAt=c.ChangedAt FROM dbo.SvcCustomers c WHERE c.CreatedAt>c.ChangedAt');
EXEC('UPDATE dbo.SvcSites SET CreatedBy=''migration'' WHERE CreatedBy IS NULL');
EXEC('UPDATE dbo.SvcVisits SET CreatedBy=''migration'' WHERE CreatedBy IS NULL');
-- Visits: the first history event is the real creation time and actor.
EXEC('UPDATE v SET CreatedAt=h.Recorded, CreatedBy=h.Actor
      FROM dbo.SvcVisits v CROSS APPLY (SELECT TOP(1) Recorded,Actor FROM dbo.SvcHistory x
        WHERE x.Company=v.Company AND x.VisitId=v.Id ORDER BY x.Id) h
      WHERE v.CreatedBy=''migration''');
-- Existing customer contact details were kept on the sites; the first site of a customer seeds the customer contact once.
EXEC('UPDATE c SET PrimaryContact=s.Contact, Mobile=s.Phone, WhatsApp=s.WhatsApp, Email=s.Email
      FROM dbo.SvcCustomers c CROSS APPLY (SELECT TOP(1) Contact,Phone,WhatsApp,Email FROM dbo.SvcSites x
        WHERE x.Company=c.Company AND x.CustomerId=c.Id ORDER BY x.Code) s
      WHERE c.PrimaryContact IS NULL AND c.Mobile IS NULL');
-- Existing customers never gave WhatsApp consent through this system: consent stays 0 until a person records it.

-- ---- C. indexes ----------------------------------------------------------------------------------
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcCustomers_Code' AND object_id=OBJECT_ID('dbo.SvcCustomers'))
    EXEC('CREATE UNIQUE INDEX UX_SvcCustomers_Code ON dbo.SvcCustomers(Company,CustomerCode) WHERE CustomerCode IS NOT NULL');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcCustomers_Sap' AND object_id=OBJECT_ID('dbo.SvcCustomers'))
    EXEC('CREATE INDEX IX_SvcCustomers_Sap ON dbo.SvcCustomers(Company,SapCardCode) WHERE SapCardCode IS NOT NULL');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcCustomers_Branch' AND object_id=OBJECT_ID('dbo.SvcCustomers'))
    EXEC('CREATE INDEX IX_SvcCustomers_Branch ON dbo.SvcCustomers(Company,BranchCode,Active)');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcSites_Area' AND object_id=OBJECT_ID('dbo.SvcSites'))
    EXEC('CREATE INDEX IX_SvcSites_Area ON dbo.SvcSites(Company,Country,Region,City,PostalCode)');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcAssets_Customer' AND object_id=OBJECT_ID('dbo.SvcAssets'))
    EXEC('CREATE INDEX IX_SvcAssets_Customer ON dbo.SvcAssets(Company,Customer,Active)');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcVisits_Technician' AND object_id=OBJECT_ID('dbo.SvcVisits'))
    EXEC('CREATE INDEX IX_SvcVisits_Technician ON dbo.SvcVisits(Company,Technician,State)');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcHistory_Visit' AND object_id=OBJECT_ID('dbo.SvcHistory'))
    EXEC('CREATE INDEX IX_SvcHistory_Visit ON dbo.SvcHistory(Company,VisitId,Id)');

-- ---- D. entity audit log: insert-only history of who changed which master record ------------------
IF OBJECT_ID('dbo.SvcAudit','U') IS NULL
CREATE TABLE dbo.SvcAudit(
 Id bigint IDENTITY PRIMARY KEY,
 Company nvarchar(64) NOT NULL,
 EntityType varchar(30) NOT NULL,        -- Customer, Site, Item, Asset, Region, Amc, Ticket, ...
 EntityId nvarchar(60) NOT NULL,
 Action varchar(30) NOT NULL,            -- Created, Updated, Activated, Deactivated, ...
 ChangedBy nvarchar(128) NOT NULL,
 ChangedAt datetime2 NOT NULL CONSTRAINT DF_SvcAudit_At DEFAULT SYSUTCDATETIME(),
 Detail nvarchar(1000) NULL              -- changed field names and old/new values; never secrets, OTPs or full phone numbers
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcAudit_Entity' AND object_id=OBJECT_ID('dbo.SvcAudit'))
    CREATE INDEX IX_SvcAudit_Entity ON dbo.SvcAudit(Company,EntityType,EntityId,Id);

-- ---- E. permissions (portal RBAC; no role is changed here) ----------------------------------------
IF OBJECT_ID('dbo.Permissions','U') IS NOT NULL
    EXEC('INSERT dbo.Permissions(Module,Action,PermissionKey,Description)
          SELECT ''Service'',v.Action,''Service.''+v.Action,v.Description FROM (VALUES
           (''Masters'',''Manage service customers, items, regions and checklists''),
           (''Approve'',''Approve AMC contracts and escalations''),
           (''Report'',''View service analytics and download service reports'')) v(Action,Description)
          WHERE NOT EXISTS(SELECT 1 FROM dbo.Permissions WHERE PermissionKey=''Service.''+v.Action)');

COMMIT;
