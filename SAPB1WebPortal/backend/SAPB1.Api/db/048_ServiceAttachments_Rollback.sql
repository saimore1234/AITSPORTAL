-- Rollback of 048. PORTAL database only. Deletes attachment metadata; files already on disk are NOT deleted (they become orphans: keep the storage folder).
-- Roll back 049 and later first. Safe to re-run.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF EXISTS(SELECT 1 FROM sys.tables WHERE name IN ('SvcItems','SvcAmc','SvcSlaPolicies'))
    THROW 50048,'Roll back 049 and later migrations before 048.',1;
IF EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_SvcCustomers_Logo') ALTER TABLE dbo.SvcCustomers DROP CONSTRAINT FK_SvcCustomers_Logo;
IF OBJECT_ID('dbo.SvcAttachments','U') IS NOT NULL DROP TABLE dbo.SvcAttachments;
COMMIT;
