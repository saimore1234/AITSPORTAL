-- 061 Workspace core: tables shared by the Project Management and CRM modules (numbering, approvals, notifications, activity log, files,
-- comments, saved filters, settings) plus the Project and CRM permissions. PORTAL database only (never a SAP company database). Idempotent.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID('dbo.WfCounters','U') IS NULL
CREATE TABLE dbo.WfCounters(
 Company nvarchar(64) NOT NULL, Kind varchar(30) NOT NULL, Value int NOT NULL CONSTRAINT DF_WfCounters_V DEFAULT 0,
 CONSTRAINT PK_WfCounters PRIMARY KEY(Company,Kind));

IF OBJECT_ID('dbo.WfSettings','U') IS NULL
CREATE TABLE dbo.WfSettings(
 Company nvarchar(64) NOT NULL, Module varchar(20) NOT NULL, SettingKey varchar(60) NOT NULL, SettingValue nvarchar(400) NOT NULL,
 UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NOT NULL CONSTRAINT DF_WfSettings_At DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_WfSettings PRIMARY KEY(Company,Module,SettingKey));

-- one approval row per decision level; the request keeps the history (Pending -> Approved/Rejected/Cancelled), never overwritten
IF OBJECT_ID('dbo.WfApprovals','U') IS NULL
CREATE TABLE dbo.WfApprovals(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, Module varchar(20) NOT NULL, EntityType varchar(40) NOT NULL, EntityId int NOT NULL,
 Title nvarchar(200) NOT NULL, Detail nvarchar(1000) NULL, Level tinyint NOT NULL CONSTRAINT DF_WfApprovals_L DEFAULT 1,
 Status varchar(12) NOT NULL CONSTRAINT DF_WfApprovals_S DEFAULT 'Pending' CONSTRAINT CK_WfApprovals_S CHECK(Status IN('Pending','Approved','Rejected','Cancelled')),
 RequestedBy nvarchar(128) NOT NULL, RequestedAt datetime2 NOT NULL CONSTRAINT DF_WfApprovals_Rq DEFAULT SYSUTCDATETIME(),
 ApproverUser nvarchar(128) NULL, DecidedBy nvarchar(128) NULL, DecidedAt datetime2 NULL, Comment nvarchar(500) NULL, Payload nvarchar(1000) NULL);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_WfApprovals_Entity') CREATE INDEX IX_WfApprovals_Entity ON dbo.WfApprovals(Company,Module,EntityType,EntityId,Id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_WfApprovals_Open') CREATE INDEX IX_WfApprovals_Open ON dbo.WfApprovals(Company,Module,Status,Id);

IF OBJECT_ID('dbo.WfNotifications','U') IS NULL
CREATE TABLE dbo.WfNotifications(
 Id bigint IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, Username nvarchar(128) NOT NULL, Module varchar(20) NOT NULL,
 Title nvarchar(200) NOT NULL, Body nvarchar(500) NULL, Link nvarchar(200) NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_WfNotif_At DEFAULT SYSUTCDATETIME(), ReadAt datetime2 NULL);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_WfNotifications_User') CREATE INDEX IX_WfNotifications_User ON dbo.WfNotifications(Company,Username,ReadAt,Id);

-- who did what: one log for both modules; ProjectId / AccountId let a project workspace and a customer timeline read it directly
IF OBJECT_ID('dbo.WfActivity','U') IS NULL
CREATE TABLE dbo.WfActivity(
 Id bigint IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, Module varchar(20) NOT NULL, EntityType varchar(40) NOT NULL, EntityId int NOT NULL,
 ProjectId int NULL, AccountId int NULL, Action varchar(40) NOT NULL, Detail nvarchar(1000) NULL, Actor nvarchar(128) NOT NULL,
 At datetime2 NOT NULL CONSTRAINT DF_WfActivity_At DEFAULT SYSUTCDATETIME());
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_WfActivity_Entity') CREATE INDEX IX_WfActivity_Entity ON dbo.WfActivity(Company,Module,EntityType,EntityId,Id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_WfActivity_Project') CREATE INDEX IX_WfActivity_Project ON dbo.WfActivity(Company,ProjectId,Id) WHERE ProjectId IS NOT NULL;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_WfActivity_Account') CREATE INDEX IX_WfActivity_Account ON dbo.WfActivity(Company,AccountId,Id) WHERE AccountId IS NOT NULL;

-- comments, discussion threads and internal notes (ParentId = thread reply)
IF OBJECT_ID('dbo.WfComments','U') IS NULL
CREATE TABLE dbo.WfComments(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, Module varchar(20) NOT NULL, EntityType varchar(40) NOT NULL, EntityId int NOT NULL,
 ParentId int NULL REFERENCES dbo.WfComments(Id), Title nvarchar(200) NULL, Body nvarchar(2000) NOT NULL, IsInternal bit NOT NULL CONSTRAINT DF_WfComments_I DEFAULT 0,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_WfComments_At DEFAULT SYSUTCDATETIME(), Active bit NOT NULL CONSTRAINT DF_WfComments_A DEFAULT 1);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_WfComments_Entity') CREATE INDEX IX_WfComments_Entity ON dbo.WfComments(Company,Module,EntityType,EntityId,Id);

-- documents with version history: every upload of the same DocKey is a new row, the highest Version is current. Bytes live in protected storage.
IF OBJECT_ID('dbo.WfFiles','U') IS NULL
CREATE TABLE dbo.WfFiles(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, Module varchar(20) NOT NULL, EntityType varchar(40) NOT NULL, EntityId int NOT NULL,
 DocKey uniqueidentifier NOT NULL, Version int NOT NULL, Name nvarchar(200) NOT NULL, Category nvarchar(40) NOT NULL, OriginalName nvarchar(260) NOT NULL,
 StorageName varchar(100) NOT NULL, RelativePath nvarchar(300) NOT NULL, ContentType varchar(100) NOT NULL, Size bigint NOT NULL, Sha256 char(64) NOT NULL,
 UploadedBy nvarchar(128) NOT NULL, UploadedAt datetime2 NOT NULL CONSTRAINT DF_WfFiles_At DEFAULT SYSUTCDATETIME(), Active bit NOT NULL CONSTRAINT DF_WfFiles_A DEFAULT 1,
 CONSTRAINT UQ_WfFiles_Ver UNIQUE(DocKey,Version));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_WfFiles_Entity') CREATE INDEX IX_WfFiles_Entity ON dbo.WfFiles(Company,Module,EntityType,EntityId,Id);

IF OBJECT_ID('dbo.WfSavedFilters','U') IS NULL
CREATE TABLE dbo.WfSavedFilters(
 Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, Username nvarchar(128) NOT NULL, Module varchar(20) NOT NULL, Page varchar(60) NOT NULL,
 Name nvarchar(80) NOT NULL, Config nvarchar(2000) NOT NULL, Shared bit NOT NULL CONSTRAINT DF_WfSavedFilters_S DEFAULT 0,
 CreatedAt datetime2 NOT NULL CONSTRAINT DF_WfSavedFilters_At DEFAULT SYSUTCDATETIME(),
 CONSTRAINT UQ_WfSavedFilters UNIQUE(Company,Username,Module,Page,Name));

-- ---- permissions (portal RBAC). Crm already has View/Create/Edit/Delete/Export/Approve; the module is only extended. No role is changed here. ----
IF OBJECT_ID('dbo.Permissions','U') IS NOT NULL
BEGIN
 DECLARE @mods TABLE(Module nvarchar(50)); INSERT @mods VALUES('Project'),('Crm');
 DECLARE @acts TABLE(Action nvarchar(50), Description nvarchar(200));
 INSERT @acts VALUES('View','See records'),('Create','Create records'),('Edit','Change records'),('Delete','Archive or delete records'),('Assign','Assign owners and members'),
   ('Submit','Submit for approval'),('Approve','Approve requests and see every record'),('Reject','Reject requests'),('Close','Close or complete'),('Export','Export to Excel'),
   ('Print','Print and save PDF'),('Configure','Change settings, stages and statuses');
 INSERT dbo.Permissions(Module,Action,PermissionKey,Description)
 SELECT m.Module,a.Action,m.Module+'.'+a.Action,a.Description+' ('+m.Module+')' FROM @mods m CROSS JOIN @acts a
 WHERE NOT EXISTS(SELECT 1 FROM dbo.Permissions p WHERE p.PermissionKey=m.Module+'.'+a.Action);
END

COMMIT;
