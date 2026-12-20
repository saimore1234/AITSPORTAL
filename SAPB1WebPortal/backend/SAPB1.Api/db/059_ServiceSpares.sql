-- 059 Service spare parts: portal stock ledger + parts used on a visit. PORTAL database only; SAP is never written.
-- Run after 058. Idempotent. Rollback: 059_ServiceSpares_Rollback.sql   Validation: 059_ServiceSpares_Validation.sql
-- Two item sources stay separate by design: Source='Portal' points at SvcItems.Id (portal stock is a ledger here), Source='SAP' keeps only the SAP item code
-- (SAP owns the item and its stock; the portal records USAGE and never changes SAP). The same code in both sources is two different items.
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcItems','U') IS NULL OR OBJECT_ID('dbo.SvcVisits','U') IS NULL THROW 50059,'059 needs migrations 043 and 049 first.',1;

IF OBJECT_ID('dbo.SvcStockMovements','U') IS NULL
CREATE TABLE dbo.SvcStockMovements(
 Id bigint IDENTITY PRIMARY KEY,
 Company nvarchar(64) NOT NULL,
 ItemId int NOT NULL CONSTRAINT FK_SvcStock_Item FOREIGN KEY REFERENCES dbo.SvcItems(Id),
 Warehouse varchar(10) NOT NULL CONSTRAINT DF_SvcStock_Wh DEFAULT 'SVC',
 MovementType varchar(10) NOT NULL CONSTRAINT CK_SvcStock_Type CHECK (MovementType IN ('Receipt','Issue','Return','Adjust')),
 Quantity decimal(18,3) NOT NULL CONSTRAINT CK_SvcStock_Qty CHECK (Quantity<>0),   -- signed: receipts and returns add, issues subtract; the balance is the sum
 UnitCost decimal(18,2) NULL CONSTRAINT CK_SvcStock_Cost CHECK (UnitCost IS NULL OR UnitCost>=0),
 VisitId int NULL, PartId bigint NULL,
 Note nvarchar(200) NULL,
 RequestKey varchar(64) NOT NULL,                       -- the same submission sent twice is stored once: no double receipt, no double deduction
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_SvcStock_At DEFAULT SYSUTCDATETIME(),
 CONSTRAINT UQ_SvcStock_Key UNIQUE(Company,RequestKey),
 CONSTRAINT CK_SvcStock_Sign CHECK ((MovementType IN ('Receipt','Return') AND Quantity>0) OR (MovementType='Issue' AND Quantity<0) OR MovementType='Adjust')
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcStock_Item' AND object_id=OBJECT_ID('dbo.SvcStockMovements'))
    CREATE INDEX IX_SvcStock_Item ON dbo.SvcStockMovements(Company,ItemId,Warehouse) INCLUDE(Quantity);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcStock_Part' AND object_id=OBJECT_ID('dbo.SvcStockMovements'))
    CREATE INDEX IX_SvcStock_Part ON dbo.SvcStockMovements(Company,PartId) WHERE PartId IS NOT NULL;

IF OBJECT_ID('dbo.SvcVisitParts','U') IS NULL
CREATE TABLE dbo.SvcVisitParts(
 Id bigint IDENTITY PRIMARY KEY,
 Company nvarchar(64) NOT NULL,
 VisitId int NOT NULL CONSTRAINT FK_SvcParts_Visit FOREIGN KEY REFERENCES dbo.SvcVisits(Id),
 AssetId int NOT NULL,                                   -- the machine the part went into
 Source varchar(6) NOT NULL CONSTRAINT CK_SvcParts_Source CHECK (Source IN ('Portal','SAP')),
 ItemId int NULL CONSTRAINT FK_SvcParts_Item FOREIGN KEY REFERENCES dbo.SvcItems(Id),     -- Portal only
 SapItemCode nvarchar(50) NULL,                                                           -- SAP only
 ItemCode nvarchar(50) NOT NULL, Description nvarchar(200) NOT NULL, Uom nvarchar(20) NULL,
 Warehouse varchar(10) NULL,
 Quantity decimal(18,3) NOT NULL CONSTRAINT CK_SvcParts_Qty CHECK (Quantity>0),
 IssuedQty decimal(18,3) NOT NULL CONSTRAINT DF_SvcParts_Issued DEFAULT 0,
 ReturnedQty decimal(18,3) NOT NULL CONSTRAINT DF_SvcParts_Returned DEFAULT 0,
 OldSerial nvarchar(60) NULL, NewSerial nvarchar(60) NULL,
 Reason nvarchar(300) NOT NULL,
 Coverage varchar(12) NOT NULL CONSTRAINT CK_SvcParts_Cov CHECK (Coverage IN ('AMC','Warranty','Chargeable')),
 CoverageNote nvarchar(200) NULL,
 Chargeable bit NOT NULL,
 UnitPrice decimal(18,2) NULL CONSTRAINT CK_SvcParts_Price CHECK (UnitPrice IS NULL OR UnitPrice>=0),
 SapStockSeen decimal(18,3) NULL,                        -- what SAP showed when the usage was recorded (information only)
 Status varchar(10) NOT NULL CONSTRAINT DF_SvcParts_Status DEFAULT 'Active' CONSTRAINT CK_SvcParts_Status CHECK (Status IN ('Active','Cancelled')),
 RequestKey varchar(64) NOT NULL,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_SvcParts_At DEFAULT SYSUTCDATETIME(),
 UpdatedAt datetime2 NULL,
 CONSTRAINT UQ_SvcParts_Key UNIQUE(Company,RequestKey),
 CONSTRAINT CK_SvcParts_SourceIds CHECK ((Source='Portal' AND ItemId IS NOT NULL AND SapItemCode IS NULL) OR (Source='SAP' AND SapItemCode IS NOT NULL AND ItemId IS NULL)),
 CONSTRAINT CK_SvcParts_Qtys CHECK (IssuedQty<=Quantity AND ReturnedQty<=IssuedQty),
 CONSTRAINT CK_SvcParts_Serials CHECK ((OldSerial IS NULL AND NewSerial IS NULL) OR (OldSerial IS NOT NULL AND NewSerial IS NOT NULL))
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcParts_Visit' AND object_id=OBJECT_ID('dbo.SvcVisitParts'))
    CREATE INDEX IX_SvcParts_Visit ON dbo.SvcVisitParts(Company,VisitId);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcParts_Asset' AND object_id=OBJECT_ID('dbo.SvcVisitParts'))
    CREATE INDEX IX_SvcParts_Asset ON dbo.SvcVisitParts(Company,AssetId);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcParts_Item' AND object_id=OBJECT_ID('dbo.SvcVisitParts'))
    CREATE INDEX IX_SvcParts_Item ON dbo.SvcVisitParts(Company,Source,ItemId,SapItemCode);
COMMIT TRANSACTION;
