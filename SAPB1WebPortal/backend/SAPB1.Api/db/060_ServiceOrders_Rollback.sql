/* Rollback of 060: drops only the two tables 060 created. Portal Service orders are lost; machines keep their order reference text, and no customer, visit or SAP record is touched. */
IF OBJECT_ID('dbo.SvcSalesOrderLines','U') IS NOT NULL DROP TABLE dbo.SvcSalesOrderLines;
IF OBJECT_ID('dbo.SvcSalesOrders','U') IS NOT NULL DROP TABLE dbo.SvcSalesOrders;
