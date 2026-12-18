-- Rollback of 055. DELETES every AMC contract, contract equipment line and feedback entry, and the AmcId / LastServiceAt columns. Back up first. Safe to re-run.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
DROP TABLE IF EXISTS dbo.SvcFeedback; DROP TABLE IF EXISTS dbo.SvcAmcEquipment; DROP TABLE IF EXISTS dbo.SvcAmcContracts;
IF COL_LENGTH('dbo.SvcVisits','AmcId') IS NOT NULL ALTER TABLE dbo.SvcVisits DROP COLUMN AmcId;
IF COL_LENGTH('dbo.SvcLines','AmcId') IS NOT NULL ALTER TABLE dbo.SvcLines DROP COLUMN AmcId;
IF COL_LENGTH('dbo.SvcAssets','LastServiceAt') IS NOT NULL ALTER TABLE dbo.SvcAssets DROP COLUMN LastServiceAt;
COMMIT;
