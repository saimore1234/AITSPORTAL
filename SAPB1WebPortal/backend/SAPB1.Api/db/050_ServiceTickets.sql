-- 050 Service tickets: complaint, priority and routing columns on the existing call table (SvcVisits). A ticket IS a corrective call;
-- no second ticket table exists. PORTAL database only. Run after 049. Idempotent.
-- Rollback: 050_ServiceTickets_Rollback.sql   Validation: 050_ServiceTickets_Validation.sql
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.SvcAssets','QrToken') IS NULL OR OBJECT_ID('dbo.SvcRegions','U') IS NULL THROW 50050,'050 needs migrations 046 to 049 first.',1;

DECLARE @cols TABLE(Col sysname, Def nvarchar(400));
INSERT @cols VALUES
 ('Priority','varchar(10) NOT NULL CONSTRAINT DF_SvcVisits_Priority DEFAULT ''Medium'''),
 ('Category','nvarchar(60) NULL'),
 ('Subcategory','nvarchar(60) NULL'),
 ('Description','nvarchar(1000) NULL'),          -- the complaint as written; Reason keeps its first 400 characters for the older screens
 ('RaisedBy','varchar(10) NULL'),                -- Staff, Customer
 ('OwnerUser','nvarchar(128) NULL'),             -- portal user who owns the ticket until it is assigned (the region's administrator)
 ('RoutedAt','datetime2 NULL'),
 ('PreferredDate','date NULL'),
 ('ContactName','nvarchar(120) NULL'),
 ('ContactPhone','varchar(16) NULL');
DECLARE @c sysname, @d nvarchar(400), @sql nvarchar(max);
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT Col,Def FROM @cols;
OPEN cur; FETCH NEXT FROM cur INTO @c,@d;
WHILE @@FETCH_STATUS=0
BEGIN
    IF COL_LENGTH('dbo.SvcVisits',@c) IS NULL
    BEGIN SET @sql='ALTER TABLE dbo.SvcVisits ADD '+QUOTENAME(@c)+' '+@d; EXEC(@sql); END
    FETCH NEXT FROM cur INTO @c,@d;
END
CLOSE cur; DEALLOCATE cur;

IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_SvcVisits_Priority')
    EXEC('ALTER TABLE dbo.SvcVisits ADD CONSTRAINT CK_SvcVisits_Priority CHECK (Priority IN (''Critical'',''High'',''Medium'',''Low''))');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcVisits_Owner' AND object_id=OBJECT_ID('dbo.SvcVisits'))
    EXEC('CREATE INDEX IX_SvcVisits_Owner ON dbo.SvcVisits(Company,OwnerUser,State)');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcVisits_Queue' AND object_id=OBJECT_ID('dbo.SvcVisits'))
    EXEC('CREATE INDEX IX_SvcVisits_Queue ON dbo.SvcVisits(Company,State,RegionId,Priority)');
COMMIT;
