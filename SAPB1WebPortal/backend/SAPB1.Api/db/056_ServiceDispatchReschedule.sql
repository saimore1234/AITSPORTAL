-- 056 Technician accept/reject/travel states and customer confirm / reschedule requests. PORTAL database only. Run after 055. Idempotent.
-- Rollback: 056_ServiceDispatchReschedule_Rollback.sql   Validation: 056_ServiceDispatchReschedule_Validation.sql
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcAmcContracts','U') IS NULL THROW 50056,'056 needs migration 055 first.',1;

-- the call state machine is unchanged (Planned, Assigned, In progress, ...); these columns record how the assigned technician has responded and where they are
IF COL_LENGTH('dbo.SvcVisits','TechResponse')        IS NULL ALTER TABLE dbo.SvcVisits ADD TechResponse varchar(10) NULL;      -- NULL until answered, then 'Accepted'
IF COL_LENGTH('dbo.SvcVisits','TechRespondedAt')     IS NULL ALTER TABLE dbo.SvcVisits ADD TechRespondedAt datetime2 NULL;
IF COL_LENGTH('dbo.SvcVisits','TravelStatus')        IS NULL ALTER TABLE dbo.SvcVisits ADD TravelStatus varchar(12) NULL;      -- NULL, 'OnTheWay', 'Arrived'
IF COL_LENGTH('dbo.SvcVisits','TravelAt')            IS NULL ALTER TABLE dbo.SvcVisits ADD TravelAt datetime2 NULL;
IF COL_LENGTH('dbo.SvcVisits','RejectedBy')          IS NULL ALTER TABLE dbo.SvcVisits ADD RejectedBy nvarchar(128) NULL;      -- the last technician who declined this call (it returns to the queue)
IF COL_LENGTH('dbo.SvcVisits','RejectReason')        IS NULL ALTER TABLE dbo.SvcVisits ADD RejectReason nvarchar(300) NULL;
IF COL_LENGTH('dbo.SvcVisits','RejectedAt')          IS NULL ALTER TABLE dbo.SvcVisits ADD RejectedAt datetime2 NULL;
IF COL_LENGTH('dbo.SvcVisits','CustomerConfirmedAt') IS NULL ALTER TABLE dbo.SvcVisits ADD CustomerConfirmedAt datetime2 NULL;

IF OBJECT_ID('dbo.SvcRescheduleRequests','U') IS NULL
CREATE TABLE dbo.SvcRescheduleRequests(
  Id int IDENTITY PRIMARY KEY, Company nvarchar(64) NOT NULL, VisitId int NOT NULL, CustomerId int NOT NULL,
  RequestedDate date NOT NULL, Reason nvarchar(300) NOT NULL,
  Status varchar(10) NOT NULL DEFAULT 'Requested',     -- Requested, Approved, Declined
  RequestedAt datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
  DecidedBy nvarchar(128) NULL, DecidedAt datetime2 NULL, DecisionNote nvarchar(300) NULL,
  CONSTRAINT CK_SvcResched_Status CHECK(Status IN ('Requested','Approved','Declined')));
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcResched_OneOpen')
  EXEC('CREATE UNIQUE INDEX UX_SvcResched_OneOpen ON dbo.SvcRescheduleRequests(Company,VisitId) WHERE Status=''Requested''');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcResched_Visit')
  CREATE INDEX IX_SvcResched_Visit ON dbo.SvcRescheduleRequests(Company,VisitId,Status);
COMMIT;
