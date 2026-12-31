-- Portal database only. Run after 067/068. Times are UTC.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcVisits','U') IS NULL THROW 50070,'Service migrations are required.',1;
IF OBJECT_ID('dbo.SvcStandbyCase','U') IS NULL
CREATE TABLE dbo.SvcStandbyCase(
 Company nvarchar(64) NOT NULL, VisitId int NOT NULL REFERENCES dbo.SvcVisits(Id),
 WindowStart datetime2 NOT NULL, WindowEnd datetime2 NOT NULL, WindowConfirmed bit NOT NULL DEFAULT 0, Eta datetime2 NULL,
 Status varchar(32) NOT NULL, Reason nvarchar(300) NOT NULL, PreviousTech nvarchar(128) NULL,
 UpdatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 CONSTRAINT PK_SvcStandbyCase PRIMARY KEY(Company,VisitId), CHECK(WindowEnd>WindowStart));
IF OBJECT_ID('dbo.SvcStandbyOffer','U') IS NULL BEGIN
 CREATE TABLE dbo.SvcStandbyOffer(
 Id bigint IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, VisitId int NOT NULL REFERENCES dbo.SvcVisits(Id),
 Username nvarchar(128) NOT NULL, Eta datetime2 NOT NULL, Expires datetime2 NOT NULL,
 Status varchar(24) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 ApprovalNote nvarchar(300) NULL);
 CREATE INDEX IX_StandbyOffer_User ON dbo.SvcStandbyOffer(Company,Username,Status,Expires);
 CREATE UNIQUE INDEX UX_StandbyOffer_Open ON dbo.SvcStandbyOffer(Company,VisitId,Username) WHERE Status='Offered';
END;
COMMIT;
-- Service charges are explicitly classified in the portal Item Master.
IF COL_LENGTH('dbo.SvcItems','IsNonStockService') IS NULL
 ALTER TABLE dbo.SvcItems ADD IsNonStockService bit NOT NULL CONSTRAINT DF_SvcItems_NonStockService DEFAULT 0;
IF COL_LENGTH('dbo.SvcVisitParts','BatchNo') IS NULL
 ALTER TABLE dbo.SvcVisitParts ADD BatchNo nvarchar(100) NULL, SerialList nvarchar(2000) NULL;
IF OBJECT_ID('dbo.SvcVisitServices','U') IS NULL
CREATE TABLE dbo.SvcVisitServices(
 Id bigint IDENTITY PRIMARY KEY,Company nvarchar(64) NOT NULL,VisitId int NOT NULL REFERENCES dbo.SvcVisits(Id),
 ItemId int NOT NULL REFERENCES dbo.SvcItems(Id),Quantity decimal(18,3) NOT NULL CHECK(Quantity>0),
 RequestKey varchar(64) NOT NULL,CreatedBy nvarchar(128) NOT NULL,CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 CONSTRAINT UQ_SvcVisitServices_Key UNIQUE(Company,RequestKey));
