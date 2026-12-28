/* ERPNext multi-module integration (additive, idempotent, non-destructive).
   Run ONLY against the approved portal database (SapB1Portal_ServiceDemo for now) with: sqlcmd -C -E -I -d <db> -i ErpIntegration.sql
   Rollback: db/ErpIntegration_Rollback.sql                                                                                       */
SET XACT_ABORT ON;
IF OBJECT_ID('dbo.PortalErpNext','U') IS NULL THROW 50001,'Run ErpConnector.sql first (select the portal database).',1;

/* Integration mode per company: PortalOnly | ReadOnly | ReadWrite | Sap.
   Existing enabled connections keep today's behaviour (ReadWrite, which is what CRM push already does). */
IF COL_LENGTH('dbo.PortalErpNext','Mode') IS NULL
    EXEC('ALTER TABLE dbo.PortalErpNext ADD Mode varchar(12) NOT NULL CONSTRAINT DF_PortalErpNext_Mode DEFAULT ''PortalOnly''');
IF COL_LENGTH('dbo.PortalErpNext','ErpVersion') IS NULL
    EXEC('ALTER TABLE dbo.PortalErpNext ADD ErpVersion nvarchar(60) NULL, LastHealthAt datetime2 NULL, LastHealthOk bit NULL');
IF COL_LENGTH('dbo.PortalErpNext','AutoSyncMinutes') IS NULL
    EXEC('ALTER TABLE dbo.PortalErpNext ADD AutoSyncMinutes int NOT NULL CONSTRAINT DF_PortalErpNext_Auto DEFAULT 0');
IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_PortalErpNext_Mode')
    EXEC('UPDATE dbo.PortalErpNext SET Mode=CASE WHEN Enabled=1 THEN ''ReadWrite'' ELSE ''PortalOnly'' END WHERE Mode=''PortalOnly'' AND Enabled=1;
          ALTER TABLE dbo.PortalErpNext ADD CONSTRAINT CK_PortalErpNext_Mode CHECK(Mode IN (''PortalOnly'',''ReadOnly'',''ReadWrite'',''Sap''))');

/* Per-module switches. A missing row means every switch is OFF. */
IF OBJECT_ID('dbo.PortalErpModule','U') IS NULL
CREATE TABLE dbo.PortalErpModule(
 Company nvarchar(100) NOT NULL,
 Module varchar(20) NOT NULL CHECK(Module IN ('CRM','Sales','Purchasing','Inventory','Accounting','Manufacturing','FixedAssets')),
 CanRead bit NOT NULL DEFAULT 0, CanCreate bit NOT NULL DEFAULT 0, CanUpdate bit NOT NULL DEFAULT 0, CanSubmit bit NOT NULL DEFAULT 0,
 UpdatedBy nvarchar(200) NOT NULL, UpdatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 PRIMARY KEY(Company,Module));

/* Preserve what already works: companies with an enabled connection already push CRM records (create/update, never submit). */
INSERT dbo.PortalErpModule(Company,Module,CanRead,CanCreate,CanUpdate,CanSubmit,UpdatedBy)
SELECT e.Company,'CRM',1,1,1,0,'migration' FROM dbo.PortalErpNext e
WHERE e.Enabled=1 AND NOT EXISTS(SELECT 1 FROM dbo.PortalErpModule m WHERE m.Company=e.Company AND m.Module='CRM');

/* One mapping row per portal document: the durable idempotency anchor. */
IF OBJECT_ID('dbo.PortalErpSync','U') IS NULL
CREATE TABLE dbo.PortalErpSync(
 Id int IDENTITY PRIMARY KEY,
 Company nvarchar(100) NOT NULL,
 Module varchar(20) NOT NULL,
 PortalKind varchar(40) NOT NULL,
 PortalId varchar(64) NOT NULL,
 ErpDoctype nvarchar(140) NOT NULL,
 ErpName nvarchar(255) NULL,
 ErpCompany nvarchar(200) NOT NULL DEFAULT '',
 LocalRevision int NOT NULL DEFAULT 0,
 SyncedRevision int NULL,
 RemoteModified varchar(40) NULL,
 RemoteStatus varchar(20) NULL,           -- Draft | Submitted | Cancelled
 State varchar(16) NOT NULL DEFAULT 'Pending' CHECK(State IN ('PortalOnly','Pending','Syncing','Synced','Failed','Conflict','Unconfirmed')),
 IdempotencyKey varchar(64) NOT NULL,
 MarkerField varchar(140) NULL,           -- ERPNext text field that carries AITS-REF:<key> for reconciliation
 Payload nvarchar(max) NULL CHECK(Payload IS NULL OR ISJSON(Payload)=1),
 LastAttempt datetime2 NULL, LastSuccess datetime2 NULL,
 RetryCount int NOT NULL DEFAULT 0,
 Error nvarchar(600) NULL,
 CreatedBy nvarchar(200) NOT NULL, UpdatedBy nvarchar(200) NOT NULL,
 Created datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), Updated datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_PortalErpSync_Portal')
    CREATE UNIQUE INDEX UX_PortalErpSync_Portal ON dbo.PortalErpSync(Company,PortalKind,PortalId);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_PortalErpSync_Remote')
    CREATE UNIQUE INDEX UX_PortalErpSync_Remote ON dbo.PortalErpSync(Company,ErpCompany,ErpDoctype,ErpName) WHERE ErpName IS NOT NULL;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_PortalErpSync_State')
    CREATE INDEX IX_PortalErpSync_State ON dbo.PortalErpSync(Company,State,Updated DESC);

/* Append-only history. */
IF OBJECT_ID('dbo.PortalErpSyncLog','U') IS NULL
CREATE TABLE dbo.PortalErpSyncLog(
 Id bigint IDENTITY PRIMARY KEY,
 Company nvarchar(100) NOT NULL,
 SyncId int NULL,
 At datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 Action varchar(24) NOT NULL,             -- create | update | submit | reconcile | link | resolve | settings | fetch
 Outcome varchar(16) NOT NULL,            -- ok | rejected | uncertain | blocked | conflict
 Detail nvarchar(600) NULL,
 ActedBy nvarchar(200) NOT NULL);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_PortalErpSyncLog_Company')
    CREATE INDEX IX_PortalErpSyncLog_Company ON dbo.PortalErpSyncLog(Company,Id DESC);
