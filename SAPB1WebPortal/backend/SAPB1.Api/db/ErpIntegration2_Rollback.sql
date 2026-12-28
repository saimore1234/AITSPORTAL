/* Rollback for ErpIntegration2.sql. Comments/attachments are lost: export them first if they matter. */
SET XACT_ABORT ON;
IF OBJECT_ID('dbo.PortalDocFile','U') IS NOT NULL DROP TABLE dbo.PortalDocFile;
IF OBJECT_ID('dbo.PortalDocNote','U') IS NOT NULL DROP TABLE dbo.PortalDocNote;
IF EXISTS(SELECT 1 FROM sys.default_constraints WHERE name='DF_PortalDraft_Rev') ALTER TABLE dbo.PortalDocumentDrafts DROP CONSTRAINT DF_PortalDraft_Rev;
IF COL_LENGTH('dbo.PortalDocumentDrafts','Revision') IS NOT NULL ALTER TABLE dbo.PortalDocumentDrafts DROP COLUMN Revision, UpdatedAt, UpdatedBy;
