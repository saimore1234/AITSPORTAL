/* Document framework support (additive, idempotent). Apply to the approved portal DB only:
   sqlcmd -S localhost -C -E -I -b -d SapB1Portal_ServiceDemo -i ErpIntegration2.sql   Rollback: ErpIntegration2_Rollback.sql */
SET XACT_ABORT ON;
IF OBJECT_ID('dbo.PortalDocumentDrafts','U') IS NULL THROW 50001,'Select the portal database',1;
IF COL_LENGTH('dbo.PortalDocumentDrafts','Revision') IS NULL
    EXEC('ALTER TABLE dbo.PortalDocumentDrafts ADD Revision int NOT NULL CONSTRAINT DF_PortalDraft_Rev DEFAULT 1, UpdatedAt datetime2 NULL, UpdatedBy nvarchar(128) NULL');

/* Comments, assignments, tags, shares and follows for ANY document. DocKey = "<area>:<kind>:<id>" (portal draft) or "erp:<DocType>:<name>". */
IF OBJECT_ID('dbo.PortalDocNote','U') IS NULL
CREATE TABLE dbo.PortalDocNote(
 Id int IDENTITY PRIMARY KEY,
 Company nvarchar(100) NOT NULL,
 DocKey nvarchar(220) NOT NULL,
 Type varchar(10) NOT NULL CHECK(Type IN ('comment','assign','tag','share','follow')),
 Value nvarchar(1000) NOT NULL,
 Active bit NOT NULL DEFAULT 1,
 CreatedBy nvarchar(200) NOT NULL,
 CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_PortalDocNote_Doc')
    CREATE INDEX IX_PortalDocNote_Doc ON dbo.PortalDocNote(Company,DocKey,Type,Active);

IF OBJECT_ID('dbo.PortalDocFile','U') IS NULL
CREATE TABLE dbo.PortalDocFile(
 Id int IDENTITY PRIMARY KEY,
 Company nvarchar(100) NOT NULL,
 DocKey nvarchar(220) NOT NULL,
 FileName nvarchar(200) NOT NULL,
 Content varbinary(max) NOT NULL,
 Size int NOT NULL,
 Active bit NOT NULL DEFAULT 1,
 UploadedBy nvarchar(200) NOT NULL,
 UploadedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_PortalDocFile_Doc')
    CREATE INDEX IX_PortalDocFile_Doc ON dbo.PortalDocFile(Company,DocKey,Active);
