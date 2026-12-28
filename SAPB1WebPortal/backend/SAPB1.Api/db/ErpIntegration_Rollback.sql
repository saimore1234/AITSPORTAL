/* Rollback for ErpIntegration.sql. Drops ONLY the objects that script added; existing ERPNext connection data is untouched.
   Review PortalErpSync / PortalErpSyncLog first: they are the record of what was sent to ERPNext. */
SET XACT_ABORT ON;
IF OBJECT_ID('dbo.PortalErpSyncLog','U') IS NOT NULL DROP TABLE dbo.PortalErpSyncLog;
IF OBJECT_ID('dbo.PortalErpSync','U')    IS NOT NULL DROP TABLE dbo.PortalErpSync;
IF OBJECT_ID('dbo.PortalErpModule','U')  IS NOT NULL DROP TABLE dbo.PortalErpModule;
IF EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='CK_PortalErpNext_Mode') ALTER TABLE dbo.PortalErpNext DROP CONSTRAINT CK_PortalErpNext_Mode;
IF EXISTS(SELECT 1 FROM sys.default_constraints WHERE name='DF_PortalErpNext_Mode') ALTER TABLE dbo.PortalErpNext DROP CONSTRAINT DF_PortalErpNext_Mode;
IF EXISTS(SELECT 1 FROM sys.default_constraints WHERE name='DF_PortalErpNext_Auto') ALTER TABLE dbo.PortalErpNext DROP CONSTRAINT DF_PortalErpNext_Auto;
IF COL_LENGTH('dbo.PortalErpNext','Mode') IS NOT NULL ALTER TABLE dbo.PortalErpNext DROP COLUMN Mode;
IF COL_LENGTH('dbo.PortalErpNext','ErpVersion') IS NOT NULL ALTER TABLE dbo.PortalErpNext DROP COLUMN ErpVersion, LastHealthAt, LastHealthOk;
IF COL_LENGTH('dbo.PortalErpNext','AutoSyncMinutes') IS NOT NULL ALTER TABLE dbo.PortalErpNext DROP COLUMN AutoSyncMinutes;
