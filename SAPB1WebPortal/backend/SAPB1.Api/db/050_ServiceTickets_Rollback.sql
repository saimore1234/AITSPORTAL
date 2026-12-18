-- Rollback of 050. PORTAL database only. Back up first: this DELETES the complaint text, priority, category and routing owner of every call.
-- Roll back 051+ first. Safe to re-run.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF EXISTS(SELECT 1 FROM sys.tables WHERE name IN ('SvcSlaPolicies','SvcSpareRequests','SvcInspections'))
    THROW 50050,'Roll back 051 and later migrations before 050.',1;
IF EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_SvcVisits_Priority') ALTER TABLE dbo.SvcVisits DROP CONSTRAINT CK_SvcVisits_Priority;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcVisits_Owner' AND object_id=OBJECT_ID('dbo.SvcVisits')) DROP INDEX IX_SvcVisits_Owner ON dbo.SvcVisits;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcVisits_Queue' AND object_id=OBJECT_ID('dbo.SvcVisits')) DROP INDEX IX_SvcVisits_Queue ON dbo.SvcVisits;
DECLARE @cols TABLE(Col sysname);
INSERT @cols VALUES('Priority'),('Category'),('Subcategory'),('Description'),('RaisedBy'),('OwnerUser'),('RoutedAt'),('PreferredDate'),('ContactName'),('ContactPhone');
DECLARE @c sysname, @df sysname, @sql nvarchar(max);
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT Col FROM @cols;
OPEN cur; FETCH NEXT FROM cur INTO @c;
WHILE @@FETCH_STATUS=0
BEGIN
    IF COL_LENGTH('dbo.SvcVisits',@c) IS NOT NULL
    BEGIN
        SET @df=(SELECT d.name FROM sys.default_constraints d JOIN sys.columns k ON k.object_id=d.parent_object_id AND k.column_id=d.parent_column_id
                 WHERE d.parent_object_id=OBJECT_ID('dbo.SvcVisits') AND k.name=@c);
        IF @df IS NOT NULL EXEC('ALTER TABLE dbo.SvcVisits DROP CONSTRAINT '+@df);
        SET @sql='ALTER TABLE dbo.SvcVisits DROP COLUMN '+QUOTENAME(@c); EXEC(@sql);
    END
    FETCH NEXT FROM cur INTO @c;
END
CLOSE cur; DEALLOCATE cur;
COMMIT;
