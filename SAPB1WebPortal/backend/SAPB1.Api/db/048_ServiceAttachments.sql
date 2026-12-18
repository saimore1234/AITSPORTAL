-- 048 Service attachment METADATA. PORTAL database only. The files themselves live in protected server storage (ServiceStorage:Root),
-- never in this database and never inside wwwroot. Run after 047. Idempotent.
-- Rollback: 048_ServiceAttachments_Rollback.sql (deletes the metadata rows; the files on disk are NOT deleted).   Validation: 048_ServiceAttachments_Validation.sql
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcRegions','U') IS NULL THROW 50048,'048 needs migration 047 first.',1;

IF OBJECT_ID('dbo.SvcAttachments','U') IS NULL
CREATE TABLE dbo.SvcAttachments(
 Id bigint IDENTITY PRIMARY KEY,
 Company nvarchar(64) NOT NULL,
 EntityType varchar(30) NOT NULL,           -- Customer, Item, Equipment, Ticket, Amc, Document
 EntityId nvarchar(60) NOT NULL,
 TicketId int NULL,                         -- SvcVisits.Id when the file belongs to a call
 EquipmentId int NULL,                      -- SvcAssets.Id when the file belongs to a machine (also used for per-equipment ticket lines)
 Category varchar(30) NOT NULL,             -- Photo, Logo, Complaint, BeforeService, AfterService, Inspection, Signature, Report, Manual, Document, NamePlate
 OriginalName nvarchar(260) NOT NULL,       -- as uploaded; shown to people, never used to build a path
 StorageName varchar(80) NOT NULL,          -- generated; the only name used on disk
 RelativePath nvarchar(400) NOT NULL,       -- under the storage root, e.g. Companies/AOPL/ServiceTickets/12/Complaints
 ContentType varchar(80) NOT NULL,          -- decided from the file's content, not from what the browser said
 SizeBytes bigint NOT NULL CHECK (SizeBytes>0),
 Sha256 char(64) NOT NULL,
 ThumbName varchar(80) NULL,
 Width int NULL, Height int NULL,
 UploadedBy nvarchar(128) NOT NULL,
 UploadedAt datetime2 NOT NULL CONSTRAINT DF_SvcAttachments_At DEFAULT SYSUTCDATETIME(),
 Active bit NOT NULL CONSTRAINT DF_SvcAttachments_Active DEFAULT 1,
 RemovedBy nvarchar(128) NULL, RemovedAt datetime2 NULL,
 Version int NOT NULL CONSTRAINT DF_SvcAttachments_Version DEFAULT 1,
 CONSTRAINT UQ_SvcAttachments_Storage UNIQUE(Company,StorageName)
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcAttachments_Entity' AND object_id=OBJECT_ID('dbo.SvcAttachments'))
    CREATE INDEX IX_SvcAttachments_Entity ON dbo.SvcAttachments(Company,EntityType,EntityId,Active,Id);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcAttachments_Ticket' AND object_id=OBJECT_ID('dbo.SvcAttachments'))
    CREATE INDEX IX_SvcAttachments_Ticket ON dbo.SvcAttachments(Company,TicketId,Category) WHERE TicketId IS NOT NULL;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcAttachments_Equipment' AND object_id=OBJECT_ID('dbo.SvcAttachments'))
    CREATE INDEX IX_SvcAttachments_Equipment ON dbo.SvcAttachments(Company,EquipmentId,Category) WHERE EquipmentId IS NOT NULL;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcAttachments_Hash' AND object_id=OBJECT_ID('dbo.SvcAttachments'))
    CREATE INDEX IX_SvcAttachments_Hash ON dbo.SvcAttachments(Company,Sha256);

-- the customer logo can now point at a real attachment
IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_SvcCustomers_Logo')
    ALTER TABLE dbo.SvcCustomers ADD CONSTRAINT FK_SvcCustomers_Logo FOREIGN KEY(LogoAttachmentId) REFERENCES dbo.SvcAttachments(Id);
COMMIT;
