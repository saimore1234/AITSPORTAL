SET NOCOUNT ON;
SELECT 'SvcStockMovements exists' AS [check], IIF(OBJECT_ID('dbo.SvcStockMovements','U') IS NOT NULL,1,0) AS ok;
SELECT 'SvcVisitParts exists', IIF(OBJECT_ID('dbo.SvcVisitParts','U') IS NOT NULL,1,0);
SELECT 'stock request key is unique', IIF(EXISTS(SELECT 1 FROM sys.indexes WHERE name='UQ_SvcStock_Key' AND is_unique_constraint=1),1,0);
SELECT 'part request key is unique', IIF(EXISTS(SELECT 1 FROM sys.indexes WHERE name='UQ_SvcParts_Key' AND is_unique_constraint=1),1,0);
SELECT 'source ids are kept apart (check constraint)', IIF(EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_SvcParts_SourceIds'),1,0);
SELECT 'no part has both a portal item and a SAP code', IIF(NOT EXISTS(SELECT 1 FROM dbo.SvcVisitParts WHERE ItemId IS NOT NULL AND SapItemCode IS NOT NULL),1,0);
SELECT 'no portal balance is negative', IIF(NOT EXISTS(SELECT 1 FROM dbo.SvcStockMovements GROUP BY Company,ItemId,Warehouse HAVING SUM(Quantity)<0),1,0);
