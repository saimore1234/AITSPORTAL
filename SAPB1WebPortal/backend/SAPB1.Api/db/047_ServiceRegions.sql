-- 047 Service regions, area mapping, administrators, technicians and skills. PORTAL database only; SAP is not touched.
-- Run after 046. Idempotent. Rollback: 047_ServiceRegions_Rollback.sql   Validation: 047_ServiceRegions_Validation.sql
-- Geography: SAP has countries and states (OCRY/OCST) but no district, city or PIN master, so areas are portal-owned rows
-- that point at text values. A ticket is routed by the MOST SPECIFIC active area that matches its site (PIN > city > district > state > country);
-- an exact duplicate area is refused by a unique index, so two regions can never claim the same place.
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.SvcCustomers','CustomerCode') IS NULL THROW 50047,'047 needs migration 046 first.',1;

IF OBJECT_ID('dbo.SvcRegions','U') IS NULL
CREATE TABLE dbo.SvcRegions(
 Id int IDENTITY PRIMARY KEY,
 Company nvarchar(64) NOT NULL,
 Code varchar(20) NOT NULL,
 Name nvarchar(100) NOT NULL,
 BranchCode nvarchar(20) NULL,
 AdminUser nvarchar(128) NULL,            -- portal username of the regional administrator
 BackupAdminUser nvarchar(128) NULL,
 EscalationUser nvarchar(128) NULL,       -- escalation manager
 WorkStart time(0) NOT NULL CONSTRAINT DF_SvcRegions_Start DEFAULT '09:00',
 WorkEnd time(0) NOT NULL CONSTRAINT DF_SvcRegions_End DEFAULT '18:00',
 WeeklyOff varchar(40) NOT NULL CONSTRAINT DF_SvcRegions_Off DEFAULT 'Sun',   -- comma list: Mon,Tue,...
 SlaPolicyId int NULL,                    -- filled by the SLA migration
 Active bit NOT NULL CONSTRAINT DF_SvcRegions_Active DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_SvcRegions_CreatedAt DEFAULT SYSUTCDATETIME(),
 UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL,
 Version int NOT NULL CONSTRAINT DF_SvcRegions_Version DEFAULT 1,
 CONSTRAINT UQ_SvcRegions_Code UNIQUE(Company,Code),
 CONSTRAINT CK_SvcRegions_Hours CHECK (WorkEnd>WorkStart)
);

IF OBJECT_ID('dbo.SvcRegionAreas','U') IS NULL
CREATE TABLE dbo.SvcRegionAreas(
 Id int IDENTITY PRIMARY KEY,
 Company nvarchar(64) NOT NULL,
 RegionId int NOT NULL CONSTRAINT FK_SvcRegionAreas_Region FOREIGN KEY REFERENCES dbo.SvcRegions(Id),
 Country nvarchar(100) NOT NULL,
 State nvarchar(100) NULL,
 District nvarchar(100) NULL,
 City nvarchar(100) NULL,
 PostalCode nvarchar(20) NULL,
 Priority int NOT NULL CONSTRAINT DF_SvcRegionAreas_Priority DEFAULT 100,  -- only a tie-breaker between equally specific areas
 Active bit NOT NULL CONSTRAINT DF_SvcRegionAreas_Active DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_SvcRegionAreas_CreatedAt DEFAULT SYSUTCDATETIME(),
 -- a lower-case key of the five parts; a unique index on it refuses the same place being mapped twice
 AreaKey AS CAST(LOWER(CONCAT(Country,'|',ISNULL(State,''),'|',ISNULL(District,''),'|',ISNULL(City,''),'|',ISNULL(PostalCode,''))) AS nvarchar(500)) PERSISTED,
 CONSTRAINT CK_SvcRegionAreas_Shape CHECK ((PostalCode IS NULL OR City IS NOT NULL OR State IS NOT NULL) AND (City IS NULL OR State IS NOT NULL))
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcRegionAreas_Key' AND object_id=OBJECT_ID('dbo.SvcRegionAreas'))
    EXEC('CREATE UNIQUE INDEX UX_SvcRegionAreas_Key ON dbo.SvcRegionAreas(Company,AreaKey) WHERE Active=1');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcRegionAreas_Region' AND object_id=OBJECT_ID('dbo.SvcRegionAreas'))
    EXEC('CREATE INDEX IX_SvcRegionAreas_Region ON dbo.SvcRegionAreas(Company,RegionId,Active)');

-- internal technicians. Username = the portal login; EmployeeId = SAP employee (OHEM.empID) when known.
IF OBJECT_ID('dbo.SvcTechnicians','U') IS NULL
CREATE TABLE dbo.SvcTechnicians(
 Company nvarchar(64) NOT NULL,
 Username nvarchar(128) NOT NULL,
 DisplayName nvarchar(120) NOT NULL,
 EmployeeId int NULL,
 Mobile varchar(16) NULL,
 WhatsApp varchar(16) NULL,
 Available bit NOT NULL CONSTRAINT DF_SvcTechnicians_Available DEFAULT 1,
 MaxVisitsPerDay tinyint NOT NULL CONSTRAINT DF_SvcTechnicians_Max DEFAULT 6,
 Active bit NOT NULL CONSTRAINT DF_SvcTechnicians_Active DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_SvcTechnicians_CreatedAt DEFAULT SYSUTCDATETIME(),
 UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL,
 Version int NOT NULL CONSTRAINT DF_SvcTechnicians_Version DEFAULT 1,
 CONSTRAINT PK_SvcTechnicians PRIMARY KEY(Company,Username)
);
IF OBJECT_ID('dbo.SvcTechnicianRegions','U') IS NULL
CREATE TABLE dbo.SvcTechnicianRegions(
 Company nvarchar(64) NOT NULL, Username nvarchar(128) NOT NULL,
 RegionId int NOT NULL CONSTRAINT FK_SvcTechRegions_Region FOREIGN KEY REFERENCES dbo.SvcRegions(Id),
 CONSTRAINT PK_SvcTechnicianRegions PRIMARY KEY(Company,Username,RegionId),
 CONSTRAINT FK_SvcTechRegions_Tech FOREIGN KEY(Company,Username) REFERENCES dbo.SvcTechnicians(Company,Username)
);
IF OBJECT_ID('dbo.SvcTechnicianSkills','U') IS NULL
CREATE TABLE dbo.SvcTechnicianSkills(
 Company nvarchar(64) NOT NULL, Username nvarchar(128) NOT NULL, Skill nvarchar(60) NOT NULL,
 CONSTRAINT PK_SvcTechnicianSkills PRIMARY KEY(Company,Username,Skill),
 CONSTRAINT FK_SvcTechSkills_Tech FOREIGN KEY(Company,Username) REFERENCES dbo.SvcTechnicians(Company,Username)
);

-- region on the places and calls that need routing
IF COL_LENGTH('dbo.SvcSites','RegionId') IS NULL ALTER TABLE dbo.SvcSites ADD RegionId int NULL;
IF COL_LENGTH('dbo.SvcVisits','RegionId') IS NULL ALTER TABLE dbo.SvcVisits ADD RegionId int NULL;
IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_SvcSites_Region')
    EXEC('ALTER TABLE dbo.SvcSites ADD CONSTRAINT FK_SvcSites_Region FOREIGN KEY(RegionId) REFERENCES dbo.SvcRegions(Id)');
IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_SvcVisits_Region')
    EXEC('ALTER TABLE dbo.SvcVisits ADD CONSTRAINT FK_SvcVisits_Region FOREIGN KEY(RegionId) REFERENCES dbo.SvcRegions(Id)');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcVisits_Region' AND object_id=OBJECT_ID('dbo.SvcVisits'))
    EXEC('CREATE INDEX IX_SvcVisits_Region ON dbo.SvcVisits(Company,RegionId,State)');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcSites_Region' AND object_id=OBJECT_ID('dbo.SvcSites'))
    EXEC('CREATE INDEX IX_SvcSites_Region ON dbo.SvcSites(Company,RegionId)');
COMMIT;
