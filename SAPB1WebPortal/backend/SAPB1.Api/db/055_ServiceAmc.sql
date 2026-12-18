-- 055 AMC contracts, contract equipment, feedback, service-history columns. PORTAL database only. Run after 054. Idempotent.
-- Rollback: 055_ServiceAmc_Rollback.sql   Validation: 055_ServiceAmc_Validation.sql
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcRegions','U') IS NULL OR OBJECT_ID('dbo.SvcInspections','U') IS NULL THROW 50055,'055 needs migrations 046 to 054 first.',1;

IF OBJECT_ID('dbo.SvcAmcContracts','U') IS NULL
CREATE TABLE dbo.SvcAmcContracts(
  Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, AmcNumber varchar(20) NOT NULL,
  CustomerId int NOT NULL, SiteCode varchar(10) NOT NULL, RegionId int NULL, BranchCode nvarchar(20) NULL,
  ContractType varchar(20) NOT NULL,                  -- Comprehensive, NonComprehensive, LabourOnly, Paid
  Status varchar(20) NOT NULL DEFAULT 'Draft',        -- Draft, PendingApproval, Approved, Active, Suspended, Expired, Renewed, Cancelled
  StartDate date NOT NULL, EndDate date NOT NULL,
  Frequency varchar(12) NOT NULL,                     -- Monthly, Quarterly, HalfYearly, Yearly
  IncludedVisits int NULL,                            -- preventive visits per equipment over the term (NULL = every interval until the end date)
  FirstVisitDate date NULL,
  Amount decimal(14,2) NOT NULL DEFAULT 0, TaxPercent decimal(5,2) NOT NULL DEFAULT 0, TaxAmount decimal(14,2) NOT NULL DEFAULT 0, Total decimal(14,2) NOT NULL DEFAULT 0,
  PaymentTerms nvarchar(200) NULL, PaymentStatus varchar(10) NOT NULL DEFAULT 'Unpaid',
  SlaResponseHours int NULL, Terms nvarchar(1000) NULL,
  SubmittedBy nvarchar(128) NULL, SubmittedAt datetime2 NULL, ApprovedBy nvarchar(128) NULL, ApprovedAt datetime2 NULL, DecisionNote nvarchar(300) NULL,
  ScheduleGeneratedAt datetime2 NULL, RenewedFromId int NULL, RenewalReminderAt datetime2 NULL,
  CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL, Version int NOT NULL DEFAULT 1,
  CONSTRAINT UQ_SvcAmc_Number UNIQUE(Company,AmcNumber),
  CONSTRAINT CK_SvcAmc_Dates CHECK(EndDate>=StartDate),
  CONSTRAINT CK_SvcAmc_Type CHECK(ContractType IN ('Comprehensive','NonComprehensive','LabourOnly','Paid')),
  CONSTRAINT CK_SvcAmc_Status CHECK(Status IN ('Draft','PendingApproval','Approved','Active','Suspended','Expired','Renewed','Cancelled')),
  CONSTRAINT CK_SvcAmc_Freq CHECK(Frequency IN ('Monthly','Quarterly','HalfYearly','Yearly')),
  CONSTRAINT CK_SvcAmc_Pay CHECK(PaymentStatus IN ('Unpaid','Partial','Paid')));

IF OBJECT_ID('dbo.SvcAmcEquipment','U') IS NULL
CREATE TABLE dbo.SvcAmcEquipment(
  Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, AmcId int NOT NULL, AssetId int NOT NULL,
  Coverage varchar(20) NOT NULL, Frequency varchar(12) NULL, IncludedSpares nvarchar(400) NULL, ExcludedSpares nvarchar(400) NULL, Active bit NOT NULL DEFAULT 1,
  CONSTRAINT UQ_SvcAmcEq UNIQUE(Company,AmcId,AssetId),
  CONSTRAINT CK_SvcAmcEq_Cov CHECK(Coverage IN ('Comprehensive','NonComprehensive','LabourOnly','Paid')));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcAmcEq_Asset') CREATE INDEX IX_SvcAmcEq_Asset ON dbo.SvcAmcEquipment(Company,AssetId);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcAmc_Status') CREATE INDEX IX_SvcAmc_Status ON dbo.SvcAmcContracts(Company,Status,EndDate);

IF OBJECT_ID('dbo.SvcFeedback','U') IS NULL
CREATE TABLE dbo.SvcFeedback(
  Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, VisitId int NOT NULL, CustomerId int NOT NULL,
  Rating tinyint NOT NULL, Comment nvarchar(500) NULL, SubmittedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_SvcFeedback UNIQUE(Company,VisitId), CONSTRAINT CK_SvcFeedback_Rating CHECK(Rating BETWEEN 1 AND 5));

IF COL_LENGTH('dbo.SvcVisits','AmcId') IS NULL ALTER TABLE dbo.SvcVisits ADD AmcId int NULL;
IF COL_LENGTH('dbo.SvcLines','AmcId') IS NULL ALTER TABLE dbo.SvcLines ADD AmcId int NULL;
IF COL_LENGTH('dbo.SvcAssets','LastServiceAt') IS NULL ALTER TABLE dbo.SvcAssets ADD LastServiceAt datetime2 NULL;
COMMIT;
