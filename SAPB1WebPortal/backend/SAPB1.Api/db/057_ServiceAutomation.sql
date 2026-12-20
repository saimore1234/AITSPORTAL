-- 057 Idempotent customer messages (DedupeKey) and region/company holidays. PORTAL database only. Run after 056. Idempotent.
-- Rollback: 057_ServiceAutomation_Rollback.sql   Validation: 057_ServiceAutomation_Validation.sql
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcMessages','U') IS NULL OR OBJECT_ID('dbo.SvcRescheduleRequests','U') IS NULL THROW 50057,'057 needs migration 056 first.',1;

-- A reminder or follow-up carries a key such as 'VR:42:2027-03-19'. The same key can be queued once per channel, so a worker that runs every few minutes can never message twice.
IF COL_LENGTH('dbo.SvcMessages','DedupeKey') IS NULL ALTER TABLE dbo.SvcMessages ADD DedupeKey nvarchar(100) NULL;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcMessages_Dedupe')
  EXEC('CREATE UNIQUE INDEX UX_SvcMessages_Dedupe ON dbo.SvcMessages(Company,DedupeKey,Channel) WHERE DedupeKey IS NOT NULL');

-- A holiday blocks visits on that date. RegionId 0 means every region of the company.
IF OBJECT_ID('dbo.SvcHolidays','U') IS NULL
CREATE TABLE dbo.SvcHolidays(
  Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, RegionId int NOT NULL DEFAULT 0,
  HolidayDate date NOT NULL, Name nvarchar(100) NOT NULL,
  CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcHolidays_Day')
  CREATE UNIQUE INDEX UX_SvcHolidays_Day ON dbo.SvcHolidays(Company,RegionId,HolidayDate);
COMMIT;
