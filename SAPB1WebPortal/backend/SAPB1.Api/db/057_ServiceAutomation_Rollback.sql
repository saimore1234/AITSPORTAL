-- Rollback of 057. DELETES every holiday and the message de-duplication keys (message history rows themselves stay). Back up first. Safe to re-run.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
DROP TABLE IF EXISTS dbo.SvcHolidays;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcMessages_Dedupe') DROP INDEX UX_SvcMessages_Dedupe ON dbo.SvcMessages;
IF COL_LENGTH('dbo.SvcMessages','DedupeKey') IS NOT NULL ALTER TABLE dbo.SvcMessages DROP COLUMN DedupeKey;
COMMIT;
