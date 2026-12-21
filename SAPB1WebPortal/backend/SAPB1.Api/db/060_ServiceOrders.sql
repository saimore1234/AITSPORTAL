-- 060 Service sales orders (portal-only). PORTAL database only; SAP is never written.
-- Run after 059. Idempotent. Rollback: 060_ServiceOrders_Rollback.sql   Validation: 060_ServiceOrders_Validation.sql
-- A Service order is created in the portal for a Service customer (number SO-<series>); real SAP sales orders are only READ and are never created or changed here.
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.SvcCustomers','U') IS NULL OR OBJECT_ID('dbo.SvcItems','U') IS NULL THROW 50060,'060 needs migrations 044 and 049 first.',1;

IF OBJECT_ID('dbo.SvcSalesOrders','U') IS NULL
CREATE TABLE dbo.SvcSalesOrders(
 Id int IDENTITY PRIMARY KEY,
 Company nvarchar(64) NOT NULL,
 Number varchar(30) NOT NULL,
 CustomerId int NOT NULL CONSTRAINT FK_SvcSO_Customer FOREIGN KEY REFERENCES dbo.SvcCustomers(Id),
 OrderDate date NOT NULL,
 CustomerPo nvarchar(60) NULL,
 Status varchar(12) NOT NULL CONSTRAINT DF_SvcSO_Status DEFAULT 'Open' CONSTRAINT CK_SvcSO_Status CHECK (Status IN ('Open','Closed','Cancelled')),
 Note nvarchar(300) NULL,
 RequestKey varchar(64) NOT NULL,
 CreatedBy nvarchar(128) NOT NULL, CreatedAt datetime2 NOT NULL CONSTRAINT DF_SvcSO_At DEFAULT SYSUTCDATETIME(),
 CONSTRAINT UQ_SvcSO_Number UNIQUE (Company,Number),
 CONSTRAINT UQ_SvcSO_Key UNIQUE (Company,RequestKey)
);
IF OBJECT_ID('dbo.SvcSalesOrderLines','U') IS NULL
CREATE TABLE dbo.SvcSalesOrderLines(
 Id int IDENTITY PRIMARY KEY,
 OrderId int NOT NULL CONSTRAINT FK_SvcSOL_Order FOREIGN KEY REFERENCES dbo.SvcSalesOrders(Id),
 LineNumber int NOT NULL,
 ItemId int NOT NULL CONSTRAINT FK_SvcSOL_Item FOREIGN KEY REFERENCES dbo.SvcItems(Id),
 ItemCode nvarchar(50) NOT NULL, Description nvarchar(200) NOT NULL, Uom nvarchar(20) NULL,
 Quantity decimal(18,3) NOT NULL CONSTRAINT CK_SvcSOL_Qty CHECK (Quantity>0),
 UnitPrice decimal(18,2) NOT NULL CONSTRAINT CK_SvcSOL_Price CHECK (UnitPrice>=0),
 CONSTRAINT UQ_SvcSOL_Line UNIQUE (OrderId,LineNumber)
);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='IX_SvcSO_Customer' AND object_id=OBJECT_ID('dbo.SvcSalesOrders'))
    CREATE INDEX IX_SvcSO_Customer ON dbo.SvcSalesOrders(Company,CustomerId,OrderDate DESC);
COMMIT TRANSACTION;
