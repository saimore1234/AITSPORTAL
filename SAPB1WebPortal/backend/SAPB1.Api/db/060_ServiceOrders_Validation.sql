SET NOCOUNT ON;
SELECT 'SvcSalesOrders exists' AS [check], IIF(OBJECT_ID('dbo.SvcSalesOrders','U') IS NOT NULL,1,0) AS ok;
SELECT 'SvcSalesOrderLines exists', IIF(OBJECT_ID('dbo.SvcSalesOrderLines','U') IS NOT NULL,1,0);
SELECT 'order number is unique per company', IIF(EXISTS(SELECT 1 FROM sys.indexes WHERE name='UQ_SvcSO_Number' AND is_unique_constraint=1),1,0);
SELECT 'request key is unique', IIF(EXISTS(SELECT 1 FROM sys.indexes WHERE name='UQ_SvcSO_Key' AND is_unique_constraint=1),1,0);
SELECT 'no order line has a non-positive quantity', IIF(NOT EXISTS(SELECT 1 FROM dbo.SvcSalesOrderLines WHERE Quantity<=0),1,0);
