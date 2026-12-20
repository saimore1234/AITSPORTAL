-- Rollback of 056. DELETES every customer reschedule request and the technician response / travel / customer-confirmation columns. Back up first. Safe to re-run.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
DROP TABLE IF EXISTS dbo.SvcRescheduleRequests;
DECLARE @c sysname, @sql nvarchar(400);
DECLARE cols CURSOR LOCAL FOR SELECT c FROM (VALUES('TechResponse'),('TechRespondedAt'),('TravelStatus'),('TravelAt'),('RejectedBy'),('RejectReason'),('RejectedAt'),('CustomerConfirmedAt')) v(c);
OPEN cols; FETCH NEXT FROM cols INTO @c;
WHILE @@FETCH_STATUS=0
BEGIN
  IF COL_LENGTH('dbo.SvcVisits',@c) IS NOT NULL BEGIN SET @sql='ALTER TABLE dbo.SvcVisits DROP COLUMN '+QUOTENAME(@c); EXEC(@sql); END
  FETCH NEXT FROM cols INTO @c;
END
CLOSE cols; DEALLOCATE cols;
COMMIT;
