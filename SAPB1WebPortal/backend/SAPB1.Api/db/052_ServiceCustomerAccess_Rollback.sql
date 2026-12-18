-- Rollback of 052. PORTAL database only. DELETES customer sessions, codes, message switches and templates. Roll back 053 first. Safe to re-run.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcInspections','U') IS NOT NULL THROW 50052,'Roll back 053 before 052.',1;
DROP TABLE IF EXISTS dbo.SvcCustomerSessions; DROP TABLE IF EXISTS dbo.SvcCustomerOtps; DROP TABLE IF EXISTS dbo.SvcMessageTemplates; DROP TABLE IF EXISTS dbo.SvcMessageSettings;
COMMIT;
