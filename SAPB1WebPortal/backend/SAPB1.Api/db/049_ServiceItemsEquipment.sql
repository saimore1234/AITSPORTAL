-- 049 Service item master extension and installed-equipment lifecycle. PORTAL database only; SAP is not touched.
-- Run after 048. Idempotent. Rollback: 049_ServiceItemsEquipment_Rollback.sql   Validation: 049_ServiceItemsEquipment_Validation.sql
-- SvcItems holds service attributes for an item. It either POINTS at an existing SAP item (SapItemCode; SAP stays the owner of the item itself)
-- or is a portal-managed service item (SapItemCode NULL). Equipment rows reference one item; they never copy the item master per installation.
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcAttachments','U') IS NULL THROW 50049,'049 needs migration 048 first.',1;

IF OBJECT_ID('dbo.SvcItems','U') IS NULL
CREATE TABLE dbo.SvcItems(
 Id int IDENTITY PRIMARY KEY,
 Company nvarchar(64) NOT NULL,
 ItemCode varchar(30) NOT NULL,
 SapItemCode nvarchar(50) NULL,
 Name nvarchar(160) NOT NULL,
 ItemGroup nvarchar(80) NULL, Category nvarchar(80) NULL,
 Brand nvarchar(80) NULL, Manufacturer nvarchar(120) NULL, Model nvarchar(100) NULL,
 Description nvarchar(500) NULL, Specifications nvarchar(1500) NULL, Capacity nvarchar(60) NULL,
 Uom nvarchar(20) NOT NULL CONSTRAINT DF_SvcItems_Uom DEFAULT 'Nos',
 TracksSerial bit NOT NULL CONSTRAINT DF_SvcItems_Serial DEFAULT 1,
 TracksBatch bit NOT NULL CONSTRAINT DF_SvcItems_Batch DEFAULT 0,
 WarrantyMonths smallint NOT NULL CONSTRAINT DF_SvcItems_Warranty DEFAULT 12 CHECK (WarrantyMonths BETWEEN 0 AND 240),
 AmcMonths smallint NOT NULL CONSTRAINT DF_SvcItems_Amc DEFAULT 12 CHECK (AmcMonths BETWEEN 0 AND 240),
 PmFrequency varchar(20) NOT NULL CONSTRAINT DF_SvcItems_Pm DEFAULT 'Quarterly',   -- Weekly, Monthly, Quarterly, Half yearly, Yearly, None
 InstallRequired bit NOT NULL CONSTRAINT DF_SvcItems_Install DEFAULT 0,
 Serviceable bit NOT NULL CONSTRAINT DF_SvcItems_Serviceable DEFAULT 1,
 IsSparePart bit NOT NULL CONSTRAINT DF_SvcItems_Spare DEFAULT 0,
 PurchaseCost decimal(18,2) NULL CHECK (PurchaseCost IS NULL OR PurchaseCost>=0),
 SellingPrice decimal(18,2) NULL CHECK (SellingPrice IS NULL OR SellingPrice>=0),
 ServiceCharge decimal(18,2) NULL CHECK (ServiceCharge IS NULL OR ServiceCharge>=0),
 HsnSac varchar(12) NULL,
 TaxPercent decimal(5,2) NULL CHECK (TaxPercent IS NULL OR TaxPercent BETWEEN 0 AND 100),
 PhotoAttachmentId bigint NULL CONSTRAINT FK_SvcItems_Photo FOREIGN KEY REFERENCES dbo.SvcAttachments(Id),
 ManualAttachmentId bigint NULL CONSTRAINT FK_SvcItems_Manual FOREIGN KEY REFERENCES dbo.SvcAttachments(Id),
 InstallManualAttachmentId bigint NULL CONSTRAINT FK_SvcItems_InstallManual FOREIGN KEY REFERENCES dbo.SvcAttachments(Id),
 ChecklistTemplate nvarchar(2000) NULL,     -- one inspection step per line; replaced by the checklist tables in a later migration
 BranchCode nvarchar(20) NULL,
 Active bit NOT NULL CONSTRAINT DF_SvcItems_Active DEFAULT 1,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_SvcItems_CreatedAt DEFAULT SYSUTCDATETIME(),
 UpdatedBy nvarchar(128) NULL, UpdatedAt datetime2 NULL,
 Version int NOT NULL CONSTRAINT DF_SvcItems_Version DEFAULT 1,
 CONSTRAINT UQ_SvcItems_Code UNIQUE(Company,ItemCode)
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcItems_Sap' AND object_id=OBJECT_ID('dbo.SvcItems'))
    EXEC('CREATE UNIQUE INDEX UX_SvcItems_Sap ON dbo.SvcItems(Company,SapItemCode) WHERE SapItemCode IS NOT NULL');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcItems_Search' AND object_id=OBJECT_ID('dbo.SvcItems'))
    CREATE INDEX IX_SvcItems_Search ON dbo.SvcItems(Company,Active,Name);

IF OBJECT_ID('dbo.SvcItemSpares','U') IS NULL
CREATE TABLE dbo.SvcItemSpares(
 Company nvarchar(64) NOT NULL,
 ItemId int NOT NULL CONSTRAINT FK_SvcItemSpares_Item FOREIGN KEY REFERENCES dbo.SvcItems(Id),
 SpareItemId int NOT NULL CONSTRAINT FK_SvcItemSpares_Spare FOREIGN KEY REFERENCES dbo.SvcItems(Id),
 CONSTRAINT PK_SvcItemSpares PRIMARY KEY(Company,ItemId,SpareItemId),
 CONSTRAINT CK_SvcItemSpares_Different CHECK (ItemId<>SpareItemId)
);

-- equipment lifecycle columns on the existing asset table. Existing Item/Model/Serial/Coverage/Starts/Ends are kept as they are.
DECLARE @cols TABLE(Col sysname, Def nvarchar(400));
INSERT @cols VALUES
 ('EquipmentCode','varchar(24) NULL'),
 ('ItemId','int NULL'),
 ('Brand','nvarchar(80) NULL'),
 ('ManufactureDate','date NULL'),
 ('PurchaseDate','date NULL'),
 ('InstallDate','date NULL'),
 ('CommissionDate','date NULL'),
 ('InvoiceRef','nvarchar(60) NULL'),
 ('WarrantyStart','date NULL'),
 ('WarrantyEnd','date NULL'),
 ('AmcStart','date NULL'),
 ('AmcEnd','date NULL'),
 ('InstalledBy','nvarchar(128) NULL'),
 ('Latitude','decimal(9,6) NULL'),
 ('Longitude','decimal(9,6) NULL'),
 ('Condition','varchar(20) NOT NULL CONSTRAINT DF_SvcAssets_Condition DEFAULT ''Good'''),
 ('Status','varchar(20) NOT NULL CONSTRAINT DF_SvcAssets_Status DEFAULT ''Active'''),      -- Active, Transferred, Replaced, Decommissioned
 ('QrToken','char(32) NULL'),
 ('ReplacedByAssetId','int NULL'),
 ('RegionId','int NULL');
DECLARE @c sysname, @d nvarchar(400), @sql nvarchar(max);
DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT Col,Def FROM @cols;
OPEN cur; FETCH NEXT FROM cur INTO @c,@d;
WHILE @@FETCH_STATUS=0
BEGIN
    IF COL_LENGTH('dbo.SvcAssets',@c) IS NULL
    BEGIN SET @sql='ALTER TABLE dbo.SvcAssets ADD '+QUOTENAME(@c)+' '+@d; EXEC(@sql); END
    FETCH NEXT FROM cur INTO @c,@d;
END
CLOSE cur; DEALLOCATE cur;

-- backfill existing equipment: a code and an unguessable QR token; coverage dates move to the dedicated columns
EXEC('UPDATE dbo.SvcAssets SET EquipmentCode=CONCAT(''EQ-'',RIGHT(CONCAT(''000000'',Id),6)) WHERE EquipmentCode IS NULL');
EXEC('UPDATE dbo.SvcAssets SET QrToken=LOWER(REPLACE(CONVERT(varchar(36),NEWID()),''-'','''')) WHERE QrToken IS NULL');
EXEC('UPDATE dbo.SvcAssets SET WarrantyStart=Starts,WarrantyEnd=Ends WHERE Coverage=''Warranty'' AND WarrantyStart IS NULL');
EXEC('UPDATE dbo.SvcAssets SET AmcStart=Starts,AmcEnd=Ends WHERE Coverage=''AMC'' AND AmcStart IS NULL');
EXEC('UPDATE a SET RegionId=s.RegionId FROM dbo.SvcAssets a JOIN dbo.SvcCustomers c ON c.Company=a.Company AND c.Name=a.Customer
      JOIN dbo.SvcSites s ON s.Company=a.Company AND s.CustomerId=c.Id AND s.Code=a.Code WHERE a.RegionId IS NULL AND s.RegionId IS NOT NULL');

IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcAssets_Code' AND object_id=OBJECT_ID('dbo.SvcAssets'))
    EXEC('CREATE UNIQUE INDEX UX_SvcAssets_Code ON dbo.SvcAssets(Company,EquipmentCode) WHERE EquipmentCode IS NOT NULL');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='UX_SvcAssets_Qr' AND object_id=OBJECT_ID('dbo.SvcAssets'))
    EXEC('CREATE UNIQUE INDEX UX_SvcAssets_Qr ON dbo.SvcAssets(QrToken) WHERE QrToken IS NOT NULL');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcAssets_Item' AND object_id=OBJECT_ID('dbo.SvcAssets'))
    EXEC('CREATE INDEX IX_SvcAssets_Item ON dbo.SvcAssets(Company,ItemId)');
IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_SvcAssets_Item')
    EXEC('ALTER TABLE dbo.SvcAssets ADD CONSTRAINT FK_SvcAssets_Item FOREIGN KEY(ItemId) REFERENCES dbo.SvcItems(Id)');
IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_SvcAssets_Region')
    EXEC('ALTER TABLE dbo.SvcAssets ADD CONSTRAINT FK_SvcAssets_Region FOREIGN KEY(RegionId) REFERENCES dbo.SvcRegions(Id)');
IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_SvcAssets_Status')
    EXEC('ALTER TABLE dbo.SvcAssets ADD CONSTRAINT CK_SvcAssets_Status CHECK (Status IN (''Active'',''Transferred'',''Replaced'',''Decommissioned''))');
IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_SvcAssets_Condition')
    EXEC('ALTER TABLE dbo.SvcAssets ADD CONSTRAINT CK_SvcAssets_Condition CHECK (Condition IN (''New'',''Good'',''Fair'',''Poor'',''Faulty''))');
COMMIT;
