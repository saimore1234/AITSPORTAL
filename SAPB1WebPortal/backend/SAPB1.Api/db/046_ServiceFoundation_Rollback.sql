-- Rollback of 046. PORTAL database only. Take a backup first: this DELETES the data in the columns and table below.
-- Safe to re-run. Does not touch 043-045 columns, existing rows, or SAP.
-- Run only if nothing newer (047+) is installed; roll those back first.
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF EXISTS(SELECT 1 FROM sys.tables WHERE name IN ('SvcRegions','SvcAttachments','SvcItems','SvcAmc'))
    THROW 50046, 'Roll back 047 and later migrations before 046.', 1;

DECLARE @cols TABLE(Tbl sysname, Col sysname);
INSERT @cols VALUES
 ('SvcCustomers','CreatedBy'),('SvcCustomers','CreatedAt'),('SvcCustomers','BranchCode'),('SvcCustomers','CustomerCode'),
 ('SvcCustomers','SapCardCode'),('SvcCustomers','CustomerGroup'),('SvcCustomers','PrimaryContact'),('SvcCustomers','Mobile'),
 ('SvcCustomers','WhatsApp'),('SvcCustomers','AltMobile'),('SvcCustomers','Email'),('SvcCustomers','ShippingAddress'),
 ('SvcCustomers','WhatsAppConsent'),('SvcCustomers','WhatsAppConsentAt'),('SvcCustomers','WhatsAppConsentBy'),
 ('SvcCustomers','PortalAccess'),('SvcCustomers','LogoAttachmentId'),
 ('SvcSites','CreatedBy'),('SvcSites','CreatedAt'),('SvcSites','UpdatedBy'),('SvcSites','UpdatedAt'),('SvcSites','Active'),
 ('SvcSites','Version'),('SvcSites','BranchCode'),('SvcSites','District'),('SvcSites','Latitude'),('SvcSites','Longitude'),('SvcSites','MapUrl'),
 ('SvcAssets','UpdatedBy'),('SvcAssets','UpdatedAt'),('SvcAssets','Active'),('SvcAssets','Version'),('SvcAssets','BranchCode'),
 ('SvcVisits','CreatedBy'),('SvcVisits','CreatedAt'),('SvcVisits','UpdatedBy'),('SvcVisits','UpdatedAt'),('SvcVisits','Active'),('SvcVisits','BranchCode');

-- indexes first (they depend on the columns)
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcCustomers_Code' AND object_id=OBJECT_ID('dbo.SvcCustomers')) DROP INDEX UX_SvcCustomers_Code ON dbo.SvcCustomers;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcCustomers_Sap' AND object_id=OBJECT_ID('dbo.SvcCustomers')) DROP INDEX IX_SvcCustomers_Sap ON dbo.SvcCustomers;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcCustomers_Branch' AND object_id=OBJECT_ID('dbo.SvcCustomers')) DROP INDEX IX_SvcCustomers_Branch ON dbo.SvcCustomers;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcSites_Area' AND object_id=OBJECT_ID('dbo.SvcSites')) DROP INDEX IX_SvcSites_Area ON dbo.SvcSites;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcAssets_Customer' AND object_id=OBJECT_ID('dbo.SvcAssets')) DROP INDEX IX_SvcAssets_Customer ON dbo.SvcAssets;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcVisits_Technician' AND object_id=OBJECT_ID('dbo.SvcVisits')) DROP INDEX IX_SvcVisits_Technician ON dbo.SvcVisits;
IF EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcHistory_Visit' AND object_id=OBJECT_ID('dbo.SvcHistory')) DROP INDEX IX_SvcHistory_Visit ON dbo.SvcHistory;

DECLARE @t sysname, @c sysname, @sql nvarchar(max), @df sysname;
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT Tbl,Col FROM @cols;
OPEN cur; FETCH NEXT FROM cur INTO @t,@c;
WHILE @@FETCH_STATUS=0
BEGIN
    IF COL_LENGTH('dbo.'+@t,@c) IS NOT NULL
    BEGIN
        SET @df=(SELECT d.name FROM sys.default_constraints d JOIN sys.columns k ON k.object_id=d.parent_object_id AND k.column_id=d.parent_column_id
                 WHERE d.parent_object_id=OBJECT_ID('dbo.'+@t) AND k.name=@c);
        IF @df IS NOT NULL EXEC('ALTER TABLE dbo.'+@t+' DROP CONSTRAINT '+@df);
        SET @sql='ALTER TABLE dbo.'+@t+' DROP COLUMN '+QUOTENAME(@c);
        EXEC(@sql);
    END
    FETCH NEXT FROM cur INTO @t,@c;
END
CLOSE cur; DEALLOCATE cur;

IF OBJECT_ID('dbo.SvcAudit','U') IS NOT NULL DROP TABLE dbo.SvcAudit;

IF OBJECT_ID('dbo.Permissions','U') IS NOT NULL
BEGIN
    IF OBJECT_ID('dbo.RolePermissions','U') IS NOT NULL
        EXEC('DELETE rp FROM dbo.RolePermissions rp JOIN dbo.Permissions p ON p.Id=rp.PermissionId WHERE p.PermissionKey IN (''Service.Masters'',''Service.Approve'',''Service.Report'')');
    EXEC('DELETE FROM dbo.Permissions WHERE PermissionKey IN (''Service.Masters'',''Service.Approve'',''Service.Report'')');
END
COMMIT;
