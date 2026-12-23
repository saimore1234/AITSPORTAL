-- Apply to the portal database after migration 066.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.SvcVisits','PreferredTime') IS NULL
 ALTER TABLE dbo.SvcVisits ADD PreferredTime nvarchar(20) NULL;
COMMIT;
