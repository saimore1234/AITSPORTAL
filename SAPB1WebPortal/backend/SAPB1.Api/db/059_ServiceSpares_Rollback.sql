/* Rollback of 059: drops only the two tables 059 created. Stock movements and parts used on visits are lost; no visit, customer or equipment record is touched. */
IF OBJECT_ID('dbo.SvcVisitParts','U') IS NOT NULL DROP TABLE dbo.SvcVisitParts;
IF OBJECT_ID('dbo.SvcStockMovements','U') IS NOT NULL DROP TABLE dbo.SvcStockMovements;
