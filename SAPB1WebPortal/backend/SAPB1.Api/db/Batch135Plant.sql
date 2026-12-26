-- Batch 135 plant extension: transcription register, versioned log templates, interval config, QC requests,
-- company-wide tank ledger + calibration, mass balance (recovery / recycle / loss). DEMO DATABASE ONLY. Idempotent.
SET QUOTED_IDENTIFIER ON; SET XACT_ABORT ON;
IF DB_NAME() <> 'SapB1Portal_ServiceDemo' THROW 50001,'Demo database only',1;
BEGIN TRAN;
IF OBJECT_ID('dbo.PpcB135SourcePage') IS NULL
CREATE TABLE dbo.PpcB135SourcePage(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, SourceFile nvarchar(120) NOT NULL, PageNo int NOT NULL,
 Form nvarchar(200) NULL, Kind nvarchar(80) NULL, Confidence nvarchar(200) NULL, DuplicateOf nvarchar(200) NULL,
 Status varchar(16) NOT NULL DEFAULT 'Unverified' CHECK(Status IN('Unverified','Verified','Rejected')),
 Content nvarchar(max) NOT NULL CHECK(ISJSON(Content)=1), ImportedBy nvarchar(200) NOT NULL, ImportedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 ReviewedBy nvarchar(200) NULL, ReviewedAt datetime2 NULL, ReviewNote nvarchar(500) NULL,
 CONSTRAINT UQ_B135Page UNIQUE(CompanyCode,SourceFile,PageNo));
IF OBJECT_ID('dbo.PpcB135Template') IS NULL
CREATE TABLE dbo.PpcB135Template(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, Code nvarchar(40) NOT NULL, Version int NOT NULL, Title nvarchar(120) NOT NULL,
 FormRef nvarchar(60) NULL, SourcePages nvarchar(300) NULL, Kind varchar(20) NOT NULL, IntervalMinutes int NULL,
 Fields nvarchar(max) NOT NULL CHECK(ISJSON(Fields)=1), Status varchar(12) NOT NULL DEFAULT 'Draft' CHECK(Status IN('Draft','Active','Retired')),
 CreatedBy nvarchar(200) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), CONSTRAINT UQ_B135Tpl UNIQUE(CompanyCode,Code,Version));
IF OBJECT_ID('dbo.PpcB135QcRequest') IS NULL
CREATE TABLE dbo.PpcB135QcRequest(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, WorkOrderId int NOT NULL REFERENCES dbo.PpcWorkOrders(Id),
 JobCardId int NULL REFERENCES dbo.PpcJobCards(Id), RequestKey uniqueidentifier NOT NULL, SampleName nvarchar(200) NOT NULL, Stage nvarchar(100) NULL,
 Analysis nvarchar(100) NULL, DrawnAt datetimeoffset NULL, DrawnBy nvarchar(200) NULL, ReceivedAt datetimeoffset NULL, ReceivedBy nvarchar(200) NULL,
 Status varchar(12) NOT NULL DEFAULT 'Requested' CHECK(Status IN('Requested','Received','Resulted','Approved','Rejected')),
 Results nvarchar(max) NULL CHECK(Results IS NULL OR ISJSON(Results)=1), SpecRevision nvarchar(60) NULL, Disposition nvarchar(200) NULL,
 SourceRef nvarchar(200) NULL, FileType varchar(8) NULL, Evidence varbinary(max) NULL, RequestedBy nvarchar(200) NOT NULL, RequestedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 ResultedBy nvarchar(200) NULL, ApprovedBy nvarchar(200) NULL, ApprovedAt datetime2 NULL, CONSTRAINT UQ_B135Qc UNIQUE(CompanyCode,RequestKey));
IF OBJECT_ID('dbo.PpcB135Tank') IS NULL
CREATE TABLE dbo.PpcB135Tank(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, Code nvarchar(30) NOT NULL, Name nvarchar(120) NOT NULL, Notes nvarchar(300) NULL,
 CONSTRAINT UQ_B135Tank UNIQUE(CompanyCode,Code));
IF OBJECT_ID('dbo.PpcB135TankCalibration') IS NULL
CREATE TABLE dbo.PpcB135TankCalibration(
 Id int IDENTITY PRIMARY KEY, TankId int NOT NULL REFERENCES dbo.PpcB135Tank(Id), Version int NOT NULL, Method varchar(10) NOT NULL CHECK(Method IN('Linear','Table')),
 KgPerCm decimal(18,6) NULL, Points nvarchar(max) NULL CHECK(Points IS NULL OR ISJSON(Points)=1), Source nvarchar(300) NOT NULL,
 Status varchar(10) NOT NULL DEFAULT 'Draft' CHECK(Status IN('Draft','Approved','Retired')), CreatedBy nvarchar(200) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 ApprovedBy nvarchar(200) NULL, ApprovedAt datetime2 NULL, CONSTRAINT UQ_B135Cal UNIQUE(TankId,Version));
IF OBJECT_ID('dbo.PpcB135TankEvent') IS NULL
CREATE TABLE dbo.PpcB135TankEvent(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, TankId int NOT NULL REFERENCES dbo.PpcB135Tank(Id),
 EventTime datetimeoffset NOT NULL, Kind varchar(12) NOT NULL CHECK(Kind IN('Opening','Receipt','Withdrawal','Level','Reference')),
 MassKg decimal(18,3) NULL CHECK(MassKg IS NULL OR MassKg>=0), LevelCm decimal(9,2) NULL, MassBasis varchar(12) NOT NULL DEFAULT 'Unknown' CHECK(MassBasis IN('Measured','Calibrated','Allocated','Reference','Unknown')),
 Lot nvarchar(120) NULL, WorkOrderId int NULL REFERENCES dbo.PpcWorkOrders(Id), Destination nvarchar(120) NULL, TransferRef nvarchar(80) NULL,
 SourceRef nvarchar(200) NULL, Status varchar(12) NOT NULL DEFAULT 'Active' CHECK(Status IN('Active','Unverified','Voided')), Notes nvarchar(400) NULL,
 CreatedBy nvarchar(200) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_B135TankTransfer')
CREATE UNIQUE INDEX UX_B135TankTransfer ON dbo.PpcB135TankEvent(CompanyCode,TankId,TransferRef) WHERE TransferRef IS NOT NULL AND Status<>'Voided';
IF OBJECT_ID('dbo.PpcB135Balance') IS NULL
CREATE TABLE dbo.PpcB135Balance(
 Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, WorkOrderId int NOT NULL REFERENCES dbo.PpcWorkOrders(Id), Stage nvarchar(80) NOT NULL,
 Direction varchar(8) NOT NULL CHECK(Direction IN('Input','Output','Loss','Recycle')), Category nvarchar(80) NOT NULL, MassKg decimal(18,3) NOT NULL CHECK(MassKg>=0),
 Basis varchar(10) NOT NULL DEFAULT 'Reference' CHECK(Basis IN('Measured','Allocated','Reference','Derived')), SourceRef nvarchar(200) NULL,
 LinkedWorkOrderId int NULL REFERENCES dbo.PpcWorkOrders(Id), RequestKey uniqueidentifier NOT NULL, Status varchar(12) NOT NULL DEFAULT 'Active' CHECK(Status IN('Active','Unverified','Voided')),
 CreatedBy nvarchar(200) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), CONSTRAINT UQ_B135Bal UNIQUE(CompanyCode,RequestKey));
IF OBJECT_ID('dbo.PpcB135Audit') IS NULL
CREATE TABLE dbo.PpcB135Audit(Id int IDENTITY PRIMARY KEY, CompanyCode nvarchar(50) NOT NULL, Entity varchar(30) NOT NULL, EntityId int NULL, Action varchar(30) NOT NULL, Actor nvarchar(200) NOT NULL, Detail nvarchar(500) NULL, At datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
-- Tank master only (no balances invented)
INSERT dbo.PpcB135Tank(CompanyCode,Code,Name,Notes) SELECT 'AOPL','ST-17','Shared storage tank ST-17','Feeds DS-04/DS-05 and FFE-03; calibration not yet supplied' WHERE NOT EXISTS(SELECT 1 FROM dbo.PpcB135Tank WHERE CompanyCode='AOPL' AND Code='ST-17');
COMMIT;
SELECT 'ok' AS result;
