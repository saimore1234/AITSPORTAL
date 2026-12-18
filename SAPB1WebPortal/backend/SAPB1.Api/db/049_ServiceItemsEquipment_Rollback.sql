-- Rollback of 049. PORTAL database only. Back up first: this DELETES service items and the new equipment columns (codes, QR tokens, lifecycle dates).
-- Printed QR labels stop working after a rollback. Roll back 050+ first. Safe to re-run.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF EXISTS(SELECT 1 FROM sys.tables WHERE name IN ('SvcAmc','SvcSlaPolicies','SvcSpareRequests'))
    THROW 50049,'Roll back 050 and later migrations before 049.',1;
IF EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_SvcAssets_Item') ALTER TABLE dbo.SvcAssets DROP CONSTRAINT FK_SvcAssets_Item;
IF EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_SvcAssets_Region') ALTER TABLE dbo.SvcAssets DROP CONSTRAINT FK_SvcAssets_Region;
IF EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_SvcAssets_Status') ALTER TABLE dbo.SvcAssets DROP CONSTRAINT CK_SvcAssets_Status;
IF EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_SvcAssets_Condition') ALTER TABLE dbo.SvcAssets DROP CONSTRAINT CK_SvcAssets_Condition;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcAssets_Code' AND object_id=OBJECT_ID('dbo.SvcAssets')) DROP INDEX UX_SvcAssets_Code ON dbo.SvcAssets;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcAssets_Qr' AND object_id=OBJECT_ID('dbo.SvcAssets')) DROP INDEX UX_SvcAssets_Qr ON dbo.SvcAssets;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcAssets_Item' AND object_id=OBJECT_ID('dbo.SvcAssets')) DROP INDEX IX_SvcAssets_Item ON dbo.SvcAssets;

DECLARE @cols TABLE(Col sysname);
INSERT @cols VALUES('EquipmentCode'),('ItemId'),('Brand'),('ManufactureDate'),('PurchaseDate'),('InstallDate'),('CommissionDate'),('InvoiceRef'),
 ('WarrantyStart'),('WarrantyEnd'),('AmcStart'),('AmcEnd'),('InstalledBy'),('Latitude'),('Longitude'),('Condition'),('Status'),('QrToken'),
 ('ReplacedByAssetId'),('RegionId');
DECLARE @c sysname, @df sysname, @sql nvarchar(max);
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT Col FROM @cols;
OPEN cur; FETCH NEXT FROM cur INTO @c;
WHILE @@FETCH_STATUS=0
BEGIN
    IF COL_LENGTH('dbo.SvcAssets',@c) IS NOT NULL
    BEGIN
        SET @df=(SELECT d.name FROM sys.default_constraints d JOIN sys.columns k ON k.object_id=d.parent_object_id AND k.column_id=d.parent_column_id
                 WHERE d.parent_object_id=OBJECT_ID('dbo.SvcAssets') AND k.name=@c);
        IF @df IS NOT NULL EXEC('ALTER TABLE dbo.SvcAssets DROP CONSTRAINT '+@df);
        SET @sql='ALTER TABLE dbo.SvcAssets DROP COLUMN '+QUOTENAME(@c); EXEC(@sql);
    END
    FETCH NEXT FROM cur INTO @c;
END
CLOSE cur; DEALLOCATE cur;
IF OBJECT_ID('dbo.SvcItemSpares','U') IS NOT NULL DROP TABLE dbo.SvcItemSpares;
IF OBJECT_ID('dbo.SvcItems','U') IS NOT NULL DROP TABLE dbo.SvcItems;
COMMIT;
